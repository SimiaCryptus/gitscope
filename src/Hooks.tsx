import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  Columns2,
  FileCode2,
  FilePlus2,
  FolderCog,
  LoaderCircle,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Rows2,
  Save,
  Search,
  Sparkles,
  Trash2,
  Webhook,
} from "lucide-react";
import { Code } from "./Editor";
import {
  DockWorkspace,
  type DockLayoutPreset,
  type DockPanelConfig,
  type LayoutNode,
} from "./DockWorkspace";
import {
  HOOK_CATEGORIES,
  STANDARD_HOOK_MAP,
  validateHookName,
  type HookCategory,
} from "./hooksCatalog";
import { rpc } from "./store";
import type { GitHookInfo, GitHooksSnapshot, Snapshot } from "./types";

function createDefaultHooksLayout(): LayoutNode {
  return {
    type: "split",
    id: "hk-root-row",
    direction: "row",
    ratio: 0.34,
    a: { type: "panel", id: "hook-list" },
    b: { type: "panel", id: "hook-editor" },
  };
}

function createStackedHooksLayout(): LayoutNode {
  return {
    type: "split",
    id: "hk-stack-col",
    direction: "column",
    ratio: 0.42,
    a: { type: "panel", id: "hook-list" },
    b: { type: "panel", id: "hook-editor" },
  };
}

const hooksPresets: DockLayoutPreset[] = [
  {
    label: "Default",
    title: "Side-by-side hooks list and editor",
    icon: <Columns2 size={13} />,
    layout: createDefaultHooksLayout,
  },
  {
    label: "Stacked",
    title: "Stacked hooks list and editor",
    icon: <Rows2 size={13} />,
    layout: createStackedHooksLayout,
  },
];

interface HooksProps {
  snapshot: Snapshot;
  onToast?: (msg: string) => void;
}

export function Hooks({ snapshot, onToast }: HooksProps) {
  const [hooksSnap, setHooksSnap] = useState<GitHooksSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const [category, setCategory] = useState<HookCategory | "all">("all");
  const [onlyConfigured, setOnlyConfigured] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedName, setSelectedName] = useState("pre-commit");

  // Editor draft state
  const [draftContent, setDraftContent] = useState("");
  const [draftEnabled, setDraftEnabled] = useState(true);
  const [creatingNew, setCreatingNew] = useState(false);

  // core.hooksPath editor
  const [hooksPathInput, setHooksPathInput] = useState("");
  const [editingPath, setEditingPath] = useState(false);

  // Custom hook creation
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customHookName, setCustomHookName] = useState("");

  async function loadHooks() {
    setLoading(true);
    setError("");
    try {
      const data = await rpc<GitHooksSnapshot>("listHooks");
      setHooksSnap(data);
      setHooksPathInput(data.configuredHooksPath || "");
    } catch (e: any) {
      setError(e?.message || String(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadHooks();
  }, [snapshot.id]);

  const hooks = hooksSnap?.hooks || [];

  const selectedHook: GitHookInfo | null = useMemo(() => {
    if (!hooks.length) return null;
    return hooks.find((h) => h.name === selectedName) || hooks[0];
  }, [hooks, selectedName]);

  // Sync draft when selected hook changes or snapshot refreshes
  useEffect(() => {
    if (!selectedHook) {
      setDraftContent("");
      setDraftEnabled(true);
      setCreatingNew(false);
      return;
    }
    if (selectedHook.exists) {
      setDraftContent(selectedHook.content);
      setDraftEnabled(selectedHook.enabled);
      setCreatingNew(false);
    } else {
      setDraftContent("");
      setDraftEnabled(true);
      setCreatingNew(false);
    }
  }, [
    selectedHook?.name,
    selectedHook?.exists,
    selectedHook?.content,
    selectedHook?.enabled,
  ]);

  const filteredHooks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return hooks.filter((h) => {
      if (onlyConfigured && !h.exists) return false;
      const doc = STANDARD_HOOK_MAP.get(h.name);
      const hookCat: HookCategory = doc ? doc.category : "custom";
      if (category !== "all" && hookCat !== category) return false;
      if (q) {
        const hay = `${h.name} ${doc?.summary || ""} ${doc?.description || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [hooks, category, onlyConfigured, search]);

  const activeCount = useMemo(
    () => hooks.filter((h) => h.exists && h.enabled).length,
    [hooks],
  );
  const configuredCount = useMemo(
    () => hooks.filter((h) => h.exists).length,
    [hooks],
  );

  const selectedDoc = selectedHook
    ? STANDARD_HOOK_MAP.get(selectedHook.name)
    : undefined;
  const isDirty = Boolean(
    selectedHook &&
      (creatingNew ||
        (selectedHook.exists &&
          (draftContent !== selectedHook.content ||
            draftEnabled !== selectedHook.enabled))),
  );

  async function handleSaveHook() {
    if (!selectedHook) return;
    setBusy(true);
    setError("");
    try {
      const updated = await rpc<GitHooksSnapshot>(
        "saveHook",
        selectedHook.name,
        draftContent,
        draftEnabled,
      );
      setHooksSnap(updated);
      setCreatingNew(false);
      onToast?.(
        `Saved hook "${selectedHook.name}" (${draftEnabled ? "enabled" : "disabled"}).`,
      );
    } catch (e: any) {
      setError(e?.message || String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleHook(hook: GitHookInfo, nextEnabled: boolean) {
    setBusy(true);
    setError("");
    try {
      const updated = await rpc<GitHooksSnapshot>(
        "toggleHook",
        hook.name,
        nextEnabled,
      );
      setHooksSnap(updated);
      onToast?.(
        `${nextEnabled ? "Enabled" : "Disabled"} hook "${hook.name}".`,
      );
    } catch (e: any) {
      setError(e?.message || String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteHook(hook: GitHookInfo) {
    if (!confirm(`Delete hook "${hook.name}" from ${hooksSnap?.hooksPath || ".git/hooks"}?`)) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const updated = await rpc<GitHooksSnapshot>("deleteHook", hook.name);
      setHooksSnap(updated);
      setCreatingNew(false);
      onToast?.(`Deleted hook "${hook.name}".`);
    } catch (e: any) {
      setError(e?.message || String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveHooksPath(nextPath: string | null) {
    setBusy(true);
    setError("");
    try {
      const updated = await rpc<GitHooksSnapshot>("setHooksPath", nextPath);
      setHooksSnap(updated);
      setHooksPathInput(updated.configuredHooksPath || "");
      setEditingPath(false);
      onToast?.(
        updated.isCustomPath
          ? `Set core.hooksPath to "${updated.hooksPath}".`
          : "Reset core.hooksPath to default (.git/hooks).",
      );
    } catch (e: any) {
      setError(e?.message || String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateCustomHook(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    let validName: string;
    try {
      validName = validateHookName(customHookName);
    } catch (err: any) {
      setError(err?.message || String(err));
      return;
    }
    setBusy(true);
    try {
      const starter = `#!/usr/bin/env bash\nset -euo pipefail\n\n# Custom hook: ${validName}\n`;
      const updated = await rpc<GitHooksSnapshot>(
        "saveHook",
        validName,
        starter,
        true,
      );
      setHooksSnap(updated);
      setSelectedName(validName);
      setCustomHookName("");
      setShowCustomForm(false);
      onToast?.(`Created custom hook "${validName}".`);
    } catch (err: any) {
      setError(err?.message || String(err));
    } finally {
      setBusy(false);
    }
  }

  const panels: DockPanelConfig[] = [
    {
      id: "hook-list",
      title: "Git Hooks",
      icon: <Webhook size={15} />,
      headerExtra: (
        <div className="hooks-header-extra">
          <span className="muted">
            {activeCount} active · {configuredCount} configured
          </span>
          <button
            type="button"
            className="dock-ctrl-btn"
            title="New custom hook"
            aria-label="New custom hook"
            onClick={() => setShowCustomForm((v) => !v)}
          >
            <Plus size={13} />
          </button>
          <button
            type="button"
            className="dock-ctrl-btn"
            title="Refresh hooks"
            aria-label="Refresh hooks"
            onClick={() => void loadHooks()}
          >
            <RefreshCw size={13} />
          </button>
        </div>
      ),
      content: (
        <div className="hooks-list-panel">
          {/* core.hooksPath Configuration Strip */}
          <div className="hooks-path-bar">
            <div className="hooks-path-row">
              <FolderCog size={14} />
              <span className="muted">Directory:</span>
              <code className="hooks-path-code">
                {hooksSnap?.hooksPath || ".git/hooks"}
              </code>
              {hooksSnap?.isCustomPath && (
                <span className="pill accent">core.hooksPath</span>
              )}
              <button
                type="button"
                className="secondary small hooks-path-edit-btn"
                onClick={() => {
                  setEditingPath((v) => !v);
                  setHooksPathInput(hooksSnap?.configuredHooksPath || "");
                }}
              >
                {editingPath ? "Cancel" : "Configure"}
              </button>
            </div>
            {editingPath && (
              <form
                className="hooks-path-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSaveHooksPath(hooksPathInput);
                }}
              >
                <input
                  type="text"
                  aria-label="core.hooksPath"
                  placeholder="e.g. .githooks (leave blank for .git/hooks)"
                  value={hooksPathInput}
                  onChange={(e) => setHooksPathInput(e.target.value)}
                  disabled={busy}
                />
                <button
                  type="submit"
                  className="primary small"
                  disabled={busy}
                >
                  Save path
                </button>
                {hooksSnap?.isCustomPath && (
                  <button
                    type="button"
                    className="secondary small"
                    disabled={busy}
                    onClick={() => void handleSaveHooksPath(null)}
                  >
                    Reset default
                  </button>
                )}
              </form>
            )}
          </div>

          {showCustomForm && (
            <form
              className="hooks-custom-form"
              onSubmit={(e) => void handleCreateCustomHook(e)}
            >
              <input
                type="text"
                aria-label="Custom hook name"
                placeholder="Custom hook name (e.g. post-deploy)"
                value={customHookName}
                onChange={(e) => setCustomHookName(e.target.value)}
                disabled={busy}
                autoFocus
              />
              <button
                type="submit"
                className="primary small"
                disabled={busy || !customHookName.trim()}
              >
                Create
              </button>
            </form>
          )}

          {error && (
            <div className="hooks-error-banner" role="alert">
              <AlertCircle size={14} />
              <span>{error}</span>
            </div>
          )}

          {/* Filters */}
          <div className="hooks-filters">
            <label className="search-box hooks-search">
              <Search size={13} />
              <input
                aria-label="Search hooks"
                placeholder="Filter hooks…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <label className="hooks-configured-toggle">
              <input
                type="checkbox"
                checked={onlyConfigured}
                onChange={(e) => setOnlyConfigured(e.target.checked)}
              />
              <span>Configured only</span>
            </label>
          </div>

          <div className="hooks-category-pills">
            {HOOK_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                className={
                  "review-commit-chip " + (category === cat.id ? "active" : "")
                }
                onClick={() => setCategory(cat.id)}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {/* Hook List */}
          <div className="hooks-items">
            {loading && !hooksSnap ? (
              <div className="panel-loading">
                <LoaderCircle size={16} className="spin" />
                <span>Loading Git hooks…</span>
              </div>
            ) : filteredHooks.length === 0 ? (
              <div className="hooks-empty muted">
                No hooks match the current filter.
              </div>
            ) : (
              filteredHooks.map((hook) => {
                const doc = STANDARD_HOOK_MAP.get(hook.name);
                const isSelected = selectedHook?.name === hook.name;
                return (
                  <div
                    key={hook.name}
                    role="button"
                    tabIndex={0}
                    className={
                      "hooks-item-card " + (isSelected ? "selected" : "")
                    }
                    onClick={() => setSelectedName(hook.name)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedName(hook.name);
                      }
                    }}
                  >
                    <div className="hooks-item-top">
                      <code className="hooks-item-name">{hook.name}</code>
                      <div className="hooks-item-badges">
                        {hook.exists ? (
                          <span
                            className={
                              "hooks-status-pill " +
                              (hook.enabled ? "enabled" : "disabled")
                            }
                          >
                            {hook.enabled ? "Enabled" : "Disabled"}
                          </span>
                        ) : hook.hasSample ? (
                          <span className="hooks-status-pill sample">
                            Sample
                          </span>
                        ) : (
                          <span className="hooks-status-pill unset">
                            Not set
                          </span>
                        )}
                        {hook.exists && (
                          <button
                            type="button"
                            className={
                              "dock-ctrl-btn hooks-quick-toggle " +
                              (hook.enabled ? "is-on" : "")
                            }
                            title={
                              hook.enabled ? "Disable hook" : "Enable hook"
                            }
                            aria-label={
                              hook.enabled
                                ? `Disable ${hook.name}`
                                : `Enable ${hook.name}`
                            }
                            disabled={busy}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleToggleHook(hook, !hook.enabled);
                            }}
                          >
                            <Power size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="hooks-item-summary muted">
                      {doc?.summary || "Custom repository hook script"}
                    </p>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ),
    },
    {
      id: "hook-editor",
      title: selectedHook ? `Hook · ${selectedHook.name}` : "Hook Editor",
      icon: <FileCode2 size={15} />,
      headerExtra: selectedHook ? (
        <div className="hooks-header-extra">
          <code className="hooks-editor-path">{selectedHook.path}</code>
          {(selectedHook.exists || creatingNew) && (
            <>
              <button
                type="button"
                className={
                  "secondary small " + (draftEnabled ? "active-filter-btn" : "")
                }
                disabled={busy}
                onClick={() => setDraftEnabled((v) => !v)}
                title="Toggle whether this hook is executable / active"
              >
                <Power size={12} />
                {draftEnabled ? "Enabled" : "Disabled"}
              </button>
              <button
                type="button"
                className="primary small"
                disabled={busy || !isDirty}
                onClick={() => void handleSaveHook()}
              >
                {busy ? (
                  <LoaderCircle size={12} className="spin" />
                ) : (
                  <Save size={12} />
                )}
                Save
              </button>
              {isDirty && (
                <button
                  type="button"
                  className="secondary small"
                  disabled={busy}
                  title="Discard unsaved changes"
                  onClick={() => {
                    if (selectedHook.exists) {
                      setDraftContent(selectedHook.content);
                      setDraftEnabled(selectedHook.enabled);
                    }
                    setCreatingNew(false);
                  }}
                >
                  <RotateCcw size={12} />
                </button>
              )}
              {selectedHook.exists && (
                <button
                  type="button"
                  className="secondary small"
                  disabled={busy}
                  title={`Delete ${selectedHook.name}`}
                  aria-label={`Delete ${selectedHook.name}`}
                  onClick={() => void handleDeleteHook(selectedHook)}
                >
                  <Trash2 size={12} />
                </button>
              )}
            </>
          )}
        </div>
      ) : undefined,
      content: !selectedHook ? (
        <div className="hooks-empty muted">
          Select a Git hook on the left to view or configure it.
        </div>
      ) : (
        <div className="hooks-editor-panel">
          {/* Hook Documentation Strip */}
          <div className="hooks-doc-bar">
            <div className="hooks-doc-text">
              <p>
                {selectedDoc?.description ||
                  "Custom Git hook script stored in the configured hooks directory."}
              </p>
              {selectedDoc?.argsHint && (
                <div className="hooks-doc-args">
                  <span className="muted">Arguments:</span>{" "}
                  <code>{selectedDoc.argsHint}</code>
                </div>
              )}
            </div>
            {selectedHook.exists && selectedHook.size > 0 && (
              <span className="muted hooks-size-meta">
                {selectedHook.size.toLocaleString()} bytes
              </span>
            )}
          </div>

          {selectedHook.exists || creatingNew ? (
            <div className="hooks-editor-body">
              <Code
                path={selectedHook.name}
                value={draftContent}
                onChange={setDraftContent}
                height="100%"
              />
            </div>
          ) : (
            <div className="hooks-unconfigured">
              <div className="hooks-unconfigured-cta">
                <Webhook size={28} />
                <h3>
                  <code>{selectedHook.name}</code> is not configured yet
                </h3>
                <p className="muted">
                  Create this hook from a starter shell template
                  {selectedHook.hasSample
                    ? " or initialize it from the repository's existing .sample script"
                    : ""}
                  .
                </p>
                <div className="hooks-unconfigured-actions">
                  <button
                    type="button"
                    className="primary"
                    onClick={() => {
                      setDraftContent(
                        selectedDoc?.template ||
                          `#!/usr/bin/env bash\nset -euo pipefail\n\n# ${selectedHook.name} hook\n`,
                      );
                      setDraftEnabled(true);
                      setCreatingNew(true);
                    }}
                  >
                    <FilePlus2 size={14} />
                    Create from template
                  </button>
                  {selectedHook.hasSample && selectedHook.sampleContent && (
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => {
                        setDraftContent(selectedHook.sampleContent || "");
                        setDraftEnabled(true);
                        setCreatingNew(true);
                      }}
                    >
                      <Sparkles size={14} />
                      Use {selectedHook.name}.sample
                    </button>
                  )}
                </div>
              </div>
              {selectedHook.hasSample && selectedHook.sampleContent && (
                <div className="hooks-sample-preview">
                  <div className="hooks-sample-preview-head">
                    <span>
                      <Check size={12} /> Existing{" "}
                      <code>{selectedHook.name}.sample</code> preview
                    </span>
                  </div>
                  <div className="hooks-sample-preview-code">
                    <Code
                      path={`${selectedHook.name}.sample`}
                      value={selectedHook.sampleContent}
                      readOnly
                      height="100%"
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="hooks-dock-shell">
      <DockWorkspace
        panels={panels}
        storageKey="gitscope-hooks-dock-v1"
        defaultLayout={createDefaultHooksLayout}
        presets={hooksPresets}
      />
    </div>
  );
}
