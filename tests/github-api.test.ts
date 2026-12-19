import { describe, expect, it, vi, afterEach } from "vitest";
import {
  fetchGitHubSnapshot,
  refreshGitHubRepo,
  summarizeGitHubTotals,
  type GitHubRepoEntry,
  type GitHubSnapshot,
} from "../src/githubApi";
import { parseUrlState, serializeUrlState } from "../src/urlState";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("githubApi", () => {
  it("fetches /api/github with and without refresh flag", async () => {
    const mockSnap: GitHubSnapshot = {
      supported: true,
      ghAvailable: true,
      ghVersion: "2.45.0",
      ghAuthenticated: true,
      ghAccount: "octocat",
      repoPath: "/tmp/repo",
      repoName: "repo",
      fetchedAt: 1700000000,
      fromCache: false,
      totalRepos: 1,
      githubRepos: 1,
      repos: [],
    };
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify(mockSnap), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );

    const snap = await fetchGitHubSnapshot(false);
    expect(snap.ghAccount).toBe("octocat");
    expect(fetchSpy).toHaveBeenCalledWith("/api/github", undefined);

    await fetchGitHubSnapshot(true);
    expect(fetchSpy).toHaveBeenLastCalledWith("/api/github?refresh=1", undefined);
  });

  it("posts target to /api/github/refresh", async () => {
    const mockSnap: GitHubSnapshot = {
      supported: true,
      ghAvailable: true,
      ghAuthenticated: true,
      repoPath: "/tmp/repo",
      repoName: "repo",
      fetchedAt: 1700000000,
      fromCache: false,
      totalRepos: 1,
      githubRepos: 1,
      repos: [],
    };
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify(mockSnap), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );

    await refreshGitHubRepo("libs/sub-a");
    expect(fetchSpy).toHaveBeenCalledWith("/api/github/refresh", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ target: "libs/sub-a" }),
    });
  });

  it("summarizes aggregate totals across root and submodules", () => {
    const repos: GitHubRepoEntry[] = [
      {
        id: ".",
        name: "root",
        path: ".",
        depth: 0,
        isRoot: true,
        initialized: true,
        dirty: false,
        github: {
          host: "github.com",
          owner: "acme",
          repo: "root",
          slug: "acme/root",
          webUrl: "https://github.com/acme/root",
          source: "origin",
        },
        data: {
          nameWithOwner: "acme/root",
          url: "https://github.com/acme/root",
          isPrivate: false,
          isArchived: false,
          isFork: false,
          primaryBranch: "main",
          stargazerCount: 10,
          forkCount: 2,
          watcherCount: 1,
          openPrCount: 2,
          openPrs: [],
          openIssueCount: 4,
          openIssues: [],
          releaseCount: 1,
          commitsSinceRelease: 5,
          workflows: [],
          ciSummary: "passing",
          fetchedAt: 1700000000,
        },
      },
      {
        id: "libs/sub",
        name: "sub",
        path: "libs/sub",
        depth: 1,
        isRoot: false,
        initialized: true,
        dirty: false,
        github: {
          host: "github.com",
          owner: "acme",
          repo: "sub",
          slug: "acme/sub",
          webUrl: "https://github.com/acme/sub",
          source: "origin",
        },
        data: {
          nameWithOwner: "acme/sub",
          url: "https://github.com/acme/sub",
          isPrivate: false,
          isArchived: false,
          isFork: false,
          primaryBranch: "main",
          stargazerCount: 3,
          forkCount: 0,
          watcherCount: 1,
          openPrCount: 1,
          openPrs: [],
          openIssueCount: 3,
          openIssues: [],
          releaseCount: 1,
          commitsSinceRelease: 0,
          workflows: [],
          ciSummary: "failing",
          fetchedAt: 1700000000,
        },
      },
      {
        id: "libs/non-gh",
        name: "non-gh",
        path: "libs/non-gh",
        depth: 1,
        isRoot: false,
        initialized: true,
        dirty: false,
      },
    ];

    expect(summarizeGitHubTotals(repos)).toEqual({
      githubCount: 2,
      openPrs: 3,
      openIssues: 7,
      failingRepos: 1,
      passingRepos: 1,
      runningRepos: 0,
      unreleasedRepos: 1,
    });
  });

  it("supports github view slug in urlState", () => {
    expect(parseUrlState("?view=github").view).toBe("GitHub");
    expect(serializeUrlState({ view: "GitHub" }, "/", "")).toBe("/?view=github");
  });
});
