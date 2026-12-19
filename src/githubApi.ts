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

export type GitHubTreeNode =
  | {
      kind: "repo";
      key: string;
      label: string;
      entry: GitHubRepoEntry;
      matchesFilter: boolean;
      children: GitHubTreeNode[];
      descendantRepoCount: number;
      descendantFailingCount: number;
    }
  | {
      kind: "folder";
      key: string;
      label: string;
      fullPath: string;
      children: GitHubTreeNode[];
      descendantRepoCount: number;
      descendantFailingCount: number;
    };

interface MutableFolder {
  name: string;
  fullPath: string;
  folders: Map<string, MutableFolder>;
  repos: GitHubTreeNode[];
}

function compactFolder(
  folder: MutableFolder,
  keyPrefix: string,
): GitHubTreeNode {
  let label = folder.name;
  let fullPath = folder.fullPath;
  let cur = folder;

  while (cur.repos.length === 0 && cur.folders.size === 1) {
    const onlyChild = [...cur.folders.values()][0];
    label = `${label}/${onlyChild.name}`;
    fullPath = onlyChild.fullPath;
    cur = onlyChild;
  }

  const folderChildren = [...cur.folders.values()]
    .sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
    )
    .map((child) => compactFolder(child, keyPrefix));

  const repoChildren = [...cur.repos].sort((a, b) =>
    a.label.localeCompare(b.label, undefined, { sensitivity: "base" }),
  );

  const children = [...folderChildren, ...repoChildren];
  const descendantRepoCount = children.reduce(
    (sum, c) =>
      sum + c.descendantRepoCount + (c.kind === "repo" ? 1 : 0),
    0,
  );
  const descendantFailingCount = children.reduce(
    (sum, c) =>
      sum +
      c.descendantFailingCount +
      (c.kind === "repo" && c.entry.data?.ciSummary === "failing" ? 1 : 0),
    0,
  );

  return {
    kind: "folder",
    key: `dir:${keyPrefix}:${fullPath}`,
    label,
    fullPath,
    children,
    descendantRepoCount,
    descendantFailingCount,
  };
}

function groupDirectSubmodules(
  parentKey: string,
  parentPath: string | undefined,
  childNodes: Array<{ relPath: string; node: GitHubTreeNode }>,
): GitHubTreeNode[] {
  const rootFolders = new Map<string, MutableFolder>();
  const directRepos: GitHubTreeNode[] = [];

  for (const { relPath, node } of childNodes) {
    const segments = relPath.split("/").filter(Boolean);
    if (segments.length <= 1) {
      directRepos.push(node);
      continue;
    }

    const dirSegments = segments.slice(0, -1);
    let currentMap = rootFolders;
    let prefix = parentPath || "";
    let targetFolder: MutableFolder | null = null;

    for (const seg of dirSegments) {
      prefix = prefix ? `${prefix}/${seg}` : seg;
      let existing = currentMap.get(seg);
      if (!existing) {
        existing = {
          name: seg,
          fullPath: prefix,
          folders: new Map(),
          repos: [],
        };
        currentMap.set(seg, existing);
      }
      targetFolder = existing;
      currentMap = existing.folders;
    }

    if (targetFolder) {
      targetFolder.repos.push(node);
    } else {
      directRepos.push(node);
    }
  }

  const folderNodes = [...rootFolders.values()]
    .sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
    )
    .map((f) => compactFolder(f, parentKey));

  directRepos.sort((a, b) =>
    a.label.localeCompare(b.label, undefined, { sensitivity: "base" }),
  );

  return [...folderNodes, ...directRepos];
}

export function buildGitHubRepoTree(
  repos: GitHubRepoEntry[],
  options?: { onlyGitHub?: boolean; search?: string },
): GitHubTreeNode[] {
  if (!repos.length) return [];

  const onlyGitHub = options?.onlyGitHub ?? false;
  const query = (options?.search ?? "").trim().toLowerCase();

  const matchesEntry = (r: GitHubRepoEntry): boolean => {
    if (onlyGitHub && !r.github) return false;
    if (!query) return true;
    const hay = [
      r.name,
      r.path,
      r.originUrl || "",
      r.github?.slug || "",
      r.data?.primaryBranch || "",
      r.data?.latestRelease?.tagName || "",
      r.data?.ciSummary || "",
    ]
      .join(" ")
      .toLowerCase();
    return hay.includes(query);
  };

  const rootEntry = repos.find((r) => r.isRoot) || null;
  const childrenByParent = new Map<string, GitHubRepoEntry[]>();

  for (const r of repos) {
    if (r.isRoot) continue;
    const parentKey = r.parentPath || ".";
    const list = childrenByParent.get(parentKey) || [];
    list.push(r);
    childrenByParent.set(parentKey, list);
  }

  const buildRepoNode = (entry: GitHubRepoEntry): GitHubTreeNode | null => {
    const rawChildren = childrenByParent.get(entry.id) || [];
    const builtChildren: Array<{ relPath: string; node: GitHubTreeNode }> = [];

    for (const child of rawChildren) {
      const childNode = buildRepoNode(child);
      if (!childNode) continue;
      let relPath = child.path;
      if (!entry.isRoot && relPath.startsWith(`${entry.path}/`)) {
        relPath = relPath.slice(entry.path.length + 1);
      }
      builtChildren.push({ relPath, node: childNode });
    }

    const groupedChildren = groupDirectSubmodules(
      entry.id,
      entry.isRoot ? undefined : entry.path,
      builtChildren,
    );

    const selfMatches = matchesEntry(entry);
    if (!selfMatches && groupedChildren.length === 0) {
      return null;
    }

    const descendantRepoCount = groupedChildren.reduce(
      (sum, c) =>
        sum + c.descendantRepoCount + (c.kind === "repo" ? 1 : 0),
      0,
    );
    const descendantFailingCount = groupedChildren.reduce(
      (sum, c) =>
        sum +
        c.descendantFailingCount +
        (c.kind === "repo" && c.entry.data?.ciSummary === "failing" ? 1 : 0),
      0,
    );

    const segments = entry.path.split("/").filter(Boolean);
    const label = entry.isRoot
      ? entry.name
      : segments[segments.length - 1] || entry.name;

    return {
      kind: "repo",
      key: entry.id,
      label,
      entry,
      matchesFilter: selfMatches,
      children: groupedChildren,
      descendantRepoCount,
      descendantFailingCount,
    };
  };

  if (rootEntry) {
    const rootNode = buildRepoNode(rootEntry);
    return rootNode ? [rootNode] : [];
  }

  // Fallback if no root entry is present
  const topEntries = childrenByParent.get(".") || [];
  const built: Array<{ relPath: string; node: GitHubTreeNode }> = [];
  for (const child of topEntries) {
    const node = buildRepoNode(child);
    if (node) built.push({ relPath: child.path, node });
  }
  return groupDirectSubmodules(".", undefined, built);
}

export function collectExpandableTreeKeys(
  nodes: GitHubTreeNode[],
  out: string[] = [],
): string[] {
  for (const node of nodes) {
    if (node.children.length > 0) {
      out.push(node.key);
      collectExpandableTreeKeys(node.children, out);
    }
  }
  return out;
}
