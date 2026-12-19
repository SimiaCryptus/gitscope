import { describe, expect, it, vi, afterEach } from "vitest";
import {
  buildGitHubRepoTree,
  collectExpandableTreeKeys,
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

  it("builds a compacted expandable uberrepo tree mirroring folder and submodule nesting", () => {
    const mkGh = (slug: string) => {
      const [owner, repo] = slug.split("/");
      return {
        host: "github.com",
        owner,
        repo,
        slug,
        webUrl: `https://github.com/${slug}`,
        source: "origin" as const,
      };
    };

    const repos: GitHubRepoEntry[] = [
      {
        id: ".",
        name: "uberrepo",
        path: ".",
        depth: 0,
        isRoot: true,
        initialized: true,
        dirty: false,
        github: mkGh("acme/uberrepo"),
      },
      {
        id: "Tools/tools/git-tools/gitscope",
        name: "gitscope",
        path: "Tools/tools/git-tools/gitscope",
        depth: 1,
        isRoot: false,
        initialized: true,
        dirty: false,
        github: mkGh("acme/gitscope"),
      },
      {
        id: "Tools/tools/git-tools/git-untangle",
        name: "git-untangle",
        path: "Tools/tools/git-tools/git-untangle",
        depth: 1,
        isRoot: false,
        initialized: true,
        dirty: false,
        github: mkGh("acme/git-untangle"),
      },
      {
        id: "Tools/tools/git-tools/gitscope/nested/child",
        name: "child",
        path: "Tools/tools/git-tools/gitscope/nested/child",
        parentPath: "Tools/tools/git-tools/gitscope",
        depth: 2,
        isRoot: false,
        initialized: true,
        dirty: false,
        github: mkGh("acme/child"),
      },
      {
        id: "local/nongh",
        name: "nongh",
        path: "local/nongh",
        depth: 1,
        isRoot: false,
        initialized: true,
        dirty: false,
      },
    ];

    const tree = buildGitHubRepoTree(repos, { onlyGitHub: true });
    expect(tree).toHaveLength(1);
    expect(tree[0].kind).toBe("repo");
    expect(tree[0].label).toBe("uberrepo");
    expect(tree[0].descendantRepoCount).toBe(3);

    // Intermediate single-child directories collapse into one folder node
    expect(tree[0].children).toHaveLength(1);
    const toolsDir = tree[0].children[0];
    expect(toolsDir.kind).toBe("folder");
    expect(toolsDir.label).toBe("Tools/tools/git-tools");
    expect(toolsDir.children.map((c) => c.label)).toEqual([
      "git-untangle",
      "gitscope",
    ]);

    // Nested submodule appears under its parent repo's compacted folder
    const gitscopeNode = toolsDir.children[1];
    expect(gitscopeNode.kind).toBe("repo");
    expect(gitscopeNode.children).toHaveLength(1);
    expect(gitscopeNode.children[0].kind).toBe("folder");
    expect(gitscopeNode.children[0].label).toBe("nested");
    expect(gitscopeNode.children[0].children[0].label).toBe("child");

    const expandable = collectExpandableTreeKeys(tree);
    expect(expandable).toContain(".");
    expect(expandable).toContain("Tools/tools/git-tools/gitscope");
    expect(expandable.some((k) => k.startsWith("dir:"))).toBe(true);

    // Search keeps ancestor chain to matching descendant
    const filtered = buildGitHubRepoTree(repos, {
      onlyGitHub: true,
      search: "child",
    });
    expect(filtered).toHaveLength(1);
    expect(filtered[0].kind === "repo" && filtered[0].matchesFilter).toBe(false);
    expect(filtered[0].descendantRepoCount).toBe(2); // gitscope (ancestor) + child
  });
});
