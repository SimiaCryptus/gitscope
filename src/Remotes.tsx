import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  Code2,
  Columns2,
  Copy,
  Download,
  ExternalLink,
  FlaskConical,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  Globe,
  History,
  LoaderCircle,
  Pencil,
  PlayCircle,
  Plus,
  RefreshCw,
  Rows2,
  Search,
  SlidersHorizontal,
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
  BUILTIN_PROVIDER_RULES,
  PROVIDER_LABELS,
  buildRemoteBranchUrl,
  buildRemoteCommitUrl,
  loadCustomProviderRules,
  matchRemoteUrl,
  saveCustomProviderRules,
  type ParsedRemoteMatch,
  type RemoteLink,
  type RemoteLinkCategory,
  type RemoteProviderId,
  type RemoteProviderRule,
} from "./remoteProviders";
import { rpc } from "./store";
import type {
  GitRemoteDetail,
  GitRemotesSnapshot,
  Snapshot,
} from "./types";

function createDefaultRemotesLayout(): LayoutNode {
  return {
    type: "split",
    id: "rem-root-row",
    direction: "row",
    ratio: 0.34,
    a: { type: "panel", id: "remotes-list" },
    b: { type: "panel", id: "remotes-detail" },
  };
}

function createStackedRemotesLayout(): LayoutNode {
  return {
    type: "split",
    id: "rem-stack-col",
    direction: "column",
    ratio: 0.4,
    a: { type: "panel", id: "remotes-list" },
    b: { type: "panel", id: "remotes-detail" },
  };
}

const remotesPresets: DockLayoutPreset[] = [
  {
    label: "Default",
    title: "Side-by-side remotes list and links",
    icon: <Columns2 size={13} />,
    layout: createDefaultRemotesLayout,
  },
  {
    label: "Stacked",
    title: "Stacked remotes list and links",
    icon: <Rows2 size={13} />,
    layout: createStackedRemotesLayout,
  },
];

const CUSTOM_RULE_PROVIDERS: {
  id: Exclude<RemoteProviderId, "generic">;
  label: string;
}[] = [
  { id: "github", label: "GitHub / GitHub Enterprise" },
  { id: "gitlab", label: "GitLab (self-hosted)" },
  { id: "bitbucket", label: "Bitbucket" },
  { id: "gitea", label: "Gitea / Forgejo" },
  { id: "codeberg", label: "Codeberg" },
  { id: "azure-devops", label: "Azure DevOps" },
  { id: "sourcehut", label: "SourceHut" },
  { id: "googlesource", label: "Gitiles / Google Source" },
];

const TEST_URL_SAMPLES = [
  { label: "GitHub SSH", url: "git@github.com:octocat/hello-world.git" },
  {
    label: "GitLab Nested",
    url: "https://gitlab.com/acme/platform/core-api.git",
  },
  {
    label: "Bitbucket",
    url: "git@bitbucket.org:teamspace/mobile-app.git",
  },
  {
    label: "Azure DevOps",
    url: "git@ssh.dev.azure.com:v3/contoso/web-platform/frontend",
  },
  { label: "Codeberg", url: "https://codeberg.org/forgejo/forgejo.git" },
];

function linkCategoryIcon(category: RemoteLinkCategory) {
  switch (category) {
    case "repository":
      return <Globe size={14} />;
    case "collaboration":
      return <GitPullRequest size={14} />;
    case "code":
      return <Code2 size={14} />;
    case "ci":
      return <PlayCircle size={14} />;
    case "history":
      return <History size={14} />;
  }
}

function linkCategoryLabel(category: RemoteLinkCategory): string {
  switch (category) {
    case "repository":
      return "Repository";
    case "collaboration":
      return "Collaboration";
    case "code":
      return "Code";
    case "ci":
      return "CI / CD";
    case "history":
      return "History";
  }
}

interface RemotesProps {
  snapshot: Snapshot;
  isServerMode: boolean;
  onRefreshRepo?: () => Promise<void> | void;
  onSelectCommit?: (oid: string) => void;
  onToast?: (msg: string) => void;
}

export function Remotes({
  snapshot,
  isServerMode,
  onRefreshRepo,
  onSelectCommit,
  onToast,
}: RemotesProps) {
  const [remotesSnap, setRemotesSnap] = useState<GitRemotesSnapshot | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [selectedName, setSelectedName] = useState<string>("");
  const [detailTab, setDetailTab] = useState<"details" | "rules">("details");

  // Context branch for generated links (defaults to current checked-out branch)
  const [contextBranch, setContextBranch] = useState<string>(
    snapshot.branch || "",
  );
  const [linkCategoryFilter, setLinkCategoryFilter] = useState<
    RemoteLinkCategory | "all"
  >("all");
  const [copiedId, setCopiedId] = useState<string>("");

  // Add remote form
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const [newPushUrl, setNewPushUrl] = useState("");

  // Edit remote form
  const [editingRemote, setEditingRemote] = useState(false);
  const [editUrl, setEditUrl] = useState("");
  const [editPushUrl, setEditPushUrl] = useState("");

  // Custom provider rules
  const [customRules, setCustomRules] = useState<RemoteProviderRule[]>(() =>
    loadCustomProviderRules(),
  );
  const [ruleName, setRuleName] = useState("");
  const [rulePattern, setRulePattern] = useState("");
  const [ruleProvider, setRuleProvider] =
    useState<Exclude<RemoteProviderId, "generic">>("github");
  const [ruleWebBase, setRuleWebBase] = useState("");

  // Live URL tester
  const [testerUrl, setTesterUrl] = useState(
    "git@github.com:octocat/hello-world.git",
  );

  useEffect(() => {
    setContextBranch(snapshot.branch || "");
  }, [snapshot.id, snapshot.branch]);

  async function loadRemotes() {
    setLoading(true);
    setError("");
    try {
      const data = await rpc<GitRemotesSnapshot>("listRemotes");
      setRemotesSnap(data);
      setSelectedName((prev) => {
        if (prev && data.remotes.some((r) => r.name === prev)) return prev;
        return data.remotes[0]?.name || "";
      });
    } catch (e: any) {
      setError(e?.message || String(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadRemotes();
  }, [snapshot.id]);

  const remotes = remotesSnap?.remotes || [];

  const matchedRemotes = useMemo(() => {
    return remotes.map((remote) => {
      const effectiveBranch =
        contextBranch || remote.headBranch || snapshot.branch || undefined;
      const match = matchRemoteUrl(
        remote.fetchUrl,
        {
          branch: effectiveBranch,
          headOid: snapshot.head || undefined,
          defaultBranch: remote.headBranch || undefined,
        },
        customRules,
      );
      const pushMatch = remote.pushUrl
        ? matchRemoteUrl(
            remote.pushUrl,
            {
              branch: effectiveBranch,
              headOid: snapshot.head || undefined,
              defaultBranch: remote.headBranch || undefined,
            },
            customRules,
          )
        : null;
      return { remote, match, pushMatch };
    });
  }, [remotes, contextBranch, snapshot.branch, snapshot.head, customRules]);

  const filteredRemotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return matchedRemotes;
    return matchedRemotes.filter(({ remote, match }) => {
      const hay = [
        remote.name,
        remote.fetchUrl,
        remote.pushUrl || "",
        match.providerLabel,
        match.displayPath || "",
        match.parsed.host,
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [matchedRemotes, search]);

  const selectedEntry = useMemo(() => {
    if (!matchedRemotes.length) return null;
    return (
      matchedRemotes.find((item) => item.remote.name === selectedName) ||
      matchedRemotes[0]
    );
  }, [matchedRemotes, selectedName]);

  useEffect(() => {
    if (!selectedEntry) {
      setEditingRemote(false);
      return;
    }
    setEditUrl(selectedEntry.remote.fetchUrl);
    setEditPushUrl(selectedEntry.remote.pushUrl || "");
    setEditingRemote(false);
  }, [
    selectedEntry?.remote.name,
    selectedEntry?.remote.fetchUrl,
    selectedEntry?.remote.pushUrl,
  ]);

  const addPreviewMatch = useMemo(() => {
    if (!newUrl.trim()) return null;
    return matchRemoteUrl(newUrl.trim(), {}, customRules);
  }, [newUrl, customRules]);

  const testerMatch = useMemo<ParsedRemoteMatch | null>(() => {
    if (!testerUrl.trim()) return null;
    return matchRemoteUrl(
      testerUrl.trim(),
      {
        branch: contextBranch || snapshot.branch || "main",
        headOid: snapshot.head || undefined,
        defaultBranch: "main",
      },
      customRules,
    );
  }, [testerUrl, contextBranch, snapshot.branch, snapshot.head, customRules]);

  const availableContextBranches = useMemo(() => {
    const set = new Set<string>();
    if (snapshot.branch) set.add(snapshot.branch);
    for (const b of snapshot.branches) {
      if (b.name) set.add(b.name);
    }
    if (selectedEntry) {
      if (selectedEntry.remote.headBranch) {
        set.add(selectedEntry.remote.headBranch);
      }
      for (const b of selectedEntry.remote.branches) {
        set.add(b.name);
      }
    }
    return Array.from(set);
  }, [snapshot.branch, snapshot.branches, selectedEntry]);

  const filteredLinks = useMemo<RemoteLink[]>(() => {
    if (!selectedEntry) return [];
    if (linkCategoryFilter === "all") return selectedEntry.match.links;
    return selectedEntry.match.links.filter(
      (l) => l.category === linkCategoryFilter,
    );
  }, [selectedEntry, linkCategoryFilter]);

  async function copyText(text: string, id: string, label: string) {
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedId(id);
      onToast?.(`Copied ${label} to clipboard.`);
      setTimeout(() => {
        setCopiedId((cur) => (cur === id ? "" : cur));
      }, 1500);
    } catch {
      onToast?.("Unable to access clipboard.");
    }
  }

  async function handleAddRemote(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim() || !newUrl.trim()) return;
    setBusy(true);
    setError("");
    try {
      const updated = await rpc<GitRemotesSnapshot>(
        "addRemote",
        newName.trim(),
        newUrl.trim(),
        newPushUrl.trim() || null,
      );
      setRemotesSnap(updated);
      setSelectedName(newName.trim());
      setDetailTab("details");
      setNewName("");
      setNewUrl("");
      setNewPushUrl("");
      setShowAddForm(false);
      onToast?.(`Added remote "${newName.trim()}".`);
      await onRefreshRepo?.();
    } catch (err: any) {
      setError(err?.message || String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateRemote(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEntry || !editUrl.trim()) return;
    setBusy(true);
    setError("");
    try {
      const updated = await rpc<GitRemotesSnapshot>(
        "updateRemote",
        selectedEntry.remote.name,
        editUrl.trim(),
        editPushUrl.trim() || null,
      );
      setRemotesSnap(updated);
      setEditingRemote(false);
      onToast?.(`Updated remote "${selectedEntry.remote.name}".`);
      await onRefreshRepo?.();
    } catch (err: any) {
      setError(err?.message || String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteRemote(remote: GitRemoteDetail) {
    if (!confirm(`Remove remote "${remote.name}" (${remote.fetchUrl})?`)) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const updated = await rpc<GitRemotesSnapshot>("deleteRemote", remote.name);
      setRemotesSnap(updated);
      setSelectedName(updated.remotes[0]?.name || "");
      onToast?.(`Removed remote "${remote.name}".`);
      await onRefreshRepo?.();
    } catch (err: any) {
      setError(err?.message || String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleFetchRemote(remote: GitRemoteDetail) {
    setBusy(true);
    setError("");
    try {
      const proxyBase = (import.meta as any).env?.VITE_GIT_PROXY_URL || "/git";
      if (isServerMode) {
        await rpc("fetchRemote", remote.name);
      } else {
        await rpc("fetchRemote", { remote: remote.name, proxyBase });
      }
      await loadRemotes();
      await onRefreshRepo?.();
      onToast?.(`Fetched updates from "${remote.name}".`);
    } catch (err: any) {
      setError(err?.message || String(err));
    } finally {
      setBusy(false);
    }
  }

  function handleAddCustomRule(e: React.FormEvent) {
    e.preventDefault();
    const pattern = rulePattern.trim();
    const name = ruleName.trim() || pattern;
    if (!pattern) return;
    const nextRule: RemoteProviderRule = {
      id: `custom-${Date.now()}`,
      name,
      provider: ruleProvider,
      hostPattern: pattern,
      webBaseUrl: ruleWebBase.trim() || undefined,
      builtIn: false,
    };
    const next = [nextRule, ...customRules];
    setCustomRules(next);
    saveCustomProviderRules(next);
    setRuleName("");
    setRulePattern("");
    setRuleWebBase("");
    onToast?.(`Added custom provider rule "${name}".`);
  }

  function handleDeleteCustomRule(id: string) {
    const next = customRules.filter((r) => r.id !== id);
    setCustomRules(next);
    saveCustomProviderRules(next);
    onToast?.("Removed custom provider rule.");
  }

  const panels: DockPanelConfig[] = [
    {
      id: "remotes-list",
      title: "Remotes",
      icon: <Globe size={14} />,
      headerExtra: (
        <div className="remotes-header-extra">
          <span className="badge">{remotes.length}</span>
          <button
            type="button"
            className="icon-btn"
            title="Add remote"
            onClick={() => setShowAddForm((v) => !v)}
          >
            <Plus size={13} />
          </button>
          <button
            type="button"
            className="icon-btn"
            title="Refresh remotes"
            disabled={loading || busy}
            onClick={() => void loadRemotes()}
          >
            <RefreshCw size={13} className={loading ? "spin" : ""} />
          </button>
        </div>
      ),
      content: (
        <div className="remotes-list-panel">
          {error && (
            <div className="remotes-error-banner" role="alert">
              <AlertCircle size={14} />
              <span>{error}</span>
              <button
                type="button"
                className="icon-btn"
                aria-label="Dismiss error"
                onClick={() => setError("")}
              >
                <X size={13} />
              </button>
            </div>
          )}

          {showAddForm && (
            <form className="remotes-add-form" onSubmit={handleAddRemote}>
              <div className="remotes-add-form-title">
                <b>Add Git Remote</b>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Close add remote form"
                  onClick={() => setShowAddForm(false)}
                >
                  <X size={13} />
                </button>
              </div>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Remote name (e.g. origin, upstream)"
                required
              />
              <input
                type="text"
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
                placeholder="Fetch URL (e.g. git@github.com:owner/repo.git)"
                required
              />
              <input
                type="text"
                value={newPushUrl}
                onChange={(e) => setNewPushUrl(e.target.value)}
                placeholder="Push URL (optional, defaults to fetch URL)"
              />
              {addPreviewMatch && (
                <div className="remotes-url-preview">
                  <span
                    className={`remote-provider-pill provider-${addPreviewMatch.provider}`}
                  >
                    {addPreviewMatch.providerLabel}
                  </span>
                  {addPreviewMatch.displayPath && (
                    <code>{addPreviewMatch.displayPath}</code>
                  )}
                </div>
              )}
              <div className="remotes-form-actions">
                <button
                  type="submit"
                  className="small"
                  disabled={busy || !newName.trim() || !newUrl.trim()}
                >
                  <Plus size={13} /> Add remote
                </button>
                <button
                  type="button"
                  className="secondary small"
                  onClick={() => setShowAddForm(false)}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          <div className="remotes-search-bar">
            <div className="search remotes-search-input">
              <Search size={13} />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter remotes, hosts, providers…"
                aria-label="Filter remotes"
              />
            </div>
          </div>

          <div className="remotes-items">
            {loading && !remotesSnap ? (
              <div className="remotes-empty muted">
                <LoaderCircle size={18} className="spin" />
                <span>Loading remotes…</span>
              </div>
            ) : filteredRemotes.length === 0 ? (
              <div className="remotes-empty muted">
                <Globe size={22} />
                <p>
                  {remotes.length === 0
                    ? "No Git remotes configured in this repository yet."
                    : "No remotes match your filter."}
                </p>
                {remotes.length === 0 && (
                  <button
                    type="button"
                    className="small"
                    onClick={() => setShowAddForm(true)}
                  >
                    <Plus size={13} /> Add first remote
                  </button>
                )}
              </div>
            ) : (
              filteredRemotes.map(({ remote, match }) => {
                const isSelected =
                  detailTab === "details" &&
                  selectedEntry?.remote.name === remote.name;
                return (
                  <div
                    key={remote.name}
                    className={`remote-item-card${isSelected ? " active" : ""}`}
                    onClick={() => {
                      setSelectedName(remote.name);
                      setDetailTab("details");
                    }}
                  >
                    <div className="remote-item-top">
                      <div className="remote-item-name">
                        <b>{remote.name}</b>
                        <span
                          className={`remote-provider-pill provider-${match.provider}`}
                        >
                          {match.providerLabel}
                        </span>
                      </div>
                      <span className="remote-protocol-chip">
                        {match.parsed.protocol.toUpperCase()}
                      </span>
                    </div>
                    <div className="remote-item-path" title={remote.fetchUrl}>
                      {match.displayPath || remote.fetchUrl}
                    </div>
                    <div className="remote-item-meta">
                      <span className="muted">
                        {match.links.length} link
                        {match.links.length === 1 ? "" : "s"}
                      </span>
                      {remote.branches.length > 0 && (
                        <span className="muted">
                          <GitBranch size={11} /> {remote.branches.length}
                        </span>
                      )}
                      {match.webUrl && (
                        <a
                          href={match.webUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="remote-quick-open"
                          title={`Open ${match.webUrl}`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          Open <ExternalLink size={11} />
                        </a>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="remotes-list-footer">
            <button
              type="button"
              className={`secondary small remotes-rules-btn${detailTab === "rules" ? " active" : ""}`}
              onClick={() => setDetailTab("rules")}
            >
              <SlidersHorizontal size={13} />
              Provider Rules &amp; Tester
              {customRules.length > 0 && (
                <span className="badge">{customRules.length}</span>
              )}
            </button>
          </div>
        </div>
      ),
    },
    {
      id: "remotes-detail",
      title:
        detailTab === "rules"
          ? "Provider Parsing Rules"
          : selectedEntry
            ? `Remote: ${selectedEntry.remote.name}`
            : "Remote Details",
      icon:
        detailTab === "rules" ? (
          <SlidersHorizontal size={14} />
        ) : (
          <ExternalLink size={14} />
        ),
      headerExtra: (
        <div className="remotes-detail-tabs">
          <button
            type="button"
            className={`tab-pill${detailTab === "details" ? " active" : ""}`}
            onClick={() => setDetailTab("details")}
          >
            Links &amp; Details
          </button>
          <button
            type="button"
            className={`tab-pill${detailTab === "rules" ? " active" : ""}`}
            onClick={() => setDetailTab("rules")}
          >
            Parsing Rules ({BUILTIN_PROVIDER_RULES.length + customRules.length})
          </button>
        </div>
      ),
      content: (
        <div className="remotes-detail-panel">
          {detailTab === "rules" ? (
            <div className="remotes-rules-view">
              {/* Live URL Parser Tester */}
              <section className="remotes-section">
                <div className="remotes-section-header">
                  <h3>
                    <FlaskConical size={14} /> URL Parser Tester
                  </h3>
                  <span className="muted">
                    Test how GitScope parses any remote URL against your rules
                  </span>
                </div>
                <div className="remotes-tester-input-row">
                  <input
                    type="text"
                    value={testerUrl}
                    onChange={(e) => setTesterUrl(e.target.value)}
                    placeholder="Paste any git remote URL (SSH, HTTPS, git://)…"
                    aria-label="Test remote URL"
                  />
                </div>
                <div className="remotes-sample-chips">
                  {TEST_URL_SAMPLES.map((sample) => (
                    <button
                      key={sample.label}
                      type="button"
                      className="secondary small"
                      onClick={() => setTesterUrl(sample.url)}
                    >
                      {sample.label}
                    </button>
                  ))}
                </div>
                {testerMatch && (
                  <div className="remotes-tester-result">
                    <div className="remotes-parsed-grid">
                      <div>
                        <span className="muted">Provider</span>
                        <div>
                          <span
                            className={`remote-provider-pill provider-${testerMatch.provider}`}
                          >
                            {testerMatch.providerLabel}
                          </span>
                        </div>
                      </div>
                      <div>
                        <span className="muted">Matched Rule</span>
                        <div>
                          <code>
                            {testerMatch.matchedRule?.name || "Generic fallback"}
                          </code>
                        </div>
                      </div>
                      <div>
                        <span className="muted">Protocol</span>
                        <div>
                          <code>{testerMatch.parsed.protocol}</code>
                        </div>
                      </div>
                      <div>
                        <span className="muted">Host</span>
                        <div>
                          <code>{testerMatch.parsed.host || "—"}</code>
                        </div>
                      </div>
                      <div>
                        <span className="muted">Owner / Namespace</span>
                        <div>
                          <code>{testerMatch.owner || "—"}</code>
                        </div>
                      </div>
                      <div>
                        <span className="muted">Repository</span>
                        <div>
                          <code>{testerMatch.repo || "—"}</code>
                        </div>
                      </div>
                    </div>
                    {testerMatch.links.length > 0 && (
                      <div className="remotes-tester-links">
                        <span className="muted">
                          Generated links ({testerMatch.links.length}):
                        </span>
                        <div className="remotes-tester-link-chips">
                          {testerMatch.links.map((link) => (
                            <a
                              key={link.id}
                              href={link.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="remote-mini-link"
                              title={link.url}
                            >
                              {link.label} <ExternalLink size={11} />
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* Custom Provider Rules */}
              <section className="remotes-section">
                <div className="remotes-section-header">
                  <h3>Custom Host Rules</h3>
                  <span className="muted">
                    Map self-hosted GitHub Enterprise, GitLab, or Gitea domains
                    (evaluated before built-in rules)
                  </span>
                </div>
                <form
                  className="remotes-rule-form"
                  onSubmit={handleAddCustomRule}
                >
                  <input
                    type="text"
                    value={ruleName}
                    onChange={(e) => setRuleName(e.target.value)}
                    placeholder="Rule name (e.g. Corp GitHub)"
                  />
                  <input
                    type="text"
                    value={rulePattern}
                    onChange={(e) => setRulePattern(e.target.value)}
                    placeholder="Host pattern (e.g. git.corp.internal, *.ghe.local, /^git\./)"
                    required
                  />
                  <select
                    value={ruleProvider}
                    onChange={(e) =>
                      setRuleProvider(
                        e.target.value as Exclude<RemoteProviderId, "generic">,
                      )
                    }
                    aria-label="Provider template"
                  >
                    {CUSTOM_RULE_PROVIDERS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={ruleWebBase}
                    onChange={(e) => setRuleWebBase(e.target.value)}
                    placeholder="Web base URL override (optional, e.g. https://git.corp.internal)"
                  />
                  <button
                    type="submit"
                    className="small"
                    disabled={!rulePattern.trim()}
                  >
                    <Plus size={13} /> Add rule
                  </button>
                </form>

                {customRules.length === 0 ? (
                  <p className="muted remotes-rules-empty">
                    No custom rules configured. Add a rule above for private or
                    self-hosted Git servers.
                  </p>
                ) : (
                  <div className="remotes-rules-list">
                    {customRules.map((rule) => (
                      <div key={rule.id} className="remotes-rule-card">
                        <div className="remotes-rule-card-main">
                          <b>{rule.name}</b>
                          <span
                            className={`remote-provider-pill provider-${rule.provider}`}
                          >
                            {PROVIDER_LABELS[rule.provider]}
                          </span>
                          <code>{rule.hostPattern}</code>
                          {rule.webBaseUrl && (
                            <span className="muted">→ {rule.webBaseUrl}</span>
                          )}
                        </div>
                        <button
                          type="button"
                          className="icon-btn"
                          title="Delete custom rule"
                          onClick={() => handleDeleteCustomRule(rule.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Built-in Provider Rules */}
              <section className="remotes-section">
                <div className="remotes-section-header">
                  <h3>Built-in Provider Rules</h3>
                  <span className="muted">
                    Automatic matching for common Git hosting providers
                  </span>
                </div>
                <div className="remotes-rules-list">
                  {BUILTIN_PROVIDER_RULES.map((rule) => (
                    <div key={rule.id} className="remotes-rule-card builtin">
                      <div className="remotes-rule-card-main">
                        <span
                          className={`remote-provider-pill provider-${rule.provider}`}
                        >
                          {rule.name}
                        </span>
                        <code>{rule.hostPattern}</code>
                        {rule.description && (
                          <span className="muted">{rule.description}</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          ) : !selectedEntry ? (
            <div className="remotes-empty muted">
              <Globe size={28} />
              <p>Select a remote on the left or add a new remote to view provider links.</p>
              <button
                type="button"
                className="small"
                onClick={() => setShowAddForm(true)}
              >
                <Plus size={13} /> Add remote
              </button>
            </div>
          ) : (
            <div className="remotes-detail-content">
              {/* Hero summary */}
              <div className="remotes-hero">
                <div className="remotes-hero-info">
                  <div className="remotes-hero-title-row">
                    <h2>{selectedEntry.remote.name}</h2>
                    <span
                      className={`remote-provider-pill provider-${selectedEntry.match.provider}`}
                    >
                      {selectedEntry.match.providerLabel}
                    </span>
                    <span className="remote-protocol-chip">
                      {selectedEntry.match.parsed.protocol.toUpperCase()}
                    </span>
                  </div>
                  {selectedEntry.match.displayPath && (
                    <div className="remotes-hero-slug">
                      {selectedEntry.match.displayPath}
                    </div>
                  )}
                </div>
                <div className="remotes-hero-actions">
                  {selectedEntry.match.webUrl && (
                    <a
                      href={selectedEntry.match.webUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-link primary small"
                    >
                      Open on {PROVIDER_LABELS[selectedEntry.match.provider]}{" "}
                      <ExternalLink size={13} />
                    </a>
                  )}
                  <button
                    type="button"
                    className="secondary small"
                    disabled={busy}
                    onClick={() => void handleFetchRemote(selectedEntry.remote)}
                    title={`Fetch updates from ${selectedEntry.remote.name}`}
                  >
                    <Download size={13} /> Fetch
                  </button>
                  <button
                    type="button"
                    className="secondary small"
                    disabled={busy}
                    onClick={() => setEditingRemote((v) => !v)}
                  >
                    <Pencil size={13} /> Edit
                  </button>
                  <button
                    type="button"
                    className="secondary small danger"
                    disabled={busy}
                    onClick={() =>
                      void handleDeleteRemote(selectedEntry.remote)
                    }
                  >
                    <Trash2 size={13} /> Remove
                  </button>
                </div>
              </div>

              {/* Inline edit form */}
              {editingRemote && (
                <form
                  className="remotes-edit-form"
                  onSubmit={handleUpdateRemote}
                >
                  <label>
                    <span>Fetch URL</span>
                    <input
                      type="text"
                      value={editUrl}
                      onChange={(e) => setEditUrl(e.target.value)}
                      required
                    />
                  </label>
                  <label>
                    <span>Push URL (optional)</span>
                    <input
                      type="text"
                      value={editPushUrl}
                      onChange={(e) => setEditPushUrl(e.target.value)}
                      placeholder="Leave empty to use Fetch URL"
                    />
                  </label>
                  <div className="remotes-form-actions">
                    <button
                      type="submit"
                      className="small"
                      disabled={busy || !editUrl.trim()}
                    >
                      Save URLs
                    </button>
                    <button
                      type="button"
                      className="secondary small"
                      onClick={() => setEditingRemote(false)}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {/* URLs & Parsed Metadata */}
              <section className="remotes-section">
                <div className="remotes-url-rows">
                  <div className="remotes-url-row">
                    <span className="remotes-url-label">Fetch</span>
                    <code className="remotes-url-value">
                      {selectedEntry.remote.fetchUrl}
                    </code>
                    <button
                      type="button"
                      className="icon-btn"
                      title="Copy fetch URL"
                      onClick={() =>
                        void copyText(
                          selectedEntry.remote.fetchUrl,
                          "fetch-url",
                          "fetch URL",
                        )
                      }
                    >
                      {copiedId === "fetch-url" ? (
                        <Check size={13} />
                      ) : (
                        <Copy size={13} />
                      )}
                    </button>
                  </div>
                  {selectedEntry.remote.pushUrl && (
                    <div className="remotes-url-row">
                      <span className="remotes-url-label">Push</span>
                      <code className="remotes-url-value">
                        {selectedEntry.remote.pushUrl}
                      </code>
                      {selectedEntry.pushMatch && (
                        <span
                          className={`remote-provider-pill provider-${selectedEntry.pushMatch.provider}`}
                        >
                          {selectedEntry.pushMatch.providerLabel}
                        </span>
                      )}
                      <button
                        type="button"
                        className="icon-btn"
                        title="Copy push URL"
                        onClick={() =>
                          void copyText(
                            selectedEntry.remote.pushUrl!,
                            "push-url",
                            "push URL",
                          )
                        }
                      >
                        {copiedId === "push-url" ? (
                          <Check size={13} />
                        ) : (
                          <Copy size={13} />
                        )}
                      </button>
                    </div>
                  )}
                </div>

                <div className="remotes-parsed-grid">
                  <div>
                    <span className="muted">Host</span>
                    <div>
                      <code>{selectedEntry.match.parsed.host || "local"}</code>
                    </div>
                  </div>
                  <div>
                    <span className="muted">Owner / Namespace</span>
                    <div>
                      <code>{selectedEntry.match.owner || "—"}</code>
                    </div>
                  </div>
                  {selectedEntry.match.project && (
                    <div>
                      <span className="muted">Project</span>
                      <div>
                        <code>{selectedEntry.match.project}</code>
                      </div>
                    </div>
                  )}
                  <div>
                    <span className="muted">Repository</span>
                    <div>
                      <code>{selectedEntry.match.repo || "—"}</code>
                    </div>
                  </div>
                  <div>
                    <span className="muted">Matched Rule</span>
                    <div>
                      <code>
                        {selectedEntry.match.matchedRule?.name ||
                          "Generic fallback"}
                      </code>
                    </div>
                  </div>
                  {selectedEntry.remote.headBranch && (
                    <div>
                      <span className="muted">Remote HEAD</span>
                      <div>
                        <code>{selectedEntry.remote.headBranch}</code>
                      </div>
                    </div>
                  )}
                </div>
              </section>

              {/* Useful Provider Links */}
              <section className="remotes-section">
                <div className="remotes-section-header">
                  <h3>Useful Links</h3>
                  <div className="remotes-links-controls">
                    {availableContextBranches.length > 0 && (
                      <label className="remotes-branch-context">
                        <GitBranch size={12} />
                        <select
                          value={contextBranch}
                          onChange={(e) => setContextBranch(e.target.value)}
                          aria-label="Branch context for links"
                        >
                          {availableContextBranches.map((b) => (
                            <option key={b} value={b}>
                              {b}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                </div>

                {selectedEntry.match.links.length > 0 ? (
                  <>
                    <div className="remotes-category-pills">
                      {(
                        [
                          "all",
                          "repository",
                          "collaboration",
                          "code",
                          "ci",
                          "history",
                        ] as const
                      ).map((cat) => {
                        const count =
                          cat === "all"
                            ? selectedEntry.match.links.length
                            : selectedEntry.match.links.filter(
                                (l) => l.category === cat,
                              ).length;
                        if (cat !== "all" && count === 0) return null;
                        return (
                          <button
                            key={cat}
                            type="button"
                            className={`tab-pill${linkCategoryFilter === cat ? " active" : ""}`}
                            onClick={() => setLinkCategoryFilter(cat)}
                          >
                            {cat === "all" ? "All" : linkCategoryLabel(cat)} (
                            {count})
                          </button>
                        );
                      })}
                    </div>

                    <div className="remotes-links-grid">
                      {filteredLinks.map((link) => (
                        <div key={link.id} className="remote-link-card">
                          <a
                            href={link.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="remote-link-anchor"
                          >
                            <div className="remote-link-card-top">
                              <span className="remote-link-icon">
                                {linkCategoryIcon(link.category)}
                              </span>
                              <b>{link.label}</b>
                              {link.contextBadge && (
                                <span className="remote-context-badge">
                                  {link.contextBadge}
                                </span>
                              )}
                              <ExternalLink
                                size={12}
                                className="remote-link-ext"
                              />
                            </div>
                            <p className="remote-link-desc">
                              {link.description}
                            </p>
                            <div className="remote-link-url" title={link.url}>
                              {link.url}
                            </div>
                          </a>
                          <button
                            type="button"
                            className="icon-btn remote-link-copy"
                            title={`Copy ${link.label} URL`}
                            onClick={() =>
                              void copyText(
                                link.url,
                                `link-${link.id}`,
                                `${link.label} link`,
                              )
                            }
                          >
                            {copiedId === `link-${link.id}` ? (
                              <Check size={12} />
                            ) : (
                              <Copy size={12} />
                            )}
                          </button>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="remotes-no-links muted">
                    <p>
                      No web links could be generated for this remote URL. If
                      this is a self-hosted Git server, add a custom host rule in
                      the{" "}
                      <button
                        type="button"
                        className="inline-link-btn"
                        onClick={() => setDetailTab("rules")}
                      >
                        Parsing Rules
                      </button>{" "}
                      tab.
                    </p>
                  </div>
                )}
              </section>

              {/* Remote-tracking branches */}
              {selectedEntry.remote.branches.length > 0 && (
                <section className="remotes-section">
                  <div className="remotes-section-header">
                    <h3>
                      Remote Branches ({selectedEntry.remote.branches.length})
                    </h3>
                  </div>
                  <div className="remotes-branches-list">
                    {selectedEntry.remote.branches.map((branch) => {
                      const branchWebUrl = buildRemoteBranchUrl(
                        selectedEntry.match,
                        branch.name,
                      );
                      const commitWebUrl = buildRemoteCommitUrl(
                        selectedEntry.match,
                        branch.oid,
                      );
                      return (
                        <div
                          key={branch.fullName}
                          className="remotes-branch-row"
                        >
                          <div className="remotes-branch-name">
                            <GitBranch size={13} />
                            <b>{branch.fullName}</b>
                            {selectedEntry.remote.headBranch ===
                              branch.name && (
                              <span className="badge">HEAD</span>
                            )}
                          </div>
                          <div className="remotes-branch-actions">
                            {onSelectCommit ? (
                              <button
                                type="button"
                                className="secondary small"
                                title="Inspect commit in History"
                                onClick={() => onSelectCommit(branch.oid)}
                              >
                                <GitCommitHorizontal size={12} />{" "}
                                {branch.oid.slice(0, 7)}
                              </button>
                            ) : (
                              <code>{branch.oid.slice(0, 7)}</code>
                            )}
                            {commitWebUrl && (
                              <a
                                href={commitWebUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="remote-mini-link"
                                title="Open commit on remote"
                              >
                                Commit <ExternalLink size={11} />
                              </a>
                            )}
                            {branchWebUrl && (
                              <a
                                href={branchWebUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="remote-mini-link"
                                title={`Browse ${branch.name} on remote`}
                              >
                                Browse <ExternalLink size={11} />
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Fetch refspecs */}
              {selectedEntry.remote.fetchRefspecs.length > 0 && (
                <section className="remotes-section">
                  <div className="remotes-section-header">
                    <h3>Fetch Refspecs</h3>
                  </div>
                  <div className="remotes-refspecs">
                    {selectedEntry.remote.fetchRefspecs.map((spec) => (
                      <code key={spec} className="remotes-refspec-chip">
                        {spec}
                      </code>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="remotes-dock-shell">
      <DockWorkspace
        panels={panels}
        defaultLayout={createDefaultRemotesLayout}
        presets={remotesPresets}
        storageKey="gitscope.remotesLayout.v1"
      />
    </div>
  );
}
