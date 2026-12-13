import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Check,
  Clock,
  Columns2,
  Copy,
  Eye,
  FileText,
  FolderGit2,
  GitBranch,
  GitCommitHorizontal,
  Globe,
  HardDrive,
  History,
  LoaderCircle,
  Play,
  Plus,
  Radio,
  RefreshCw,
  RotateCw,
  Rows2,
  Search,
  SlidersHorizontal,
  Square,
  Terminal,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import {
  DockWorkspace,
  type DockLayoutPreset,
  type DockPanelConfig,
  type LayoutNode,
} from "./DockWorkspace";
import {
  deleteWatcher,
  fetchWatcherLogs,
  fetchWatchersSnapshot,
  flushWatcher,
  restartWatcher,
  startWatcher,
  stopWatcher,
  syncWatcher,
  type WatcherEntry,
  type WatcherLogsResponse,
  type WatchersSnapshot,
} from "./watchersApi";
import type { Snapshot } from "./types";

function createDefaultWatchersLayout(): LayoutNode {
  return {
    type: "split",
    id: "watch-root-row",
    direction: "row",
    ratio: 0.36,
    a: { type: "panel", id: "watchers-list" },
    b: { type: "panel", id: "watchers-detail" },
  };
}

function createStackedWatchersLayout(): LayoutNode {
  return {
    type: "split",
    id: "watch-stack-col",
    direction: "column",
    ratio: 0.4,
    a: { type: "panel", id: "watchers-list" },
    b: { type: "panel", id: "watchers-detail" },
  };
}

const watchersPresets: DockLayoutPreset[] = [
  {
    label: "Default",
    title: "Side-by-side watchers list and inspector",
    icon: <Columns2 size={13} />,
    layout: createDefaultWatchersLayout,
  },
  {
    label: "Stacked",
    title: "Stacked watchers list and inspector",
    icon: <Rows2 size={13} />,
    layout: createStackedWatchersLayout,
  },
];

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KiB", "MiB", "GiB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

function formatRelativeTime(unixSeconds?: number): string {
  if (!unixSeconds || unixSeconds <= 0) return "—";
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - unixSeconds);
  if (diff < 5) return "just now";
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

function formatAbsoluteTime(unixSeconds?: number): string {
  if (!unixSeconds || unixSeconds <= 0) return "—";
  try {
    return new Date(unixSeconds * 1000).toLocaleString();
  } catch {
    return String(unixSeconds);
  }
}

function defaultWatchBranchName(currentBranch: string): string {
  const clean = (currentBranch || "main").trim();
  if (!clean || clean === "HEAD") return "fs-watch";
  return `${clean}-watch`;
}

function parseExcludePatterns(raw: string): string[] {
  return raw
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

// eslint-disable-next-line no-control-regex
const ANSI_ESCAPE_RE = /\x1b(?:\[[0-9;?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|.)/g;

function stripAnsi(line: string): string {
  return line.includes("\x1b") ? line.replace(ANSI_ESCAPE_RE, "") : line;
}

const TRACING_LINE_RE =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)\s+(ERROR|WARN|INFO|DEBUG|TRACE)\s+(.*)$/;

function renderLogBody(body: string) {
  const parts: Array<{ type: "text" | "kv"; text: string; key?: string; value?: string }> = [];
  const kvRe = /(^|\s)([a-zA-Z_][\w.-]*)=("[^"]*"|\S+)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = kvRe.exec(body)) !== null) {
    const lead = match[1];
    const start = match.index + lead.length;
    if (start > lastIndex) {
      parts.push({ type: "text", text: body.slice(lastIndex, start) });
    }
    parts.push({ type: "kv", text: match[0], key: match[2], value: match[3] });
    lastIndex = kvRe.lastIndex;
  }
  if (lastIndex < body.length) {
    parts.push({ type: "text", text: body.slice(lastIndex) });
  }
  return parts.map((part, idx) =>
    part.type === "kv" ? (
      <span key={idx} className="watcher-log-field">
        <span className="watcher-log-key">{part.key}</span>
        <span className="watcher-log-eq">=</span>
        <span className="watcher-log-val">{part.value}</span>
      </span>
    ) : (
      <span key={idx} className="watcher-log-msg">
        {part.text}
      </span>
    ),
  );
}

function renderLogLine(rawLine: string, index: number) {
  const clean = stripAnsi(rawLine);
  const m = TRACING_LINE_RE.exec(clean);
  if (!m) {
    return (
      <div key={index} className="watcher-log-line">
        {clean || "\u00a0"}
      </div>
    );
  }
  const [, ts, level, rest] = m;
  const levelClass = level.toLowerCase();
  return (
    <div key={index} className={`watcher-log-line level-${levelClass}`}>
      <span className="watcher-log-ts">{ts}</span>{" "}
      <span className={`watcher-log-level level-${levelClass}`}>{level}</span>{" "}
      {renderLogBody(rest)}
    </div>
  );
}

export interface WatchersProps {
  snapshot: Snapshot;
  isServerMode: boolean;
  onRefreshRepo?: () => Promise<void>;
  onViewBranch?: (branchName: string) => void;
  onToast?: (msg: string) => void;
}

export function Watchers({
  snapshot,
  isServerMode,
  onRefreshRepo,
  onViewBranch,
  onToast,
}: WatchersProps) {
  const [data, setData] = useState<WatchersSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [currentRepoOnly, setCurrentRepoOnly] = useState(false);
  const [runningOnly, setRunningOnly] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Create form state
  const [targetScope, setTargetScope] = useState<"local" | "remote">("local");
  const [remoteName, setRemoteName] = useState("");
  const [watchBranch, setWatchBranch] = useState(() =>
    defaultWatchBranchName(snapshot.branch),
  );
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [debounce, setDebounce] = useState("5s");
  const [maxWait, setMaxWait] = useState("60s");
  const [minInterval, setMinInterval] = useState("1s");
  const [maxFileSize, setMaxFileSize] = useState("5M");
  const [excludesText, setExcludesText] = useState("");
  const [forcePush, setForcePush] = useState(false);
  const [formError, setFormError] = useState("");

  // Logs state
  const [logs, setLogs] = useState<WatcherLogsResponse | null>(null);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logLineLimit, setLogLineLimit] = useState(200);
  const [autoTail, setAutoTail] = useState(true);
  const logPreRef = useRef<HTMLPreElement>(null);

  const copyText = useCallback(
    async (key: string, text: string) => {
      try {
        await navigator.clipboard.writeText(text);
        setCopiedKey(key);
        setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 1500);
        onToast?.("Copied to clipboard");
      } catch {
        onToast?.("Failed to copy to clipboard");
      }
    },
    [onToast],
  );

  const refresh = useCallback(
    async (silent = false) => {
      if (!isServerMode) {
        setLoading(false);
        return;
      }
      if (!silent) setLoading(true);
      try {
        const snap = await fetchWatchersSnapshot();
        setData(snap);
        setError("");
        setSelectedId((prev) => {
          if (prev && snap.watchers.some((w) => w.id === prev)) return prev;
          return snap.watchers[0]?.id ?? null;
        });
        setRemoteName((prev) => {
          if (prev && snap.remotes.includes(prev)) return prev;
          return snap.remotes[0] ?? "";
        });
      } catch (e: any) {
        setError(e?.message || String(e));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [isServerMode],
  );

  useEffect(() => {
    refresh(false);
  }, [refresh, snapshot.repoPath, snapshot.branch]);

  useEffect(() => {
    setWatchBranch(defaultWatchBranchName(snapshot.branch));
  }, [snapshot.branch]);

  // Auto-refresh watchers list every 5s when enabled
  useEffect(() => {
    if (!isServerMode || !autoRefresh) return;
    const timer = window.setInterval(() => {
      refresh(true);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [isServerMode, autoRefresh, refresh]);

  const filteredWatchers = useMemo(() => {
    const list = data?.watchers ?? [];
    const q = query.trim().toLowerCase();
    return list.filter((w) => {
      if (currentRepoOnly && !w.isCurrentRepo) return false;
      if (runningOnly && !w.running) return false;
      if (!q) return true;
      return (
        w.id.toLowerCase().includes(q) ||
        w.repoName.toLowerCase().includes(q) ||
        w.repoRoot.toLowerCase().includes(q) ||
        w.sourceBranch.toLowerCase().includes(q) ||
        w.watchBranch.toLowerCase().includes(q) ||
        (w.remoteName && w.remoteName.toLowerCase().includes(q)) ||
        w.pushTarget.toLowerCase().includes(q)
      );
    });
  }, [data, query, currentRepoOnly, runningOnly]);

  const selectedWatcher: WatcherEntry | null = useMemo(() => {
    if (!data || !selectedId) return null;
    return data.watchers.find((w) => w.id === selectedId) ?? null;
  }, [data, selectedId]);

  const loadLogs = useCallback(
    async (id: string, lines: number, silent = false) => {
      if (!silent) setLogsLoading(true);
      try {
        const res = await fetchWatcherLogs(id, lines);
        setLogs(res);
      } catch {
        // Keep previous logs if transient error
      } finally {
        if (!silent) setLogsLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!selectedWatcher || showCreateForm) {
      setLogs(null);
      return;
    }
    loadLogs(selectedWatcher.id, logLineLimit, false);
  }, [selectedWatcher?.id, logLineLimit, showCreateForm, loadLogs]);

  // Auto-tail logs when selected watcher is running
  useEffect(() => {
    if (!selectedWatcher || !selectedWatcher.running || !autoTail || showCreateForm) {
      return;
    }
    const timer = window.setInterval(() => {
      loadLogs(selectedWatcher.id, logLineLimit, true);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [selectedWatcher?.id, selectedWatcher?.running, autoTail, showCreateForm, logLineLimit, loadLogs]);

  useEffect(() => {
    if (autoTail && logPreRef.current) {
      logPreRef.current.scrollTop = logPreRef.current.scrollHeight;
    }
  }, [logs?.lines.length, autoTail]);

  const runningCount = useMemo(
    () => (data?.watchers ?? []).filter((w) => w.running).length,
    [data],
  );
  const currentRepoRunningCount = useMemo(
    () =>
      (data?.watchers ?? []).filter((w) => w.isCurrentRepo && w.running).length,
    [data],
  );

  const cliPreview = useMemo(() => {
    const parts = ["git watch"];
    if (debounce.trim() && debounce.trim() !== "5s") {
      parts.push("--debounce", debounce.trim());
    }
    if (maxWait.trim() && maxWait.trim() !== "60s") {
      parts.push("--max-wait", maxWait.trim());
    }
    if (minInterval.trim() && minInterval.trim() !== "1s") {
      parts.push("--min-interval", minInterval.trim());
    }
    if (maxFileSize.trim() && maxFileSize.trim() !== "5M") {
      parts.push("--max-file-size", maxFileSize.trim());
    }
    for (const pat of parseExcludePatterns(excludesText)) {
      parts.push("--exclude", `'${pat}'`);
    }
    if (forcePush) parts.push("--force");
    if (targetScope === "remote" && remoteName.trim()) {
      parts.push(remoteName.trim());
    }
    parts.push(watchBranch.trim() || "<watch-branch>");
    return parts.join(" ");
  }, [
    debounce,
    maxWait,
    minInterval,
    maxFileSize,
    excludesText,
    forcePush,
    targetScope,
    remoteName,
    watchBranch,
  ]);

  const handleStart = async () => {
    const branch = watchBranch.trim();
    if (!branch) {
      setFormError("Watch branch name is required.");
      return;
    }
    const activeBranch = data?.currentBranch || snapshot.branch;
    if (targetScope === "local" && branch === activeBranch) {
      setFormError(
        `Local watch branch cannot be the same as the currently checked-out branch (${activeBranch}).`,
      );
      return;
    }
    if (targetScope === "remote" && !remoteName.trim()) {
      setFormError("Select a Git remote to push to.");
      return;
    }

    setFormError("");
    setBusyAction("start");
    try {
      const res = await startWatcher({
        watchBranch: branch,
        remoteName: targetScope === "remote" ? remoteName.trim() : undefined,
        debounce: debounce.trim() || undefined,
        maxWait: maxWait.trim() || undefined,
        minInterval: minInterval.trim() || undefined,
        maxFileSize: maxFileSize.trim() || undefined,
        excludes: parseExcludePatterns(excludesText),
        force: forcePush,
      });
      setData(res.snapshot);
      setShowCreateForm(false);
      // Select the newly started watcher
      const created = res.snapshot.watchers.find(
        (w) =>
          w.isCurrentRepo &&
          w.watchBranch === branch &&
          w.isRemote === (targetScope === "remote"),
      );
      if (created) setSelectedId(created.id);
      onToast?.(res.message);
      await onRefreshRepo?.();
    } catch (e: any) {
      setFormError(e?.message || String(e));
    } finally {
      setBusyAction(null);
    }
  };

  const handleStop = async (w: WatcherEntry) => {
    setBusyAction(`stop:${w.id}`);
    try {
      const res = await stopWatcher(w.id);
      setData(res.snapshot);
      onToast?.(res.message);
      await loadLogs(w.id, logLineLimit, true);
    } catch (e: any) {
      onToast?.(`Stop failed: ${e?.message || e}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleFlush = async (w: WatcherEntry) => {
    setBusyAction(`flush:${w.id}`);
    try {
      const res = await flushWatcher(w.id);
      setData(res.snapshot);
      onToast?.(res.message);
      await loadLogs(w.id, logLineLimit, true);
      if (w.isCurrentRepo && !w.isRemote) {
        await onRefreshRepo?.();
      }
    } catch (e: any) {
      onToast?.(`Flush failed: ${e?.message || e}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSync = async (w: WatcherEntry) => {
    setBusyAction(`sync:${w.id}`);
    try {
      const res = await syncWatcher(w.id);
      setData(res.snapshot);
      onToast?.(res.output ? `${res.message}: ${res.output}` : res.message);
      if (w.isCurrentRepo && !w.isRemote) {
        await onRefreshRepo?.();
      }
    } catch (e: any) {
      onToast?.(`Sync failed: ${e?.message || e}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestart = async (w: WatcherEntry) => {
    setBusyAction(`restart:${w.id}`);
    try {
      const res = await restartWatcher(w.id);
      setData(res.snapshot);
      onToast?.(res.message);
      await loadLogs(w.id, logLineLimit, true);
    } catch (e: any) {
      onToast?.(`Restart failed: ${e?.message || e}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleDelete = async (w: WatcherEntry) => {
    setBusyAction(`delete:${w.id}`);
    try {
      const res = await deleteWatcher(w.id);
      setData(res.snapshot);
      setConfirmDeleteId(null);
      setSelectedId((prev) =>
        prev === w.id ? (res.snapshot.watchers[0]?.id ?? null) : prev,
      );
      onToast?.(res.message);
    } catch (e: any) {
      onToast?.(`Delete failed: ${e?.message || e}`);
    } finally {
      setBusyAction(null);
    }
  };

  const binariesReady = Boolean(
    data?.supported && data?.watcherBin && data?.gitWatchBin,
  );

  if (!isServerMode) {
    return (
      <div className="watchers-empty-page">
        <Eye size={32} />
        <h2>Filesystem Watchers require `git scope`</h2>
        <p>
          `git-fs-watcher` runs as a local Linux daemon that hardlink-mirrors
          your working tree into a separate Git repository and auto-commits
          changes. Launch <code>git scope</code> from your terminal to manage
          watchers.
        </p>
      </div>
    );
  }

  const listPanel: DockPanelConfig = {
    id: "watchers-list",
    title: `Watchers (${runningCount} active)`,
    icon: <Radio size={14} />,
    headerExtra: (
      <div className="watchers-header-actions">
        <label
          className="watchers-autorefresh-toggle"
          title="Auto-refresh watcher status every 5 seconds"
        >
          <input
            type="checkbox"
            checked={autoRefresh}
            onChange={(e) => setAutoRefresh(e.target.checked)}
          />
          <span>Live</span>
        </label>
        <button
          type="button"
          className="btn ghost sm"
          onClick={() => refresh(false)}
          disabled={loading}
          title="Refresh watchers"
        >
          <RefreshCw size={13} className={loading ? "spin" : ""} />
        </button>
        <button
          type="button"
          className="btn primary sm"
          onClick={() => {
            setShowCreateForm(true);
            setFormError("");
          }}
          disabled={!binariesReady}
          title={
            binariesReady
              ? "Start a new git-fs-watcher daemon for this repository"
              : "git-fs-watcher / git-watch binaries not available"
          }
        >
          <Plus size={13} /> New
        </button>
      </div>
    ),
    content: (
      <div className="watchers-list-panel">
        <div className="watchers-toolbar">
          <div className="watchers-search">
            <Search size={13} />
            <input
              type="text"
              placeholder="Filter by repo, branch, remote..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button
                type="button"
                className="watchers-clear-btn"
                onClick={() => setQuery("")}
                aria-label="Clear search"
              >
                <X size={12} />
              </button>
            )}
          </div>
          <div className="watchers-filter-row">
            <button
              type="button"
              className={`watchers-chip ${currentRepoOnly ? "active" : ""}`}
              onClick={() => setCurrentRepoOnly((v) => !v)}
            >
              <FolderGit2 size={12} /> This repo
            </button>
            <button
              type="button"
              className={`watchers-chip ${runningOnly ? "active" : ""}`}
              onClick={() => setRunningOnly((v) => !v)}
            >
              <Activity size={12} /> Running ({runningCount})
            </button>
          </div>
        </div>

        {error && (
          <div className="watchers-banner error">
            <AlertCircle size={14} />
            <span>{error}</span>
          </div>
        )}

        {data && !data.supported && (
          <div className="watchers-banner warn">
            <AlertCircle size={14} />
            <div>
              <strong>Linux required</strong>
              <p>
                <code>git-fs-watcher</code> relies on Linux <code>inotify</code>{" "}
                and POSIX hardlinks.
              </p>
            </div>
          </div>
        )}

        {data && data.supported && (!data.watcherBin || !data.gitWatchBin) && (
          <div className="watchers-banner warn">
            <AlertCircle size={14} />
            <div>
              <strong>Watcher binaries not found on PATH</strong>
              <p>
                Missing{" "}
                {!data.watcherBin && <code>git-fs-watcher</code>}
                {!data.watcherBin && !data.gitWatchBin && " and "}
                {!data.gitWatchBin && <code>git-watch</code>}. Run{" "}
                <code>./install.sh --local</code> or{" "}
                <code>
                  cargo install --path git-fs-watcher/crates/git-fs-watcher-cli
                </code>
                .
              </p>
            </div>
          </div>
        )}

        <div className="watchers-items">
          {loading && !data ? (
            <div className="watchers-empty-list">
              <LoaderCircle size={18} className="spin" />
              <span>Scanning watchers...</span>
            </div>
          ) : filteredWatchers.length === 0 ? (
            <div className="watchers-empty-list">
              <Eye size={22} />
              <strong>
                {data?.watchers.length
                  ? "No watchers match filters"
                  : "No watchers yet"}
              </strong>
              <p>
                {data?.watchers.length
                  ? "Clear filters or start a new watcher."
                  : "Start a background watcher to continuously hardlink-mirror and auto-commit working tree edits."}
              </p>
              {binariesReady && !data?.watchers.length && (
                <button
                  type="button"
                  className="btn primary sm"
                  onClick={() => {
                    setShowCreateForm(true);
                    setFormError("");
                  }}
                >
                  <Plus size={13} /> Start Watcher
                </button>
              )}
            </div>
          ) : (
            filteredWatchers.map((w) => {
              const active = !showCreateForm && selectedId === w.id;
              return (
                <button
                  key={w.id}
                  type="button"
                  className={`watcher-item ${active ? "active" : ""} ${w.running ? "is-running" : "is-stopped"}`}
                  onClick={() => {
                    setSelectedId(w.id);
                    setShowCreateForm(false);
                    setConfirmDeleteId(null);
                  }}
                >
                  <div className="watcher-item-top">
                    <span
                      className={`watcher-status-dot ${w.running ? "running" : "stopped"}`}
                      title={w.running ? `Running (PID ${w.pid})` : "Stopped"}
                    />
                    <span className="watcher-item-branches">
                      <span className="watcher-branch-name">
                        {w.sourceBranch}
                      </span>
                      <ArrowRight size={11} />
                      <span className="watcher-branch-target">
                        {w.watchBranch}
                      </span>
                    </span>
                    <span
                      className={`watcher-scope-pill ${w.isRemote ? "remote" : "local"}`}
                    >
                      {w.isRemote ? `remote:${w.remoteName || "url"}` : "local"}
                    </span>
                  </div>
                  <div className="watcher-item-meta">
                    <span className="watcher-repo-label" title={w.repoRoot}>
                      <FolderGit2 size={11} />
                      {w.repoName}
                      {w.isCurrentRepo && (
                        <span className="watcher-current-tag">this repo</span>
                      )}
                    </span>
                    <span className="watcher-item-stats">
                      {w.running && w.pid ? `PID ${w.pid}` : "Stopped"} ·{" "}
                      {w.mirror.commitCount} commits
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {data && (
          <div className="watchers-list-footer">
            <span title={data.watchersDir}>
              <HardDrive size={11} /> {data.watchersDir}
            </span>
            <span>
              {currentRepoRunningCount} active in {data.repoName}
            </span>
          </div>
        )}
      </div>
    ),
  };

  const detailPanel: DockPanelConfig = {
    id: "watchers-detail",
    title: showCreateForm
      ? "Start New Watcher"
      : selectedWatcher
        ? `Watcher: ${selectedWatcher.watchBranch}`
        : "Watcher Inspector",
    icon: showCreateForm ? <Plus size={14} /> : <Eye size={14} />,
    headerExtra: showCreateForm ? (
      <button
        type="button"
        className="btn ghost sm"
        onClick={() => setShowCreateForm(false)}
      >
        <X size={13} /> Cancel
      </button>
    ) : selectedWatcher ? (
      <div className="watchers-header-actions">
        {selectedWatcher.running ? (
          <>
            <button
              type="button"
              className="btn sm"
              onClick={() => handleFlush(selectedWatcher)}
              disabled={busyAction !== null}
              title="Send SIGUSR1 to immediately flush and commit pending changes"
            >
              {busyAction === `flush:${selectedWatcher.id}` ? (
                <LoaderCircle size={13} className="spin" />
              ) : (
                <Zap size={13} />
              )}
              Flush Now
            </button>
            <button
              type="button"
              className="btn danger sm"
              onClick={() => handleStop(selectedWatcher)}
              disabled={busyAction !== null}
              title="Send SIGTERM to flush and stop this watcher daemon"
            >
              {busyAction === `stop:${selectedWatcher.id}` ? (
                <LoaderCircle size={13} className="spin" />
              ) : (
                <Square size={13} />
              )}
              Stop
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="btn primary sm"
              onClick={() => handleRestart(selectedWatcher)}
              disabled={busyAction !== null || !binariesReady}
              title="Restart this watcher daemon"
            >
              {busyAction === `restart:${selectedWatcher.id}` ? (
                <LoaderCircle size={13} className="spin" />
              ) : (
                <Play size={13} />
              )}
              Restart
            </button>
            <button
              type="button"
              className="btn sm"
              onClick={() => handleSync(selectedWatcher)}
              disabled={busyAction !== null || !binariesReady}
              title="Perform a one-shot sync and commit without leaving a daemon running"
            >
              {busyAction === `sync:${selectedWatcher.id}` ? (
                <LoaderCircle size={13} className="spin" />
              ) : (
                <RotateCw size={13} />
              )}
              Sync Once
            </button>
            {confirmDeleteId === selectedWatcher.id ? (
              <div className="watchers-confirm-group">
                <button
                  type="button"
                  className="btn danger sm"
                  onClick={() => handleDelete(selectedWatcher)}
                  disabled={busyAction !== null}
                >
                  Confirm Delete
                </button>
                <button
                  type="button"
                  className="btn ghost sm"
                  onClick={() => setConfirmDeleteId(null)}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn ghost sm"
                onClick={() => setConfirmDeleteId(selectedWatcher.id)}
                disabled={busyAction !== null}
                title="Delete stopped watcher metadata, logs, and mirror directory"
              >
                <Trash2 size={13} /> Delete
              </button>
            )}
          </>
        )}
      </div>
    ) : undefined,
    content: showCreateForm ? (
      <div className="watchers-detail-scroll">
        <div className="watchers-form-card">
          <div className="watchers-form-header">
            <h3>Start `git-fs-watcher` for {data?.repoName || snapshot.name}</h3>
            <p>
              Mirrors <code>{data?.repoPath || snapshot.repoPath}</code>{" "}
              (currently on branch{" "}
              <code>{data?.currentBranch || snapshot.branch}</code>) using
              zero-copy hardlinks and auto-commits edits on a batching timer.
            </p>
          </div>

          <div className="watchers-field">
            <label>Push Target</label>
            <div className="watchers-segmented">
              <button
                type="button"
                className={targetScope === "local" ? "active" : ""}
                onClick={() => setTargetScope("local")}
              >
                <FolderGit2 size={13} /> Local repository branch
              </button>
              <button
                type="button"
                className={targetScope === "remote" ? "active" : ""}
                onClick={() => setTargetScope("remote")}
                disabled={!data?.remotes.length}
                title={
                  data?.remotes.length
                    ? "Push auto-commits to a configured Git remote"
                    : "No Git remotes configured in this repository"
                }
              >
                <Globe size={13} /> Remote push ({data?.remotes.length ?? 0})
              </button>
            </div>
          </div>

          {targetScope === "remote" && (
            <div className="watchers-field">
              <label htmlFor="watcher-remote-select">Remote</label>
              <select
                id="watcher-remote-select"
                value={remoteName}
                onChange={(e) => setRemoteName(e.target.value)}
              >
                {(data?.remotes ?? []).map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="watchers-field">
            <label htmlFor="watcher-branch-input">Watch Branch Name</label>
            <input
              id="watcher-branch-input"
              type="text"
              value={watchBranch}
              onChange={(e) => setWatchBranch(e.target.value)}
              placeholder="e.g. main-watch"
            />
            <span className="watchers-field-hint">
              {targetScope === "local"
                ? `Auto-commits will be pushed to refs/heads/${watchBranch.trim() || "<branch>"} in this repository (must differ from checked-out branch "${data?.currentBranch || snapshot.branch}").`
                : `Auto-commits will be pushed to remote "${remoteName}" branch "${watchBranch.trim() || "<branch>"}".`}
            </span>
          </div>

          <button
            type="button"
            className="watchers-advanced-toggle"
            onClick={() => setShowAdvanced((v) => !v)}
          >
            <SlidersHorizontal size={13} />
            <span>
              {showAdvanced ? "Hide" : "Show"} batching, size &amp; exclude
              options
            </span>
          </button>

          {showAdvanced && (
            <div className="watchers-advanced-grid">
              <div className="watchers-field">
                <label htmlFor="watcher-debounce">Debounce</label>
                <input
                  id="watcher-debounce"
                  type="text"
                  value={debounce}
                  onChange={(e) => setDebounce(e.target.value)}
                  placeholder="5s"
                />
                <span className="watchers-field-hint">
                  Quiet window before committing (e.g. 5s, 500ms)
                </span>
              </div>
              <div className="watchers-field">
                <label htmlFor="watcher-max-wait">Max Wait</label>
                <input
                  id="watcher-max-wait"
                  type="text"
                  value={maxWait}
                  onChange={(e) => setMaxWait(e.target.value)}
                  placeholder="60s"
                />
                <span className="watchers-field-hint">
                  Max delay under continuous writes (e.g. 60s)
                </span>
              </div>
              <div className="watchers-field">
                <label htmlFor="watcher-min-interval">Min Interval</label>
                <input
                  id="watcher-min-interval"
                  type="text"
                  value={minInterval}
                  onChange={(e) => setMinInterval(e.target.value)}
                  placeholder="1s"
                />
                <span className="watchers-field-hint">
                  Minimum gap between commits (e.g. 1s)
                </span>
              </div>
              <div className="watchers-field">
                <label htmlFor="watcher-max-size">Max File Size</label>
                <input
                  id="watcher-max-size"
                  type="text"
                  value={maxFileSize}
                  onChange={(e) => setMaxFileSize(e.target.value)}
                  placeholder="5M"
                />
                <span className="watchers-field-hint">
                  Skip larger files (e.g. 5M, 512K, 0 for unlimited)
                </span>
              </div>
              <div className="watchers-field watchers-field-full">
                <label htmlFor="watcher-excludes">Exclude Globs</label>
                <textarea
                  id="watcher-excludes"
                  rows={2}
                  value={excludesText}
                  onChange={(e) => setExcludesText(e.target.value)}
                  placeholder="*.swp, target/, node_modules/"
                />
                <span className="watchers-field-hint">
                  Comma- or newline-separated glob patterns (in addition to
                  .gitignore)
                </span>
              </div>
              <label className="watchers-checkbox-row watchers-field-full">
                <input
                  type="checkbox"
                  checked={forcePush}
                  onChange={(e) => setForcePush(e.target.checked)}
                />
                <span>
                  Force-push to target branch (<code>--force</code>)
                </span>
              </label>
            </div>
          )}

          <div className="watchers-cli-preview">
            <div className="watchers-cli-preview-label">
              <Terminal size={12} /> Equivalent CLI command
            </div>
            <div className="watchers-cli-preview-box">
              <code>{cliPreview}</code>
              <button
                type="button"
                className="btn ghost sm"
                onClick={() => copyText("cli-preview", cliPreview)}
                title="Copy command"
              >
                {copiedKey === "cli-preview" ? (
                  <Check size={12} />
                ) : (
                  <Copy size={12} />
                )}
              </button>
            </div>
          </div>

          {formError && (
            <div className="watchers-banner error">
              <AlertCircle size={14} />
              <span>{formError}</span>
            </div>
          )}

          <div className="watchers-form-footer">
            <button
              type="button"
              className="btn ghost"
              onClick={() => setShowCreateForm(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={handleStart}
              disabled={busyAction !== null || !binariesReady}
            >
              {busyAction === "start" ? (
                <>
                  <LoaderCircle size={14} className="spin" /> Starting...
                </>
              ) : (
                <>
                  <Play size={14} /> Start Watcher
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    ) : selectedWatcher ? (
      <div className="watchers-detail-scroll">
        <div className="watchers-detail-hero">
          <div className="watchers-detail-hero-left">
            <div className="watchers-detail-title-row">
              <span
                className={`watchers-status-badge ${selectedWatcher.running ? "running" : "stopped"}`}
              >
                <span
                  className={`watcher-status-dot ${selectedWatcher.running ? "running" : "stopped"}`}
                />
                {selectedWatcher.running
                  ? `Running · PID ${selectedWatcher.pid}`
                  : "Stopped"}
              </span>
              <span
                className={`watcher-scope-pill ${selectedWatcher.isRemote ? "remote" : "local"}`}
              >
                {selectedWatcher.isRemote
                  ? `remote:${selectedWatcher.remoteName || "url"}`
                  : "local"}
              </span>
              {selectedWatcher.isCurrentRepo && (
                <span className="watcher-current-tag">current repo</span>
              )}
            </div>
            <h3>
              <GitBranch size={15} />
              <span>{selectedWatcher.sourceBranch}</span>
              <ArrowRight size={14} />
              <span className="watchers-target-branch">
                {selectedWatcher.watchBranch}
              </span>
            </h3>
            <p className="watchers-detail-sub" title={selectedWatcher.id}>
              ID: <code>{selectedWatcher.id}</code>
            </p>
          </div>
          {selectedWatcher.isCurrentRepo &&
            !selectedWatcher.isRemote &&
            onViewBranch && (
              <button
                type="button"
                className="btn sm"
                onClick={async () => {
                  await onRefreshRepo?.();
                  onViewBranch(selectedWatcher.watchBranch);
                }}
                title="Refresh repository and view this watch branch in History"
              >
                <History size={13} /> View in History
              </button>
            )}
        </div>

        <div className="watchers-stats-grid">
          <div className="watchers-stat-card">
            <span className="watchers-stat-label">
              <GitCommitHorizontal size={12} /> Mirror Commits
            </span>
            <strong>{selectedWatcher.mirror.commitCount}</strong>
            <span className="watchers-stat-sub">
              {selectedWatcher.mirror.headShortOid
                ? `HEAD ${selectedWatcher.mirror.headShortOid}`
                : "No commits yet"}
            </span>
          </div>
          <div className="watchers-stat-card">
            <span className="watchers-stat-label">
              <Clock size={12} /> Last Commit
            </span>
            <strong>
              {formatRelativeTime(selectedWatcher.mirror.headTimestamp)}
            </strong>
            <span
              className="watchers-stat-sub"
              title={selectedWatcher.mirror.headMessage || ""}
            >
              {selectedWatcher.mirror.headMessage || "—"}
            </span>
          </div>
          <div className="watchers-stat-card">
            <span className="watchers-stat-label">
              <HardDrive size={12} /> Mirror .git Size
            </span>
            <strong>{formatBytes(selectedWatcher.mirror.gitDirBytes)}</strong>
            <span className="watchers-stat-sub">
              Log: {formatBytes(selectedWatcher.logBytes)}
            </span>
          </div>
          <div className="watchers-stat-card">
            <span className="watchers-stat-label">
              <Activity size={12} /> Started
            </span>
            <strong>{formatRelativeTime(selectedWatcher.startedAt)}</strong>
            <span className="watchers-stat-sub">
              {formatAbsoluteTime(selectedWatcher.startedAt)}
            </span>
          </div>
        </div>

        <div className="watchers-meta-card">
          <h4>Configuration &amp; Paths</h4>
          <dl className="watchers-meta-dl">
            <dt>Repository</dt>
            <dd>
              <code>{selectedWatcher.repoRoot}</code>
              <button
                type="button"
                className="watchers-icon-copy"
                onClick={() => copyText("repo", selectedWatcher.repoRoot)}
                title="Copy path"
              >
                {copiedKey === "repo" ? <Check size={12} /> : <Copy size={12} />}
              </button>
            </dd>
            <dt>Push Target</dt>
            <dd>
              <code>{selectedWatcher.pushTarget}</code>
              <button
                type="button"
                className="watchers-icon-copy"
                onClick={() => copyText("push", selectedWatcher.pushTarget)}
                title="Copy push target"
              >
                {copiedKey === "push" ? <Check size={12} /> : <Copy size={12} />}
              </button>
            </dd>
            <dt>Mirror Directory</dt>
            <dd>
              <code>{selectedWatcher.mirrorDir}</code>
              <button
                type="button"
                className="watchers-icon-copy"
                onClick={() => copyText("mirror", selectedWatcher.mirrorDir)}
                title="Copy mirror path"
              >
                {copiedKey === "mirror" ? (
                  <Check size={12} />
                ) : (
                  <Copy size={12} />
                )}
              </button>
            </dd>
            <dt>Log File</dt>
            <dd>
              <code>{selectedWatcher.logFile}</code>
              <button
                type="button"
                className="watchers-icon-copy"
                onClick={() => copyText("log", selectedWatcher.logFile)}
                title="Copy log path"
              >
                {copiedKey === "log" ? <Check size={12} /> : <Copy size={12} />}
              </button>
            </dd>
          </dl>
        </div>

        <div className="watchers-logs-card">
          <div className="watchers-logs-header">
            <div className="watchers-logs-title">
              <FileText size={13} />
              <strong>Daemon Log</strong>
              {logs && (
                <span className="watchers-logs-meta">
                  {logs.exists
                    ? `${logs.lines.length} of ${logs.totalLines} lines · ${formatBytes(logs.sizeBytes)}`
                    : "No log file yet"}
                </span>
              )}
            </div>
            <div className="watchers-logs-controls">
              <select
                value={logLineLimit}
                onChange={(e) => setLogLineLimit(Number(e.target.value))}
                aria-label="Log line limit"
              >
                <option value={50}>Last 50</option>
                <option value={200}>Last 200</option>
                <option value={500}>Last 500</option>
              </select>
              <label className="watchers-autorefresh-toggle">
                <input
                  type="checkbox"
                  checked={autoTail}
                  onChange={(e) => setAutoTail(e.target.checked)}
                />
                <span>Tail</span>
              </label>
              <button
                type="button"
                className="btn ghost sm"
                onClick={() =>
                  loadLogs(selectedWatcher.id, logLineLimit, false)
                }
                disabled={logsLoading}
                title="Refresh log"
              >
                <RefreshCw size={12} className={logsLoading ? "spin" : ""} />
              </button>
              <button
                type="button"
                className="btn ghost sm"
                onClick={() =>
                  copyText(
                    "logs",
                    (logs?.lines ?? []).map(stripAnsi).join("\n"),
                  )
                }
                disabled={!logs?.lines.length}
                title="Copy visible log lines"
              >
                {copiedKey === "logs" ? (
                  <Check size={12} />
                ) : (
                  <Copy size={12} />
                )}
              </button>
            </div>
          </div>
          <pre ref={logPreRef} className="watchers-logs-pre">
            {logsLoading && !logs
              ? "Loading log..."
              : logs?.lines.length
                ? logs.lines.map((line, i) => renderLogLine(line, i))
                : "(No log output yet)"}
          </pre>
        </div>
      </div>
    ) : (
      <div className="watchers-empty-detail">
        <Radio size={28} />
        <h3>Filesystem Watcher Management</h3>
        <p>
          Select a watcher from the list to inspect its mirror status, flush or
          stop the daemon, and tail its logs — or start a new watcher for{" "}
          <code>{data?.repoName || snapshot.name}</code>.
        </p>
        {binariesReady && (
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              setShowCreateForm(true);
              setFormError("");
            }}
          >
            <Plus size={14} /> Start New Watcher
          </button>
        )}
      </div>
    ),
  };

  return (
    <div className="watchers-workspace">
      <DockWorkspace
        panels={[listPanel, detailPanel]}
        storageKey="gitscope-watchers-dock-v1"
        defaultLayout={createDefaultWatchersLayout}
        presets={watchersPresets}
      />
    </div>
  );
}
