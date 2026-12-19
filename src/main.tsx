import { useState, useEffect, useRef, useMemo } from "react";
import { createRoot } from "react-dom/client";
import {
  GitBranch,
  GitCommitHorizontal,
  GitCompareArrows,
  GitFork,
  GitPullRequest,
  Search,
  TerminalSquare,
  FlaskConical,
  FolderGit2,
  FolderOpen,
  ChevronDown,
  Plus,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  ArrowLeftRight,
  Boxes,
  Download,
  Upload,
  Check,
  X,
  FileCode2,
  FileText,
  BarChart3,
  Tag,
  LoaderCircle,
  RefreshCw,
  CloudDownload,
  Info,
  Copy,
  Filter,
  Globe,
  History,
  MessageSquareText,
  Palette,
  Radio,
  Settings2,
  Sparkles,
} from "lucide-react";
import { registerSW } from "virtual:pwa-register";
import { isServerMode, rpc, rpcCancelable, useStore } from "./store";
import {
  ancestorCommits,
  filterCommitGraph,
  formatCompressionPct,
  formatMcsTooltip,
  parseMcsHeader,
} from "./algorithms";
import { requestLocalWorkspacePermission } from "./fs/registry";
import { ErrorBoundary } from "./ErrorBoundary";
import { AboutModal } from "./AboutModal";
import {
  ScopeActionsModal,
  type ScopeActionPreset,
} from "./ScopeActionsModal";
import { DockWorkspace, type DockPanelConfig } from "./DockWorkspace";
import {
  buildDiagnosticsReport,
  createLogger,
  formatError,
  installGlobalErrorHandlers,
} from "./logger";
import {
  isLinkableModal,
  parseUrlState,
  resolveCommitOid,
  syncBrowserUrl,
  type UrlState,
  type ViewName,
} from "./urlState";
import type {
  Snapshot,
  Detail,
  BranchComparison,
  WorkspaceSummary,
  CatalogRepo,
  ReviewComment,
  ReviewData,
  BlameLine,
} from "./types";
import {
  filterCommentsForDiffView,
  filterCommentsForSourceView,
  formatReviewSpan,
  normalizeReviewSessionName,
  reviewSessionRef,
} from "./review";
import Graph from "./Graph";
import { Code, Diff, type DiffHandle, type ReviewSelectionDraft } from "./Editor";
import { Changes, Terminal } from "./Panels";
import { Chat } from "./Chat";
import { Config } from "./Config";
import { Remotes } from "./Remotes";
import { Submodules } from "./SubmodulesTab";
import { GitHub } from "./GitHub";
import { Watchers } from "./Watchers";
import {
  GITSCOPE_THEME_CONFIG_KEY,
  fetchConfigSnapshot,
  resolveSettingValues,
} from "./configApi";
import { ReviewTab } from "./ReviewTab";
import { ChangedFilesTree } from "./FileTree";
import type { CreateChatSessionParams } from "./chatApi";
import {
  THEME_OPTIONS,
  initTheme,
  normalizeThemePreference,
  setThemePreference,
  useTheme,
  type ThemePreference,
} from "./theme";
import "./style.css";

initTheme();
const log = createLogger("ui");
installGlobalErrorHandlers("window");

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

const navigation = [
  ["History", GitBranch],
  ["Reviews", MessageSquareText],
  ["Working files", FileCode2],
  ["Remotes", Globe],
  ["Submodules", Boxes],
  ...(isServerMode ? ([["GitHub", GitPullRequest]] as const) : []),
  ["Terminal", TerminalSquare],
  ...(isServerMode
    ? ([
        ["Chat", Sparkles],
        ["Watchers", Radio],
      ] as const)
    : []),
  ["Config", Settings2],
] as const;

function App() {
  const {
    snapshot: s,
    selected,
    view,
    progress,
    reviewSessions,
    reviewComments,
    activeReviewSession,
    setSnapshot,
    select,
    setView,
    setReviewData,
    setActiveReviewSession,
  } = useStore();
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]),
    [busy, setBusy] = useState(true),
    [error, setError] = useState(""),
    [toast, setToast] = useState(""),
    [query, setQuery] = useState(""),
    [pathFilter, setPathFilter] = useState(""),
    [pathMatchedOids, setPathMatchedOids] = useState<Set<string> | null>(null),
    [pathFilterLoading, setPathFilterLoading] = useState(false),
    [historyMode, setHistoryMode] = useState<"all" | "branch" | "compare">(
      "all",
    ),
    [historyRef, setHistoryRef] = useState("HEAD"),
    [baseBranch, setBaseBranch] = useState(""),
    [compareBranch, setCompareBranch] = useState(""),
    [branchComparison, setBranchComparison] = useState<BranchComparison | null>(
      null,
    ),
    [compareLoading, setCompareLoading] = useState(false),
    [branchDiffActive, setBranchDiffActive] = useState(false),
    [viewerMode, setViewerMode] = useState<"diff" | "file">("diff"),
    [inspectorFilesView, setInspectorFilesView] = useState<"list" | "tree">(
      "list",
    ),
    [inspectorTab, setInspectorTab] = useState<"details" | "files" | "notes">(
      "details",
    ),
    [unchangedFile, setUnchangedFile] = useState<{
      path: string;
      content: string;
    } | null>(null),
    [diffChanges, setDiffChanges] = useState<{ count: number; current: number }>(
      { count: 0, current: 0 },
    ),
    [detail, setDetail] = useState<Detail | null>(null),
    [detailLoading, setDetailLoading] = useState(false),
    [diffPath, setDiffPath] = useState(""),
    [panelFile, setPanelFile] = useState(""),
    [modal, setModal] = useState(""),
    [scopeActionPreset, setScopeActionPreset] = useState<ScopeActionPreset>({
      tab: "untangle",
    }),
    [name, setName] = useState(""),
    [reviewNameInput, setReviewNameInput] = useState(""),
    [reviewBusy, setReviewBusy] = useState(false),
    [pendingChatLaunch, setPendingChatLaunch] =
      useState<CreateChatSessionParams | null>(null),
    [configInitialCategory, setConfigInitialCategory] = useState<
      "hooks" | undefined
    >(undefined),
    [showHistoryBlame, setShowHistoryBlame] = useState(false),
    [historyBlameLines, setHistoryBlameLines] = useState<BlameLine[]>([]),
    [historyBlameLoading, setHistoryBlameLoading] = useState(false),
    [navOpen, setNavOpen] = useState(false),
    [offline, setOffline] = useState(!navigator.onLine),
    [reconnect, setReconnect] = useState<{ id: string; name: string } | null>(
      null,
    ),
    [catalog, setCatalog] = useState<CatalogRepo[]>([]),
    [catalogLoading, setCatalogLoading] = useState(false),
    [catalogQuery, setCatalogQuery] = useState(""),
    [cloneUrl, setCloneUrl] = useState(""),
    [mountUrl, setMountUrl] = useState(""),
    [mountName, setMountName] = useState(""),
    [cloneShallow, setCloneShallow] = useState(true),
    [cloneTarget, setCloneTarget] = useState<"idb" | "local-fs">("idb"),
    [installPrompt, setInstallPrompt] =
      useState<BeforeInstallPromptEvent | null>(null),
    [installed, setInstalled] = useState(
      () =>
        window.matchMedia?.("(display-mode: standalone)").matches ||
        Boolean((navigator as any).standalone),
    ),
    [updateSW, setUpdateSW] = useState<(() => Promise<void>) | null>(null);
  const { preference: themePref, setTheme: handleThemeChange } = useTheme();
  const supportsLocalFs =
    typeof window !== "undefined" && "showDirectoryPicker" in window;
  const proxyBase = (import.meta as any).env?.VITE_GIT_PROXY_URL || "/git";
  const upload = useRef<HTMLInputElement>(null);
  const diffRef = useRef<DiffHandle>(null);
  const navMenuRef = useRef<HTMLDivElement>(null);
  const mounted = useRef(false);
  const hydrated = useRef(false);
  const applyingPopstate = useRef(false);
  const snapRef = useRef<Snapshot | null>(null);
  const workspacesRef = useRef<WorkspaceSummary[]>([]);
  const diffPathRef = useRef(diffPath);
  snapRef.current = s;
  workspacesRef.current = workspaces;
  diffPathRef.current = diffPath;

  const branchTargetOid = useMemo(() => {
    if (!s) return "";
    if (!historyRef || historyRef === "HEAD") return s.head;
    return s.branches.find((b) => b.name === historyRef)?.oid || s.head;
  }, [s, historyRef]);

  const sourceCommits = useMemo(() => {
    if (historyMode === "compare" && branchComparison) {
      return branchComparison.commits;
    }
    if (historyMode === "branch" && s) {
      return ancestorCommits(s.commits, branchTargetOid);
    }
    return s?.commits || [];
  }, [historyMode, branchComparison, s, branchTargetOid]);

  const displayedCommits = useMemo(() => {
    if (pathFilter.trim() && pathMatchedOids !== null) {
      return filterCommitGraph(sourceCommits, pathMatchedOids);
    }
    return sourceCommits;
  }, [sourceCommits, pathFilter, pathMatchedOids]);

  const compareBadges = useMemo(() => {
    if (historyMode !== "compare" || !branchComparison) return undefined;
    const map = new Map<
      string,
      { label: string; kind: "ahead" | "behind" | "base" }
    >();
    for (const oid of branchComparison.aheadOids) {
      map.set(oid, { label: branchComparison.compare, kind: "ahead" });
    }
    for (const oid of branchComparison.behindOids) {
      map.set(oid, { label: branchComparison.base, kind: "behind" });
    }
    if (branchComparison.mergeBase) {
      map.set(branchComparison.mergeBase, {
        label: "merge-base",
        kind: "base",
      });
    }
    return map;
  }, [historyMode, branchComparison]);

  const selectedCommit =
    sourceCommits.find((c) => c.oid === selected) ||
    s?.commits.find((c) => c.oid === selected);
  const matchedChanged = detail?.changed.find((f) => f.path === diffPath);
  const activeFile = matchedChanged
    ? { ...matchedChanged, hasDiff: true }
    : unchangedFile && unchangedFile.path === diffPath
      ? {
          path: unchangedFile.path,
          before: unchangedFile.content,
          after: unchangedFile.content,
          hasDiff: false,
        }
      : detail?.changed[0]
        ? { ...detail.changed[0], hasDiff: true }
        : null;
  const changed = activeFile;

  useEffect(() => {
    if (!navOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (
        navMenuRef.current &&
        !navMenuRef.current.contains(e.target as Node)
      ) {
        setNavOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setNavOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [navOpen]);

  function buildUrlState(overrides: Partial<UrlState> = {}): UrlState {
    const nextView = (overrides.view ?? view) as ViewName;
    const nextWs = "ws" in overrides ? overrides.ws : s?.id;
    const nextRepo =
      "repo" in overrides
        ? overrides.repo
        : s?.backend === "http-fs"
          ? s.httpMount?.url
          : undefined;
    const nextModal =
      "modal" in overrides
        ? overrides.modal
        : isLinkableModal(modal)
          ? modal
          : undefined;
    const nextCommit =
      "commit" in overrides
        ? overrides.commit
        : nextView === "History"
          ? selected || undefined
          : undefined;
    const nextRef =
      "ref" in overrides
        ? overrides.ref
        : nextView === "History" && historyMode === "branch"
          ? historyRef || "HEAD"
          : undefined;
    const nextBase =
      "base" in overrides
        ? overrides.base
        : nextView === "History" && historyMode === "compare"
          ? baseBranch || undefined
          : undefined;
    const nextHead =
      "head" in overrides
        ? overrides.head
        : nextView === "History" && historyMode === "compare"
          ? compareBranch || undefined
          : undefined;
    const nextPath =
      "path" in overrides
        ? overrides.path
        : nextView === "History"
          ? pathFilter.trim() || undefined
          : undefined;
    const nextFile =
      "file" in overrides
        ? overrides.file
        : nextView === "History"
          ? diffPath || undefined
          : nextView === "Working files"
            ? panelFile || undefined
            : undefined;
    const nextQ =
      "q" in overrides
        ? overrides.q
        : nextView === "History"
          ? query || undefined
          : undefined;
    return {
      ws: nextWs,
      repo: nextRepo,
      view: nextView,
      commit: nextCommit,
      ref: nextRef,
      base: nextBase,
      head: nextHead,
      path: nextPath,
      file: nextFile,
      q: nextQ,
      modal: nextModal,
    };
  }

  function commitUrl(
    overrides: Partial<UrlState>,
    mode: "push" | "replace" = "push",
  ) {
    if (!hydrated.current || applyingPopstate.current) return;
    const next = buildUrlState(overrides);
    const updated = syncBrowserUrl(next, mode);
    if (updated) {
      log.debug(`URL ${mode}`, { url: updated });
    }
  }

  function applyUrlStateToSnapshot(snap: Snapshot, urlState: UrlState) {
    const rawView: ViewName = urlState.view || "History";
    const nextView: ViewName = rawView === "Hooks" ? "Config" : rawView;
    if (rawView === "Hooks") {
      setConfigInitialCategory("hooks");
    }
    const resolvedCommit =
      resolveCommitOid(snap.commits, urlState.commit) || snap.head;
    const branchNames = new Set(snap.branches.map((b) => b.name));
    const hasCompare =
      nextView === "History" &&
      Boolean(
        urlState.base &&
          urlState.head &&
          branchNames.has(urlState.base) &&
          branchNames.has(urlState.head),
      );
    const hasBranchRef =
      !hasCompare &&
      nextView === "History" &&
      Boolean(
        urlState.ref &&
          (urlState.ref === "HEAD" || branchNames.has(urlState.ref)),
      );
    const resolvedRef = hasBranchRef ? urlState.ref! : "HEAD";
    const resolvedBase = hasCompare ? urlState.base! : "";
    const resolvedHead = hasCompare ? urlState.head! : "";
    const resolvedPath = nextView === "History" ? urlState.path || "" : "";

    setView(nextView);
    setModal(urlState.modal || "");
    setQuery(nextView === "History" ? urlState.q || "" : "");
    setPathFilter(resolvedPath);
    setHistoryMode(hasCompare ? "compare" : hasBranchRef ? "branch" : "all");
    setHistoryRef(resolvedRef);
    setBaseBranch(resolvedBase);
    setCompareBranch(resolvedHead);
    setBranchDiffActive(false);
    select(resolvedCommit);
    setDiffPath(nextView === "History" ? urlState.file || "" : "");
    setPanelFile(nextView === "Working files" ? urlState.file || "" : "");
    return {
      ws: snap.id,
      view: nextView,
      commit: nextView === "History" ? resolvedCommit || undefined : undefined,
      ref: hasBranchRef ? resolvedRef : undefined,
      base: hasCompare ? resolvedBase : undefined,
      head: hasCompare ? resolvedHead : undefined,
      path: resolvedPath || undefined,
      file:
        nextView === "History" || nextView === "Working files"
          ? urlState.file || undefined
          : undefined,
      q: nextView === "History" ? urlState.q || undefined : undefined,
      modal: urlState.modal,
    } satisfies UrlState;
  }

  function openModal(next: string) {
    const prevLinkable = isLinkableModal(modal);
    const nextLinkable = isLinkableModal(next);
    setModal(next);
    setNavOpen(false);
    if (prevLinkable || nextLinkable) {
      commitUrl({ modal: nextLinkable ? next : undefined }, "push");
    }
  }

  function openUntangleModal(init: {
    mode: "untangle" | "rebase";
    target?: string;
    base?: string;
    branch?: string;
    onto?: string;
  }) {
    setScopeActionPreset({
      tab: init.mode,
      target: init.target,
      base: init.base,
      branch: init.branch,
      onto: init.onto,
    });
    openModal("untangle-rebase");
  }

  function openMcsModal(
    init: {
      action?: "derive" | "verify" | "split" | "rm";
      target?: string;
      base?: string;
      force?: boolean;
    } = {},
  ) {
    setScopeActionPreset({
      tab: "mcs",
      mcsAction: init.action || "derive",
      target: init.target,
      base: init.base,
    });
    openModal("mcs");
  }

  async function handleSwitchBranch(branchName: string) {
    const target = branchName.trim();
    if (!target || target === s?.branch) return;
    const res = await run("checkout", target);
    if (res) {
      setToast(`Switched to branch “${target}”.`);
    }
  }

  function handleScopeActionComplete(nextSnap: Snapshot, toastMsg: string) {
    setSnapshot(nextSnap);
    if (
      !selected ||
      !nextSnap.commits.some((c) => c.oid === selected)
    ) {
      select(nextSnap.head);
      if (view === "History") {
        commitUrl({ commit: nextSnap.head || undefined }, "replace");
      }
    } else {
      void refreshSelectedDetailNotes();
    }
    setToast(toastMsg);
  }

  function copyErrorDiagnostics() {
    const report = buildDiagnosticsReport({
      error,
      view,
      workspace: s
        ? {
            id: s.id,
            name: s.name,
            backend: s.backend,
            branch: s.branch,
            head: s.head,
            commits: s.commits.length,
          }
        : null,
    });
    navigator.clipboard
      ?.writeText(report)
      .then(() => setToast("Diagnostics copied to clipboard."))
      .catch(() => {
        console.info("[GitScope:diagnostics]\n" + report);
        setToast("Clipboard unavailable — diagnostics written to console.");
      });
  }

  async function refresh() {
    const snap = await rpc<Snapshot>("snapshot");
    setSnapshot(snap);
    return snap;
  }
  async function run(method: string, ...args: any[]) {
    return runWithOptions(method, args);
  }
  async function runWithOptions(
    method: string,
    args: any[],
    opts?: { preserveUrl?: UrlState; urlMode?: "push" | "replace" },
  ) {
    setBusy(true);
    setError("");
    try {
      const result = await rpc(method, ...args);
      const snap = result?.commits ? result : await refresh();
      if (result?.commits) setSnapshot(result);
      if (
        [
          "open",
          "openLocalDirectory",
          "openHttpRepo",
          "cloneRemote",
          "create",
          "demo",
          "import",
        ].includes(method)
      ) {
        localStorage.setItem("gitscope-active", snap.id);
        setReconnect(null);
        setWorkspaces(await rpc("list"));
        if (opts?.preserveUrl) {
          const canonical = applyUrlStateToSnapshot(snap, opts.preserveUrl);
          if (opts.urlMode) {
            syncBrowserUrl(canonical, opts.urlMode);
          }
        } else {
          select(snap.head);
          setHistoryMode("all");
          setBaseBranch("");
          setCompareBranch("");
          setBranchComparison(null);
          setBranchDiffActive(false);
          setPathFilter("");
          setPathMatchedOids(null);
          setDiffPath("");
          setPanelFile("");
          setQuery("");
          setView("History");
          commitUrl(
            {
              ws: snap.id,
              repo:
                snap.backend === "http-fs" ? snap.httpMount?.url : undefined,
              view: "History",
              commit: snap.head || undefined,
              base: undefined,
              head: undefined,
              path: undefined,
              file: undefined,
              q: undefined,
              modal: undefined,
            },
            opts?.urlMode || "push",
          );
        }
        log.info(`Workspace ready (${method})`, {
          id: snap.id,
          name: snap.name,
          backend: snap.backend,
          branch: snap.branch,
          commits: snap.commits.length,
        });
      } else if (["commit", "merge", "terminal", "checkout"].includes(method)) {
        select(snap.head);
        if (view === "History") {
          commitUrl({ commit: snap.head || undefined }, "replace");
        }
      }
      return result;
    } catch (e: any) {
      const msg = e?.message || String(e);
      if (msg.startsWith("PERMISSION_REQUIRED:")) {
        const [, recId, ...rest] = msg.split(":");
        log.warn("Local folder permission required", { id: recId });
        setReconnect({ id: recId, name: rest.join(":") || "local folder" });
      } else {
        log.error(`Action failed: ${method}`, formatError(e));
        setError(msg);
      }
      return undefined;
    } finally {
      setBusy(false);
    }
  }
  async function openLocalFolder() {
    if (!supportsLocalFs) {
      setError(
        "Direct local folder access requires a Chromium browser (Chrome, Edge, or Brave).",
      );
      return;
    }
    try {
      const handle = await (window as any).showDirectoryPicker({
        mode: "readwrite",
      });
      setBusy(true);
      setError("");
      try {
        const snap = await rpc<Snapshot>(
          "openLocalDirectory",
          handle,
          handle.name,
          "readwrite",
          false,
        );
        setSnapshot(snap);
        localStorage.setItem("gitscope-active", snap.id);
        setReconnect(null);
        select(snap.head);
        setHistoryMode("all");
        setBaseBranch("");
        setCompareBranch("");
        setBranchComparison(null);
        setBranchDiffActive(false);
        setPathFilter("");
        setPathMatchedOids(null);
        setDiffPath("");
        setPanelFile("");
        setQuery("");
        setView("History");
        setWorkspaces(await rpc("list"));
        commitUrl(
          {
            ws: snap.id,
            view: "History",
            commit: snap.head || undefined,
            base: undefined,
            head: undefined,
            path: undefined,
            file: undefined,
            q: undefined,
            modal: undefined,
          },
          "push",
        );
        log.info("Opened local directory workspace", {
          id: snap.id,
          name: snap.name,
        });
        setToast(`Opened "${snap.name}" directly from disk.`);
      } catch (err: any) {
        if (err?.message?.startsWith("NOT_A_GIT_REPO:")) {
          if (
            confirm(
              `"${handle.name}" does not contain a .git folder yet. Initialize a new Git repository here?`,
            )
          ) {
            const snap = await rpc<Snapshot>(
              "openLocalDirectory",
              handle,
              handle.name,
              "readwrite",
              true,
            );
            setSnapshot(snap);
            localStorage.setItem("gitscope-active", snap.id);
            setReconnect(null);
            select(snap.head);
            setHistoryMode("all");
            setBaseBranch("");
            setCompareBranch("");
            setBranchComparison(null);
            setBranchDiffActive(false);
            setPathFilter("");
            setPathMatchedOids(null);
            setDiffPath("");
            setPanelFile("");
            setQuery("");
            setView("History");
            setWorkspaces(await rpc("list"));
            commitUrl(
              {
                ws: snap.id,
                view: "History",
                commit: snap.head || undefined,
                base: undefined,
                head: undefined,
                path: undefined,
                file: undefined,
                q: undefined,
                modal: undefined,
              },
              "push",
            );
            log.info("Initialized Git repository in local folder", {
              id: snap.id,
              name: snap.name,
            });
            setToast(`Initialized Git repository in "${snap.name}".`);
          }
        } else {
          log.error("Failed to open local directory", formatError(err));
          setError(err?.message || String(err));
        }
      } finally {
        setBusy(false);
      }
    } catch (e: any) {
      if (e?.name !== "AbortError") {
        log.error("Directory picker failed", formatError(e));
        setError(e?.message || String(e));
      }
    }
  }
  async function openCloneModal() {
    openModal("clone");
    setError("");
    if (catalog.length) return;
    setCatalogLoading(true);
    try {
      const repos = await rpc<CatalogRepo[]>("catalog", proxyBase);
      setCatalog(repos);
    } catch (e: any) {
      log.error("Failed to load repository catalog", formatError(e));
      setError(
        e?.message || "Unable to load SimiaCryptus repository catalog.",
      );
    } finally {
      setCatalogLoading(false);
    }
  }
  async function startClone(url: string, repoName?: string) {
    let dirHandle: FileSystemDirectoryHandle | undefined;
    if (cloneTarget === "local-fs") {
      if (!supportsLocalFs) {
        setError("Local folder cloning requires Chrome, Edge, or Brave.");
        return;
      }
      try {
        dirHandle = await (window as any).showDirectoryPicker({
          mode: "readwrite",
        });
      } catch (e: any) {
        if (e?.name !== "AbortError") setError(e?.message || String(e));
        return;
      }
    }
    const res = await run("cloneRemote", {
      url,
      name: repoName,
      proxyBase,
      depth: cloneShallow ? 50 : undefined,
      singleBranch: cloneShallow,
      dirHandle,
    });
    if (res) {
      setModal("");
      setCloneUrl("");
      setToast(
        `Cloned "${res.name}" into ${cloneTarget === "local-fs" ? "local folder" : "browser storage"}.`,
      );
    }
  }
  async function reconnectLocalFolder() {
    if (!reconnect) return;
    try {
      const perm = await requestLocalWorkspacePermission(
        reconnect.id,
        "readwrite",
      );
      if (perm === "granted") {
        const res = await run("open", reconnect.id);
        if (res) setToast(`Reconnected to "${reconnect.name}".`);
      } else {
        setError(`Permission to access "${reconnect.name}" was not granted.`);
      }
    } catch (e: any) {
      setError(e?.message || String(e));
    }
  }
  async function mountHttpRepo(url: string, displayName?: string) {
    const trimmed = url.trim();
    if (!trimmed) return;
    log.info("Mounting HTTP repository", { url: trimmed });
    const res = await runWithOptions("openHttpRepo", [
      trimmed,
      displayName?.trim() || undefined,
    ]);
    if (res) {
      setModal("");
      setMountUrl("");
      setMountName("");
      setToast(`Mounted "${res.name}" over HTTP (read-only).`);
    }
  }
  useEffect(() => {
    if (mounted.current) return;
    mounted.current = true;
    const initialUrl = parseUrlState(window.location.search);
    log.info("GitScope starting", {
      url: window.location.href,
      initialUrl,
      online: navigator.onLine,
      supportsLocalFs,
    });
    (async () => {
      try {
        const all = await rpc<WorkspaceSummary[]>("list");
        setWorkspaces(all);
        if (!isServerMode && initialUrl.repo) {
          await runWithOptions("openHttpRepo", [initialUrl.repo], {
            preserveUrl: initialUrl,
            urlMode: "replace",
          });
          hydrated.current = true;
          return;
        }
        const remembered = localStorage.getItem("gitscope-active");
        const fromUrl = initialUrl.ws
          ? all.find((w) => w.id === initialUrl.ws)
          : undefined;
        if (initialUrl.ws && !fromUrl) {
          log.warn("Workspace from URL not found in local registry", {
            requestedWs: initialUrl.ws,
            available: all.map((w) => w.id),
          });
        }
        const targetId =
          fromUrl?.id ||
          all.find((w) => w.id === remembered)?.id ||
          all[0]?.id;
        if (targetId) {
          await runWithOptions("open", [targetId], {
            preserveUrl: initialUrl,
            urlMode: "replace",
          });
        } else {
          await runWithOptions("demo", [], {
            preserveUrl: initialUrl,
            urlMode: "replace",
          });
        }
        hydrated.current = true;
      } catch (e: any) {
        log.error("Failed to bootstrap workspace", formatError(e));
        setError(e.message);
        setBusy(false);
        hydrated.current = true;
      }
    })();
    const onPopState = () => {
      const next = parseUrlState(window.location.search);
      log.info("Browser history navigation (popstate)", { next });
      applyingPopstate.current = true;
      const currentSnap = snapRef.current;
      const targetWs =
        next.ws &&
        next.ws !== currentSnap?.id &&
        workspacesRef.current.some((w) => w.id === next.ws)
          ? next.ws
          : null;
      if (targetWs) {
        runWithOptions("open", [targetWs], { preserveUrl: next }).finally(
          () => {
            applyingPopstate.current = false;
          },
        );
      } else {
        if (currentSnap) {
          applyUrlStateToSnapshot(currentSnap, next);
        } else {
          setView(next.view || "History");
          setModal(next.modal || "");
        }
        applyingPopstate.current = false;
      }
    };
    const update = () => {
      log.info("Network connectivity changed", { online: navigator.onLine });
      setOffline(!navigator.onLine);
    };
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      log.debug("PWA install prompt available");
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      log.info("PWA installed");
      setInstallPrompt(null);
      setInstalled(true);
      setToast("GitScope installed on this device.");
    };
    if (!isServerMode) {
      const applyUpdate = registerSW({
        onNeedRefresh() {
          log.info("Service worker update available");
          setUpdateSW(() => () => applyUpdate(true));
        },
        onOfflineReady() {
          log.info("GitScope is ready offline.");
        },
        onRegisterError(err) {
          log.warn("Service worker registration failed", formatError(err));
        },
      });
      window.addEventListener("beforeinstallprompt", onBeforeInstall);
      window.addEventListener("appinstalled", onAppInstalled);
    }
    window.addEventListener("popstate", onPopState);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      if (!isServerMode) {
        window.removeEventListener("beforeinstallprompt", onBeforeInstall);
        window.removeEventListener("appinstalled", onAppInstalled);
      }
    };
  }, []);
  useEffect(() => {
    if (!isServerMode) return;
    let cancelled = false;
    fetchConfigSnapshot()
      .then((snap) => {
        if (cancelled) return;
        const resolved = resolveSettingValues(
          snap.entries,
          GITSCOPE_THEME_CONFIG_KEY,
        );
        const configured = normalizeThemePreference(resolved.effectiveValue);
        if (configured) {
          setThemePreference(configured, { persist: false });
        }
      })
      .catch((err) => {
        log.debug(
          "Could not read gitscope.theme from git config",
          formatError(err),
        );
      });
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => {
    if (historyMode !== "compare" || !s || !baseBranch || !compareBranch) {
      setBranchComparison(null);
      setCompareLoading(false);
      return;
    }
    let valid = true;
    setCompareLoading(true);
    const req = rpcCancelable<BranchComparison>(
      "compareBranches",
      baseBranch,
      compareBranch,
    );
    req.promise
      .then((res) => {
        if (!valid) return;
        setBranchComparison(res);
        setCompareLoading(false);
        if (
          res.commits.length &&
          !res.commits.some((c) => c.oid === selected)
        ) {
          select(res.aheadOids[0] || res.commits[0].oid);
        }
      })
      .catch((e) => {
        if (!valid) return;
        setCompareLoading(false);
        setError(e.message);
      });
    return () => {
      valid = false;
      req.cancel();
    };
  }, [historyMode, baseBranch, compareBranch, s?.id, s?.head]);

  useEffect(() => {
    const trimmed = pathFilter.trim();
    if (!trimmed || !s) {
      setPathMatchedOids(null);
      setPathFilterLoading(false);
      return;
    }
    let valid = true;
    setPathFilterLoading(true);
    const oids = sourceCommits.map((c) => c.oid);
    const req = rpcCancelable<string[]>("filterCommitsByPath", trimmed, oids);
    req.promise
      .then((matched) => {
        if (!valid) return;
        const set = new Set(matched);
        setPathMatchedOids(set);
        setPathFilterLoading(false);
        if (matched.length && !set.has(selected)) {
          select(matched[0]);
        }
      })
      .catch((e) => {
        if (!valid) return;
        setPathFilterLoading(false);
        setError(e.message);
      });
    return () => {
      valid = false;
      req.cancel();
    };
  }, [pathFilter, sourceCommits, s?.id]);

  useEffect(() => {
    if (!s) {
      setDetailLoading(false);
      return;
    }
    const useBranchDiff =
      branchDiffActive && historyMode === "compare" && branchComparison;
    const targetOid = useBranchDiff ? branchComparison.compareOid : selected;
    const compareAgainst = useBranchDiff
      ? branchComparison.mergeBase || branchComparison.baseOid
      : undefined;
    if (!targetOid) {
      setDetailLoading(false);
      return;
    }
    let valid = true;
    let fileReq: { cancel: () => void } | null = null;
    const started = performance.now();
    setDetail(null);
    setUnchangedFile(null);
    setDetailLoading(true);
    const req = rpcCancelable<Detail>("detail", targetOid, compareAgainst);
    req.promise
      .then((d) => {
        if (!valid) return;
        setDetail(d);
        const curPath = diffPathRef.current;
        if (curPath && d.changed.some((f) => f.path === curPath)) {
          setUnchangedFile(null);
          setDetailLoading(false);
        } else if (curPath) {
          const check = rpcCancelable<{ exists: boolean; content: string }>(
            "fileAtCommit",
            curPath,
            targetOid,
          );
          fileReq = check;
          check.promise
            .then((res) => {
              if (!valid) return;
              if (res.exists) {
                setUnchangedFile({ path: curPath, content: res.content });
                setViewerMode("file");
              } else {
                setUnchangedFile(null);
                setDiffPath(d.changed[0]?.path || "");
              }
              setDetailLoading(false);
            })
            .catch(() => {
              if (!valid) return;
              setUnchangedFile(null);
              setDiffPath(d.changed[0]?.path || "");
              setDetailLoading(false);
            });
        } else {
          setUnchangedFile(null);
          setDiffPath(d.changed[0]?.path || "");
          setDetailLoading(false);
        }
        const elapsedMs = Math.round(performance.now() - started);
        if (elapsedMs > 500) {
          log.info("Commit detail loaded in UI", {
            selected: targetOid.slice(0, 7),
            changed: d.changed.length,
            elapsedMs,
          });
        }
      })
      .catch((e) => {
        log.error("Failed to load commit detail", {
          selected: targetOid,
          compareAgainst,
          error: formatError(e),
        });
        if (valid) {
          setDetailLoading(false);
          setError(e.message);
        }
      });
    return () => {
      valid = false;
      req.cancel();
      fileReq?.cancel();
    };
  }, [
    selected,
    s,
    branchDiffActive,
    historyMode,
    branchComparison,
  ]);
  const lastReviewWorkspaceRef = useRef<string>("");
  useEffect(() => {
    if (!s?.id) {
      setReviewData({ sessions: [], comments: [] });
      setActiveReviewSession(null);
      lastReviewWorkspaceRef.current = "";
      return;
    }
    let active = true;
    const wsId = s.id;
    const workspaceChanged = lastReviewWorkspaceRef.current !== wsId;
    lastReviewWorkspaceRef.current = wsId;
    const req = rpcCancelable<ReviewData>("listReviews");
    req.promise
      .then((data) => {
        if (!active) return;
        setReviewData(data);
        if (workspaceChanged) {
          let stored: string | null = null;
          try {
            stored = sessionStorage.getItem(`gitscope:review:${wsId}`);
          } catch {}
          if (stored && data.sessions.some((rs) => rs.name === stored)) {
            setActiveReviewSession(stored);
          } else {
            setActiveReviewSession(null);
          }
        }
      })
      .catch((e) => {
        log.warn("Failed to load review sessions", formatError(e));
      });
    return () => {
      active = false;
      req.cancel();
    };
  }, [s?.id, s?.head]);

  const activateReviewSession = (sessionName: string | null) => {
    setActiveReviewSession(sessionName);
    if (s?.id) {
      try {
        if (sessionName) {
          sessionStorage.setItem(`gitscope:review:${s.id}`, sessionName);
        } else {
          sessionStorage.removeItem(`gitscope:review:${s.id}`);
        }
      } catch {}
    }
  };

  const refreshSelectedDetailNotes = async () => {
    const useBranchDiff =
      branchDiffActive && historyMode === "compare" && branchComparison;
    const targetOid = useBranchDiff ? branchComparison.compareOid : selected;
    const compareAgainst = useBranchDiff
      ? branchComparison.mergeBase || branchComparison.baseOid
      : undefined;
    if (!targetOid) return;
    try {
      const updated = await rpc<Detail>("detail", targetOid, compareAgainst);
      setDetail(updated);
    } catch {}
  };

  const startReview = async (rawName: string) => {
    setError("");
    setReviewBusy(true);
    try {
      const normalized = normalizeReviewSessionName(rawName);
      const data = await rpc<ReviewData>("startReviewSession", normalized);
      setReviewData(data);
      activateReviewSession(normalized);
      setReviewNameInput("");
      setModal("");
      setToast(`Review session “${normalized}” active (${reviewSessionRef(normalized)}).`);
      void refreshSelectedDetailNotes();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setReviewBusy(false);
    }
  };

  const historyReviewTargetOid =
    branchDiffActive && historyMode === "compare" && branchComparison
      ? branchComparison.compareOid
      : selectedCommit?.oid || "";
  const historyReviewOriginalOid =
    branchDiffActive && historyMode === "compare" && branchComparison
      ? branchComparison.mergeBase || branchComparison.baseOid
      : selectedCommit?.parents[0] || "";

  const isHistorySourceView = Boolean(
    changed &&
      !(viewerMode === "diff" && changed.hasDiff) &&
      !(changed.hasDiff && !changed.after && changed.before),
  );

  useEffect(() => {
    if (
      !showHistoryBlame ||
      !isHistorySourceView ||
      !historyReviewTargetOid ||
      !changed?.path
    ) {
      setHistoryBlameLines([]);
      setHistoryBlameLoading(false);
      return;
    }
    let active = true;
    setHistoryBlameLoading(true);
    const req = rpcCancelable<BlameLine[]>(
      "blame",
      changed.path,
      historyReviewTargetOid,
    );
    req.promise
      .then((lines) => {
        if (!active) return;
        setHistoryBlameLines(lines);
        setHistoryBlameLoading(false);
      })
      .catch((e) => {
        log.warn("Failed to load blame for history file", formatError(e));
        if (!active) return;
        setHistoryBlameLines([]);
        setHistoryBlameLoading(false);
      });
    return () => {
      active = false;
      req.cancel();
    };
  }, [
    showHistoryBlame,
    isHistorySourceView,
    historyReviewTargetOid,
    changed?.path,
  ]);

  const historySourceReviewComments = useMemo(
    () =>
      filterCommentsForSourceView(reviewComments, {
        commitOid: historyReviewTargetOid,
        path: changed?.path || "",
        activeSession: activeReviewSession,
      }),
    [reviewComments, historyReviewTargetOid, changed?.path, activeReviewSession],
  );

  const historyDiffReviewComments = useMemo(
    () =>
      filterCommentsForDiffView(reviewComments, {
        modifiedCommitOid: historyReviewTargetOid,
        originalCommitOid: historyReviewOriginalOid,
        path: changed?.path || "",
        activeSession: activeReviewSession,
      }),
    [
      reviewComments,
      historyReviewTargetOid,
      historyReviewOriginalOid,
      changed?.path,
      activeReviewSession,
    ],
  );

  const handleAddHistoryReviewComment = async (
    draft: ReviewSelectionDraft & { body: string },
  ) => {
    if (!activeReviewSession || !historyReviewTargetOid || !changed?.path) return;
    setError("");
    try {
      const data = await rpc<ReviewData>("addReviewComment", {
        session: activeReviewSession,
        commitOid: historyReviewTargetOid,
        path: changed.path,
        startLine: draft.startLine,
        startColumn: draft.startColumn,
        endLine: draft.endLine,
        endColumn: draft.endColumn,
        side: draft.side,
        selectedText: draft.selectedText,
        body: draft.body,
      });
      setReviewData(data);
      void refreshSelectedDetailNotes();
    } catch (e: any) {
      setError(e.message);
      throw e;
    }
  };

  const handleUpdateReviewComment = async (
    comment: ReviewComment,
    body: string,
  ) => {
    setError("");
    try {
      const data = await rpc<ReviewData>("updateReviewComment", {
        session: comment.session,
        commitOid: comment.commitOid,
        commentId: comment.id,
        body,
      });
      setReviewData(data);
      void refreshSelectedDetailNotes();
    } catch (e: any) {
      setError(e.message);
      throw e;
    }
  };

  const handleDeleteReviewComment = async (comment: ReviewComment) => {
    setError("");
    try {
      const data = await rpc<ReviewData>("deleteReviewComment", {
        session: comment.session,
        commitOid: comment.commitOid,
        commentId: comment.id,
      });
      setReviewData(data);
      void refreshSelectedDetailNotes();
    } catch (e: any) {
      setError(e.message);
      throw e;
    }
  };

  const jumpToReviewComment = (comment: ReviewComment) => {
    setModal("");
    if (view !== "History") {
      setView("History");
    }
    setBranchDiffActive(false);
    setUnchangedFile(null);
    setDiffPath(comment.path);
    select(comment.commitOid);
    if (comment.side === "original") {
      setViewerMode("diff");
    }
    commitUrl(
      { view: "History", commit: comment.commitOid, file: comment.path },
      "push",
    );
  };
  useEffect(() => {
    if (s?.backend !== "local-fs" && s?.backend !== "server") return;
    const onFocus = () => {
      if (document.visibilityState === "visible" && !busy) {
        log.debug("Window became visible, refreshing workspace", {
          backend: s.backend,
        });
        rpc<Snapshot>("refresh")
          .then((snap) => setSnapshot(snap))
          .catch((e) =>
            log.warn("Background workspace refresh failed", formatError(e)),
          );
      }
    };
    document.addEventListener("visibilitychange", onFocus);
    return () => document.removeEventListener("visibilitychange", onFocus);
  }, [s?.id, s?.backend, busy]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 5000);
    return () => clearTimeout(t);
  }, [toast]);
  async function backup() {
    setBusy(true);
    try {
      const bytes = await rpc<Uint8Array>("export");
      const url = URL.createObjectURL(
        new Blob([new Uint8Array(bytes).buffer], { type: "application/zip" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = (s?.name || "workspace") + ".gitscope.zip";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setToast("Backup exported with Git history and working files.");
      log.info("Exported workspace backup", {
        workspace: s?.name,
        bytes: bytes.byteLength,
      });
    } catch (e: any) {
      log.error("Backup export failed", formatError(e));
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function importZip(file: File) {
    log.info("Importing ZIP archive", { name: file.name, size: file.size });
    const result = await run(
      "import",
      new Uint8Array(await file.arrayBuffer()),
      file.name.replace(/\.(gitscope\.)?zip$/i, ""),
    );
    if (result) setToast("Imported into a new local workspace.");
  }
  function go(v: string) {
    log.debug("Switching view", { from: view, to: v });
    setView(v);
    setModal("");
    setNavOpen(false);
    setPanelFile("");
    commitUrl(
      {
        view: v as ViewName,
        commit: v === "History" ? selected || undefined : undefined,
        base:
          v === "History" && historyMode === "compare"
            ? baseBranch || undefined
            : undefined,
        head:
          v === "History" && historyMode === "compare"
            ? compareBranch || undefined
            : undefined,
        path: v === "History" ? pathFilter.trim() || undefined : undefined,
        file: v === "History" ? diffPath || undefined : undefined,
        q: v === "History" ? query || undefined : undefined,
        modal: undefined,
      },
      "push",
    );
  }
  function selectCommit(oid: string) {
    setBranchDiffActive(false);
    select(oid);
    commitUrl({ view: "History", commit: oid }, "push");
  }
  function focusFileHistory(filePath: string) {
    const clean = filePath.trim();
    if (!clean) return;
    setView("History");
    setModal("");
    setNavOpen(false);
    setBranchDiffActive(false);
    setPathFilter(clean);
    setDiffPath(clean);
    commitUrl(
      {
        view: "History",
        path: clean,
        file: clean,
        modal: undefined,
      },
      "push",
    );
  }
  function switchHistoryMode(nextMode: "all" | "branch" | "compare") {
    if (!s) return;
    if (nextMode === "all") {
      setHistoryMode("all");
      setBranchDiffActive(false);
      commitUrl({ ref: undefined, base: undefined, head: undefined }, "push");
      return;
    }
    if (nextMode === "branch") {
      const validRef =
        historyRef === "HEAD" || s.branches.some((b) => b.name === historyRef)
          ? historyRef
          : "HEAD";
      setHistoryMode("branch");
      setHistoryRef(validRef);
      setBranchDiffActive(false);
      const targetOid =
        validRef === "HEAD"
          ? s.head
          : s.branches.find((b) => b.name === validRef)?.oid || s.head;
      const anc = ancestorCommits(s.commits, targetOid);
      if (anc.length && !anc.some((c) => c.oid === selected)) {
        select(anc[0].oid);
      }
      commitUrl(
        {
          ref: validRef,
          base: undefined,
          head: undefined,
          commit:
            anc.length && !anc.some((c) => c.oid === selected)
              ? anc[0].oid
              : selected || undefined,
        },
        "push",
      );
      return;
    }
    const defaultBase =
      baseBranch && s.branches.some((b) => b.name === baseBranch)
        ? baseBranch
        : s.branches.find((b) => b.name === s.branch)?.name ||
          s.branches[0]?.name ||
          "";
    const defaultCompare =
      compareBranch && s.branches.some((b) => b.name === compareBranch)
        ? compareBranch
        : s.branches.find((b) => b.name !== defaultBase)?.name || defaultBase;
    setHistoryMode("compare");
    setBaseBranch(defaultBase);
    setCompareBranch(defaultCompare);
    setBranchDiffActive(false);
    commitUrl(
      {
        ref: undefined,
        base: defaultBase || undefined,
        head: defaultCompare || undefined,
      },
      "push",
    );
  }
  const changes =
    s?.status.filter((x) => x.head !== x.work || x.work !== x.stage).length ||
    0;

  const isBranchDiffInspector =
    branchDiffActive && historyMode === "compare" && Boolean(branchComparison);
  const commitNotes = !isBranchDiffInspector ? detail?.notes || [] : [];
  const hasCommitNotes = commitNotes.length > 0;
  const effectiveInspectorTab =
    inspectorTab === "notes" && !hasCommitNotes ? "details" : inspectorTab;

  const renderInspectorTabs = () => (
    <div
      className="inspector-tabs"
      role="tablist"
      aria-label="Commit inspector tabs"
    >
      <button
        type="button"
        role="tab"
        aria-selected={effectiveInspectorTab === "details"}
        className={
          "inspector-tab " +
          (effectiveInspectorTab === "details" ? "active" : "")
        }
        onClick={() => setInspectorTab("details")}
      >
        Details
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={effectiveInspectorTab === "files"}
        className={
          "inspector-tab " +
          (effectiveInspectorTab === "files" ? "active" : "")
        }
        onClick={() => setInspectorTab("files")}
      >
        Files
        <span className="inspector-tab-count">
          {detailLoading ? "…" : (detail?.changed.length ?? 0)}
        </span>
      </button>
      {hasCommitNotes && (
        <button
          type="button"
          role="tab"
          aria-selected={effectiveInspectorTab === "notes"}
          className={
            "inspector-tab " +
            (effectiveInspectorTab === "notes" ? "active" : "")
          }
          onClick={() => setInspectorTab("notes")}
        >
          Notes
          {commitNotes.length > 1 && (
            <span className="inspector-tab-count">{commitNotes.length}</span>
          )}
        </button>
      )}
    </div>
  );

  const renderInspectorNotes = () => (
    <div className="inspector-notes">
      {commitNotes.map((note) => {
        const isMcs = note.ref === "mcs";
        const mcsMeta = isMcs ? parseMcsHeader(note.text) : null;
        const scriptHeight = isMcs
          ? `${Math.min(460, Math.max(200, note.text.split(/\r?\n/).length * 19 + 28))}px`
          : undefined;
        return (
          <div className="inspector-note-card" key={note.ref}>
            <div className="inspector-note-ref">
              <code>refs/notes/{note.ref}</code>
              {isMcs && (
                <span className="inspector-note-badges">
                  <span className="ref mcs-lang">bash</span>
                  {mcsMeta && (
                    <span
                      className="ref mcs"
                      title={formatMcsTooltip(mcsMeta)}
                    >
                      MCS {formatCompressionPct(mcsMeta.compressionPct)}
                    </span>
                  )}
                </span>
              )}
            </div>
            {isMcs ? (
              <div
                className="inspector-note-script"
                data-language="shell"
              >
                <Code
                  value={note.text}
                  path="mcs.sh"
                  readOnly
                  height={scriptHeight}
                />
              </div>
            ) : (
              <pre className="inspector-note-text">{note.text}</pre>
            )}
          </div>
        );
      })}
    </div>
  );

  const renderInspectorChangedFiles = () => {
    const items = detail?.changed || [];
    const onPickFile = (f: { path: string }) => {
      setUnchangedFile(null);
      setDiffPath(f.path);
      if (activeFile && !activeFile.hasDiff) {
        setViewerMode("diff");
      }
      commitUrl({ file: f.path }, "push");
    };
    return (
      <div className="inspector-files">
        <div className="inspector-files-header">
          <h4>
            CHANGED FILES{" "}
            <span>{detailLoading ? "…" : items.length}</span>
          </h4>
          <div
            className="segmented-toggle"
            role="group"
            aria-label="Changed files view mode"
          >
            <button
              type="button"
              className={inspectorFilesView === "list" ? "active" : ""}
              onClick={() => setInspectorFilesView("list")}
            >
              List
            </button>
            <button
              type="button"
              className={inspectorFilesView === "tree" ? "active" : ""}
              onClick={() => setInspectorFilesView("tree")}
            >
              Tree
            </button>
          </div>
        </div>
        {detailLoading ? (
          <div className="panel-loading compact">
            <LoaderCircle size={14} className="spin" />
            <span>Loading changed files…</span>
          </div>
        ) : inspectorFilesView === "tree" ? (
          <ChangedFilesTree
            items={items}
            activePath={changed?.path}
            onSelect={onPickFile}
            renderMeta={(f) => (
              <span className="changed-status-badge">
                {!f.before ? "A" : !f.after ? "D" : "M"}
              </span>
            )}
          />
        ) : (
          items.map((f) => (
            <button
              className={changed?.path === f.path ? "active" : ""}
              onClick={() => onPickFile(f)}
              key={f.path}
            >
              <FileCode2 size={13} />
              {f.path}
              <span>{!f.before ? "A" : !f.after ? "D" : "M"}</span>
            </button>
          ))
        )}
      </div>
    );
  };

  const historyPanels: DockPanelConfig[] = s
    ? [
        {
          id: "graph",
          title:
            historyMode === "compare"
              ? "Branch comparison"
              : historyMode === "branch"
                ? `Ancestors (${historyRef === "HEAD" ? "HEAD" : historyRef})`
                : "Commit graph",
          icon:
            historyMode === "compare" ? (
              <GitCompareArrows size={15} />
            ) : (
              <GitBranch size={15} />
            ),
          headerExtra: (
            <div className="toolbar">
              <div
                className="segmented-toggle"
                role="group"
                aria-label="History mode"
              >
                <button
                  type="button"
                  className={historyMode === "all" ? "active" : ""}
                  onClick={() => switchHistoryMode("all")}
                >
                  All
                </button>
                <button
                  type="button"
                  className={historyMode === "branch" ? "active" : ""}
                  title="Show only ancestors of a chosen branch or HEAD"
                  onClick={() => switchHistoryMode("branch")}
                >
                  Branch
                </button>
                <button
                  type="button"
                  className={historyMode === "compare" ? "active" : ""}
                  disabled={s.branches.length < 1}
                  onClick={() => switchHistoryMode("compare")}
                >
                  Compare branches
                </button>
              </div>
              <label className="search-box">
                <Search size={14} />
                <input
                  aria-label="Search commits"
                  placeholder="Find a commit…"
                  value={query}
                  onChange={(e) => {
                    const v = e.target.value;
                    setQuery(v);
                    commitUrl({ q: v || undefined }, "replace");
                  }}
                />
              </label>
              <label className="search-box path-filter-box">
                <Filter size={13} />
                <input
                  aria-label="Filter history by path prefix"
                  placeholder="Path prefix (e.g. src/)"
                  value={pathFilter}
                  onChange={(e) => {
                    const v = e.target.value;
                    setPathFilter(v);
                    commitUrl({ path: v.trim() || undefined }, "replace");
                  }}
                />
                {pathFilter && (
                  <button
                    type="button"
                    className="filter-clear-btn"
                    aria-label="Clear path filter"
                    title="Clear path filter"
                    onClick={() => {
                      setPathFilter("");
                      commitUrl({ path: undefined }, "push");
                    }}
                  >
                    <X size={12} />
                  </button>
                )}
              </label>
              <button
                className="secondary small"
                disabled={busy}
                onClick={() => {
                  setName("");
                  setModal("branch");
                }}
              >
                <Plus size={13} />
                Branch
              </button>
              {isServerMode && (
                <>
                  <button
                    type="button"
                    className="secondary small"
                    disabled={busy}
                    title="Untangle commits or rebase a branch"
                    onClick={() =>
                      openUntangleModal({
                        mode: "untangle",
                        target: selected ? selected.slice(0, 12) : "HEAD",
                      })
                    }
                  >
                    <GitFork size={13} />
                    Untangle / Rebase
                  </button>
                  <button
                    type="button"
                    className="secondary small"
                    disabled={busy}
                    title="Analyze commit(s) for Minimum Change Script (MCS) generators"
                    onClick={() =>
                      openMcsModal({
                        action: "derive",
                        target: selected ? selected.slice(0, 12) : "HEAD",
                      })
                    }
                  >
                    <Sparkles size={13} />
                    MCS
                  </button>
                </>
              )}
            </div>
          ),
          content: (
            <div className="dock-graph-content">
              {historyMode === "branch" && (
                <div className="branch-compare-bar">
                  <label className="branch-select-label">
                    <span>Ancestors of</span>
                    <select
                      aria-label="Branch or HEAD"
                      value={historyRef}
                      onChange={(e) => {
                        const v = e.target.value;
                        setHistoryRef(v);
                        const targetOid =
                          v === "HEAD"
                            ? s.head
                            : s.branches.find((b) => b.name === v)?.oid ||
                              s.head;
                        const anc = ancestorCommits(s.commits, targetOid);
                        const nextCommit =
                          anc.length && !anc.some((c) => c.oid === selected)
                            ? anc[0].oid
                            : selected;
                        if (nextCommit && nextCommit !== selected) {
                          select(nextCommit);
                        }
                        commitUrl(
                          { ref: v, commit: nextCommit || undefined },
                          "push",
                        );
                      }}
                    >
                      <option value="HEAD">
                        HEAD{s.branch ? ` (${s.branch})` : ""}
                      </option>
                      {s.branches.map((b) => (
                        <option key={b.name} value={b.name}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {branchTargetOid && (
                    <span className="compare-summary">
                      Tip <code>{branchTargetOid.slice(0, 7)}</code> ·{" "}
                      <strong>{sourceCommits.length}</strong> ancestor
                      {sourceCommits.length === 1 ? "" : "s"}
                    </span>
                  )}
                  {historyRef !== "HEAD" && historyRef !== s.branch && (
                    <button
                      type="button"
                      className="secondary small"
                      disabled={busy}
                      onClick={() => void handleSwitchBranch(historyRef)}
                    >
                      <GitBranch size={13} />
                      Switch to {historyRef}
                    </button>
                  )}
                </div>
              )}
              {historyMode === "compare" && (
                <div className="branch-compare-bar">
                  <label className="branch-select-label">
                    <span>Base</span>
                    <select
                      aria-label="Base branch"
                      value={baseBranch}
                      onChange={(e) => {
                        const v = e.target.value;
                        setBaseBranch(v);
                        setBranchDiffActive(false);
                        commitUrl({ base: v || undefined }, "push");
                      }}
                    >
                      {s.branches.map((b) => (
                        <option key={b.name} value={b.name}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="dock-ctrl-btn"
                    title="Swap base and compare branches"
                    aria-label="Swap branches"
                    onClick={() => {
                      const nextBase = compareBranch;
                      const nextCompare = baseBranch;
                      setBaseBranch(nextBase);
                      setCompareBranch(nextCompare);
                      setBranchDiffActive(false);
                      commitUrl(
                        {
                          base: nextBase || undefined,
                          head: nextCompare || undefined,
                        },
                        "push",
                      );
                    }}
                  >
                    <ArrowLeftRight size={13} />
                  </button>
                  <label className="branch-select-label">
                    <span>Compare</span>
                    <select
                      aria-label="Compare branch"
                      value={compareBranch}
                      onChange={(e) => {
                        const v = e.target.value;
                        setCompareBranch(v);
                        setBranchDiffActive(false);
                        commitUrl({ head: v || undefined }, "push");
                      }}
                    >
                      {s.branches.map((b) => (
                        <option key={b.name} value={b.name}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {branchComparison && (
                    <span className="compare-summary">
                      <strong>{branchComparison.aheadOids.length}</strong> ahead
                      · <strong>{branchComparison.behindOids.length}</strong>{" "}
                      behind
                    </span>
                  )}
                  {branchComparison && (
                    <button
                      type="button"
                      className={
                        "secondary small " +
                        (branchDiffActive ? "active-filter-btn" : "")
                      }
                      onClick={() => setBranchDiffActive((cur) => !cur)}
                    >
                      {branchDiffActive
                        ? "Viewing combined diff"
                        : "Combined diff"}
                    </button>
                  )}
                  {isServerMode &&
                    branchComparison &&
                    baseBranch &&
                    compareBranch &&
                    baseBranch !== compareBranch && (
                      <>
                        <button
                          type="button"
                          className="secondary small"
                          disabled={busy}
                          title={`Untangle commits in ${baseBranch}..${compareBranch}`}
                          onClick={() =>
                            openUntangleModal({
                              mode: "untangle",
                              target: `${baseBranch}..${compareBranch}`,
                            })
                          }
                        >
                          <GitFork size={13} />
                          Untangle range
                        </button>
                        <button
                          type="button"
                          className="secondary small"
                          disabled={busy}
                          title={`Rebase ${compareBranch} onto ${baseBranch}`}
                          onClick={() =>
                            openUntangleModal({
                              mode: "rebase",
                              branch: compareBranch,
                              onto: baseBranch,
                            })
                          }
                        >
                          <GitBranch size={13} />
                          Rebase
                        </button>
                        <button
                          type="button"
                          className="secondary small"
                          disabled={busy}
                          title={`Analyze ${baseBranch}..${compareBranch} for MCS generators`}
                          onClick={() =>
                            openMcsModal({
                              action: "derive",
                              target: `${baseBranch}..${compareBranch}`,
                            })
                          }
                        >
                          <Sparkles size={13} />
                          Analyze MCS
                        </button>
                      </>
                    )}
                </div>
              )}
              {pathFilter.trim() && (
                <div className="path-filter-banner">
                  <Filter size={12} />
                  <span>
                    Subtree filter: <code>{pathFilter.trim()}</code>
                    {pathFilterLoading
                      ? " (filtering…)"
                      : ` (${displayedCommits.length} ${displayedCommits.length === 1 ? "commit" : "commits"})`}
                  </span>
                  <button
                    type="button"
                    className="filter-clear-link"
                    onClick={() => {
                      setPathFilter("");
                      commitUrl({ path: undefined }, "push");
                    }}
                  >
                    Clear filter
                  </button>
                </div>
              )}
              <div className="table-header">
                <span>GRAPH / COMMIT MESSAGE</span>
                <span>AUTHOR</span>
                <span>SHA</span>
              </div>
              <div className="graph-scroll">
                {compareLoading || pathFilterLoading ? (
                  <div className="panel-loading">
                    <LoaderCircle size={16} className="spin" />
                    <span>
                      {compareLoading
                        ? "Comparing branches…"
                        : "Filtering commit history…"}
                    </span>
                  </div>
                ) : displayedCommits.length ? (
                  <Graph
                    snapshot={s}
                    commits={displayedCommits}
                    badges={compareBadges}
                    colorMode={historyMode}
                    selected={selected}
                    onSelect={selectCommit}
                    query={query}
                  />
                ) : pathFilter.trim() ? (
                  <div className="empty">
                    <Filter />
                    <h3>No commits match “{pathFilter.trim()}”.</h3>
                    <p>
                      Try a broader folder prefix or clear the path filter to
                      see all commits.
                    </p>
                    <button
                      className="secondary"
                      onClick={() => {
                        setPathFilter("");
                        commitUrl({ path: undefined }, "push");
                      }}
                    >
                      Clear path filter
                    </button>
                  </div>
                ) : historyMode === "compare" ? (
                  <div className="empty">
                    <GitCompareArrows />
                    <h3>Branches are identical.</h3>
                    <p>
                      No diverging commits between {baseBranch} and{" "}
                      {compareBranch}.
                    </p>
                  </div>
                ) : (
                  <div className="empty">
                    <GitCommitHorizontal />
                    <h3>Your first commit starts here.</h3>
                    <p>
                      Add a file, stage it and commit from Working files.
                    </p>
                    <button
                      className="primary"
                      onClick={() => go("Working files")}
                    >
                      Open working files
                    </button>
                  </div>
                )}
              </div>
              <div className="graph-bottom">
                <span>
                  <Check size={13} /> {displayedCommits.length} commits
                  {(historyMode === "all" || historyMode === "branch") &&
                  !pathFilter.trim() &&
                  s.hasMoreCommits
                    ? "+"
                    : ""}{" "}
                  •{" "}
                  {historyMode === "compare"
                    ? `${baseBranch} … ${compareBranch}`
                    : historyMode === "branch"
                      ? `ancestors of ${historyRef === "HEAD" ? (s.branch ? `HEAD (${s.branch})` : "HEAD") : historyRef}`
                      : "topological order"}
                </span>
                {(historyMode === "all" || historyMode === "branch") &&
                  s.hasMoreCommits && (
                    <div className="graph-bottom-actions">
                      <button
                        disabled={busy}
                        onClick={() => run("refresh", s.commits.length + 500)}
                      >
                        Load older commits
                      </button>
                    </div>
                  )}
              </div>
            </div>
          ),
        },
        {
          id: "inspector",
          title:
            branchDiffActive && historyMode === "compare"
              ? "Branch diff inspector"
              : "Commit inspector",
          icon:
            branchDiffActive && historyMode === "compare" ? (
              <GitCompareArrows size={15} />
            ) : (
              <GitCommitHorizontal size={15} />
            ),
          content:
            isBranchDiffInspector && branchComparison ? (
              <div className="inspector-tabs-container">
                {renderInspectorTabs()}
                <div className="inspector-scroll" role="tabpanel">
                  {effectiveInspectorTab === "files" ? (
                    renderInspectorChangedFiles()
                  ) : (
                    <div className="inspector-body">
                      <span className="pill hash">
                        {branchComparison.base} … {branchComparison.compare}
                      </span>
                      <h3>
                        Combined branch diff (
                        {branchComparison.aheadOids.length} ahead,{" "}
                        {branchComparison.behindOids.length} behind)
                      </h3>
                      <dl>
                        <dt>Base</dt>
                        <dd>
                          {branchComparison.base} (
                          <code>{branchComparison.baseOid.slice(0, 7)}</code>)
                        </dd>
                        <dt>Compare</dt>
                        <dd>
                          {branchComparison.compare} (
                          <code>{branchComparison.compareOid.slice(0, 7)}</code>
                          )
                        </dd>
                        <dt>Merge base</dt>
                        <dd>
                          {branchComparison.mergeBase ? (
                            <code>
                              {branchComparison.mergeBase.slice(0, 7)}
                            </code>
                          ) : (
                            "None"
                          )}
                        </dd>
                      </dl>
                    </div>
                  )}
                </div>
              </div>
            ) : selectedCommit ? (
              <div className="inspector-tabs-container">
                {renderInspectorTabs()}
                <div className="inspector-scroll" role="tabpanel">
                  {effectiveInspectorTab === "files" ? (
                    renderInspectorChangedFiles()
                  ) : effectiveInspectorTab === "notes" ? (
                    renderInspectorNotes()
                  ) : (
                    <div className="inspector-body">
                      <span className="pill hash">{selected.slice(0, 7)}</span>
                      {selected === s.head && <span className="pill">HEAD</span>}
                      {selectedCommit.mcs && (
                        <span
                          className="pill mcs"
                          title={formatMcsTooltip(selectedCommit.mcs)}
                        >
                          MCS {formatCompressionPct(selectedCommit.mcs.compressionPct)}
                        </span>
                      )}
                      <h3>{selectedCommit.message}</h3>
                      <div className="author-line">
                        <span className="avatar">
                          {selectedCommit.author.slice(0, 2).toUpperCase()}
                        </span>
                        <div>
                          {selectedCommit.author}
                          <small>
                            {new Date(
                              selectedCommit.time * 1000,
                            ).toLocaleString()}
                          </small>
                        </div>
                      </div>
                      <dl>
                        <dt>Parents</dt>
                        <dd>
                          {selectedCommit.parents.length
                            ? selectedCommit.parents.map((p) => (
                                <button
                                  key={p}
                                  onClick={() => selectCommit(p)}
                                >
                                  <code>{p.slice(0, 7)}</code>
                                </button>
                              ))
                            : "Root commit"}
                        </dd>
                        <dt>Current refs</dt>
                        <dd>
                          {detail?.refs.join(", ") || "No branch / tag tip"}
                        </dd>
                      </dl>
                      <button
                        className="secondary full"
                        onClick={() => {
                          navigator.clipboard
                            .writeText(selected)
                            .then(() => setToast("Full commit hash copied."))
                            .catch(() =>
                              setError("Clipboard access unavailable."),
                            );
                        }}
                      >
                        Copy full commit hash
                      </button>
                      {(() => {
                        const commitBranches = s.branches.filter(
                          (b) => b.oid === selected && b.name !== s.branch,
                        );
                        if (!commitBranches.length && !isServerMode) {
                          return null;
                        }
                        const primaryOtherBranch = commitBranches[0]?.name;
                        return (
                          <div className="inspector-actions">
                            <span className="inspector-actions-label">
                              COMMANDS
                            </span>
                            <div className="inspector-actions-grid">
                              {commitBranches.map((b) => (
                                <button
                                  key={b.name}
                                  type="button"
                                  className="secondary small"
                                  disabled={busy}
                                  title={`Switch current branch to ${b.name}`}
                                  onClick={() =>
                                    void handleSwitchBranch(b.name)
                                  }
                                >
                                  <GitBranch size={13} />
                                  Switch to {b.name}
                                </button>
                              ))}
                              {isServerMode && (
                                <>
                                  <button
                                    type="button"
                                    className="secondary small"
                                    disabled={busy}
                                    title="Decompose this commit into atomic operations with git untangle"
                                    onClick={() =>
                                      openUntangleModal({
                                        mode: "untangle",
                                        target: selected.slice(0, 12),
                                      })
                                    }
                                  >
                                    <GitFork size={13} />
                                    Untangle commit
                                  </button>
                                  <button
                                    type="button"
                                    className="secondary small"
                                    disabled={busy}
                                    title="Rebase a branch onto this commit or branch"
                                    onClick={() =>
                                      openUntangleModal({
                                        mode: "rebase",
                                        branch: s.branch || undefined,
                                        onto:
                                          primaryOtherBranch ||
                                          selected.slice(0, 12),
                                      })
                                    }
                                  >
                                    <GitBranch size={13} />
                                    Rebase onto…
                                  </button>
                                  <button
                                    type="button"
                                    className="secondary small"
                                    disabled={busy}
                                    title="Analyze this commit for a Minimum Change Script generator"
                                    onClick={() =>
                                      openMcsModal({
                                        action: "derive",
                                        target: selected.slice(0, 12),
                                        force: Boolean(selectedCommit.mcs),
                                      })
                                    }
                                  >
                                    <Sparkles size={13} />
                                    {selectedCommit.mcs
                                      ? "Re-analyze MCS"
                                      : "Analyze MCS"}
                                  </button>
                                  {selectedCommit.mcs && (
                                    <button
                                      type="button"
                                      className="secondary small"
                                      disabled={busy}
                                      title="Split this commit into mcs:body + mcs:residual via git replace"
                                      onClick={() =>
                                        openMcsModal({
                                          action: "split",
                                          target: selected.slice(0, 12),
                                        })
                                      }
                                    >
                                      <GitFork size={13} />
                                      Split MCS
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <p className="muted pad">Select a commit in the graph.</p>
            ),
        },
        {
          id: "diff",
          title: changed?.path || "File viewer",
          icon:
            viewerMode === "file" ? (
              <FileText size={15} />
            ) : (
              <FileCode2 size={15} />
            ),
          headerExtra:
            selectedCommit || (branchDiffActive && branchComparison) ? (
              <div className="toolbar file-viewer-controls">
                <div
                  className="segmented-toggle"
                  role="group"
                  aria-label="File viewer mode"
                >
                  <button
                    type="button"
                    className={
                      viewerMode === "diff" && activeFile?.hasDiff
                        ? "active"
                        : ""
                    }
                    disabled={Boolean(activeFile && !activeFile.hasDiff)}
                    title={
                      activeFile && !activeFile.hasDiff
                        ? "File was not modified in this commit"
                        : "Show commit diff"
                    }
                    onClick={() => setViewerMode("diff")}
                  >
                    Diff
                  </button>
                  <button
                    type="button"
                    className={
                      viewerMode === "file" ||
                      Boolean(activeFile && !activeFile.hasDiff)
                        ? "active"
                        : ""
                    }
                    onClick={() => setViewerMode("file")}
                  >
                    File
                  </button>
                </div>
                {viewerMode === "diff" && activeFile?.hasDiff && (
                  <div
                    className="diff-nav-group"
                    role="group"
                    aria-label="Diff change navigation"
                  >
                    <button
                      type="button"
                      className="dock-ctrl-btn"
                      title="Previous change"
                      aria-label="Previous change"
                      disabled={diffChanges.count === 0}
                      onClick={() => diffRef.current?.prevChange()}
                    >
                      <ArrowUp size={13} />
                    </button>
                    <span className="diff-nav-count">
                      {diffChanges.count > 0
                        ? diffChanges.current > 0
                          ? `${diffChanges.current}/${diffChanges.count}`
                          : `${diffChanges.count}`
                        : "0"}
                    </span>
                    <button
                      type="button"
                      className="dock-ctrl-btn"
                      title="Next change"
                      aria-label="Next change"
                      disabled={diffChanges.count === 0}
                      onClick={() => diffRef.current?.nextChange()}
                    >
                      <ArrowDown size={13} />
                    </button>
                  </div>
                )}
                {isHistorySourceView && (
                  <button
                    type="button"
                    className={
                      "secondary small " +
                      (showHistoryBlame ? "active-filter-btn" : "")
                    }
                    aria-pressed={showHistoryBlame}
                    title={
                      showHistoryBlame
                        ? "Hide git blame annotations"
                        : "Show git blame annotations"
                    }
                    onClick={() => setShowHistoryBlame((v) => !v)}
                  >
                    <GitCommitHorizontal size={13} />
                    Blame
                  </button>
                )}
                {changed?.path && (
                  <button
                    type="button"
                    className={
                      "secondary small " +
                      (pathFilter.trim() === changed.path
                        ? "active-filter-btn"
                        : "")
                    }
                    title={
                      pathFilter.trim() === changed.path
                        ? "Clear file history filter"
                        : `Focus history on ${changed.path}`
                    }
                    aria-label="Focus file history"
                    onClick={() => {
                      if (pathFilter.trim() === changed.path) {
                        setPathFilter("");
                        commitUrl({ path: undefined }, "push");
                      } else {
                        focusFileHistory(changed.path);
                      }
                    }}
                  >
                    <History size={13} />
                    File history
                  </button>
                )}
              </div>
            ) : undefined,
          content:
            (selectedCommit || (branchDiffActive && branchComparison)) &&
            detailLoading ? (
              <div className="panel-loading">
                <LoaderCircle size={18} className="spin" />
                <span>Loading file viewer…</span>
              </div>
            ) : (selectedCommit || (branchDiffActive && branchComparison)) &&
              changed ? (
              viewerMode === "diff" && changed.hasDiff ? (
                <div className="dock-diff-body">
                  <Diff
                    ref={diffRef}
                    before={changed.before}
                    after={changed.after}
                    path={changed.path}
                    height="100%"
                    onChangesUpdate={setDiffChanges}
                    review={{
                      activeSession: activeReviewSession,
                      originalComments: historyDiffReviewComments.original,
                      modifiedComments: historyDiffReviewComments.modified,
                      onAddComment: handleAddHistoryReviewComment,
                      onUpdateComment: handleUpdateReviewComment,
                      onDeleteComment: handleDeleteReviewComment,
                    }}
                  />
                </div>
              ) : changed.hasDiff && !changed.after && changed.before ? (
                <p className="muted pad">
                  This file was deleted in this commit. Switch to Diff to view
                  the removed content.
                </p>
              ) : (
                <div className="dock-diff-body">
                  <Code
                    value={changed.after}
                    path={changed.path}
                    readOnly
                    height="100%"
                    review={{
                      activeSession: activeReviewSession,
                      comments: historySourceReviewComments,
                      onAddComment: handleAddHistoryReviewComment,
                      onUpdateComment: handleUpdateReviewComment,
                      onDeleteComment: handleDeleteReviewComment,
                    }}
                    blame={{
                      enabled: showHistoryBlame,
                      loading: historyBlameLoading,
                      lines: historyBlameLines,
                      onSelectCommit: (oid) => {
                        setBranchDiffActive(false);
                        select(oid);
                        commitUrl({ commit: oid }, "push");
                      },
                    }}
                  />
                </div>
              )
            ) : (
              <p className="muted pad">
                {selectedCommit || (branchDiffActive && branchComparison)
                  ? "No changed files in this comparison."
                  : "Select a commit to inspect its files."}
              </p>
            ),
        },
        {
          id: "stats",
          title: "Repository stats",
          icon: <BarChart3 size={15} />,
          defaultHidden: true,
          content: (
            <div className="stats-panel-body">
              <div className="metrics stats-panel-grid">
                <div>
                  <span className="metric-icon">
                    <GitCommitHorizontal />
                  </span>
                  <div>
                    <small>REACHABLE COMMITS</small>
                    <strong>
                      {s.commits.length}
                      <span>Actual Git objects</span>
                    </strong>
                  </div>
                </div>
                <div>
                  <span className="metric-icon purple">
                    <GitBranch />
                  </span>
                  <div>
                    <small>LOCAL BRANCHES</small>
                    <strong>
                      {s.branches.length}
                      <span>{s.branch} checked out</span>
                    </strong>
                  </div>
                </div>
                <div>
                  <span className="metric-icon blue">
                    <FileCode2 />
                  </span>
                  <div>
                    <small>WORKING CHANGES</small>
                    <strong>
                      {changes.toString().padStart(2, "0")}
                      <span>
                        {changes ? "Ready to inspect" : "Working tree clean"}
                      </span>
                    </strong>
                  </div>
                </div>
                <div>
                  <span className="metric-icon orange">
                    <Tag />
                  </span>
                  <div>
                    <small>RELEASE TAGS</small>
                    <strong>
                      {s.tags.length}
                      <span>Milestones in your history</span>
                    </strong>
                  </div>
                </div>
              </div>
            </div>
          ),
        },
      ]
    : [];

  return (
    <div className="app">
      <div className="main">
        <header className="topbar">
          <div className="topbar-left">
            <div className="brand-menu-wrap" ref={navMenuRef}>
              <button
                type="button"
                className={"brand-trigger " + (navOpen ? "open" : "")}
                aria-expanded={navOpen}
                aria-label="Toggle navigation"
                onClick={() => setNavOpen((o) => !o)}
              >
                <span className="brand-mark">
                  <GitBranch size={20} />
                </span>
                <span className="brand-wordmark">
                  git<span>scope</span>
                </span>
                <span className="brand-view-pill">{view}</span>
                <ChevronDown
                  size={14}
                  className={"brand-chevron " + (navOpen ? "open" : "")}
                />
              </button>
              {navOpen && (
                <aside className="floating-nav" aria-label="Navigation">
                  <span className="nav-label">VIEWS</span>
                  <nav>
                    {navigation.map(([label, Icon]) => (
                      <button
                        key={label}
                        className={view === label ? "active" : ""}
                        onClick={() => go(label)}
                      >
                        <Icon size={16} />
                        <span>{label}</span>
                        {label === "Working files" && !!changes && (
                          <em>{changes}</em>
                        )}
                      </button>
                    ))}
                  </nav>
                  <div className="floating-nav-footer">
                    <button
                      className="sidebar-help"
                      onClick={() => openModal("about")}
                    >
                      <Info size={15} />
                      About
                    </button>
                  </div>
                </aside>
              )}
            </div>

            <a
              className="portal-link"
              href="https://tools.cognotik.com"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="All Cognotik Tools"
              title="Open Cognotik Tools Portal"
            >
              Cognotik Tools ↗
            </a>

            <div className="workspace-bar">
              <FolderGit2 size={15} className="workspace-bar-icon" />
              <select
                aria-label="Workspace"
                value={s?.id || ""}
                disabled={busy}
                onChange={(e) => run("open", e.target.value)}
              >
                {workspaces.length === 0 && (
                  <option value="">Opening workspace…</option>
                )}
                {workspaces.map((w) => (
                  <option value={w.id} key={w.id}>
                    {w.name}
                    {w.lab
                      ? " · lab"
                      : w.backend === "server"
                        ? " · local"
                        : w.backend === "local-fs"
                          ? " · folder"
                          : w.backend === "http-fs"
                            ? " · http"
                            : ""}
                  </option>
                ))}
              </select>
              {s && (
                <span
                  className={
                    "mode-badge " +
                    (s.lab
                      ? "lab"
                      : s.backend === "local-fs" ||
                          s.backend === "server" ||
                          s.backend === "http-fs"
                        ? "local-fs"
                        : "")
                  }
                  title={s.httpMount?.url || s.repoPath || undefined}
                >
                  {s.lab
                    ? "EXPERIMENT LAB"
                    : s.backend === "server"
                      ? "LOCAL SERVER"
                      : s.backend === "local-fs"
                        ? "LOCAL FOLDER"
                        : s.backend === "http-fs"
                          ? "HTTP (READ-ONLY)"
                          : "BROWSER WORKSPACE"}
                </span>
              )}
              {!isServerMode && (
                <button
                  type="button"
                  className="workspace-add-btn"
                  aria-label="New workspace"
                  title="Create new workspace"
                  onClick={() => {
                    setName("");
                    setModal("workspace");
                  }}
                >
                  <Plus size={14} />
                </button>
              )}
            </div>

            {s && s.branches.length > 0 && (
              <div className="branch-switcher" title="Switch current branch">
                <GitBranch size={14} className="workspace-bar-icon" />
                <select
                  aria-label="Current branch"
                  value={
                    s.branches.some((b) => b.name === s.branch)
                      ? s.branch
                      : "__detached__"
                  }
                  disabled={busy || s.backend === "http-fs"}
                  onChange={(e) => {
                    const nextBranch = e.target.value;
                    if (nextBranch && nextBranch !== "__detached__") {
                      void handleSwitchBranch(nextBranch);
                    }
                  }}
                >
                  {!s.branches.some((b) => b.name === s.branch) && (
                    <option value="__detached__" disabled>
                      HEAD ({s.head ? s.head.slice(0, 7) : "detached"})
                    </option>
                  )}
                  {s.branches.map((b) => (
                    <option value={b.name} key={b.name}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="top-actions">
            {!isServerMode && (
              <>
                <input
                  ref={upload}
                  hidden
                  type="file"
                  accept=".zip"
                  onChange={(e) => {
                    if (e.target.files?.[0]) importZip(e.target.files[0]);
                    e.target.value = "";
                  }}
                />
                <button
                  className="secondary small"
                  disabled={busy || offline}
                  title={
                    offline
                      ? "Connect to the internet to clone SimiaCryptus repositories"
                      : "Browse and clone SimiaCryptus GitHub repositories via CORS proxy"
                  }
                  onClick={openCloneModal}
                >
                  <CloudDownload size={14} />
                  Clone SimiaCryptus
                </button>
              </>
            )}
            {s?.remote?.url && (
              <button
                className="secondary small"
                disabled={busy || (!isServerMode && offline)}
                title={`Fetch updates from ${s.remote.url}`}
                onClick={async () => {
                  const res = await run("fetchRemote", { proxyBase });
                  if (res) setToast("Fetched latest updates from origin.");
                }}
              >
                <RefreshCw size={14} />
                Fetch
              </button>
            )}
            {!isServerMode && (
              <button
                className="secondary small"
                disabled={busy || !supportsLocalFs}
                title={
                  supportsLocalFs
                    ? "Open a local Git repository directly from disk"
                    : "Direct local folder access requires Chrome, Edge, or Brave"
                }
                onClick={openLocalFolder}
              >
                <FolderOpen size={14} />
                Open Folder
              </button>
            )}
            {!isServerMode && (
              <button
                className="secondary small"
                disabled={busy || offline}
                title={
                  offline
                    ? "Connect to the internet to mount an HTTP / S3 repository"
                    : "Mount a static HTTP / S3 repository published with git scope publish"
                }
                onClick={() => {
                  setMountUrl("");
                  setMountName("");
                  setModal("mount");
                }}
              >
                <Globe size={14} />
                Mount HTTP
              </button>
            )}
            {(s?.backend === "local-fs" ||
              s?.backend === "http-fs" ||
              s?.backend === "server") && (
              <button
                className="secondary small"
                disabled={busy}
                title={
                  s?.backend === "http-fs"
                    ? "Reload manifest and refs from HTTP host"
                    : "Reload repository state from disk"
                }
                onClick={() => run("refresh")}
              >
                <RefreshCw size={14} />
                Refresh
              </button>
            )}
            {!isServerMode && (
              <>
                <button
                  className="secondary small"
                  disabled={busy}
                  onClick={() => upload.current?.click()}
                >
                  <Upload size={14} />
                  Import ZIP
                </button>
                <button
                  className="primary small"
                  disabled={busy || !s}
                  onClick={backup}
                >
                  <Download size={14} />
                  Export backup
                </button>
              </>
            )}
            {installPrompt && !installed && (
              <button
                className="install-button"
                onClick={async () => {
                  await installPrompt.prompt();
                  const { outcome } = await installPrompt.userChoice;
                  if (outcome === "accepted") setInstallPrompt(null);
                }}
              >
                <Download size={13} />
                Install app
              </button>
            )}
            {offline && (
              <span className="connection">
                <span className="dot" />
                Offline
              </span>
            )}
            <div className="theme-switcher" title="Color theme (Point-CAD OKLCH)">
              <Palette size={14} className="theme-switcher-icon" />
              <select
                aria-label="Color theme"
                value={themePref}
                onChange={(e) => {
                  const next = e.target.value as ThemePreference;
                  handleThemeChange(next);
                }}
              >
                <optgroup label="Dark">
                  {THEME_OPTIONS.filter((opt) => opt.group === "dark").map(
                    (opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ),
                  )}
                </optgroup>
                <optgroup label="Light">
                  {THEME_OPTIONS.filter((opt) => opt.group === "light").map(
                    (opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ),
                  )}
                </optgroup>
                {THEME_OPTIONS.filter((opt) => opt.group === "auto").map(
                  (opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ),
                )}
              </select>
            </div>
            <button
              className="icon-button"
              aria-label="About GitScope"
              title="About GitScope"
              onClick={() => openModal("about")}
            >
              <Info size={17} />
            </button>
          </div>
        </header>
        <main>
          {activeReviewSession && (
            <div className="review-active-banner" role="status">
              <div className="review-active-banner-info">
                <MessageSquareText size={15} />
                <b>Review session “{activeReviewSession}” active</b>
                <code>{reviewSessionRef(activeReviewSession)}</code>
                <span className="muted">
                  Select any code span in file source or diff views to add a
                  review comment.
                </span>
              </div>
              <div className="review-active-banner-actions">
                <button
                  type="button"
                  className="secondary small"
                  onClick={() => setModal("review")}
                >
                  Comments (
                  {
                    reviewComments.filter(
                      (c) => c.session === activeReviewSession,
                    ).length
                  }
                  )
                </button>
                <button
                  type="button"
                  className="secondary small"
                  onClick={() => {
                    const ended = activeReviewSession;
                    activateReviewSession(null);
                    setToast(`Ended review session “${ended}”.`);
                  }}
                >
                  End review
                </button>
              </div>
            </div>
          )}
          {s?.lab && view === "History" && (
            <div className="lab-banner">
              <span className="lab-icon">
                <FlaskConical size={20} />
              </span>
              <div>
                <b>A real repository. A safe place to experiment.</b>
                <p>
                  This Atlas sample lives only in your browser. Inspect commits
                  or edit working files safely.
                </p>
              </div>
              <button onClick={() => go("Working files")}>
                Open working files <ArrowRight size={16} />
              </button>
            </div>
          )}
          {reconnect && (
            <div className="lab-banner reconnect-banner">
              <span className="lab-icon">
                <FolderOpen size={20} />
              </span>
              <div>
                <b>Reconnect local folder “{reconnect.name}”</b>
                <p>
                  Browsers require a click to re-grant disk access after
                  reloading. Your files stay on your machine.
                </p>
              </div>
              <button disabled={busy} onClick={reconnectLocalFolder}>
                Reconnect folder <ArrowRight size={16} />
              </button>
            </div>
          )}
          {error && (
            <div role="alert" className="alert">
              <span>{error}</span>
              <div className="alert-actions">
                <button
                  className="alert-diag"
                  onClick={copyErrorDiagnostics}
                  title="Copy URL, workspace info, and recent console logs for bug reports"
                >
                  <Copy size={12} />
                  Copy diagnostics
                </button>
                <button aria-label="Dismiss error" onClick={() => setError("")}>
                  <X size={17} />
                </button>
              </div>
            </div>
          )}
          {busy && !s ? (
            <div className="loading">
              <LoaderCircle className="spin" />
              Building your local workspace…
            </div>
          ) : (
            s && (
              <>
                {view === "History" && (
                  <DockWorkspace panels={historyPanels} />
                )}
                {view === "Reviews" && (
                  <ReviewTab
                    key={s.id}
                    snapshot={s}
                    isServerMode={isServerMode}
                    reviewSessions={reviewSessions}
                    reviewComments={reviewComments}
                    activeReviewSession={activeReviewSession}
                    onRefreshReviews={async () => {
                      const data = await rpc<ReviewData>("listReviews");
                      setReviewData(data);
                      return data;
                    }}
                    onUpdateReviewData={(data) => {
                      setReviewData(data);
                      void refreshSelectedDetailNotes();
                    }}
                    onActivateSession={activateReviewSession}
                    onUpdateComment={handleUpdateReviewComment}
                    onDeleteComment={handleDeleteReviewComment}
                    onJumpToHistory={jumpToReviewComment}
                    onChatAboutReview={
                      isServerMode
                        ? (sessionName, commitOid) => {
                            setPendingChatLaunch({
                              mode: "review",
                              reviewSession: sessionName || undefined,
                              reviewRev: commitOid || undefined,
                            });
                            setView("Chat");
                            commitUrl({ view: "Chat" }, "push");
                          }
                        : undefined
                    }
                    onToast={setToast}
                  />
                )}
                {view === "Working files" && (
                  <Changes
                    key={s.id}
                    snapshot={s}
                    run={run}
                    busy={busy}
                    initialFile={panelFile || undefined}
                    onFileChange={(p) => {
                      setPanelFile(p);
                      commitUrl({ file: p }, "push");
                    }}
                    onFocusHistory={focusFileHistory}
                    onSelectCommit={(oid, filePath) => {
                      setView("History");
                      setBranchDiffActive(false);
                      setUnchangedFile(null);
                      if (filePath) setDiffPath(filePath);
                      select(oid);
                      setViewerMode("file");
                      commitUrl(
                        { view: "History", commit: oid, file: filePath || undefined },
                        "push",
                      );
                    }}
                  />
                )}
                {view === "Remotes" && (
                  <Remotes
                    key={s.id}
                    snapshot={s}
                    isServerMode={isServerMode}
                    onRefreshRepo={async () => {
                      await run("refresh");
                    }}
                    onSelectCommit={(oid) => {
                      setView("History");
                      setBranchDiffActive(false);
                      setUnchangedFile(null);
                      select(oid);
                      commitUrl({ view: "History", commit: oid }, "push");
                    }}
                    onToast={setToast}
                  />
                )}
                {view === "Submodules" && (
                  <Submodules
                    key={`${s.id}:${s.repoPath || ""}`}
                    snapshot={s}
                    isServerMode={isServerMode}
                    proxyBase={proxyBase}
                    onRefreshRepo={async () => {
                      await run("refresh");
                    }}
                    onSwitchRepo={
                      isServerMode
                        ? async (repoPath: string) => {
                            const next = await rpc<Snapshot>(
                              "switchRepo",
                              repoPath,
                            );
                            setSnapshot(next);
                            setWorkspaces(await rpc<WorkspaceSummary[]>("list"));
                            setBranchDiffActive(false);
                            setUnchangedFile(null);
                            select(next.head);
                            rpc<ReviewData>("listReviews")
                              .then(setReviewData)
                              .catch(() => {});
                          }
                        : undefined
                    }
                    onToast={setToast}
                  />
                )}
                {view === "GitHub" && (
                  <GitHub
                    key={`${s.id}:${s.repoPath || ""}`}
                    snapshot={s}
                    isServerMode={isServerMode}
                    onSwitchRepo={
                      isServerMode
                        ? async (repoPath: string) => {
                            const next = await rpc<Snapshot>(
                              "switchRepo",
                              repoPath,
                            );
                            setSnapshot(next);
                            setWorkspaces(await rpc<WorkspaceSummary[]>("list"));
                            setBranchDiffActive(false);
                            setUnchangedFile(null);
                            select(next.head);
                            rpc<ReviewData>("listReviews")
                              .then(setReviewData)
                              .catch(() => {});
                          }
                        : undefined
                    }
                    onToast={setToast}
                  />
                )}
                {view === "Terminal" && (
                  <Terminal
                    key={s.id}
                    snapshot={s}
                    isServerMode={isServerMode}
                    run={run}
                    busy={busy}
                  />
                )}
                {view === "Chat" && (
                  <Chat
                    key={s.id}
                    snapshot={s}
                    isServerMode={isServerMode}
                    reviewSessions={reviewSessions}
                    pendingLaunch={pendingChatLaunch}
                    onConsumePendingLaunch={() => setPendingChatLaunch(null)}
                    onRefreshRepo={() => run("refresh")}
                    onRefreshReviews={async () => {
                      try {
                        const data = await rpc<ReviewData>("listReviews");
                        setReviewData(data);
                      } catch {}
                    }}
                    onToast={setToast}
                    onSelectCommit={(oid) => {
                      setView("History");
                      setBranchDiffActive(false);
                      setUnchangedFile(null);
                      select(oid);
                      commitUrl({ view: "History", commit: oid }, "push");
                    }}
                  />
                )}
                {view === "Watchers" && (
                  <Watchers
                    key={`${s.id}:${s.repoPath || ""}`}
                    snapshot={s}
                    isServerMode={isServerMode}
                    onRefreshRepo={async () => {
                      await run("refresh");
                    }}
                    onViewBranch={(branchName) => {
                      setHistoryMode("branch");
                      setHistoryRef(branchName);
                      setBranchDiffActive(false);
                      setUnchangedFile(null);
                      setView("History");
                      commitUrl(
                        { view: "History", ref: branchName },
                        "push",
                      );
                    }}
                    onToast={setToast}
                  />
                )}
                {view === "Config" && (
                  <Config
                    key={s.id}
                    snapshot={s}
                    isServerMode={isServerMode}
                    repoName={s.name}
                    initialCategory={configInitialCategory}
                    onConsumeInitialCategory={() =>
                      setConfigInitialCategory(undefined)
                    }
                    onToast={setToast}
                  />
                )}
              </>
            )
          )}
        </main>
        <div className="statusbar">
          <span>
            {busy ? (
              <>
                <LoaderCircle size={12} className="spin" />
                {progress
                  ? `${progress.phase}${progress.total ? ` (${progress.loaded}/${progress.total})` : ""}`
                  : "Running Git operation…"}
              </>
            ) : (
              <>
                <Check size={12} />
                Worker ready
              </>
            )}
          </span>
        </div>
      </div>
      {toast && (
        <div className="toast" role="status">
          <CheckCircle2Fallback />
          {toast}
        </div>
      )}
      {updateSW && (
        <div className="toast update-toast" role="status">
          <RefreshCw size={16} />
          <span>A new version of GitScope is ready.</span>
          <button className="toast-action" onClick={() => updateSW()}>
            Reload to update
          </button>
          <button
            aria-label="Dismiss update"
            onClick={() => setUpdateSW(null)}
          >
            <X size={15} />
          </button>
        </div>
      )}
      {modal && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) openModal("");
          }}
        >
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label={
              modal === "about"
                ? "About GitScope"
                : modal === "clone"
                  ? "Clone from SimiaCryptus"
                  : modal === "review"
                    ? "Review session"
                    : modal === "untangle-rebase"
                      ? "Untangle or rebase branch"
                      : modal === "mcs"
                        ? "Analyze commits for MCS generators"
                        : modal === "workspace"
                          ? "New workspace"
                          : "New branch"
            }
          >
            <button
              className="close"
              aria-label="Close dialog"
              onClick={() => openModal("")}
            >
              <X size={20} />
            </button>
            {modal === "about" ? (
              <AboutModal snapshot={s} view={view} onCopySuccess={setToast} />
            ) : (modal === "untangle-rebase" || modal === "mcs") && s ? (
              <ScopeActionsModal
                snapshot={s}
                selectedCommit={selected || undefined}
                preset={scopeActionPreset}
                onSuccess={handleScopeActionComplete}
                onClose={() => openModal("")}
              />
            ) : modal === "review" ? (
              <div className="review-modal">
                <span className="eyebrow">CODE REVIEW NOTES</span>
                <h2>Review sessions</h2>
                <p>
                  Start a named review session to select code spans and annotate
                  them with comments stored in{" "}
                  <code>refs/notes/review/&lt;name&gt;.json</code>.
                </p>
                <form
                  className="review-start-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (reviewNameInput.trim()) {
                      void startReview(reviewNameInput);
                    }
                  }}
                >
                  <input
                    autoFocus
                    aria-label="Review session name"
                    placeholder="e.g. security-audit"
                    value={reviewNameInput}
                    onChange={(e) => setReviewNameInput(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="primary"
                    disabled={reviewBusy || !reviewNameInput.trim()}
                  >
                    Start review
                  </button>
                </form>
                {reviewSessions.length > 0 && (
                  <>
                    <h4>EXISTING SESSIONS</h4>
                    <div className="review-session-list">
                      {reviewSessions.map((rs) => {
                        const isActive = activeReviewSession === rs.name;
                        return (
                          <div
                            key={rs.name}
                            className={
                              "review-session-row " + (isActive ? "active" : "")
                            }
                          >
                            <div className="review-session-meta">
                              <b>
                                {rs.name}{" "}
                                <span className="pill">
                                  {rs.commentCount}{" "}
                                  {rs.commentCount === 1
                                    ? "comment"
                                    : "comments"}
                                </span>
                              </b>
                              <code>{rs.ref}</code>
                            </div>
                            {isActive ? (
                              <button
                                type="button"
                                className="secondary small"
                                onClick={() => {
                                  activateReviewSession(null);
                                  setToast(`Ended review session “${rs.name}”.`);
                                }}
                              >
                                End
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="primary small"
                                onClick={() => {
                                  activateReviewSession(rs.name);
                                  setModal("");
                                  setToast(
                                    `Resumed review session “${rs.name}”.`,
                                  );
                                }}
                              >
                                Activate
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
                {(() => {
                  const visibleComments = activeReviewSession
                    ? reviewComments.filter(
                        (c) => c.session === activeReviewSession,
                      )
                    : reviewComments;
                  if (!visibleComments.length) return null;
                  return (
                    <>
                      <h4>
                        {activeReviewSession
                          ? `COMMENTS IN ${activeReviewSession.toUpperCase()}`
                          : "ALL REVIEW COMMENTS"}{" "}
                        ({visibleComments.length})
                      </h4>
                      <div className="review-comment-list">
                        {visibleComments.map((c) => (
                          <button
                            type="button"
                            key={c.id}
                            className="review-comment-jump"
                            onClick={() => jumpToReviewComment(c)}
                          >
                            <div className="review-comment-jump-head">
                              <span className="review-inline-session">
                                {c.session}
                              </span>
                              <code>{c.path}</code>
                              <code>{formatReviewSpan(c)}</code>
                              <span>{c.commitOid.slice(0, 7)}</span>
                            </div>
                            <div className="review-comment-jump-body">
                              {c.body}
                            </div>
                          </button>
                        ))}
                      </div>
                    </>
                  );
                })()}
              </div>
            ) : modal === "mount" ? (
              <div className="clone-modal">
                <span className="eyebrow">STATIC HTTP / S3 REPOSITORY</span>
                <h2>Mount HTTP repository</h2>
                <p>
                  Mount any read-only Git repository published to a static HTTP
                  host or public S3 bucket using <code>git scope publish</code>.
                  Objects are streamed on demand without cloning.
                </p>
                <form
                  className="clone-url-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (mountUrl.trim()) {
                      void mountHttpRepo(mountUrl, mountName);
                    }
                  }}
                >
                  <input
                    aria-label="Static repository HTTP URL"
                    placeholder="https://my-bucket.s3.us-east-1.amazonaws.com/my-repo"
                    value={mountUrl}
                    onChange={(e) => setMountUrl(e.target.value)}
                    autoFocus
                  />
                  <input
                    aria-label="Optional display name"
                    placeholder="Display name (optional)"
                    value={mountName}
                    onChange={(e) => setMountName(e.target.value)}
                  />
                  <button
                    className="primary"
                    disabled={busy || !mountUrl.trim()}
                  >
                    <Globe size={14} />
                    Mount
                  </button>
                </form>
              </div>
            ) : modal === "clone" ? (
              <div className="clone-modal">
                <span className="eyebrow">SIMIACRYPTUS GITHUB PROXY</span>
                <h2>Clone a repository</h2>
                <p>
                  Streams directly into your browser via the org-scoped
                  Smart-HTTP proxy. No account or local server required.
                </p>
                <div className="clone-options">
                  <label className="clone-toggle">
                    <input
                      type="checkbox"
                      checked={cloneShallow}
                      onChange={(e) => setCloneShallow(e.target.checked)}
                    />
                    Shallow clone (latest 50 commits, faster)
                  </label>
                  <label className="clone-dest">
                    Destination
                    <select
                      aria-label="Clone destination"
                      value={cloneTarget}
                      onChange={(e) =>
                        setCloneTarget(e.target.value as "idb" | "local-fs")
                      }
                    >
                      <option value="idb">Browser storage (IndexedDB)</option>
                      {supportsLocalFs && (
                        <option value="local-fs">
                          Local folder on disk (File System Access)
                        </option>
                      )}
                    </select>
                  </label>
                </div>
                <form
                  className="clone-url-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (cloneUrl.trim()) startClone(cloneUrl.trim());
                  }}
                >
                  <input
                    aria-label="Repository HTTPS URL"
                    placeholder="https://github.com/SimiaCryptus/gitscope.git"
                    value={cloneUrl}
                    onChange={(e) => setCloneUrl(e.target.value)}
                  />
                  <button
                    className="primary"
                    disabled={busy || !cloneUrl.trim()}
                  >
                    <CloudDownload size={14} />
                    Clone URL
                  </button>
                </form>
                <label className="search-box">
                  <Search size={14} />
                  <input
                    aria-label="Filter SimiaCryptus repositories"
                    placeholder="Filter SimiaCryptus repositories…"
                    value={catalogQuery}
                    onChange={(e) => setCatalogQuery(e.target.value)}
                  />
                </label>
                {busy && progress && (
                  <div className="clone-progress">
                    <LoaderCircle size={14} className="spin" />
                    <span>
                      {progress.phase}
                      {progress.total
                        ? ` · ${progress.loaded} / ${progress.total}`
                        : ""}
                    </span>
                  </div>
                )}
                <div className="catalog-list">
                  {catalogLoading ? (
                    <p className="muted">Loading SimiaCryptus repositories…</p>
                  ) : (
                    catalog
                      .filter((r) => {
                        const q = catalogQuery.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          r.name.toLowerCase().includes(q) ||
                          r.description.toLowerCase().includes(q)
                        );
                      })
                      .map((r) => (
                        <div className="catalog-item" key={r.full_name}>
                          <div>
                            <b>{r.name}</b>
                            {r.language && (
                              <span className="pill">{r.language}</span>
                            )}
                            {r.description && <p>{r.description}</p>}
                          </div>
                          <button
                            className="secondary small"
                            disabled={busy}
                            onClick={() => startClone(r.clone_url, r.name)}
                          >
                            Clone
                          </button>
                        </div>
                      ))
                  )}
                </div>
              </div>
            ) : (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const result = await run(
                    modal === "workspace" ? "create" : "branch",
                    name,
                  );
                  if (result) {
                    setModal("");
                    setName("");
                  }
                }}
              >
                <span className="eyebrow">
                  {modal === "workspace" ? "A FRESH START" : "A NEW DIRECTION"}
                </span>
                <h2>
                  {modal === "workspace"
                    ? "Create a local workspace"
                    : "Create a branch"}
                </h2>
                <p>
                  {modal === "workspace"
                    ? "Your repository lives in this browser. No account or server required."
                    : "Creates a branch at HEAD. Your current branch stays checked out."}
                </p>
                <label>
                  Name
                  <input
                    autoFocus
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={
                      modal === "workspace" ? "my-project" : "feature/new-idea"
                    }
                  />
                </label>
                <button className="primary" disabled={busy}>
                  Create {modal === "workspace" ? "workspace" : "branch"}
                </button>
              </form>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
function CheckCircle2Fallback() {
  return <Check size={18} />;
}
createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
