export interface GitHubRemoteRef {
  host: string;
  owner: string;
  repo: string;
  slug: string;
  webUrl: string;
  source: "origin" | "gitmodules" | string;
}

export interface GitHubRelease {
  tagName: string;
  name?: string;
  url?: string;
  publishedAt?: string;
  createdAt?: string;
  isPrerelease: boolean;
  isDraft: boolean;
  targetCommitish?: string;
}

export interface GitHubPullRequest {
  number: number;
  title: string;
  url: string;
  author?: string;
  isDraft: boolean;
  headRefName?: string;
  reviewDecision?: string;
  updatedAt?: string;
}

export interface GitHubIssueLabel {
  name: string;
  color?: string;
}

export interface GitHubIssue {
  number: number;
  title: string;
  url: string;
  author?: string;
  updatedAt?: string;
  labels: GitHubIssueLabel[];
}

export interface GitHubWorkflowStatus {
  workflowId: number;
  name: string;
  path?: string;
  state?: string;
  workflowUrl?: string;
  runId?: number;
  runNumber?: number;
  status?: string;
  conclusion?: string;
  event?: string;
  headBranch?: string;
  headSha?: string;
  displayTitle?: string;
  updatedAt?: string;
  runUrl?: string;
}

export type GitHubCiSummary =
  | "passing"
  | "failing"
  | "running"
  | "neutral"
  | "none";

export interface GitHubRepoMetrics {
  nameWithOwner: string;
  url: string;
  description?: string;
  visibility?: string;
  isPrivate: boolean;
  isArchived: boolean;
  isFork: boolean;
  primaryBranch?: string;
  defaultBranchOid?: string;
  primaryLanguage?: string;
  primaryLanguageColor?: string;
  license?: string;
  stargazerCount: number;
  forkCount: number;
  watcherCount: number;
  pushedAt?: string;
  updatedAt?: string;
  openPrCount: number;
  openPrs: GitHubPullRequest[];
  openIssueCount: number;
  openIssues: GitHubIssue[];
  releaseCount: number;
  latestRelease?: GitHubRelease;
  latestTag?: string;
  commitsSinceRelease?: number;
  commitsSinceReleaseBase?: string;
  compareSinceReleaseUrl?: string;
  workflows: GitHubWorkflowStatus[];
  ciSummary: GitHubCiSummary;
  fetchedAt: number;
}

export interface GitHubRepoEntry {
  id: string;
  name: string;
  path: string;
  parentPath?: string;
  depth: number;
  isRoot: boolean;
  repoPath?: string;
  initialized: boolean;
  dirty: boolean;
  localBranch?: string;
  localHeadOid?: string;
  submoduleStatus?: string;
  originUrl?: string;
  github?: GitHubRemoteRef;
  data?: GitHubRepoMetrics;
  error?: string;
}

export interface GitHubSnapshot {
  supported: boolean;
  ghAvailable: boolean;
  ghVersion?: string;
  ghAuthenticated: boolean;
  ghAccount?: string;
  ghError?: string;
  repoPath: string;
  repoName: string;
  fetchedAt: number;
  fromCache: boolean;
  totalRepos: number;
  githubRepos: number;
  repos: GitHubRepoEntry[];
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    if (!res.ok) {
      throw new Error(text || `HTTP ${res.status} ${res.statusText}`);
    }
    throw new Error("Invalid JSON response from git-scope server");
  }
  if (!res.ok || data?.error) {
    throw new Error(data?.error || `HTTP ${res.status} ${res.statusText}`);
  }
  return data as T;
}

export function fetchGitHubSnapshot(
  forceRefresh = false,
): Promise<GitHubSnapshot> {
  const query = forceRefresh ? "?refresh=1" : "";
  return requestJson<GitHubSnapshot>(`/api/github${query}`);
}

export function refreshGitHubRepo(target?: string): Promise<GitHubSnapshot> {
  return requestJson<GitHubSnapshot>("/api/github/refresh", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(target ? { target } : {}),
  });
}

export function summarizeGitHubTotals(repos: GitHubRepoEntry[]): {
  githubCount: number;
  openPrs: number;
  openIssues: number;
  failingRepos: number;
  passingRepos: number;
  runningRepos: number;
  unreleasedRepos: number;
} {
  let githubCount = 0;
  let openPrs = 0;
  let openIssues = 0;
  let failingRepos = 0;
  let passingRepos = 0;
  let runningRepos = 0;
  let unreleasedRepos = 0;

  for (const r of repos) {
    if (!r.github) continue;
    githubCount += 1;
    if (!r.data) continue;
    openPrs += r.data.openPrCount;
    openIssues += r.data.openIssueCount;
    if (r.data.ciSummary === "failing") failingRepos += 1;
    else if (r.data.ciSummary === "passing") passingRepos += 1;
    else if (r.data.ciSummary === "running") runningRepos += 1;
    if ((r.data.commitsSinceRelease ?? 0) > 0) unreleasedRepos += 1;
  }

  return {
    githubCount,
    openPrs,
    openIssues,
    failingRepos,
    passingRepos,
    runningRepos,
    unreleasedRepos,
  };
}
