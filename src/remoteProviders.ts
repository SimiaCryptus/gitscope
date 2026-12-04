export type RemoteProviderId =
  | "github"
  | "gitlab"
  | "bitbucket"
  | "azure-devops"
  | "codeberg"
  | "gitea"
  | "sourcehut"
  | "aws-codecommit"
  | "googlesource"
  | "generic";

export type RemoteProtocol = "https" | "http" | "ssh" | "git" | "file" | "unknown";

export type RemoteLinkCategory =
  | "repository"
  | "code"
  | "collaboration"
  | "ci"
  | "history";

export interface RemoteLink {
  id: string;
  label: string;
  description: string;
  url: string;
  category: RemoteLinkCategory;
  contextBadge?: string;
}

export interface RemoteProviderRule {
  id: string;
  name: string;
  provider: Exclude<RemoteProviderId, "generic">;
  /**
   * Hostname pattern:
   * - Exact host: "github.com"
   * - Glob wildcard: "*.github.com", "gitlab.*"
   * - Regex (wrapped in slashes): "/^git\\.corp\\..+$/"
   */
  hostPattern: string;
  /** Optional web base URL override (e.g. "https://git.corp.internal"). */
  webBaseUrl?: string;
  /** Optional description shown in the Rules inspector. */
  description?: string;
  builtIn?: boolean;
}

export interface ParsedGitUrl {
  raw: string;
  protocol: RemoteProtocol;
  host: string;
  port?: string;
  user?: string;
  /** Path without leading slash or trailing `.git`. */
  repoPath: string;
  segments: string[];
  isLocal: boolean;
}

export interface RemoteMatchContext {
  branch?: string;
  headOid?: string;
  defaultBranch?: string;
}

export interface ParsedRemoteMatch {
  rawUrl: string;
  parsed: ParsedGitUrl;
  provider: RemoteProviderId;
  providerLabel: string;
  matchedRule?: RemoteProviderRule;
  /** Host used to construct web links. */
  webHost: string;
  /** Full web URL to the repository home page, if available. */
  webUrl?: string;
  /** Owner, org, or group namespace (may contain slashes for nested GitLab groups). */
  owner?: string;
  /** Project name (used by Azure DevOps). */
  project?: string;
  /** Repository name without `.git`. */
  repo?: string;
  /** Display slug like `owner/repo` or `org/project/repo`. */
  displayPath?: string;
  /** Generated useful web links for this remote. */
  links: RemoteLink[];
}

export const PROVIDER_LABELS: Record<RemoteProviderId, string> = {
  github: "GitHub",
  gitlab: "GitLab",
  bitbucket: "Bitbucket",
  "azure-devops": "Azure DevOps",
  codeberg: "Codeberg",
  gitea: "Gitea / Forgejo",
  sourcehut: "SourceHut",
  "aws-codecommit": "AWS CodeCommit",
  googlesource: "Gitiles / Google Source",
  generic: "Generic Git",
};

export const BUILTIN_PROVIDER_RULES: RemoteProviderRule[] = [
  {
    id: "builtin-github",
    name: "GitHub",
    provider: "github",
    hostPattern: "github.com, *.github.com, github.*",
    description: "GitHub.com and GitHub Enterprise hosts (HTTPS, SSH, git://).",
    builtIn: true,
  },
  {
    id: "builtin-gitlab",
    name: "GitLab",
    provider: "gitlab",
    hostPattern: "gitlab.com, *.gitlab.com, gitlab.*",
    description: "GitLab.com and self-hosted GitLab (supports nested groups).",
    builtIn: true,
  },
  {
    id: "builtin-bitbucket",
    name: "Bitbucket",
    provider: "bitbucket",
    hostPattern: "bitbucket.org, *.bitbucket.org",
    description: "Bitbucket Cloud repositories (HTTPS and SSH).",
    builtIn: true,
  },
  {
    id: "builtin-azure-devops",
    name: "Azure DevOps",
    provider: "azure-devops",
    hostPattern: "dev.azure.com, ssh.dev.azure.com, *.visualstudio.com",
    description: "Azure Repos HTTPS, SSH v3, and legacy Visual Studio URLs.",
    builtIn: true,
  },
  {
    id: "builtin-codeberg",
    name: "Codeberg",
    provider: "codeberg",
    hostPattern: "codeberg.org",
    description: "Codeberg Forgejo-hosted repositories.",
    builtIn: true,
  },
  {
    id: "builtin-gitea",
    name: "Gitea / Forgejo",
    provider: "gitea",
    hostPattern: "gitea.*, forgejo.*",
    description: "Self-hosted Gitea and Forgejo instances.",
    builtIn: true,
  },
  {
    id: "builtin-sourcehut",
    name: "SourceHut",
    provider: "sourcehut",
    hostPattern: "git.sr.ht",
    description: "SourceHut git repositories (~user/repo).",
    builtIn: true,
  },
  {
    id: "builtin-aws-codecommit",
    name: "AWS CodeCommit",
    provider: "aws-codecommit",
    hostPattern: "git-codecommit.*.amazonaws.com",
    description: "AWS CodeCommit repositories mapped to the AWS Console.",
    builtIn: true,
  },
  {
    id: "builtin-googlesource",
    name: "Gitiles / Google Source",
    provider: "googlesource",
    hostPattern: "*.googlesource.com",
    description: "Gitiles repositories hosted on googlesource.com.",
    builtIn: true,
  },
];

const CUSTOM_RULES_STORAGE_KEY = "gitscope.remoteProviderRules.v1";

export function loadCustomProviderRules(): RemoteProviderRule[] {
  if (typeof window === "undefined" || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_RULES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (r): r is RemoteProviderRule =>
          Boolean(
            r &&
              typeof r === "object" &&
              typeof r.id === "string" &&
              typeof r.name === "string" &&
              typeof r.hostPattern === "string" &&
              typeof r.provider === "string" &&
              r.provider in PROVIDER_LABELS &&
              r.provider !== "generic",
          ),
      )
      .map((r) => ({
        id: r.id,
        name: r.name.trim(),
        provider: r.provider,
        hostPattern: r.hostPattern.trim(),
        webBaseUrl: r.webBaseUrl?.trim() || undefined,
        description: r.description?.trim() || undefined,
        builtIn: false,
      }));
  } catch {
    return [];
  }
}

export function saveCustomProviderRules(rules: RemoteProviderRule[]): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    const cleaned = rules
      .filter((r) => !r.builtIn)
      .map(({ builtIn: _builtIn, ...rest }) => rest);
    window.localStorage.setItem(CUSTOM_RULES_STORAGE_KEY, JSON.stringify(cleaned));
  } catch {
    // Ignore quota or storage errors
  }
}

function stripGitSuffix(path: string): string {
  return path
    .replace(/^\/+/, "")
    .replace(/\/+$/, "")
    .replace(/\.git$/i, "")
    .replace(/\/+$/, "");
}

function encodePathSegments(path: string): string {
  return path
    .split("/")
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join("/");
}

function encodeRef(ref: string): string {
  return ref
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
}

/**
 * Parse a Git remote URL (HTTPS, HTTP, SSH URL, SCP-like SSH, git://, or local path).
 */
export function parseGitRemoteUrl(rawInput: string): ParsedGitUrl {
  const raw = (rawInput || "").trim();
  if (!raw) {
    return {
      raw,
      protocol: "unknown",
      host: "",
      repoPath: "",
      segments: [],
      isLocal: false,
    };
  }

  // Local filesystem paths (file://, /abs/path, ./rel/path, ../rel/path, C:\path)
  if (
    raw.startsWith("file://") ||
    raw.startsWith("/") ||
    raw.startsWith("./") ||
    raw.startsWith("../") ||
    /^[A-Za-z]:[\\/]/.test(raw)
  ) {
    const cleaned = raw.replace(/^file:\/\//i, "");
    const repoPath = stripGitSuffix(cleaned.replace(/\\/g, "/"));
    return {
      raw,
      protocol: "file",
      host: "",
      repoPath,
      segments: repoPath ? repoPath.split("/").filter(Boolean) : [],
      isLocal: true,
    };
  }

  // Standard URL with scheme (https://, http://, ssh://, git://, ssh+git://, git+ssh://)
  const schemeMatch = raw.match(/^([a-z][a-z0-9+.-]*):\/\//i);
  if (schemeMatch) {
    const rawScheme = schemeMatch[1].toLowerCase();
    const protocol: RemoteProtocol =
      rawScheme === "https"
        ? "https"
        : rawScheme === "http"
          ? "http"
          : rawScheme === "git"
            ? "git"
            : rawScheme.includes("ssh")
              ? "ssh"
              : "unknown";

    // Normalize non-standard schemes for URL parsing
    const parseable = raw.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "https://");
    try {
      const u = new URL(parseable);
      const host = u.hostname.toLowerCase();
      const port = u.port || undefined;
      const user = u.username ? decodeURIComponent(u.username) : undefined;
      const repoPath = stripGitSuffix(decodeURIComponent(u.pathname));
      return {
        raw,
        protocol,
        host,
        port,
        user,
        repoPath,
        segments: repoPath ? repoPath.split("/").filter(Boolean) : [],
        isLocal: false,
      };
    } catch {
      return {
        raw,
        protocol,
        host: "",
        repoPath: "",
        segments: [],
        isLocal: false,
      };
    }
  }

  // SCP-like SSH syntax: [user@]host:path/to/repo.git
  const scpMatch = raw.match(/^(?:([^@/\s]+)@)?([A-Za-z0-9._-]+):(.+)$/);
  if (scpMatch) {
    const user = scpMatch[1] || undefined;
    const host = scpMatch[2].toLowerCase();
    const repoPath = stripGitSuffix(scpMatch[3]);
    return {
      raw,
      protocol: "ssh",
      host,
      user,
      repoPath,
      segments: repoPath ? repoPath.split("/").filter(Boolean) : [],
      isLocal: false,
    };
  }

  return {
    raw,
    protocol: "unknown",
    host: "",
    repoPath: stripGitSuffix(raw),
    segments: stripGitSuffix(raw).split("/").filter(Boolean),
    isLocal: false,
  };
}

function matchSinglePattern(host: string, pattern: string): boolean {
  const trimmed = pattern.trim();
  if (!trimmed || !host) return false;
  const lowerHost = host.toLowerCase();

  // Regex pattern: /.../
  if (trimmed.startsWith("/") && trimmed.endsWith("/") && trimmed.length > 2) {
    try {
      const re = new RegExp(trimmed.slice(1, -1), "i");
      return re.test(lowerHost);
    } catch {
      return false;
    }
  }

  const lowerPattern = trimmed.toLowerCase();
  if (!lowerPattern.includes("*")) {
    return lowerHost === lowerPattern;
  }

  // Glob wildcard pattern: convert `*` into `[^/]*` (or `.+` for host segments)
  const escaped = lowerPattern
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, "[^/]+");
  return new RegExp(`^${escaped}$`, "i").test(lowerHost);
}

/**
 * Check if a hostname matches a comma-separated list of exact, glob, or /regex/ patterns.
 */
export function matchHostPattern(host: string, hostPattern: string): boolean {
  if (!host || !hostPattern) return false;
  return hostPattern
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean)
    .some((p) => matchSinglePattern(host, p));
}

function resolveWebBase(parsed: ParsedGitUrl, rule?: RemoteProviderRule): string {
  if (rule?.webBaseUrl) {
    return rule.webBaseUrl.replace(/\/+$/, "");
  }
  const scheme = parsed.protocol === "http" ? "http" : "https";
  const hostPort =
    parsed.port &&
    (parsed.protocol === "http" || parsed.protocol === "https") &&
    parsed.port !== "80" &&
    parsed.port !== "443"
      ? `${parsed.host}:${parsed.port}`
      : parsed.host;
  return `${scheme}://${hostPort}`;
}

function extractOwnerRepo(segments: string[]): {
  owner?: string;
  repo?: string;
} {
  if (segments.length < 2) {
    return { repo: segments[0] };
  }
  const repo = segments[segments.length - 1];
  const owner = segments.slice(0, -1).join("/");
  return { owner, repo };
}

function buildGithubLinks(
  baseUrl: string,
  owner: string,
  repo: string,
  ctx: RemoteMatchContext,
): RemoteLink[] {
  const repoUrl = `${baseUrl}/${encodePathSegments(owner)}/${encodeURIComponent(repo)}`;
  const branch = ctx.branch?.trim();
  const defaultBranch = ctx.defaultBranch?.trim();
  const headOid = ctx.headOid?.trim();

  const links: RemoteLink[] = [
    {
      id: "home",
      label: "Repository",
      description: "Open repository overview on GitHub",
      url: repoUrl,
      category: "repository",
    },
    {
      id: "pulls",
      label: "Pull Requests",
      description: "View open and closed pull requests",
      url: `${repoUrl}/pulls`,
      category: "collaboration",
    },
    {
      id: "compare",
      label: branch ? `Compare ${branch}` : "Compare & New PR",
      description: branch
        ? `Compare "${branch}" and open a pull request`
        : "Compare branches or tags",
      url: branch
        ? defaultBranch && defaultBranch !== branch
          ? `${repoUrl}/compare/${encodeRef(defaultBranch)}...${encodeRef(branch)}?expand=1`
          : `${repoUrl}/compare/${encodeRef(branch)}?expand=1`
        : `${repoUrl}/compare`,
      category: "collaboration",
      contextBadge: branch || undefined,
    },
    {
      id: "issues",
      label: "Issues",
      description: "Browse repository issues",
      url: `${repoUrl}/issues`,
      category: "collaboration",
    },
    {
      id: "actions",
      label: "Actions",
      description: "Inspect CI/CD workflow runs",
      url: `${repoUrl}/actions`,
      category: "ci",
    },
    {
      id: "code",
      label: branch ? `Browse ${branch}` : "Code",
      description: branch
        ? `Browse repository tree at "${branch}"`
        : "Browse default branch files",
      url: branch ? `${repoUrl}/tree/${encodeRef(branch)}` : repoUrl,
      category: "code",
      contextBadge: branch || undefined,
    },
    {
      id: "commits",
      label: branch ? `Commits (${branch})` : "Commits",
      description: branch
        ? `View commit history for "${branch}"`
        : "View commit history",
      url: branch ? `${repoUrl}/commits/${encodeRef(branch)}` : `${repoUrl}/commits`,
      category: "history",
      contextBadge: branch || undefined,
    },
    {
      id: "branches",
      label: "Branches",
      description: "View all remote branches",
      url: `${repoUrl}/branches`,
      category: "history",
    },
    {
      id: "releases",
      label: "Releases",
      description: "View tags and published releases",
      url: `${repoUrl}/releases`,
      category: "repository",
    },
  ];

  if (headOid) {
    links.push({
      id: "head-commit",
      label: `Commit ${headOid.slice(0, 7)}`,
      description: "Open current HEAD commit on GitHub",
      url: `${repoUrl}/commit/${encodeURIComponent(headOid)}`,
      category: "history",
      contextBadge: headOid.slice(0, 7),
    });
  }

  return links;
}

function buildGitlabLinks(
  baseUrl: string,
  owner: string,
  repo: string,
  ctx: RemoteMatchContext,
): RemoteLink[] {
  const repoUrl = `${baseUrl}/${encodePathSegments(owner)}/${encodeURIComponent(repo)}`;
  const branch = ctx.branch?.trim();
  const headOid = ctx.headOid?.trim();

  const links: RemoteLink[] = [
    {
      id: "home",
      label: "Project",
      description: "Open project overview on GitLab",
      url: repoUrl,
      category: "repository",
    },
    {
      id: "mrs",
      label: "Merge Requests",
      description: "View open and merged merge requests",
      url: `${repoUrl}/-/merge_requests`,
      category: "collaboration",
    },
    {
      id: "new-mr",
      label: branch ? `New MR (${branch})` : "New Merge Request",
      description: branch
        ? `Create a merge request from "${branch}"`
        : "Create a new merge request",
      url: branch
        ? `${repoUrl}/-/merge_requests/new?merge_request[source_branch]=${encodeURIComponent(branch)}`
        : `${repoUrl}/-/merge_requests/new`,
      category: "collaboration",
      contextBadge: branch || undefined,
    },
    {
      id: "issues",
      label: "Issues",
      description: "Browse project issues",
      url: `${repoUrl}/-/issues`,
      category: "collaboration",
    },
    {
      id: "pipelines",
      label: "Pipelines",
      description: "Inspect GitLab CI/CD pipelines",
      url: `${repoUrl}/-/pipelines`,
      category: "ci",
    },
    {
      id: "code",
      label: branch ? `Files (${branch})` : "Repository Files",
      description: branch
        ? `Browse repository tree at "${branch}"`
        : "Browse repository files",
      url: branch ? `${repoUrl}/-/tree/${encodeRef(branch)}` : `${repoUrl}/-/tree`,
      category: "code",
      contextBadge: branch || undefined,
    },
    {
      id: "commits",
      label: branch ? `Commits (${branch})` : "Commits",
      description: branch
        ? `View commit log for "${branch}"`
        : "View commit log",
      url: branch
        ? `${repoUrl}/-/commits/${encodeRef(branch)}`
        : `${repoUrl}/-/commits`,
      category: "history",
      contextBadge: branch || undefined,
    },
    {
      id: "branches",
      label: "Branches",
      description: "View all remote branches",
      url: `${repoUrl}/-/branches`,
      category: "history",
    },
    {
      id: "releases",
      label: "Releases",
      description: "View releases and tags",
      url: `${repoUrl}/-/releases`,
      category: "repository",
    },
  ];

  if (headOid) {
    links.push({
      id: "head-commit",
      label: `Commit ${headOid.slice(0, 7)}`,
      description: "Open current HEAD commit on GitLab",
      url: `${repoUrl}/-/commit/${encodeURIComponent(headOid)}`,
      category: "history",
      contextBadge: headOid.slice(0, 7),
    });
  }

  return links;
}

function buildBitbucketLinks(
  baseUrl: string,
  owner: string,
  repo: string,
  ctx: RemoteMatchContext,
): RemoteLink[] {
  const repoUrl = `${baseUrl}/${encodePathSegments(owner)}/${encodeURIComponent(repo)}`;
  const branch = ctx.branch?.trim();
  const headOid = ctx.headOid?.trim();

  const links: RemoteLink[] = [
    {
      id: "home",
      label: "Repository",
      description: "Open repository overview on Bitbucket",
      url: repoUrl,
      category: "repository",
    },
    {
      id: "pulls",
      label: "Pull Requests",
      description: "View pull requests",
      url: `${repoUrl}/pull-requests`,
      category: "collaboration",
    },
    {
      id: "new-pr",
      label: branch ? `New PR (${branch})` : "Create Pull Request",
      description: branch
        ? `Open a pull request from "${branch}"`
        : "Create a new pull request",
      url: branch
        ? `${repoUrl}/pull-requests/new?source=${encodeURIComponent(branch)}`
        : `${repoUrl}/pull-requests/new`,
      category: "collaboration",
      contextBadge: branch || undefined,
    },
    {
      id: "pipelines",
      label: "Pipelines",
      description: "Inspect Bitbucket Pipelines",
      url: `${repoUrl}/pipelines`,
      category: "ci",
    },
    {
      id: "code",
      label: branch ? `Source (${branch})` : "Source",
      description: "Browse repository source files",
      url: branch ? `${repoUrl}/src/${encodeRef(branch)}/` : `${repoUrl}/src`,
      category: "code",
      contextBadge: branch || undefined,
    },
    {
      id: "commits",
      label: branch ? `Commits (${branch})` : "Commits",
      description: "View commit history",
      url: branch
        ? `${repoUrl}/commits/branch/${encodeRef(branch)}`
        : `${repoUrl}/commits`,
      category: "history",
      contextBadge: branch || undefined,
    },
    {
      id: "branches",
      label: "Branches",
      description: "View remote branches",
      url: `${repoUrl}/branches`,
      category: "history",
    },
  ];

  if (headOid) {
    links.push({
      id: "head-commit",
      label: `Commit ${headOid.slice(0, 7)}`,
      description: "Open current HEAD commit on Bitbucket",
      url: `${repoUrl}/commits/${encodeURIComponent(headOid)}`,
      category: "history",
      contextBadge: headOid.slice(0, 7),
    });
  }

  return links;
}

function buildGiteaOrCodebergLinks(
  providerLabel: string,
  baseUrl: string,
  owner: string,
  repo: string,
  ctx: RemoteMatchContext,
): RemoteLink[] {
  const repoUrl = `${baseUrl}/${encodePathSegments(owner)}/${encodeURIComponent(repo)}`;
  const branch = ctx.branch?.trim();
  const headOid = ctx.headOid?.trim();

  const links: RemoteLink[] = [
    {
      id: "home",
      label: "Repository",
      description: `Open repository overview on ${providerLabel}`,
      url: repoUrl,
      category: "repository",
    },
    {
      id: "pulls",
      label: "Pull Requests",
      description: "View pull requests",
      url: `${repoUrl}/pulls`,
      category: "collaboration",
    },
    {
      id: "issues",
      label: "Issues",
      description: "Browse repository issues",
      url: `${repoUrl}/issues`,
      category: "collaboration",
    },
    {
      id: "actions",
      label: "Actions",
      description: "Inspect CI/CD workflow runs",
      url: `${repoUrl}/actions`,
      category: "ci",
    },
    {
      id: "code",
      label: branch ? `Files (${branch})` : "Code",
      description: "Browse repository files",
      url: branch ? `${repoUrl}/src/branch/${encodeRef(branch)}` : repoUrl,
      category: "code",
      contextBadge: branch || undefined,
    },
    {
      id: "commits",
      label: branch ? `Commits (${branch})` : "Commits",
      description: "View commit history",
      url: branch
        ? `${repoUrl}/commits/branch/${encodeRef(branch)}`
        : `${repoUrl}/commits`,
      category: "history",
      contextBadge: branch || undefined,
    },
    {
      id: "branches",
      label: "Branches",
      description: "View remote branches",
      url: `${repoUrl}/branches`,
      category: "history",
    },
    {
      id: "releases",
      label: "Releases",
      description: "View releases and tags",
      url: `${repoUrl}/releases`,
      category: "repository",
    },
  ];

  if (headOid) {
    links.push({
      id: "head-commit",
      label: `Commit ${headOid.slice(0, 7)}`,
      description: `Open current HEAD commit on ${providerLabel}`,
      url: `${repoUrl}/commit/${encodeURIComponent(headOid)}`,
      category: "history",
      contextBadge: headOid.slice(0, 7),
    });
  }

  return links;
}

function parseAzureDevOps(
  parsed: ParsedGitUrl,
  rule?: RemoteProviderRule,
): { org: string; project: string; repo: string; baseUrl: string } | null {
  const segs = parsed.segments;
  // ssh.dev.azure.com:v3/org/project/repo
  if (parsed.host === "ssh.dev.azure.com" && segs.length >= 4 && segs[0] === "v3") {
    return {
      org: segs[1],
      project: segs[2],
      repo: segs[3],
      baseUrl: rule?.webBaseUrl?.replace(/\/+$/, "") || "https://dev.azure.com",
    };
  }
  // dev.azure.com/org/project/_git/repo
  if (segs.length >= 4 && segs[2] === "_git") {
    return {
      org: segs[0],
      project: segs[1],
      repo: segs[3],
      baseUrl: rule?.webBaseUrl?.replace(/\/+$/, "") || `https://${parsed.host}`,
    };
  }
  // {org}.visualstudio.com/{project}/_git/{repo} or DefaultCollection/{project}/_git/{repo}
  const vsMatch = parsed.host.match(/^([^.]+)\.visualstudio\.com$/i);
  if (vsMatch) {
    const org = vsMatch[1];
    const gitIdx = segs.indexOf("_git");
    if (gitIdx >= 1 && segs[gitIdx + 1]) {
      const project = segs[gitIdx - 1];
      const repo = segs[gitIdx + 1];
      return {
        org,
        project,
        repo,
        baseUrl: rule?.webBaseUrl?.replace(/\/+$/, "") || "https://dev.azure.com",
      };
    }
  }
  return null;
}

function buildAzureDevOpsLinks(
  baseUrl: string,
  org: string,
  project: string,
  repo: string,
  ctx: RemoteMatchContext,
): RemoteLink[] {
  const projectUrl = `${baseUrl}/${encodeURIComponent(org)}/${encodeURIComponent(project)}`;
  const repoUrl = `${projectUrl}/_git/${encodeURIComponent(repo)}`;
  const branch = ctx.branch?.trim();
  const headOid = ctx.headOid?.trim();

  const links: RemoteLink[] = [
    {
      id: "home",
      label: "Repository",
      description: "Open repository in Azure Repos",
      url: repoUrl,
      category: "repository",
    },
    {
      id: "pulls",
      label: "Pull Requests",
      description: "View Azure Repos pull requests",
      url: `${repoUrl}/pullrequests`,
      category: "collaboration",
    },
    {
      id: "pipelines",
      label: "Pipelines",
      description: "Open Azure Pipelines for this project",
      url: `${projectUrl}/_build`,
      category: "ci",
    },
    {
      id: "code",
      label: branch ? `Files (${branch})` : "Files",
      description: "Browse repository files",
      url: branch
        ? `${repoUrl}?version=GB${encodeURIComponent(branch)}`
        : repoUrl,
      category: "code",
      contextBadge: branch || undefined,
    },
    {
      id: "commits",
      label: "Commits",
      description: "View commit history",
      url: branch
        ? `${repoUrl}/commits?itemVersion=GB${encodeURIComponent(branch)}`
        : `${repoUrl}/commits`,
      category: "history",
      contextBadge: branch || undefined,
    },
    {
      id: "branches",
      label: "Branches",
      description: "View remote branches",
      url: `${repoUrl}/branches`,
      category: "history",
    },
    {
      id: "tags",
      label: "Tags",
      description: "View repository tags",
      url: `${repoUrl}/tags`,
      category: "repository",
    },
  ];

  if (headOid) {
    links.push({
      id: "head-commit",
      label: `Commit ${headOid.slice(0, 7)}`,
      description: "Open current HEAD commit in Azure Repos",
      url: `${repoUrl}/commit/${encodeURIComponent(headOid)}`,
      category: "history",
      contextBadge: headOid.slice(0, 7),
    });
  }

  return links;
}

function buildSourceHutLinks(
  baseUrl: string,
  owner: string,
  repo: string,
  ctx: RemoteMatchContext,
): RemoteLink[] {
  const normalizedOwner = owner.startsWith("~") ? owner : `~${owner}`;
  const repoUrl = `${baseUrl}/${normalizedOwner}/${encodeURIComponent(repo)}`;
  const branch = ctx.branch?.trim();
  const headOid = ctx.headOid?.trim();

  const links: RemoteLink[] = [
    {
      id: "home",
      label: "Repository",
      description: "Open repository overview on SourceHut",
      url: repoUrl,
      category: "repository",
    },
    {
      id: "code",
      label: branch ? `Tree (${branch})` : "Tree",
      description: "Browse repository source tree",
      url: branch ? `${repoUrl}/tree/${encodeRef(branch)}` : `${repoUrl}/tree`,
      category: "code",
      contextBadge: branch || undefined,
    },
    {
      id: "commits",
      label: branch ? `Log (${branch})` : "Commit Log",
      description: "View commit log",
      url: branch ? `${repoUrl}/log/${encodeRef(branch)}` : `${repoUrl}/log`,
      category: "history",
      contextBadge: branch || undefined,
    },
    {
      id: "refs",
      label: "Refs",
      description: "View branches and tags",
      url: `${repoUrl}/refs`,
      category: "history",
    },
  ];

  if (headOid) {
    links.push({
      id: "head-commit",
      label: `Commit ${headOid.slice(0, 7)}`,
      description: "Open current HEAD commit on SourceHut",
      url: `${repoUrl}/commit/${encodeURIComponent(headOid)}`,
      category: "history",
      contextBadge: headOid.slice(0, 7),
    });
  }

  return links;
}

function buildAwsCodeCommitLinks(
  parsed: ParsedGitUrl,
  ctx: RemoteMatchContext,
): { webUrl: string; repo: string; region: string; links: RemoteLink[] } | null {
  const hostMatch = parsed.host.match(/^git-codecommit\.([^.]+)\.amazonaws\.com$/i);
  if (!hostMatch) return null;
  const region = hostMatch[1];
  const segs = parsed.segments;
  const reposIdx = segs.indexOf("repos");
  const repo = reposIdx >= 0 ? segs[reposIdx + 1] : segs[segs.length - 1];
  if (!repo) return null;

  const base = `https://${region}.console.aws.amazon.com/codesuite/codecommit/repositories/${encodeURIComponent(repo)}`;
  const branch = ctx.branch?.trim();
  const links: RemoteLink[] = [
    {
      id: "home",
      label: "AWS Console",
      description: `Open repository in AWS CodeCommit (${region})`,
      url: `${base}/browse`,
      category: "repository",
    },
    {
      id: "pulls",
      label: "Pull Requests",
      description: "View CodeCommit pull requests",
      url: `${base}/pull-requests`,
      category: "collaboration",
    },
    {
      id: "commits",
      label: "Commits",
      description: "View commit history",
      url: `${base}/commits`,
      category: "history",
    },
    {
      id: "branches",
      label: "Branches",
      description: "View repository branches",
      url: `${base}/branches`,
      category: "history",
      contextBadge: branch || undefined,
    },
  ];
  return { webUrl: `${base}/browse`, repo, region, links };
}

function buildGoogleSourceLinks(
  baseUrl: string,
  repoPath: string,
  ctx: RemoteMatchContext,
): RemoteLink[] {
  const repoUrl = `${baseUrl}/${encodePathSegments(repoPath)}`;
  const branch = ctx.branch?.trim();
  const headOid = ctx.headOid?.trim();

  const links: RemoteLink[] = [
    {
      id: "home",
      label: "Repository",
      description: "Open repository on Gitiles",
      url: repoUrl,
      category: "repository",
    },
    {
      id: "code",
      label: branch ? `Tree (${branch})` : "Tree",
      description: "Browse files on Gitiles",
      url: branch
        ? `${repoUrl}/+/refs/heads/${encodeRef(branch)}`
        : `${repoUrl}/+/HEAD`,
      category: "code",
      contextBadge: branch || undefined,
    },
    {
      id: "commits",
      label: branch ? `Log (${branch})` : "Commit Log",
      description: "View commit history",
      url: branch
        ? `${repoUrl}/+log/refs/heads/${encodeRef(branch)}`
        : `${repoUrl}/+log`,
      category: "history",
      contextBadge: branch || undefined,
    },
  ];

  if (headOid) {
    links.push({
      id: "head-commit",
      label: `Commit ${headOid.slice(0, 7)}`,
      description: "Open current HEAD commit on Gitiles",
      url: `${repoUrl}/+/${encodeURIComponent(headOid)}`,
      category: "history",
      contextBadge: headOid.slice(0, 7),
    });
  }

  return links;
}

/**
 * Match a remote URL against custom + built-in provider rules and generate useful web links.
 */
export function matchRemoteUrl(
  rawUrl: string,
  ctx: RemoteMatchContext = {},
  customRules: RemoteProviderRule[] = [],
): ParsedRemoteMatch {
  const parsed = parseGitRemoteUrl(rawUrl);

  if (parsed.isLocal || !parsed.host) {
    return {
      rawUrl,
      parsed,
      provider: "generic",
      providerLabel: parsed.isLocal ? "Local Path" : PROVIDER_LABELS.generic,
      webHost: parsed.host,
      displayPath: parsed.repoPath || rawUrl,
      links: [],
    };
  }

  const orderedRules = [...customRules, ...BUILTIN_PROVIDER_RULES];
  const matchedRule = orderedRules.find((rule) =>
    matchHostPattern(parsed.host, rule.hostPattern),
  );

  const provider: RemoteProviderId = matchedRule?.provider || "generic";
  const providerLabel = matchedRule
    ? matchedRule.builtIn
      ? PROVIDER_LABELS[matchedRule.provider]
      : `${matchedRule.name} (${PROVIDER_LABELS[matchedRule.provider]})`
    : PROVIDER_LABELS.generic;

  const baseUrl = resolveWebBase(parsed, matchedRule);
  const webHost = (() => {
    try {
      return new URL(baseUrl).host;
    } catch {
      return parsed.host;
    }
  })();

  if (provider === "azure-devops") {
    const ado = parseAzureDevOps(parsed, matchedRule);
    if (ado) {
      const links = buildAzureDevOpsLinks(
        ado.baseUrl,
        ado.org,
        ado.project,
        ado.repo,
        ctx,
      );
      return {
        rawUrl,
        parsed,
        provider,
        providerLabel,
        matchedRule,
        webHost: new URL(ado.baseUrl).host,
        webUrl: links[0]?.url,
        owner: ado.org,
        project: ado.project,
        repo: ado.repo,
        displayPath: `${ado.org}/${ado.project}/${ado.repo}`,
        links,
      };
    }
  }

  if (provider === "aws-codecommit") {
    const aws = buildAwsCodeCommitLinks(parsed, ctx);
    if (aws) {
      return {
        rawUrl,
        parsed,
        provider,
        providerLabel,
        matchedRule,
        webHost: `${aws.region}.console.aws.amazon.com`,
        webUrl: aws.webUrl,
        owner: aws.region,
        repo: aws.repo,
        displayPath: `${aws.region}/${aws.repo}`,
        links: aws.links,
      };
    }
  }

  if (provider === "googlesource" && parsed.repoPath) {
    const links = buildGoogleSourceLinks(baseUrl, parsed.repoPath, ctx);
    const { owner, repo } = extractOwnerRepo(parsed.segments);
    return {
      rawUrl,
      parsed,
      provider,
      providerLabel,
      matchedRule,
      webHost,
      webUrl: links[0]?.url,
      owner,
      repo: repo || parsed.repoPath,
      displayPath: parsed.repoPath,
      links,
    };
  }

  const { owner, repo } = extractOwnerRepo(parsed.segments);
  const displayPath =
    owner && repo ? `${owner}/${repo}` : parsed.repoPath || parsed.host;

  if (owner && repo) {
    let links: RemoteLink[] = [];
    if (provider === "github") {
      links = buildGithubLinks(baseUrl, owner, repo, ctx);
    } else if (provider === "gitlab") {
      links = buildGitlabLinks(baseUrl, owner, repo, ctx);
    } else if (provider === "bitbucket") {
      links = buildBitbucketLinks(baseUrl, owner, repo, ctx);
    } else if (provider === "codeberg" || provider === "gitea") {
      links = buildGiteaOrCodebergLinks(
        PROVIDER_LABELS[provider],
        baseUrl,
        owner,
        repo,
        ctx,
      );
    } else if (provider === "sourcehut") {
      links = buildSourceHutLinks(baseUrl, owner, repo, ctx);
    } else {
      // Generic fallback with best-effort web link
      const webUrl = `${baseUrl}/${encodePathSegments(parsed.repoPath)}`;
      links = [
        {
          id: "home",
          label: "Open Web URL",
          description: "Best-effort HTTPS link derived from remote host and path",
          url: webUrl,
          category: "repository",
        },
      ];
    }

    return {
      rawUrl,
      parsed,
      provider,
      providerLabel,
      matchedRule,
      webHost,
      webUrl: links[0]?.url,
      owner,
      repo,
      displayPath,
      links,
    };
  }

  const fallbackUrl = parsed.repoPath
    ? `${baseUrl}/${encodePathSegments(parsed.repoPath)}`
    : baseUrl;

  return {
    rawUrl,
    parsed,
    provider,
    providerLabel,
    matchedRule,
    webHost,
    webUrl: fallbackUrl,
    owner,
    repo,
    displayPath,
    links: fallbackUrl
      ? [
          {
            id: "home",
            label: "Open Host",
            description: "Open derived web URL in browser",
            url: fallbackUrl,
            category: "repository",
          },
        ]
      : [],
  };
}

/**
 * Build a direct web URL for a specific branch on a matched remote.
 */
export function buildRemoteBranchUrl(
  match: ParsedRemoteMatch,
  branchName: string,
): string | null {
  if (!match.webUrl || !branchName) return null;
  const ref = encodeRef(branchName);
  switch (match.provider) {
    case "github":
      return `${match.webUrl}/tree/${ref}`;
    case "gitlab":
      return `${match.webUrl}/-/tree/${ref}`;
    case "bitbucket":
      return `${match.webUrl}/src/${ref}/`;
    case "codeberg":
    case "gitea":
      return `${match.webUrl}/src/branch/${ref}`;
    case "azure-devops":
      return `${match.webUrl}?version=GB${encodeURIComponent(branchName)}`;
    case "sourcehut":
      return `${match.webUrl}/tree/${ref}`;
    case "googlesource":
      return `${match.webUrl}/+/refs/heads/${ref}`;
    default:
      return null;
  }
}

/**
 * Build a direct web URL for a specific commit OID on a matched remote.
 */
export function buildRemoteCommitUrl(
  match: ParsedRemoteMatch,
  oid: string,
): string | null {
  if (!match.webUrl || !oid) return null;
  const encoded = encodeURIComponent(oid);
  switch (match.provider) {
    case "github":
    case "codeberg":
    case "gitea":
    case "azure-devops":
    case "sourcehut":
      return `${match.webUrl}/commit/${encoded}`;
    case "gitlab":
      return `${match.webUrl}/-/commit/${encoded}`;
    case "bitbucket":
      return `${match.webUrl}/commits/${encoded}`;
    case "googlesource":
      return `${match.webUrl}/+/${encoded}`;
    default:
      return null;
  }
}
