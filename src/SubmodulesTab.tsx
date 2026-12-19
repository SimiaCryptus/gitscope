import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  Boxes,
  Check,
  ChevronRight,
  Columns2,
  Copy,
  CornerDownRight,
  Download,
  ExternalLink,
  FolderGit2,
  GitBranch,
  GitCommitHorizontal,
  Globe,
  History,
  Layers,
  Link2,
  LoaderCircle,
  Pencil,
  Plus,
  RefreshCw,
  Rows2,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  DockWorkspace,
  type DockLayoutPreset,
  type DockPanelConfig,
  type LayoutNode,
} from "./DockWorkspace";
import {
  buildRemoteCommitUrl,
  loadCustomProviderRules,
  matchRemoteUrl,
} from "./remoteProviders";
import { deriveSubmodulePathFromUrl } from "./submodules";
import {
  fetchGitHubSnapshot,
  type GitHubRepoEntry,
  type GitHubSnapshot,
} from "./githubApi";
import { rpc } from "./store";
import type {
  GitSubmoduleInfo,
  GitSubmodulesSnapshot,
  Snapshot,
  SubmoduleAncestorInfo,
  SubmoduleLogSnapshot,
  SubmoduleStatusKind,
} from "./types";

function createDefaultSubmodulesLayout(): LayoutNode {
  return {
    type: "split",
    id: "sub-root-row",
    direction: "row",
    ratio: 0.36,
    a: { type: "panel", id: "submodules-list" },
    b: { type: "panel", id: "submodules-detail" },
  };
}

function createStackedSubmodulesLayout(): LayoutNode {
  return {
    type: "split",
    id: "sub-stack-col",
    direction: "column",
    ratio: 0.4,
    a: { type: "panel", id: "submodules-list" },
    b: { type: "panel", id: "submodules-detail" },
  };
}

const submodulesPresets: DockLayoutPreset[] = [
  {
    label: "Default",
    title: "Side-by-side submodules list and inspector",
    icon: <Columns2 size={13} />,
    layout: createDefaultSubmodulesLayout,
  },
  {
    label: "Stacked",
    title: "Stacked submodules list and inspector",
    icon: <Rows2 size={13} />,
    layout: createStackedSubmodulesLayout,
  },
];

function statusLabel(status: SubmoduleStatusKind): string {
  switch (status) {
    case "clean":
      return "Clean";
    case "uninitialized":
      return "Uninitialized";
    case "modified":
      return "Modified OID";
    case "dirty":
      return "Dirty";
    case "missing-gitlink":
      return "Uncommitted";
    case "untracked-gitlink":
      return "Untracked gitlink";
  }
}

function statusDescription(sm: GitSubmoduleInfo): string {
  switch (sm.status) {
    case "clean":
      return "Submodule is initialized and checked out at the exact commit recorded in HEAD.";
    case "uninitialized":
      return "Submodule is declared in the repository but not yet cloned locally.";
    case "modified":
      return "Checked-out commit inside the submodule differs from the gitlink recorded in HEAD.";
    case "dirty":
      return "Submodule working directory has uncommitted local changes.";
    case "missing-gitlink":
      return "Listed in .gitmodules, but not yet recorded as a 160000 gitlink commit in HEAD.";
    case "untracked-gitlink":
      return "Gitlink exists in HEAD tree, but no matching entry was found in .gitmodules.";
  }
}

function formatCommitTime(epochSeconds: number): string {
  if (!epochSeconds) return "";
  try {
    return new Date(epochSeconds * 1000).toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return "";
  }
}

interface SubmodulesProps {
  snapshot: Snapshot;
  isServerMode: boolean;
  proxyBase?: string;
  onRefreshRepo?: () => Promise<void> | void;
  onSwitchRepo?: (repoPath: string) => Promise<void> | void;
  onToast?: (msg: string) => void;
}

export function Submodules({
  snapshot,
  isServerMode,
  proxyBase = "/git",
  onRefreshRepo,
  onSwitchRepo,
  onToast,
}: SubmodulesProps) {
  const [subSnap, setSubSnap] = useState<GitSubmodulesSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [selectedKey, setSelectedKey] = useState<string>("");
  const [copiedId, setCopiedId] = useState("");
  const [recursiveMode, setRecursiveMode] = useState(true);

  // Add submodule form
  const [showAddForm, setShowAddForm] = useState(false);
  const [newUrl, setNewUrl] = useState("");
  const [newPath, setNewPath] = useState("");
  const [newBranch, setNewBranch] = useState("");
  const [newShallow, setNewShallow] = useState(true);
  const [newCloneNow, setNewCloneNow] = useState(true);

  // Edit submodule form
  const [editing, setEditing] = useState(false);
  const [editUrl, setEditUrl] = useState("");
  const [editBranch, setEditBranch] = useState("");
  const [editUpdate, setEditUpdate] = useState("");
  const [editIgnore, setEditIgnore] = useState("");
  const [editShallow, setEditShallow] = useState(false);

  // Submodule commit log
  const [subLog, setSubLog] = useState<SubmoduleLogSnapshot | null>(null);
  const [logLoading, setLogLoading] = useState(false);

  // Live GitHub metadata (embedded server mode)
  const [ghSnap, setGhSnap] = useState<GitHubSnapshot | null>(null);

  useEffect(() => {
    if (!isServerMode) return;
    let cancelled = false;
    fetchGitHubSnapshot(false)
      .then((data) => {
        if (!cancelled) setGhSnap(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isServerMode, snapshot.id, snapshot.repoPath]);

  const ghByPath = useMemo(() => {
    const map = new Map<string, GitHubRepoEntry>();
    for (const r of ghSnap?.repos || []) {
      map.set(r.path, r);
    }
    return map;
  }, [ghSnap]);

  const customRules = useMemo(() => loadCustomProviderRules(), []);

  async function loadSubmodules() {
    setLoading(true);
    setError("");
    try {
      const data = await rpc<GitSubmodulesSnapshot>("listSubmodules");
      setSubSnap(data);
      setSelectedKey((prev) => {
        if (prev && data.submodules.some((s) => s.fullPath === prev)) return prev;
        return data.submodules[0]?.fullPath || "";
      });
    } catch (e: any) {
      setError(e?.message || String(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadSubmodules();
  }, [snapshot.id, snapshot.head, snapshot.repoPath]);

  const submodules = subSnap?.submodules || [];
  const ancestors: SubmoduleAncestorInfo[] = subSnap?.ancestors || [];
  // Order ancestors outermost -> immediate parent for breadcrumb display
  const orderedAncestors = useMemo(
    () => [...ancestors].sort((a, b) => b.depth - a.depth),
    [ancestors],
  );
  const immediateParent = useMemo(
    () => ancestors.find((a) => a.depth === 1) || null,
    [ancestors],
  );

  const filteredSubmodules = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return submodules;
    return submodules.filter((sm) => {
      const hay = [
        sm.name,
        sm.path,
        sm.fullPath,
        sm.parentPath || "",
        sm.url,
        sm.resolvedUrl || "",
        sm.branch || "",
        sm.status,
        sm.recordedOid || "",
        sm.checkedOutOid || "",
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [submodules, search]);

  const selected = useMemo(() => {
    if (!submodules.length) return null;
    return (
      submodules.find((s) => s.fullPath === selectedKey) || submodules[0]
    );
  }, [submodules, selectedKey]);

  useEffect(() => {
    if (!selected) {
      setEditing(false);
      setSubLog(null);
      return;
    }
    setEditUrl(selected.url);
    setEditBranch(selected.branch || "");
    setEditUpdate(selected.update || "");
    setEditIgnore(selected.ignore || "");
    setEditShallow(Boolean(selected.shallow));
    setEditing(false);

    if (!selected.initialized) {
      setSubLog(null);
      return;
    }
    let active = true;
    setLogLoading(true);
    rpc<SubmoduleLogSnapshot>("submoduleLog", selected.fullPath, 15)
      .then((data) => {
        if (active) setSubLog(data);
      })
      .catch(() => {
        if (active) setSubLog(null);
      })
      .finally(() => {
        if (active) setLogLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    selected?.fullPath,
    selected?.initialized,
    selected?.checkedOutOid,
    snapshot.id,
    snapshot.repoPath,
  ]);

  const selectedMatch = useMemo(() => {
    if (!selected) return null;
    const effectiveUrl = selected.resolvedUrl || selected.url;
    if (!effectiveUrl) return null;
    return matchRemoteUrl(
      effectiveUrl,
      {
        branch: selected.checkedOutBranch || selected.branch || undefined,
        headOid: selected.checkedOutOid || selected.recordedOid || undefined,
        defaultBranch: selected.branch || undefined,
      },
      customRules,
    );
  }, [selected, customRules]);

  const addPreviewMatch = useMemo(() => {
    if (!newUrl.trim()) return null;
    return matchRemoteUrl(newUrl.trim(), {}, customRules);
  }, [newUrl, customRules]);

  const derivedAddPath = useMemo(
    () => deriveSubmodulePathFromUrl(newUrl),
    [newUrl],
  );

  async function copyText(text: string, id: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      onToast?.(`Copied ${label}`);
      setTimeout(() => setCopiedId((prev) => (prev === id ? "" : prev)), 1600);
    } catch {
      onToast?.("Clipboard unavailable");
    }
  }

  async function runAction(
    fn: () => Promise<GitSubmodulesSnapshot>,
    toastMsg: string,
    refreshRepo = false,
  ) {
    setBusy(true);
    setError("");
    try {
      const next = await fn();
      setSubSnap(next);
      setSelectedKey((prev) => {
        if (prev && next.submodules.some((s) => s.fullPath === prev)) return prev;
        return next.submodules[0]?.fullPath || "";
      });
      onToast?.(toastMsg);
      if (refreshRepo) {
        await onRefreshRepo?.();
      }
    } catch (e: any) {
      setError(e?.message || String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleSwitchRepo(repoPath: string, label: string) {
    if (!onSwitchRepo) return;
    setBusy(true);
    setError("");
    try {
      await onSwitchRepo(repoPath);
      onToast?.(`Switched to ${label}`);
    } catch (e: any) {
      setError(e?.message || String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleAddSubmodule(e: React.FormEvent) {
    e.preventDefault();
    if (!newUrl.trim()) return;
    const targetPath = newPath.trim() || derivedAddPath;
    await runAction(
      () =>
        rpc<GitSubmodulesSnapshot>("addSubmodule", {
          url: newUrl.trim(),
          path: targetPath || undefined,
          branch: newBranch.trim() || undefined,
          shallow: newShallow,
          clone: newCloneNow,
          proxyBase,
        }),
      `Added submodule ${targetPath || newUrl.trim()}`,
      true,
    );
    setNewUrl("");
    setNewPath("");
    setNewBranch("");
    setShowAddForm(false);
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !editUrl.trim()) return;
    await runAction(
      () =>
        rpc<GitSubmodulesSnapshot>("editSubmodule", {
          name: selected.name,
          fullPath: selected.fullPath,
          parentPath: selected.parentPath,
          url: editUrl.trim(),
          branch: editBranch.trim() || null,
          update: editUpdate.trim() || null,
          ignore: editIgnore.trim() || null,
          shallow: editShallow,
          syncConfig: true,
        }),
      `Updated submodule "${selected.fullPath}"`,
      true,
    );
    setEditing(false);
  }

  async function handleRemove(sm: GitSubmoduleInfo) {
    const ok = window.confirm(
      `Remove submodule "${sm.fullPath}" from .gitmodules, .git/config, and working tree?`,
    );
    if (!ok) return;
    await runAction(
      () =>
        rpc<GitSubmodulesSnapshot>("removeSubmodule", sm.fullPath, {
          removeFiles: true,
        }),
      `Removed submodule "${sm.fullPath}"`,
      true,
    );
  }

  const initializedCount = submodules.filter((s) => s.initialized).length;
  const nestedTotal = submodules.filter((s) => s.depth > 0).length;
  const parentPointerMatches =
    immediateParent?.recordedOid && snapshot.head
      ? immediateParent.recordedOid === snapshot.head
      : null;

  const listPanel = (
    <div className="submodules-list-panel">
      {error && (
        <div className="remotes-error-banner" role="alert">
          <AlertCircle size={14} />
          <span>{error}</span>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setError("")}
            aria-label="Dismiss error"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {showAddForm && (
        <form className="remotes-add-form" onSubmit={handleAddSubmodule}>
          <div className="remotes-add-form-title">
            <strong>Add submodule</strong>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setShowAddForm(false)}
              aria-label="Close add submodule form"
            >
              <X size={13} />
            </button>
          </div>
          <input
            type="text"
            value={newUrl}
            onChange={(e) => setNewUrl(e.target.value)}
            placeholder="Repository URL (e.g. https://github.com/org/repo.git)"
            aria-label="Submodule repository URL"
            required
          />
          {addPreviewMatch && (
            <div className="remotes-url-preview">
              <span className="pill">{addPreviewMatch.providerLabel}</span>
              <span>
                {addPreviewMatch.displayPath || addPreviewMatch.parsed.host}
              </span>
            </div>
          )}
          <input
            type="text"
            value={newPath}
            onChange={(e) => setNewPath(e.target.value)}
            placeholder={
              derivedAddPath
                ? `Path (default: ${derivedAddPath})`
                : "Submodule path (e.g. libs/core)"
            }
            aria-label="Submodule path"
          />
          <input
            type="text"
            value={newBranch}
            onChange={(e) => setNewBranch(e.target.value)}
            placeholder="Tracked branch (optional, e.g. main)"
            aria-label="Submodule branch"
          />
          <div className="submodules-checkbox-row">
            <label>
              <input
                type="checkbox"
                checked={newCloneNow}
                onChange={(e) => setNewCloneNow(e.target.checked)}
              />
              <span>Clone immediately</span>
            </label>
            <label>
              <input
                type="checkbox"
                checked={newShallow}
                onChange={(e) => setNewShallow(e.target.checked)}
              />
              <span>Shallow</span>
            </label>
          </div>
          <div className="remotes-form-actions">
            <button
              type="submit"
              className="primary"
              disabled={busy || !newUrl.trim()}
            >
              {busy ? (
                <LoaderCircle size={13} className="spin" />
              ) : (
                <Plus size={13} />
              )}
              Add submodule
            </button>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              disabled={busy}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="remotes-search-bar">
        <Search size={13} />
        <input
          type="search"
          className="remotes-search-input"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter submodules by path, URL, status…"
          aria-label="Filter submodules"
        />
      </div>

      <div className="remotes-items">
        {loading ? (
          <div className="remotes-empty">
            <LoaderCircle size={18} className="spin" />
            <span>Loading submodules…</span>
          </div>
        ) : filteredSubmodules.length === 0 ? (
          <div className="remotes-empty">
            <Boxes size={22} />
            <p>
              {submodules.length === 0
                ? "No submodules in this repository."
                : "No submodules match your filter."}
            </p>
            {submodules.length === 0 && (
              <button
                type="button"
                className="primary"
                onClick={() => setShowAddForm(true)}
              >
                <Plus size={13} /> Add submodule
              </button>
            )}
          </div>
        ) : (
          filteredSubmodules.map((sm) => {
            const active = selected?.fullPath === sm.fullPath;
            const shortOid = (sm.checkedOutOid || sm.recordedOid || "").slice(
              0,
              7,
            );
            const indentPx = Math.min(sm.depth, 5) * 16;
            return (
              <button
                key={sm.fullPath}
                type="button"
                className={`submodule-list-item ${active ? "active" : ""} ${sm.depth > 0 ? "is-nested" : ""}`}
                style={indentPx ? { paddingLeft: `${12 + indentPx}px` } : undefined}
                onClick={() => setSelectedKey(sm.fullPath)}
              >
                <div className="submodule-list-item-top">
                  <span className="submodule-list-name">
                    {sm.depth > 0 ? (
                      <CornerDownRight size={13} className="submodule-nest-icon" />
                    ) : (
                      <FolderGit2 size={14} />
                    )}
                    <strong title={sm.fullPath}>{sm.path}</strong>
                  </span>
                  <span className={`submodule-status-pill status-${sm.status}`}>
                    {statusLabel(sm.status)}
                  </span>
                </div>
                <div className="submodule-list-url" title={sm.url}>
                  {sm.url || "(no URL in .gitmodules)"}
                </div>
                <div className="submodule-list-meta">
                  {shortOid && (
                    <span className="mono submodule-oid-chip">{shortOid}</span>
                  )}
                  {sm.branch && (
                    <span className="submodule-branch-chip">
                      <GitBranch size={11} /> {sm.branch}
                    </span>
                  )}
                  {sm.nestedCount ? (
                    <span className="submodule-branch-chip">
                      <Layers size={11} /> {sm.nestedCount} nested
                    </span>
                  ) : null}
                  {sm.dirty && (
                    <span className="submodule-dirty-chip">dirty</span>
                  )}
                </div>
              </button>
            );
          })
        )}
      </div>

      <div className="remotes-list-footer">
        <span className="submodules-footer-summary">
          {initializedCount}/{submodules.length} initialized
          {nestedTotal > 0 ? ` · ${nestedTotal} nested` : ""}
        </span>
        {submodules.length > 0 && (
          <div className="submodules-footer-actions">
            <label
              className="submodules-recursive-toggle"
              title="Apply init, sync, and update recursively to nested submodules"
            >
              <input
                type="checkbox"
                checked={recursiveMode}
                onChange={(e) => setRecursiveMode(e.target.checked)}
              />
              <span>Recursive</span>
            </label>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void runAction(
                  () =>
                    rpc<GitSubmodulesSnapshot>("updateSubmodule", {
                      init: true,
                      recursive: recursiveMode,
                      proxyBase,
                    }),
                  recursiveMode
                    ? "Updated all submodules recursively"
                    : "Updated direct submodules",
                  true,
                )
              }
              title="Initialize and update all submodules"
            >
              Update all
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void runAction(
                  () =>
                    rpc<GitSubmodulesSnapshot>("syncSubmodule", undefined, {
                      recursive: recursiveMode,
                    }),
                  "Synced submodule URLs",
                )
              }
              title="Sync URLs from .gitmodules to .git/config and submodule remotes"
            >
              Sync all
            </button>
          </div>
        )}
      </div>
    </div>
  );

  const recordedCommitUrl =
    selected?.recordedOid && selectedMatch
      ? buildRemoteCommitUrl(selectedMatch, selected.recordedOid)
      : null;
  const checkedOutCommitUrl =
    selected?.checkedOutOid && selectedMatch
      ? buildRemoteCommitUrl(selectedMatch, selected.checkedOutOid)
      : null;

  const detailPanel = (
    <div className="remotes-detail-panel">
      {!selected ? (
        <div className="remotes-empty">
          <Boxes size={28} />
          <h3>Submodule Inspector</h3>
          <p>
            {orderedAncestors.length > 0
              ? `This repository is nested inside ${orderedAncestors.map((a) => a.name).join(" / ")} and has no child submodules yet.`
              : "Track nested Git repositories declared in .gitmodules and 160000 gitlink tree entries."}
          </p>
          <button
            type="button"
            className="primary"
            onClick={() => setShowAddForm(true)}
          >
            <Plus size={14} /> Add submodule
          </button>
        </div>
      ) : (
        <div className="remotes-detail-content">
          <div className="remotes-hero">
            <div className="remotes-hero-title">
              <div className="remotes-hero-badges">
                <span className={`submodule-status-pill status-${selected.status}`}>
                  {statusLabel(selected.status)}
                </span>
                {selected.depth > 0 && (
                  <span className="pill">Depth {selected.depth}</span>
                )}
                {selectedMatch && (
                  <span className="pill">{selectedMatch.providerLabel}</span>
                )}
                {selected.configured ? (
                  <span className="pill">Configured</span>
                ) : (
                  <span className="pill">Not in .git/config</span>
                )}
              </div>
              <h2>{selected.fullPath}</h2>
              {selected.parentPath && (
                <p className="submodules-hero-subtitle">
                  Nested inside <code>{selected.parentPath}</code> (relative path:{" "}
                  <code>{selected.path}</code>)
                </p>
              )}
              {selected.name !== selected.path && (
                <p className="submodules-hero-subtitle">
                  Submodule name: <code>{selected.name}</code>
                </p>
              )}
              <p className="submodules-hero-desc">{statusDescription(selected)}</p>
            </div>
            <div className="remotes-hero-actions">
              {isServerMode &&
                selected.initialized &&
                selected.repoPath &&
                onSwitchRepo && (
                  <button
                    type="button"
                    className="primary"
                    disabled={busy}
                    onClick={() =>
                      void handleSwitchRepo(selected.repoPath!, selected.fullPath)
                    }
                    title="Open this submodule as the active GitScope repository"
                  >
                    <ArrowUpRight size={13} /> Open repo
                  </button>
                )}
              {!selected.configured && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runAction(
                      () =>
                        rpc<GitSubmodulesSnapshot>(
                          "initSubmodule",
                          selected.fullPath,
                          { recursive: recursiveMode },
                        ),
                      `Initialized "${selected.fullPath}"`,
                    )
                  }
                >
                  Init
                </button>
              )}
              <button
                type="button"
                className={
                  isServerMode && selected.initialized ? undefined : "primary"
                }
                disabled={busy || !(selected.resolvedUrl || selected.url)}
                onClick={() =>
                  void runAction(
                    () =>
                      rpc<GitSubmodulesSnapshot>("updateSubmodule", {
                        nameOrPath: selected.fullPath,
                        init: true,
                        remote: false,
                        recursive: recursiveMode,
                        proxyBase,
                      }),
                    selected.initialized
                      ? `Updated "${selected.fullPath}"`
                      : `Cloned "${selected.fullPath}"`,
                    true,
                  )
                }
                title={
                  selected.initialized
                    ? "Fetch and checkout recorded commit"
                    : "Clone and initialize this submodule"
                }
              >
                {busy ? (
                  <LoaderCircle size={13} className="spin" />
                ) : (
                  <Download size={13} />
                )}
                {selected.initialized ? "Update" : "Clone / Init"}
              </button>
              {selected.initialized && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runAction(
                      () =>
                        rpc<GitSubmodulesSnapshot>("updateSubmodule", {
                          nameOrPath: selected.fullPath,
                          init: true,
                          remote: true,
                          recursive: recursiveMode,
                          proxyBase,
                        }),
                      `Updated "${selected.fullPath}" to latest remote commit`,
                      true,
                    )
                  }
                  title="Fetch and checkout latest commit from tracked remote branch"
                >
                  <RefreshCw size={13} /> Update --remote
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void runAction(
                    () =>
                      rpc<GitSubmodulesSnapshot>(
                        "syncSubmodule",
                        selected.fullPath,
                        { recursive: recursiveMode },
                      ),
                    `Synced URL for "${selected.fullPath}"`,
                  )
                }
                title="Sync URL from .gitmodules into .git/config and submodule origin"
              >
                <Link2 size={13} /> Sync
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setEditing((v) => !v)}
                title="Edit submodule .gitmodules settings"
              >
                <Pencil size={13} /> Edit
              </button>
              <button
                type="button"
                className="danger"
                disabled={busy}
                onClick={() => void handleRemove(selected)}
                title="Remove submodule"
              >
                <Trash2 size={13} /> Remove
              </button>
            </div>
          </div>

          {editing && (
            <form className="remotes-edit-form" onSubmit={handleSaveEdit}>
              <div className="remotes-add-form-title">
                <strong>Edit submodule &ldquo;{selected.fullPath}&rdquo;</strong>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setEditing(false)}
                  aria-label="Close edit form"
                >
                  <X size={13} />
                </button>
              </div>
              <label>
                <span>URL</span>
                <input
                  type="text"
                  value={editUrl}
                  onChange={(e) => setEditUrl(e.target.value)}
                  required
                />
              </label>
              <label>
                <span>Tracked branch (optional)</span>
                <input
                  type="text"
                  value={editBranch}
                  onChange={(e) => setEditBranch(e.target.value)}
                  placeholder="e.g. main"
                />
              </label>
              <label>
                <span>Update strategy (optional)</span>
                <input
                  type="text"
                  value={editUpdate}
                  onChange={(e) => setEditUpdate(e.target.value)}
                  placeholder="checkout | rebase | merge | none"
                />
              </label>
              <label>
                <span>Ignore mode (optional)</span>
                <input
                  type="text"
                  value={editIgnore}
                  onChange={(e) => setEditIgnore(e.target.value)}
                  placeholder="none | untracked | dirty | all"
                />
              </label>
              <div className="submodules-checkbox-row">
                <label>
                  <input
                    type="checkbox"
                    checked={editShallow}
                    onChange={(e) => setEditShallow(e.target.checked)}
                  />
                  <span>Recommend shallow clone</span>
                </label>
              </div>
              <div className="remotes-form-actions">
                <button type="submit" className="primary" disabled={busy}>
                  Save &amp; Sync
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  disabled={busy}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {/* Commit pointer comparison */}
          <div className="submodules-oid-grid">
            <div className="submodules-oid-card">
              <div className="submodules-oid-card-label">
                <GitCommitHorizontal size={13} />
                <span>Recorded in parent HEAD (gitlink)</span>
              </div>
              {selected.recordedOid ? (
                <div className="submodules-oid-card-value">
                  <code className="mono" title={selected.recordedOid}>
                    {selected.recordedOid.slice(0, 12)}
                  </code>
                  <div className="submodules-oid-card-actions">
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() =>
                        void copyText(
                          selected.recordedOid!,
                          "recorded-oid",
                          "recorded OID",
                        )
                      }
                      title="Copy full commit OID"
                    >
                      {copiedId === "recorded-oid" ? (
                        <Check size={12} />
                      ) : (
                        <Copy size={12} />
                      )}
                    </button>
                    {recordedCommitUrl && (
                      <a
                        href={recordedCommitUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="icon-btn"
                        title="Open recorded commit in browser"
                      >
                        <ExternalLink size={12} />
                      </a>
                    )}
                  </div>
                </div>
              ) : (
                <div className="submodules-oid-empty">
                  Not yet committed to parent HEAD
                </div>
              )}
            </div>

            <div className="submodules-oid-card">
              <div className="submodules-oid-card-label">
                <FolderGit2 size={13} />
                <span>Checked out locally</span>
              </div>
              {selected.initialized && selected.checkedOutOid ? (
                <>
                  <div className="submodules-oid-card-value">
                    <code className="mono" title={selected.checkedOutOid}>
                      {selected.checkedOutOid.slice(0, 12)}
                    </code>
                    {selected.checkedOutBranch && (
                      <span className="pill">
                        <GitBranch size={11} /> {selected.checkedOutBranch}
                      </span>
                    )}
                    <div className="submodules-oid-card-actions">
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() =>
                          void copyText(
                            selected.checkedOutOid!,
                            "checkedout-oid",
                            "checked-out OID",
                          )
                        }
                        title="Copy full commit OID"
                      >
                        {copiedId === "checkedout-oid" ? (
                          <Check size={12} />
                        ) : (
                          <Copy size={12} />
                        )}
                      </button>
                      {checkedOutCommitUrl && (
                        <a
                          href={checkedOutCommitUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="icon-btn"
                          title="Open checked-out commit in browser"
                        >
                          <ExternalLink size={12} />
                        </a>
                      )}
                    </div>
                  </div>
                  {selected.checkedOutMessage && (
                    <div className="submodules-oid-message">
                      {selected.checkedOutMessage}
                    </div>
                  )}
                </>
              ) : (
                <div className="submodules-oid-empty">
                  Not initialized locally
                </div>
              )}
            </div>
          </div>

          {/* GitHub status (embedded mode) */}
          {isServerMode &&
            (() => {
              const ghEntry = ghByPath.get(selected.fullPath);
              const d = ghEntry?.data;
              if (!ghEntry?.github || !d) return null;
              return (
                <div className="submodules-section">
                  <h3>GitHub ({ghEntry.github.slug})</h3>
                  <div className="gh-repo-row-metrics" style={{ marginBottom: 6 }}>
                    {d.primaryBranch && (
                      <span className="gh-mini-pill" title="Primary branch">
                        <GitBranch size={10} /> {d.primaryBranch}
                      </span>
                    )}
                    <a
                      className="gh-mini-pill accent"
                      href={`${d.url}/pulls`}
                      target="_blank"
                      rel="noreferrer"
                      style={{ textDecoration: "none" }}
                    >
                      {d.openPrCount} PR{d.openPrCount === 1 ? "" : "s"}
                    </a>
                    <a
                      className="gh-mini-pill"
                      href={`${d.url}/issues`}
                      target="_blank"
                      rel="noreferrer"
                      style={{ textDecoration: "none" }}
                    >
                      {d.openIssueCount} issue{d.openIssueCount === 1 ? "" : "s"}
                    </a>
                    {(d.latestRelease || d.latestTag) && (
                      <span className="gh-mini-pill">
                        {d.latestRelease?.tagName || d.latestTag}
                        {typeof d.commitsSinceRelease === "number" && (
                          <span
                            className={`gh-since-delta ${d.commitsSinceRelease > 0 ? "ahead" : ""}`}
                          >
                            +{d.commitsSinceRelease}
                          </span>
                        )}
                      </span>
                    )}
                    <span className={`gh-ci-badge ${d.ciSummary}`}>
                      CI: {d.ciSummary}
                    </span>
                  </div>
                </div>
              );
            })()}

          {/* Configuration table */}
          <div className="submodules-section">
            <h3>Configuration</h3>
            <dl className="submodules-meta-list">
              <dt>Full path</dt>
              <dd>
                <code>{selected.fullPath}</code>
              </dd>
              {selected.parentPath && (
                <>
                  <dt>Parent submodule</dt>
                  <dd>
                    <code>{selected.parentPath}</code>
                  </dd>
                </>
              )}
              <dt>URL</dt>
              <dd className="submodules-url-cell">
                <code>{selected.url || "—"}</code>
                {selected.url && (
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() =>
                      void copyText(selected.url, "sub-url", "submodule URL")
                    }
                    title="Copy URL"
                  >
                    {copiedId === "sub-url" ? (
                      <Check size={12} />
                    ) : (
                      <Copy size={12} />
                    )}
                  </button>
                )}
              </dd>
              {selected.resolvedUrl && (
                <>
                  <dt>Resolved URL</dt>
                  <dd>
                    <code>{selected.resolvedUrl}</code>
                  </dd>
                </>
              )}
              {selected.branch && (
                <>
                  <dt>Tracked branch</dt>
                  <dd>
                    <code>{selected.branch}</code>
                  </dd>
                </>
              )}
              {selected.update && (
                <>
                  <dt>Update mode</dt>
                  <dd>
                    <code>{selected.update}</code>
                  </dd>
                </>
              )}
              {typeof selected.shallow === "boolean" && (
                <>
                  <dt>Shallow</dt>
                  <dd>{selected.shallow ? "true" : "false"}</dd>
                </>
              )}
              {selected.ignore && (
                <>
                  <dt>Ignore</dt>
                  <dd>
                    <code>{selected.ignore}</code>
                  </dd>
                </>
              )}
              {selected.gitdir && (
                <>
                  <dt>Git directory</dt>
                  <dd>
                    <code>{selected.gitdir}</code>
                  </dd>
                </>
              )}
            </dl>
          </div>

          {/* Provider web links */}
          {selectedMatch && selectedMatch.links.length > 0 && (
            <div className="submodules-section">
              <h3>
                <Globe size={14} /> Upstream web links
              </h3>
              <div className="submodules-links-grid">
                {selectedMatch.links.slice(0, 8).map((link) => (
                  <a
                    key={link.id}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="submodule-web-link"
                    title={link.url}
                  >
                    <span>{link.label}</span>
                    <ExternalLink size={12} />
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* Recent commits inside submodule */}
          {selected.initialized && (
            <div className="submodules-section">
              <h3>
                <History size={14} /> Recent submodule commits
              </h3>
              {logLoading ? (
                <div className="submodules-log-loading">
                  <LoaderCircle size={14} className="spin" /> Loading commits…
                </div>
              ) : subLog && subLog.commits.length > 0 ? (
                <ul className="submodules-commit-list">
                  {subLog.commits.map((c) => {
                    const commitUrl = selectedMatch
                      ? buildRemoteCommitUrl(selectedMatch, c.oid)
                      : null;
                    return (
                      <li key={c.oid} className="submodules-commit-row">
                        <code className="mono submodules-commit-oid">
                          {c.oid.slice(0, 7)}
                        </code>
                        <span className="submodules-commit-msg">
                          {c.message.split("\n")[0]}
                        </span>
                        <span className="submodules-commit-author">
                          {c.author}
                        </span>
                        <span className="submodules-commit-date">
                          {formatCommitTime(c.time)}
                        </span>
                        {commitUrl && (
                          <a
                            href={commitUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="icon-btn"
                            title="Open commit on remote host"
                          >
                            <ExternalLink size={12} />
                          </a>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="submodules-oid-empty">
                  No commits found in this submodule repository.
                </p>
              )}
            </div>
          )}

          {isServerMode && (
            <p className="submodules-server-note">
              Tip: You can also run <code>git submodule</code> commands in the
              Terminal view.
            </p>
          )}
        </div>
      )}
    </div>
  );

  const panels: DockPanelConfig[] = [
    {
      id: "submodules-list",
      title: `Submodules (${submodules.length})`,
      icon: <Boxes size={14} />,
      headerExtra: (
        <div className="remotes-header-extra">
          <button
            type="button"
            className="icon-btn"
            onClick={() => void loadSubmodules()}
            disabled={loading || busy}
            title="Refresh submodules"
            aria-label="Refresh submodules"
          >
            <RefreshCw size={13} className={loading ? "spin" : ""} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setShowAddForm((v) => !v)}
            disabled={busy}
            title="Add submodule"
            aria-label="Add submodule"
          >
            <Plus size={13} />
          </button>
        </div>
      ),
      content: listPanel,
    },
    {
      id: "submodules-detail",
      title: selected ? selected.fullPath : "Submodule details",
      icon: <FolderGit2 size={14} />,
      content: detailPanel,
    },
  ];

  return (
    <div className="submodules-view-shell">
      {orderedAncestors.length > 0 && (
        <div
          className="submodules-ancestor-bar"
          role="navigation"
          aria-label="Superproject ancestor hierarchy"
        >
          <span className="submodules-ancestor-label">
            <Layers size={13} /> Superprojects
          </span>
          <div className="submodules-ancestor-chain">
            {orderedAncestors.map((anc) => (
              <span key={anc.repoPath} className="submodules-ancestor-step">
                {isServerMode && onSwitchRepo ? (
                  <button
                    type="button"
                    className="submodules-ancestor-chip"
                    disabled={busy}
                    onClick={() => void handleSwitchRepo(anc.repoPath, anc.name)}
                    title={`Switch to ancestor repository ${anc.name} (${anc.repoPath})`}
                  >
                    <FolderGit2 size={12} />
                    <strong>{anc.name}</strong>
                    {anc.branch && (
                      <span className="submodules-ancestor-meta">
                        <GitBranch size={10} /> {anc.branch}
                      </span>
                    )}
                    {anc.head && (
                      <code className="mono submodules-ancestor-oid">
                        {anc.head.slice(0, 7)}
                      </code>
                    )}
                  </button>
                ) : (
                  <span
                    className="submodules-ancestor-chip static"
                    title={anc.repoPath}
                  >
                    <FolderGit2 size={12} />
                    <strong>{anc.name}</strong>
                  </span>
                )}
                <ChevronRight size={13} className="submodules-ancestor-sep" />
              </span>
            ))}
            <span className="submodules-ancestor-current">
              <FolderGit2 size={12} />
              <strong>{snapshot.name}</strong>
              {immediateParent && (
                <span className="submodules-ancestor-relpath">
                  ({immediateParent.relativePath})
                </span>
              )}
              {parentPointerMatches === true && (
                <span
                  className="submodule-status-pill status-clean"
                  title="Parent superproject gitlink matches this repository's HEAD"
                >
                  Matches parent gitlink
                </span>
              )}
              {parentPointerMatches === false && immediateParent?.recordedOid && (
                <span
                  className="submodule-status-pill status-modified"
                  title={`Parent superproject records ${immediateParent.recordedOid.slice(0, 7)}, current HEAD is ${snapshot.head.slice(0, 7)}`}
                >
                  Differs from parent ({immediateParent.recordedOid.slice(0, 7)})
                </span>
              )}
            </span>
          </div>
        </div>
      )}
      <div className="remotes-dock-shell submodules-dock-body">
        <DockWorkspace
          storageKey="gitscope-dock-submodules-v1"
          panels={panels}
          defaultLayout={createDefaultSubmodulesLayout}
          presets={submodulesPresets}
        />
      </div>
    </div>
  );
}
