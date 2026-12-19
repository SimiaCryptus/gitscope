import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleDot,
  Clock,
  Columns2,
  ExternalLink,
  Eye,
  Folder,
  FolderGit2,
  FolderOpen,
  GitBranch,
  GitCommitHorizontal,
  GitFork,
  GitPullRequest,
  Globe,
  LoaderCircle,
  Lock,
  PlayCircle,
  RefreshCw,
  Rows2,
  Scale,
  Search,
  Star,
  Tag,
  Terminal,
  XCircle,
} from "lucide-react";
import {
  DockWorkspace,
  type DockLayoutPreset,
  type DockPanelConfig,
  type LayoutNode,
} from "./DockWorkspace";
import {
  buildGitHubRepoTree,
  collectExpandableTreeKeys,
  fetchGitHubSnapshot,
  refreshGitHubRepo,
  summarizeGitHubTotals,
  type GitHubCiSummary,
  type GitHubRepoEntry,
  type GitHubSnapshot,
  type GitHubTreeNode,
  type GitHubWorkflowStatus,
} from "./githubApi";
import type { Snapshot } from "./types";

function createDefaultGitHubLayout(): LayoutNode {
  return {
    type: "split",
    id: "gh-root-row",
    direction: "row",
    ratio: 0.4,
    a: { type: "panel", id: "github-list" },
    b: { type: "panel", id: "github-detail" },
  };
}

function createStackedGitHubLayout(): LayoutNode {
  return {
    type: "split",
    id: "gh-stack-col",
    direction: "column",
    ratio: 0.42,
    a: { type: "panel", id: "github-list" },
    b: { type: "panel", id: "github-detail" },
  };
}

const githubPresets: DockLayoutPreset[] = [
  {
    label: "Default",
    title: "Side-by-side GitHub repositories and inspector",
    icon: <Columns2 size={13} />,
    layout: createDefaultGitHubLayout,
  },
  {
    label: "Stacked",
    title: "Stacked GitHub repositories and inspector",
    icon: <Rows2 size={13} />,
    layout: createStackedGitHubLayout,
  },
];

function formatRelativeIso(iso?: string): string {
  if (!iso) return "—";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return "just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  const days = Math.floor(diffSec / 86400);
  if (days < 30) return `${days}d ago`;
  return new Date(ms).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatRelativeUnix(epochSec?: number): string {
  if (!epochSec) return "—";
  const diffSec = Math.max(0, Math.floor(Date.now() / 1000) - epochSec);
  if (diffSec < 5) return "just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  return `${Math.floor(diffSec / 3600)}h ago`;
}

function ciSummaryLabel(summary: GitHubCiSummary): string {
  switch (summary) {
    case "passing":
      return "Passing";
    case "failing":
      return "Failing";
    case "running":
      return "Running";
    case "neutral":
      return "Neutral";
    case "none":
      return "No CI";
  }
}

function ciSummaryIcon(summary: GitHubCiSummary, size = 13) {
  switch (summary) {
    case "passing":
      return <CheckCircle2 size={size} className="gh-ci-icon passing" />;
    case "failing":
      return <XCircle size={size} className="gh-ci-icon failing" />;
    case "running":
      return <LoaderCircle size={size} className="gh-ci-icon running spin" />;
    case "neutral":
      return <AlertTriangle size={size} className="gh-ci-icon neutral" />;
    case "none":
      return <PlayCircle size={size} className="gh-ci-icon none" />;
  }
}

function workflowStatusKind(
  wf: GitHubWorkflowStatus,
): "passing" | "failing" | "running" | "neutral" | "none" {
  const conclusion = wf.conclusion || "";
  const status = wf.status || "";
  if (
    conclusion === "failure" ||
    conclusion === "timed_out" ||
    conclusion === "startup_failure" ||
    conclusion === "action_required"
  ) {
    return "failing";
  }
  if (
    status === "in_progress" ||
    status === "queued" ||
    status === "waiting" ||
    status === "pending" ||
    status === "requested"
  ) {
    return "running";
  }
  if (conclusion === "success") return "passing";
  if (status || conclusion) return "neutral";
  return "none";
}

function workflowStatusText(wf: GitHubWorkflowStatus): string {
  if (wf.conclusion) return wf.conclusion.replace(/_/g, " ");
  if (wf.status) return wf.status.replace(/_/g, " ");
  return "no runs";
}

function formatReviewDecision(decision?: string): string | null {
  switch (decision) {
    case "APPROVED":
      return "Approved";
    case "CHANGES_REQUESTED":
      return "Changes requested";
    case "REVIEW_REQUIRED":
      return "Review required";
    default:
      return null;
  }
}

interface GitHubProps {
  snapshot: Snapshot;
  isServerMode: boolean;
  onSwitchRepo?: (repoPath: string) => Promise<void> | void;
  onToast?: (msg: string) => void;
}

export function GitHub({
  snapshot,
  isServerMode,
  onSwitchRepo,
  onToast,
}: GitHubProps) {
  const [ghSnap, setGhSnap] = useState<GitHubSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshingTarget, setRefreshingTarget] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [onlyGitHub, setOnlyGitHub] = useState(true);
  const [selectedId, setSelectedId] = useState<string>(".");
  const [collapsedKeys, setCollapsedKeys] = useState<Set<string>>(
    () => new Set(),
  );

  const loadGitHub = useCallback(
    async (forceRefresh = false) => {
      if (forceRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError("");
      try {
        const data = await fetchGitHubSnapshot(forceRefresh);
        setGhSnap(data);
        setSelectedId((prev) => {
          if (prev && data.repos.some((r) => r.id === prev)) return prev;
          const firstGh = data.repos.find((r) => r.github);
          return firstGh?.id || data.repos[0]?.id || ".";
        });
        if (forceRefresh && onToast) {
          onToast(
            `Refreshed GitHub status for ${data.githubRepos} repositor${data.githubRepos === 1 ? "y" : "ies"}`,
          );
        }
      } catch (e: any) {
        setError(e?.message || String(e));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [onToast],
  );

  useEffect(() => {
    if (!isServerMode) return;
    void loadGitHub(false);
  }, [isServerMode, snapshot.id, snapshot.repoPath, loadGitHub]);

  const handleRefreshSingle = useCallback(
    async (entry: GitHubRepoEntry) => {
      setRefreshingTarget(entry.id);
      setError("");
      try {
        const data = await refreshGitHubRepo(entry.id);
        setGhSnap(data);
        onToast?.(`Refreshed ${entry.github?.slug || entry.name}`);
      } catch (e: any) {
        setError(e?.message || String(e));
      } finally {
        setRefreshingTarget(null);
      }
    },
    [onToast],
  );

  const repos = ghSnap?.repos || [];
  const totals = useMemo(() => summarizeGitHubTotals(repos), [repos]);

  const repoTree = useMemo(
    () => buildGitHubRepoTree(repos, { onlyGitHub, search }),
    [repos, onlyGitHub, search],
  );

  const expandableKeys = useMemo(
    () => collectExpandableTreeKeys(repoTree),
    [repoTree],
  );

  const toggleTreeKey = useCallback((key: string) => {
    setCollapsedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const expandAll = useCallback(() => {
    setCollapsedKeys(new Set());
  }, []);

  const collapseAll = useCallback(() => {
    // Collapse all non-root expandable nodes (keep root open if it's the only top node)
    const keysToCollapse = expandableKeys.filter((k) => k !== ".");
    if (keysToCollapse.length === 0) {
      setCollapsedKeys(new Set(expandableKeys));
    } else {
      setCollapsedKeys(new Set(keysToCollapse));
    }
  }, [expandableKeys]);

  const selected = useMemo(() => {
    if (!repos.length) return null;
    return repos.find((r) => r.id === selectedId) || repos[0];
  }, [repos, selectedId]);

  const searchActive = search.trim().length > 0;

  const renderTreeNodes = (nodes: GitHubTreeNode[], depth = 0) =>
    nodes.map((node) => {
      const hasChildren = node.children.length > 0;
      const isExpanded =
        hasChildren && (searchActive || !collapsedKeys.has(node.key));

      if (node.kind === "folder") {
        return (
          <div className="gh-tree-group" key={node.key}>
            <div
              role="button"
              tabIndex={0}
              className="gh-tree-folder-row"
              aria-expanded={isExpanded}
              title={node.fullPath}
              onClick={() => toggleTreeKey(node.key)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  toggleTreeKey(node.key);
                }
              }}
            >
              <span className="gh-tree-chevron">
                {isExpanded ? (
                  <ChevronDown size={13} />
                ) : (
                  <ChevronRight size={13} />
                )}
              </span>
              {isExpanded ? (
                <FolderOpen size={13} className="gh-folder-icon" />
              ) : (
                <Folder size={13} className="gh-folder-icon" />
              )}
              <span className="gh-folder-name">{node.label}</span>
              <span className="gh-folder-count" title="Repositories in this folder">
                {node.descendantRepoCount}
              </span>
              {!isExpanded && node.descendantFailingCount > 0 && (
                <span
                  className="gh-ci-badge failing"
                  title={`${node.descendantFailingCount} failing`}
                >
                  <XCircle size={10} />
                  <span>{node.descendantFailingCount}</span>
                </span>
              )}
            </div>
            {isExpanded && (
              <div className="gh-tree-children">
                {renderTreeNodes(node.children, depth + 1)}
              </div>
            )}
          </div>
        );
      }

      const entry = node.entry;
      const isSelected = selected?.id === entry.id;
      const d = entry.data;

      return (
        <div className="gh-tree-group" key={node.key}>
          <div
            role="button"
            tabIndex={0}
            className={`gh-repo-row ${isSelected ? "active" : ""} ${!entry.github ? "non-gh" : ""} ${!node.matchesFilter ? "ancestor-only" : ""}`}
            onClick={() => setSelectedId(entry.id)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setSelectedId(entry.id);
              }
            }}
          >
            <div className="gh-repo-row-top">
              <div className="gh-repo-row-title">
                {hasChildren ? (
                  <button
                    type="button"
                    className="gh-tree-chevron-btn"
                    aria-expanded={isExpanded}
                    aria-label={isExpanded ? "Collapse" : "Expand"}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleTreeKey(node.key);
                    }}
                  >
                    {isExpanded ? (
                      <ChevronDown size={13} />
                    ) : (
                      <ChevronRight size={13} />
                    )}
                  </button>
                ) : (
                  <span className="gh-tree-chevron-spacer" />
                )}
                <FolderGit2 size={13} className="gh-root-icon" />
                <span className="gh-repo-name" title={entry.path}>
                  {node.label}
                </span>
                {entry.isRoot && <span className="gh-badge root">root</span>}
                {!isExpanded && node.descendantRepoCount > 0 && (
                  <span
                    className="gh-badge muted"
                    title={`${node.descendantRepoCount} nested submodule${node.descendantRepoCount === 1 ? "" : "s"}`}
                  >
                    +{node.descendantRepoCount}
                  </span>
                )}
                {!entry.initialized && (
                  <span className="gh-badge muted">uninit</span>
                )}
                {entry.dirty && <span className="gh-badge warn">dirty</span>}
              </div>
              {d ? (
                <span
                  className={`gh-ci-badge ${d.ciSummary}`}
                  title={`GitHub Actions: ${ciSummaryLabel(d.ciSummary)}`}
                >
                  {ciSummaryIcon(d.ciSummary, 11)}
                  <span>{ciSummaryLabel(d.ciSummary)}</span>
                </span>
              ) : entry.error ? (
                <span className="gh-ci-badge failing" title={entry.error}>
                  <AlertCircle size={11} />
                  <span>Error</span>
                </span>
              ) : !entry.github ? (
                <span className="gh-badge muted">non-GitHub</span>
              ) : null}
            </div>

            <div className="gh-repo-row-body">
              <div className="gh-repo-row-sub">
                <span className="gh-repo-slug">
                  {entry.github?.slug || entry.originUrl || "No origin remote"}
                </span>
              </div>

              {d && (
                <div className="gh-repo-row-metrics">
                  {d.primaryBranch && (
                    <span className="gh-mini-pill" title="Primary branch">
                      <GitBranch size={10} />
                      {d.primaryBranch}
                    </span>
                  )}
                  <span
                    className={`gh-mini-pill ${d.openPrCount > 0 ? "accent" : ""}`}
                    title="Open pull requests"
                  >
                    <GitPullRequest size={10} />
                    {d.openPrCount}
                  </span>
                  <span className="gh-mini-pill" title="Open issues">
                    <CircleDot size={10} />
                    {d.openIssueCount}
                  </span>
                  {d.latestRelease ? (
                    <span className="gh-mini-pill" title="Latest release">
                      <Tag size={10} />
                      {d.latestRelease.tagName}
                      {typeof d.commitsSinceRelease === "number" && (
                        <span
                          className={`gh-since-delta ${d.commitsSinceRelease > 0 ? "ahead" : ""}`}
                        >
                          +{d.commitsSinceRelease}
                        </span>
                      )}
                    </span>
                  ) : d.latestTag ? (
                    <span
                      className="gh-mini-pill muted"
                      title="Latest tag (no GitHub release)"
                    >
                      <Tag size={10} />
                      {d.latestTag}
                      {typeof d.commitsSinceRelease === "number" && (
                        <span
                          className={`gh-since-delta ${d.commitsSinceRelease > 0 ? "ahead" : ""}`}
                        >
                          +{d.commitsSinceRelease}
                        </span>
                      )}
                    </span>
                  ) : null}
                </div>
              )}
            </div>
          </div>

          {hasChildren && isExpanded && (
            <div className="gh-tree-children">
              {renderTreeNodes(node.children, depth + 1)}
            </div>
          )}
        </div>
      );
    });

  if (!isServerMode) {
    return (
      <div className="gh-empty-state">
        <Globe size={28} />
        <h3>GitHub CLI integration requires embedded server mode</h3>
        <p>
          Launch <code>git scope</code> from your terminal to inspect GitHub
          PRs, issues, releases, and Actions status for this repository and its
          submodules via <code>gh</code>.
        </p>
      </div>
    );
  }

  const listPanel: DockPanelConfig = {
    id: "github-list",
    title: `GitHub Repositories (${ghSnap ? `${ghSnap.githubRepos}/${ghSnap.totalRepos}` : "…"})`,
    icon: <Globe size={14} />,
    headerExtra: (
      <div className="gh-header-actions">
        <button
          className="btn ghost small"
          onClick={() => void loadGitHub(true)}
          disabled={loading || refreshing}
          title="Force refresh all GitHub repositories via gh"
        >
          <RefreshCw
            size={13}
            className={loading || refreshing ? "spin" : undefined}
          />
          <span>{refreshing ? "Refreshing…" : "Refresh"}</span>
        </button>
      </div>
    ),
    content: (
      <div className="gh-list-pane">
        {ghSnap && (
          <div className="gh-cli-status-bar">
            {ghSnap.ghAvailable && ghSnap.ghAuthenticated ? (
              <span className="gh-cli-pill ok">
                <CheckCircle2 size={12} />
                <span>
                  gh {ghSnap.ghVersion || ""}
                  {ghSnap.ghAccount ? ` · @${ghSnap.ghAccount}` : ""}
                </span>
              </span>
            ) : (
              <span className="gh-cli-pill warn">
                <AlertCircle size={12} />
                <span>
                  {!ghSnap.ghAvailable
                    ? "gh CLI not found"
                    : "gh CLI not authenticated"}
                </span>
              </span>
            )}
            <span className="gh-fetched-meta">
              <Clock size={11} />
              {formatRelativeUnix(ghSnap.fetchedAt)}
              {ghSnap.fromCache ? " (cached)" : ""}
            </span>
          </div>
        )}

        {ghSnap && (!ghSnap.ghAvailable || !ghSnap.ghAuthenticated) && (
          <div className="gh-banner warn">
            <Terminal size={14} />
            <div>
              <strong>
                {!ghSnap.ghAvailable
                  ? "GitHub CLI (gh) is not installed"
                  : "GitHub CLI (gh) is not authenticated"}
              </strong>
              <p>
                {ghSnap.ghError ||
                  "Install `gh` and run `gh auth login` to fetch live GitHub status."}
              </p>
            </div>
          </div>
        )}

        {error && (
          <div className="gh-banner error">
            <AlertCircle size={14} />
            <span>{error}</span>
          </div>
        )}

        {ghSnap && ghSnap.githubRepos > 0 && (
          <div className="gh-totals-strip">
            <div className="gh-total-chip" title="Total open pull requests">
              <GitPullRequest size={12} />
              <strong>{totals.openPrs}</strong>
              <span>PRs</span>
            </div>
            <div className="gh-total-chip" title="Total open issues">
              <CircleDot size={12} />
              <strong>{totals.openIssues}</strong>
              <span>Issues</span>
            </div>
            <div
              className={`gh-total-chip ${totals.failingRepos > 0 ? "failing" : "passing"}`}
              title="CI workflow health across repositories"
            >
              {totals.failingRepos > 0 ? (
                <>
                  <XCircle size={12} />
                  <strong>{totals.failingRepos}</strong>
                  <span>failing</span>
                </>
              ) : (
                <>
                  <CheckCircle2 size={12} />
                  <strong>{totals.passingRepos}</strong>
                  <span>passing</span>
                </>
              )}
            </div>
            <div
              className="gh-total-chip"
              title="Repositories with commits since their latest release"
            >
              <Tag size={12} />
              <strong>{totals.unreleasedRepos}</strong>
              <span>unreleased</span>
            </div>
          </div>
        )}

        <div className="gh-filter-bar">
          <div className="gh-search-wrap">
            <Search size={13} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter repos, branches, releases…"
            />
          </div>
          <label className="gh-checkbox-toggle" title="Show only repositories with a detected GitHub origin">
            <input
              type="checkbox"
              checked={onlyGitHub}
              onChange={(e) => setOnlyGitHub(e.target.checked)}
            />
            <span>GitHub only</span>
          </label>
          {expandableKeys.length > 0 && (
            <div className="gh-tree-controls">
              <button
                type="button"
                className="icon-btn"
                onClick={expandAll}
                title="Expand all tree nodes"
              >
                <ChevronsUpDown size={13} />
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={collapseAll}
                title="Collapse tree nodes"
              >
                <ChevronsDownUp size={13} />
              </button>
            </div>
          )}
        </div>

        <div className="gh-repo-list">
          {loading && !ghSnap ? (
            <div className="gh-loading-box">
              <LoaderCircle size={18} className="spin" />
              <span>Querying GitHub via gh CLI…</span>
            </div>
          ) : repoTree.length === 0 ? (
            <div className="gh-empty-list">
              <Globe size={20} />
              <p>
                {onlyGitHub && repos.length > 0
                  ? "No GitHub origin remotes detected in this repository or its submodules."
                  : "No matching repositories."}
              </p>
              {onlyGitHub && repos.length > 0 && (
                <button
                  className="btn ghost small"
                  onClick={() => setOnlyGitHub(false)}
                >
                  Show all {repos.length} repositories
                </button>
              )}
            </div>
          ) : (
            <div className="gh-tree-root" role="tree">
              {renderTreeNodes(repoTree, 0)}
            </div>
          )}
        </div>
      </div>
    ),
  };

  const detailPanel: DockPanelConfig = {
    id: "github-detail",
    title: selected
      ? selected.github?.slug || selected.name
      : "Repository Details",
    icon: <FolderGit2 size={14} />,
    headerExtra: selected ? (
      <div className="gh-header-actions">
        {!selected.isRoot && selected.initialized && selected.repoPath && onSwitchRepo && (
          <button
            className="btn ghost small"
            onClick={() => void onSwitchRepo(selected.repoPath!)}
            title="Switch GitScope workspace into this submodule"
          >
            <ArrowUpRight size={13} />
            <span>Open repo</span>
          </button>
        )}
        {selected.github && (
          <>
            <button
              className="btn ghost small"
              onClick={() => void handleRefreshSingle(selected)}
              disabled={refreshingTarget === selected.id || refreshing}
              title="Refresh this repository via gh"
            >
              <RefreshCw
                size={13}
                className={refreshingTarget === selected.id ? "spin" : undefined}
              />
              <span>Refresh</span>
            </button>
            <a
              className="btn ghost small"
              href={selected.github.webUrl}
              target="_blank"
              rel="noreferrer"
              title="Open repository on GitHub"
            >
              <ExternalLink size={13} />
              <span>GitHub</span>
            </a>
          </>
        )}
      </div>
    ) : undefined,
    content: !selected ? (
      <div className="gh-empty-state">
        <Globe size={24} />
        <p>Select a repository to inspect its GitHub status.</p>
      </div>
    ) : !selected.github ? (
      <div className="gh-detail-pane">
        <div className="gh-detail-header">
          <div>
            <h3>{selected.name}</h3>
            <p className="gh-detail-subtitle">
              Path: <code>{selected.path}</code>
            </p>
          </div>
        </div>
        <div className="gh-banner">
          <AlertCircle size={15} />
          <div>
            <strong>No GitHub origin remote detected</strong>
            <p>
              Origin URL:{" "}
              <code>{selected.originUrl || "(not configured)"}</code>
            </p>
          </div>
        </div>
      </div>
    ) : (
      <div className="gh-detail-pane">
        <div className="gh-detail-header">
          <div className="gh-detail-title-col">
            <div className="gh-detail-title-row">
              <h3>{selected.data?.nameWithOwner || selected.github.slug}</h3>
              {selected.isRoot ? (
                <span className="gh-badge root">root</span>
              ) : (
                <span className="gh-badge">submodule</span>
              )}
              {selected.data?.isPrivate && (
                <span className="gh-badge muted">
                  <Lock size={10} /> private
                </span>
              )}
              {selected.data?.isArchived && (
                <span className="gh-badge warn">
                  <Archive size={10} /> archived
                </span>
              )}
              {selected.data?.isFork && (
                <span className="gh-badge muted">
                  <GitFork size={10} /> fork
                </span>
              )}
            </div>
            {selected.data?.description && (
              <p className="gh-detail-desc">{selected.data.description}</p>
            )}
            <div className="gh-detail-meta-row">
              <span>
                Path: <code>{selected.path}</code>
              </span>
              {selected.localBranch && (
                <span>
                  Local branch: <code>{selected.localBranch}</code>
                </span>
              )}
              {selected.data?.primaryLanguage && (
                <span className="gh-lang-tag">
                  {selected.data.primaryLanguageColor && (
                    <span
                      className="gh-lang-dot"
                      style={{ background: selected.data.primaryLanguageColor }}
                    />
                  )}
                  {selected.data.primaryLanguage}
                </span>
              )}
              {selected.data?.license && (
                <span>
                  <Scale size={11} /> {selected.data.license}
                </span>
              )}
              {selected.data?.pushedAt && (
                <span>Pushed {formatRelativeIso(selected.data.pushedAt)}</span>
              )}
            </div>
          </div>
        </div>

        {selected.error && (
          <div className="gh-banner error">
            <AlertCircle size={14} />
            <span>{selected.error}</span>
          </div>
        )}

        {selected.data ? (
          <>
            <div className="gh-metrics-grid">
              <div className="gh-metric-card">
                <div className="gh-metric-label">
                  <GitBranch size={13} /> Primary Branch
                </div>
                <div className="gh-metric-value mono">
                  {selected.data.primaryBranch || "—"}
                </div>
                <div className="gh-metric-sub">
                  {selected.localBranch
                    ? selected.localBranch === selected.data.primaryBranch
                      ? "Checked out locally"
                      : `Local: ${selected.localBranch}`
                    : selected.initialized
                      ? "Detached HEAD locally"
                      : "Submodule not initialized"}
                </div>
              </div>

              <a
                className="gh-metric-card link"
                href={`${selected.data.url}/pulls`}
                target="_blank"
                rel="noreferrer"
              >
                <div className="gh-metric-label">
                  <GitPullRequest size={13} /> Open Pull Requests
                </div>
                <div className="gh-metric-value">
                  {selected.data.openPrCount}
                </div>
                <div className="gh-metric-sub">View on GitHub ↗</div>
              </a>

              <a
                className="gh-metric-card link"
                href={`${selected.data.url}/issues`}
                target="_blank"
                rel="noreferrer"
              >
                <div className="gh-metric-label">
                  <CircleDot size={13} /> Open Issues
                </div>
                <div className="gh-metric-value">
                  {selected.data.openIssueCount}
                </div>
                <div className="gh-metric-sub">Excludes PRs · View ↗</div>
              </a>

              <div className="gh-metric-card">
                <div className="gh-metric-label">
                  <Tag size={13} /> Latest Release
                </div>
                <div className="gh-metric-value mono">
                  {selected.data.latestRelease ? (
                    selected.data.latestRelease.url ? (
                      <a
                        href={selected.data.latestRelease.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {selected.data.latestRelease.tagName}
                      </a>
                    ) : (
                      selected.data.latestRelease.tagName
                    )
                  ) : selected.data.latestTag ? (
                    selected.data.latestTag
                  ) : (
                    "None"
                  )}
                </div>
                <div className="gh-metric-sub">
                  {selected.data.latestRelease
                    ? `${selected.data.latestRelease.isPrerelease ? "Pre-release · " : ""}${formatRelativeIso(
                        selected.data.latestRelease.publishedAt ||
                          selected.data.latestRelease.createdAt,
                      )}`
                    : selected.data.latestTag
                      ? "Latest tag (no GitHub Release)"
                      : `${selected.data.releaseCount} releases`}
                </div>
              </div>

              <div className="gh-metric-card">
                <div className="gh-metric-label">
                  <GitCommitHorizontal size={13} /> Commits Since Release
                </div>
                <div className="gh-metric-value">
                  {typeof selected.data.commitsSinceRelease === "number" ? (
                    selected.data.compareSinceReleaseUrl ? (
                      <a
                        href={selected.data.compareSinceReleaseUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {selected.data.commitsSinceRelease}
                      </a>
                    ) : (
                      selected.data.commitsSinceRelease
                    )
                  ) : (
                    "—"
                  )}
                </div>
                <div className="gh-metric-sub">
                  {selected.data.commitsSinceReleaseBase &&
                  selected.data.primaryBranch
                    ? `${selected.data.commitsSinceReleaseBase}…${selected.data.primaryBranch}`
                    : "No baseline tag/release"}
                </div>
              </div>

              <div className="gh-metric-card">
                <div className="gh-metric-label">
                  <Star size={13} /> Community
                </div>
                <div className="gh-metric-value gh-community-row">
                  <span title="Stars">
                    <Star size={13} /> {selected.data.stargazerCount}
                  </span>
                  <span title="Forks">
                    <GitFork size={13} /> {selected.data.forkCount}
                  </span>
                  <span title="Watchers">
                    <Eye size={13} /> {selected.data.watcherCount}
                  </span>
                </div>
                <div className="gh-metric-sub">
                  Stars · Forks · Watchers
                </div>
              </div>
            </div>

            {/* GitHub Actions Workflows */}
            <section className="gh-section">
              <div className="gh-section-header">
                <h4>
                  <PlayCircle size={14} /> GitHub Actions (
                  {selected.data.workflows.length})
                </h4>
                <a
                  className="gh-section-link"
                  href={`${selected.data.url}/actions`}
                  target="_blank"
                  rel="noreferrer"
                >
                  All runs <ExternalLink size={11} />
                </a>
              </div>

              {selected.data.workflows.length === 0 ? (
                <div className="gh-section-empty">
                  No GitHub Actions workflows detected.
                </div>
              ) : (
                <div className="gh-workflow-list">
                  {selected.data.workflows.map((wf) => {
                    const kind = workflowStatusKind(wf);
                    return (
                      <div key={wf.workflowId} className="gh-workflow-row">
                        <div className="gh-workflow-left">
                          {ciSummaryIcon(kind, 14)}
                          <div className="gh-workflow-info">
                            <div className="gh-workflow-name">
                              {wf.runUrl || wf.workflowUrl ? (
                                <a
                                  href={wf.runUrl || wf.workflowUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  {wf.name}
                                </a>
                              ) : (
                                wf.name
                              )}
                              {wf.runNumber && (
                                <span className="gh-workflow-num">
                                  #{wf.runNumber}
                                </span>
                              )}
                            </div>
                            <div className="gh-workflow-meta">
                              {wf.displayTitle && (
                                <span className="gh-workflow-title">
                                  {wf.displayTitle}
                                </span>
                              )}
                              {wf.headBranch && (
                                <span className="gh-mini-pill">
                                  <GitBranch size={10} />
                                  {wf.headBranch}
                                </span>
                              )}
                              {wf.event && <span>{wf.event}</span>}
                              {wf.headSha && <code>{wf.headSha}</code>}
                              {wf.path && (
                                <span className="gh-workflow-path">
                                  {wf.path}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="gh-workflow-right">
                          <span className={`gh-ci-badge ${kind}`}>
                            {workflowStatusText(wf)}
                          </span>
                          {wf.updatedAt && (
                            <span className="gh-workflow-time">
                              {formatRelativeIso(wf.updatedAt)}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Open Pull Requests */}
            <section className="gh-section">
              <div className="gh-section-header">
                <h4>
                  <GitPullRequest size={14} /> Open Pull Requests (
                  {selected.data.openPrCount})
                </h4>
                <a
                  className="gh-section-link"
                  href={`${selected.data.url}/pulls`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open on GitHub <ExternalLink size={11} />
                </a>
              </div>
              {selected.data.openPrs.length === 0 ? (
                <div className="gh-section-empty">No open pull requests.</div>
              ) : (
                <div className="gh-item-list">
                  {selected.data.openPrs.map((pr) => {
                    const reviewLabel = formatReviewDecision(pr.reviewDecision);
                    return (
                      <a
                        key={pr.number}
                        className="gh-item-row"
                        href={pr.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <div className="gh-item-main">
                          <span className="gh-item-num">#{pr.number}</span>
                          <span className="gh-item-title">{pr.title}</span>
                          {pr.isDraft && (
                            <span className="gh-badge muted">draft</span>
                          )}
                          {reviewLabel && (
                            <span
                              className={`gh-badge ${
                                pr.reviewDecision === "APPROVED"
                                  ? "passing"
                                  : pr.reviewDecision === "CHANGES_REQUESTED"
                                    ? "failing"
                                    : "muted"
                              }`}
                            >
                              {reviewLabel}
                            </span>
                          )}
                        </div>
                        <div className="gh-item-meta">
                          {pr.author && <span>@{pr.author}</span>}
                          {pr.headRefName && <code>{pr.headRefName}</code>}
                          {pr.updatedAt && (
                            <span>{formatRelativeIso(pr.updatedAt)}</span>
                          )}
                        </div>
                      </a>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Open Issues */}
            <section className="gh-section">
              <div className="gh-section-header">
                <h4>
                  <CircleDot size={14} /> Open Issues (
                  {selected.data.openIssueCount})
                </h4>
                <a
                  className="gh-section-link"
                  href={`${selected.data.url}/issues`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open on GitHub <ExternalLink size={11} />
                </a>
              </div>
              {selected.data.openIssues.length === 0 ? (
                <div className="gh-section-empty">No open issues.</div>
              ) : (
                <div className="gh-item-list">
                  {selected.data.openIssues.map((issue) => (
                    <a
                      key={issue.number}
                      className="gh-item-row"
                      href={issue.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <div className="gh-item-main">
                        <span className="gh-item-num">#{issue.number}</span>
                        <span className="gh-item-title">{issue.title}</span>
                        {issue.labels.map((lbl) => (
                          <span
                            key={lbl.name}
                            className="gh-issue-label"
                            style={
                              lbl.color
                                ? {
                                    borderColor: `#${lbl.color}`,
                                    color: `#${lbl.color}`,
                                  }
                                : undefined
                            }
                          >
                            {lbl.name}
                          </span>
                        ))}
                      </div>
                      <div className="gh-item-meta">
                        {issue.author && <span>@{issue.author}</span>}
                        {issue.updatedAt && (
                          <span>{formatRelativeIso(issue.updatedAt)}</span>
                        )}
                      </div>
                    </a>
                  ))}
                </div>
              )}
            </section>
          </>
        ) : !selected.error ? (
          <div className="gh-empty-state compact">
            <Terminal size={20} />
            <p>
              GitHub metrics are unavailable until <code>gh</code> is installed
              and authenticated.
            </p>
          </div>
        ) : null}
      </div>
    ),
  };

  return (
    <div className="gh-workspace">
      <DockWorkspace
        panels={[listPanel, detailPanel]}
        storageKey="gitscope-github-dock-v1"
        defaultLayout={createDefaultGitHubLayout}
        presets={githubPresets}
      />
    </div>
  );
}
