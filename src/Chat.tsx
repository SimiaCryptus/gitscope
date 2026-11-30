import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FileCode2,
  GitBranch,
  GitCommitHorizontal,
  GitCompareArrows,
  GitMerge,
  History,
  LoaderCircle,
  MessageSquarePlus,
  MessageSquareText,
  Play,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  Wrench,
  X,
  AlertCircle,
  Radio,
  FileText,
} from "lucide-react";
import type { ReviewSessionSummary, Snapshot } from "./types";
import {
  buildCliPreview,
  cancelChatTurn,
  createChatSession,
  deleteChatSession,
  executeChatCommit,
  fetchChatConfig,
  getChatSession,
  listChatSessions,
  sendChatMessage,
  subscribeChatSession,
  type ChatConfig,
  type ChatMode,
  type ChatSessionDetail,
  type ChatSessionSummary,
  type ChatToolInfo,
  type CommitDraft,
  type CreateChatSessionParams,
  type UiChatMessage,
  type UiToolCall,
} from "./chatApi";

interface ChatProps {
  snapshot: Snapshot;
  isServerMode: boolean;
  reviewSessions?: ReviewSessionSummary[];
  pendingLaunch?: CreateChatSessionParams | null;
  onConsumePendingLaunch?: () => void;
  onRefreshRepo: () => Promise<any>;
  onRefreshReviews?: () => Promise<any>;
  onSelectCommit?: (oid: string) => void;
  onToast?: (msg: string) => void;
}

const MODE_CARDS: {
  id: ChatMode;
  title: string;
  cli: string;
  desc: string;
  icon: typeof Bot;
}[] = [
  {
    id: "general",
    title: "General Git",
    cli: "git chat",
    desc: "Interactive assistant with full MCP Git command dispatch (`git_run`).",
    icon: Sparkles,
  },
  {
    id: "log",
    title: "History / Log",
    cli: "git chat log",
    desc: "Explore commit history, pickaxe search (-S/-G), blame, and Git notes.",
    icon: History,
  },
  {
    id: "diff",
    title: "Diff Review",
    cli: "git chat diff",
    desc: "Scoped diff review across working tree, staged changes, or branch ranges.",
    icon: GitCompareArrows,
  },
  {
    id: "mergetool",
    title: "Mergetool",
    cli: "git chat mergetool",
    desc: "Inspect 3-way merge conflicts and resolve & stage files interactively.",
    icon: GitMerge,
  },
  {
    id: "commit",
    title: "Commit Draft",
    cli: "git chat commit",
    desc: "Autogenerate and refine commit messages from staged or working changes.",
    icon: GitCommitHorizontal,
  },
  {
    id: "review",
    title: "Code Review",
    cli: "git chat review",
    desc: "Perform a review, inspect or update comments, recollect onto commits, and chat about findings.",
    icon: MessageSquareText,
  },
  {
    id: "command",
    title: "Custom Command",
    cli: "git chat <cmd>",
    desc: "Run any Git command, capture its output, and chat about the results.",
    icon: Terminal,
  },
];

const COMMAND_PRESETS = [
  "status --short --branch",
  "branch -vv",
  "stash list",
  "show HEAD --stat",
  "reflog -n 20",
  "shortlog -sn --all",
];

const STARTER_PROMPTS: Record<ChatMode, string[]> = {
  general: [
    "Summarize the current repository status and active branches.",
    "What changed recently on this branch?",
    "Show me any stashes or untracked files.",
  ],
  log: [
    "Summarize the most recent commits and group them by theme.",
    "Which files have changed the most frequently recently?",
    "Check if there are any Git notes (including MCS notes) on recent commits.",
  ],
  diff: [
    "Give me a concise code review of this diff and highlight any risks.",
    "Summarize the changes file by file.",
    "Are there any edge cases, bugs, or missing tests in these changes?",
  ],
  mergetool: [
    "List all unmerged files and explain each conflict between ours and theirs.",
    "Inspect the first conflicted file and propose a clean resolution.",
  ],
  commit: [
    "Make the commit message more concise.",
    "Add a short bulleted body explaining the key changes.",
    "Rewrite using Conventional Commits format.",
  ],
  review: [
    "Summarize the existing comments in this review and group them by severity.",
    "Check whether all review comments still apply against HEAD and suggest updates.",
    "Perform a thorough code review of HEAD and attach inline comments to the session.",
  ],
  command: [
    "Explain the key takeaways from this command output.",
    "Are there any issues or follow-up actions I should take?",
  ],
};

function modeIcon(mode: ChatMode, size = 14) {
  switch (mode) {
    case "general":
      return <Sparkles size={size} />;
    case "log":
      return <History size={size} />;
    case "diff":
      return <GitCompareArrows size={size} />;
    case "mergetool":
      return <GitMerge size={size} />;
    case "commit":
      return <GitCommitHorizontal size={size} />;
    case "review":
      return <MessageSquareText size={size} />;
    case "command":
      return <Terminal size={size} />;
  }
}

function formatBytes(n: number): string {
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

function formatTime(ts: number): string {
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function shortModelName(spec: string): string {
  const parts = spec.split("::");
  return parts.length > 1 ? parts[1] : spec;
}

// ---------------------------------------------------------------------------
// Safe Lightweight Markdown Renderer (with clickable commit OIDs & code copy)
// ---------------------------------------------------------------------------

function MarkdownContent({
  text,
  commitOids,
  onSelectCommit,
}: {
  text: string;
  commitOids: Map<string, string>;
  onSelectCommit?: (oid: string) => void;
}) {
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  const blocks = useMemo(() => {
    const out: { type: "code" | "text"; lang?: string; content: string }[] = [];
    const regex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
    let last = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      if (match.index > last) {
        out.push({ type: "text", content: text.slice(last, match.index) });
      }
      out.push({
        type: "code",
        lang: match[1] || "text",
        content: match[2].replace(/\n$/, ""),
      });
      last = match.index + match[0].length;
    }
    if (last < text.length) {
      out.push({ type: "text", content: text.slice(last) });
    }
    return out;
  }, [text]);

  function renderInline(line: string, keyPrefix: string): ReactNode[] {
    // Split on inline code, bold, or 7-40 hex commit hashes
    const tokens = line.split(/(`[^`]+`|\*\*[^*]+\*\*|\b[0-9a-f]{7,40}\b)/g);
    return tokens.map((tok, i) => {
      if (!tok) return null;
      if (tok.startsWith("`") && tok.endsWith("`") && tok.length >= 2) {
        const inner = tok.slice(1, -1);
        const fullOid = commitOids.get(inner) || commitOids.get(inner.slice(0, 7));
        if (fullOid && /^[0-9a-f]{7,40}$/.test(inner) && onSelectCommit) {
          return (
            <button
              key={`${keyPrefix}-${i}`}
              type="button"
              className="chat-commit-link"
              title={`Open commit ${fullOid.slice(0, 10)} in History`}
              onClick={() => onSelectCommit(fullOid)}
            >
              {inner}
            </button>
          );
        }
        return (
          <code key={`${keyPrefix}-${i}`} className="chat-inline-code">
            {inner}
          </code>
        );
      }
      if (tok.startsWith("**") && tok.endsWith("**") && tok.length >= 4) {
        return <strong key={`${keyPrefix}-${i}`}>{tok.slice(2, -2)}</strong>;
      }
      if (/^[0-9a-f]{7,40}$/.test(tok) && onSelectCommit) {
        const fullOid = commitOids.get(tok) || commitOids.get(tok.slice(0, 7));
        if (fullOid) {
          return (
            <button
              key={`${keyPrefix}-${i}`}
              type="button"
              className="chat-commit-link"
              title={`Open commit ${fullOid.slice(0, 10)} in History`}
              onClick={() => onSelectCommit(fullOid)}
            >
              {tok}
            </button>
          );
        }
      }
      return <span key={`${keyPrefix}-${i}`}>{tok}</span>;
    });
  }

  return (
    <div className="chat-markdown">
      {blocks.map((block, idx) => {
        if (block.type === "code") {
          return (
            <div key={idx} className="chat-code-block">
              <div className="chat-code-header">
                <span>{block.lang || "text"}</span>
                <button
                  type="button"
                  className="chat-code-copy"
                  onClick={() => {
                    navigator.clipboard?.writeText(block.content);
                    setCopiedIdx(idx);
                    setTimeout(() => setCopiedIdx(null), 1600);
                  }}
                >
                  {copiedIdx === idx ? <Check size={12} /> : <Copy size={12} />}
                  {copiedIdx === idx ? "Copied" : "Copy"}
                </button>
              </div>
              <pre>
                <code>{block.content}</code>
              </pre>
            </div>
          );
        }

        const lines = block.content.split("\n");
        const elements: ReactNode[] = [];
        let listItems: ReactNode[] = [];

        const flushList = (key: string) => {
          if (listItems.length > 0) {
            elements.push(
              <ul key={key} className="chat-md-list">
                {listItems}
              </ul>,
            );
            listItems = [];
          }
        };

        lines.forEach((rawLine, li) => {
          const trimmed = rawLine.trim();
          if (!trimmed) {
            flushList(`ul-${idx}-${li}`);
            return;
          }
          const headingMatch = trimmed.match(/^(#{1,3})\s+(.*)$/);
          if (headingMatch) {
            flushList(`ul-${idx}-${li}`);
            const level = headingMatch[1].length;
            const content = renderInline(headingMatch[2], `h-${idx}-${li}`);
            if (level === 1)
              elements.push(
                <h3 key={`h-${idx}-${li}`} className="chat-md-h">
                  {content}
                </h3>,
              );
            else
              elements.push(
                <h4 key={`h-${idx}-${li}`} className="chat-md-h">
                  {content}
                </h4>,
              );
            return;
          }
          const bulletMatch = trimmed.match(/^[-*]\s+(.*)$/);
          if (bulletMatch) {
            listItems.push(
              <li key={`li-${idx}-${li}`}>
                {renderInline(bulletMatch[1], `li-${idx}-${li}`)}
              </li>,
            );
            return;
          }
          flushList(`ul-${idx}-${li}`);
          elements.push(
            <p key={`p-${idx}-${li}`}>
              {renderInline(rawLine, `p-${idx}-${li}`)}
            </p>,
          );
        });
        flushList(`ul-${idx}-end`);
        return <div key={idx}>{elements}</div>;
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Live MCP Tool Call Card
// ---------------------------------------------------------------------------

function ToolCallCard({ tc }: { tc: UiToolCall }) {
  const [expanded, setExpanded] = useState(false);
  const argsJson = useMemo(() => {
    try {
      return JSON.stringify(tc.arguments ?? {}, null, 2);
    } catch {
      return String(tc.arguments ?? "");
    }
  }, [tc.arguments]);

  return (
    <div
      className={
        "chat-tool-card " +
        (tc.status === "running"
          ? "running"
          : tc.isError
            ? "error"
            : "done")
      }
    >
      <button
        type="button"
        className="chat-tool-card-header"
        onClick={() => setExpanded((e) => !e)}
      >
        <span className="chat-tool-card-left">
          {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          {tc.status === "running" ? (
            <LoaderCircle size={13} className="spin" />
          ) : tc.isError ? (
            <AlertCircle size={13} />
          ) : (
            <Check size={13} />
          )}
          <code>{tc.name}</code>
        </span>
        <span className="chat-tool-card-meta">
          {tc.status === "running"
            ? "running…"
            : tc.durationMs !== undefined
              ? `${tc.durationMs}ms`
              : tc.isError
                ? "error"
                : "done"}
        </span>
      </button>
      {expanded && (
        <div className="chat-tool-card-body">
          <div className="chat-tool-section">
            <span className="chat-tool-label">Arguments</span>
            <pre>{argsJson}</pre>
          </div>
          {tc.result !== undefined && (
            <div className="chat-tool-section">
              <span className="chat-tool-label">Result</span>
              <pre>{tc.result}</pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Commit Draft Action Card
// ---------------------------------------------------------------------------

function CommitDraftCard({
  sessionId,
  draft,
  onCommitted,
}: {
  sessionId: string;
  draft: CommitDraft;
  onCommitted: (resultMsg: string) => void;
}) {
  const [message, setMessage] = useState(draft.formatted);
  const [committing, setCommitting] = useState(false);
  const [committedOid, setCommittedOid] = useState<string | null>(null);
  const [commitErr, setCommitErr] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setMessage(draft.formatted);
  }, [draft.formatted]);

  async function handleCommit() {
    setCommitting(true);
    setCommitErr("");
    try {
      const res = await executeChatCommit(sessionId, {
        message,
        all: draft.all,
        amend: draft.amend,
        allowEmpty: draft.allowEmpty,
        pathspecs: draft.pathspecs,
      });
      setCommittedOid(res.oid || "HEAD");
      onCommitted(
        res.oid
          ? `Committed ${res.oid.slice(0, 7)}`
          : "Commit created successfully.",
      );
    } catch (e: any) {
      setCommitErr(e?.message || String(e));
    } finally {
      setCommitting(false);
    }
  }

  return (
    <div className="chat-commit-card">
      <div className="chat-commit-card-header">
        <span>
          <GitCommitHorizontal size={14} />
          Commit Message Draft
          {draft.amend && <span className="chat-mini-pill">amend</span>}
          {draft.all && <span className="chat-mini-pill">-a</span>}
        </span>
        <button
          type="button"
          className="secondary small"
          onClick={() => {
            navigator.clipboard?.writeText(message);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <textarea
        className="chat-commit-textarea"
        rows={Math.min(10, Math.max(3, message.split("\n").length + 1))}
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        disabled={committing}
      />
      {commitErr && <div className="chat-inline-error">{commitErr}</div>}
      <div className="chat-commit-card-footer">
        {committedOid ? (
          <span className="chat-commit-success">
            <Check size={14} />
            Committed ({committedOid.slice(0, 7)})
          </span>
        ) : (
          <span className="muted">
            Edit freely, then apply directly or ask chat to revise.
          </span>
        )}
        <button
          type="button"
          className="primary small"
          disabled={committing || !message.trim()}
          onClick={handleCommit}
        >
          {committing ? (
            <LoaderCircle size={13} className="spin" />
          ) : (
            <GitCommitHorizontal size={13} />
          )}
          {draft.amend ? "Amend Commit" : "Commit Changes"}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main Chat Workspace Component
// ---------------------------------------------------------------------------

export function Chat({
  snapshot,
  isServerMode,
  reviewSessions = [],
  pendingLaunch,
  onConsumePendingLaunch,
  onRefreshRepo,
  onRefreshReviews,
  onSelectCommit,
  onToast,
}: ChatProps) {
  const [config, setConfig] = useState<ChatConfig | null>(null);
  const [configError, setConfigError] = useState("");
  const [sessions, setSessions] = useState<ChatSessionSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [activeSession, setActiveSession] = useState<ChatSessionDetail | null>(
    null,
  );
  const [creatingNew, setCreatingNew] = useState(true);
  const [liveConnected, setLiveConnected] = useState(false);

  // Side drawers in active session
  const [drawer, setDrawer] = useState<"none" | "context" | "tools">("none");
  const [quickToolName, setQuickToolName] = useState("");
  const [quickToolArgs, setQuickToolArgs] = useState("{}");

  // New session form state
  const [mode, setMode] = useState<ChatMode>("general");
  const [title, setTitle] = useState("");
  const [model, setModel] = useState("");
  const [maxBytes, setMaxBytes] = useState(20480);
  const [temperature, setTemperature] = useState(0.2);
  const [initialPrompt, setInitialPrompt] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [replayLlm, setReplayLlm] = useState("");
  const [recordLlm, setRecordLlm] = useState("");

  // Mode-specific form state
  const [revRange, setRevRange] = useState("");
  const [logLimit, setLogLimit] = useState(20);
  const [logPath, setLogPath] = useState("");
  const [logAuthor, setLogAuthor] = useState("");
  const [diffTarget, setDiffTarget] = useState<"working" | "staged" | "range">(
    "working",
  );
  const [baseRef, setBaseRef] = useState("");
  const [compareRef, setCompareRef] = useState("");
  const [mergeBase, setMergeBase] = useState(false);
  const [ignoreWhitespace, setIgnoreWhitespace] = useState(false);
  const [commitAll, setCommitAll] = useState(false);
  const [commitAmend, setCommitAmend] = useState(false);
  const [commitAllowEmpty, setCommitAllowEmpty] = useState(false);
  const [reviewSession, setReviewSession] = useState("");
  const [reviewRev, setReviewRev] = useState("");
  const [selectedConflicts, setSelectedConflicts] = useState<string[]>([]);
  const [pathspecsText, setPathspecsText] = useState("");
  const [extraArgs, setExtraArgs] = useState("");
  const [gitCommand, setGitCommand] = useState("status --short --branch");

  const [submittingNew, setSubmittingNew] = useState(false);
  const [createError, setCreateError] = useState("");
  const [copiedCli, setCopiedCli] = useState(false);

  // Message composer state
  const [composer, setComposer] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const commitOids = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of snapshot.commits) {
      map.set(c.oid, c.oid);
      map.set(c.oid.slice(0, 7), c.oid);
      map.set(c.oid.slice(0, 8), c.oid);
      map.set(c.oid.slice(0, 10), c.oid);
    }
    return map;
  }, [snapshot.commits]);

  const allRefs = useMemo(() => {
    const refs: string[] = [];
    for (const b of snapshot.branches) refs.push(b.name);
    for (const t of snapshot.tags) refs.push(t.name);
    return refs;
  }, [snapshot.branches, snapshot.tags]);

  // Initial load of chat config & existing sessions
  useEffect(() => {
    if (!isServerMode) return;
    let cancelled = false;
    (async () => {
      try {
        const [cfg, list] = await Promise.all([
          fetchChatConfig(),
          listChatSessions(),
        ]);
        if (cancelled) return;
        setConfig(cfg);
        setMaxBytes(cfg.defaultMaxBytes);
        if (cfg.defaultModel) {
          setModel((cur) => cur || cfg.defaultModel || "");
        } else {
          const firstConfigured = cfg.providers.find(
            (p) => p.configured && p.id !== "ollama" && p.exampleModels[0],
          );
          if (firstConfigured?.exampleModels[0]) {
            setModel((cur) => cur || firstConfigured.exampleModels[0]);
          }
        }
        setSessions(list);
        if (list.length > 0) {
          setActiveId(list[0].id);
          setCreatingNew(false);
        }
      } catch (e: any) {
        if (!cancelled) {
          setConfigError(e?.message || "Failed to load git-chat configuration.");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isServerMode]);

  // Pre-populate base/compare refs when branches load
  useEffect(() => {
    if (snapshot.branches.length > 0) {
      if (!baseRef) {
        const mainBranch =
          snapshot.branches.find((b) => b.name === "main" || b.name === "master")
            ?.name || snapshot.branches[0].name;
        setBaseRef(mainBranch);
      }
      if (!compareRef) {
        setCompareRef(snapshot.branch || snapshot.branches[0].name);
      }
    }
  }, [snapshot.branches, snapshot.branch]);

  // Subscribe to SSE stream for active session
  useEffect(() => {
    if (!isServerMode || !activeId || creatingNew) {
      setLiveConnected(false);
      return;
    }

    let cancelled = false;
    setSendError("");

    // Fetch initial detail immediately while EventSource connects
    getChatSession(activeId)
      .then((detail) => {
        if (!cancelled) setActiveSession(detail);
      })
      .catch(() => {});

    const unsubscribe = subscribeChatSession(activeId, {
      onOpen: () => {
        if (!cancelled) setLiveConnected(true);
      },
      onError: () => {
        if (!cancelled) setLiveConnected(false);
      },
      onSnapshot: (detail) => {
        if (cancelled) return;
        setActiveSession(detail);
        setLiveConnected(true);
        syncSessionInList(detail);
      },
      onTurnStart: ({ userMessage, assistantMessage }) => {
        if (cancelled) return;
        setActiveSession((prev) => {
          if (!prev || prev.id !== activeId) return prev;
          const msgs = [...prev.messages];
          if (!msgs.some((m) => m.id === userMessage.id)) {
            msgs.push(userMessage);
          }
          if (!msgs.some((m) => m.id === assistantMessage.id)) {
            msgs.push(assistantMessage);
          }
          const next: ChatSessionDetail = {
            ...prev,
            status: "running",
            updatedAt: Date.now(),
            messages: msgs,
          };
          syncSessionInList(next);
          return next;
        });
      },
      onToolCallStart: ({ messageId, toolCall }) => {
        if (cancelled) return;
        setActiveSession((prev) => {
          if (!prev || prev.id !== activeId) return prev;
          return {
            ...prev,
            messages: prev.messages.map((m) => {
              if (m.id !== messageId) return m;
              const existing = m.toolCalls || [];
              if (existing.some((t) => t.id === toolCall.id)) return m;
              return { ...m, toolCalls: [...existing, toolCall] };
            }),
          };
        });
      },
      onToolCallEnd: ({ messageId, toolCall }) => {
        if (cancelled) return;
        setActiveSession((prev) => {
          if (!prev || prev.id !== activeId) return prev;
          return {
            ...prev,
            messages: prev.messages.map((m) => {
              if (m.id !== messageId) return m;
              const existing = m.toolCalls || [];
              const found = existing.some((t) => t.id === toolCall.id);
              return {
                ...m,
                toolCalls: found
                  ? existing.map((t) => (t.id === toolCall.id ? toolCall : t))
                  : [...existing, toolCall],
              };
            }),
          };
        });
      },
      onAssistantMessage: ({ message }) => {
        if (cancelled) return;
        setActiveSession((prev) => {
          if (!prev || prev.id !== activeId) return prev;
          const found = prev.messages.some((m) => m.id === message.id);
          const msgs = found
            ? prev.messages.map((m) => (m.id === message.id ? message : m))
            : [...prev.messages, message];
          const next: ChatSessionDetail = {
            ...prev,
            updatedAt: Date.now(),
            messages: msgs,
          };
          syncSessionInList(next);
          return next;
        });
      },
      onTurnError: ({ messageId, error, hint }) => {
        if (cancelled) return;
        setActiveSession((prev) => {
          if (!prev || prev.id !== activeId) return prev;
          return {
            ...prev,
            status: "error",
            messages: prev.messages.map((m) =>
              m.id === messageId ? { ...m, error, hint } : m,
            ),
          };
        });
      },
      onTurnEnd: ({ status, repoMayHaveChanged }) => {
        if (cancelled) return;
        setActiveSession((prev) => {
          if (!prev || prev.id !== activeId) return prev;
          const next = { ...prev, status, updatedAt: Date.now() };
          syncSessionInList(next);
          return next;
        });
        if (repoMayHaveChanged) {
          onRefreshRepo().catch(() => {});
          onRefreshReviews?.().catch(() => {});
        }
      },
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [isServerMode, activeId, creatingNew]);

  // Auto-scroll to latest message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [
    activeSession?.messages.length,
    activeSession?.messages[activeSession.messages.length - 1]?.content,
    activeSession?.messages[activeSession.messages.length - 1]?.toolCalls?.length,
  ]);

  function syncSessionInList(detail: ChatSessionDetail) {
    setSessions((prev) => {
      const summary: ChatSessionSummary = {
        id: detail.id,
        title: detail.title,
        mode: detail.mode,
        modeLabel: detail.modeLabel,
        model: detail.model,
        commandDisplay: detail.commandDisplay,
        status: detail.status,
        messageCount: detail.messages.length,
        toolCount: detail.tools.length,
        createdAt: detail.createdAt,
        updatedAt: detail.updatedAt,
      };
      const idx = prev.findIndex((s) => s.id === detail.id);
      if (idx === -1) return [summary, ...prev];
      const next = [...prev];
      next[idx] = summary;
      return next;
    });
  }

  const parsedPathspecs = useMemo(() => {
    const fromText = pathspecsText
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (mode === "mergetool" && selectedConflicts.length > 0) {
      return [...new Set([...selectedConflicts, ...fromText])];
    }
    return fromText;
  }, [pathspecsText, mode, selectedConflicts]);

  const draftParams: CreateChatSessionParams = useMemo(
    () => ({
      mode,
      title: title.trim() || undefined,
      model: model.trim() || undefined,
      maxBytes,
      temperature,
      initialPrompt: initialPrompt.trim() || undefined,
      replayLlm: replayLlm.trim() || undefined,
      recordLlm: recordLlm.trim() || undefined,
      revRange: revRange.trim() || undefined,
      limit: mode === "log" ? logLimit : undefined,
      path: mode === "log" ? logPath.trim() || undefined : undefined,
      author: mode === "log" ? logAuthor.trim() || undefined : undefined,
      diffTarget: mode === "diff" ? diffTarget : undefined,
      baseRef: mode === "diff" && diffTarget === "range" ? baseRef : undefined,
      compareRef:
        mode === "diff" && diffTarget === "range" ? compareRef : undefined,
      cached: mode === "diff" && diffTarget === "staged" ? true : undefined,
      mergeBase: mode === "diff" ? mergeBase : undefined,
      ignoreWhitespace: mode === "diff" ? ignoreWhitespace : undefined,
      all: mode === "commit" ? commitAll : undefined,
      amend: mode === "commit" ? commitAmend : undefined,
      allowEmpty: mode === "commit" ? commitAllowEmpty : undefined,
      reviewSession:
        mode === "review" ? reviewSession.trim() || undefined : undefined,
      reviewRev: mode === "review" ? reviewRev.trim() || undefined : undefined,
      pathspecs: parsedPathspecs.length > 0 ? parsedPathspecs : undefined,
      extraArgs:
        mode === "log" || mode === "diff"
          ? extraArgs.trim() || undefined
          : undefined,
      gitCommand: mode === "command" ? gitCommand.trim() : undefined,
    }),
    [
      mode,
      title,
      model,
      maxBytes,
      temperature,
      initialPrompt,
      replayLlm,
      recordLlm,
      revRange,
      logLimit,
      logPath,
      logAuthor,
      diffTarget,
      baseRef,
      compareRef,
      mergeBase,
      ignoreWhitespace,
      commitAll,
      commitAmend,
      commitAllowEmpty,
      reviewSession,
      reviewRev,
      parsedPathspecs,
      extraArgs,
      gitCommand,
    ],
  );

  const cliPreview = useMemo(() => buildCliPreview(draftParams), [draftParams]);

  // Auto-launch or prefill when navigated from another tab (e.g. "Chat about this review")
  useEffect(() => {
    if (!isServerMode || !pendingLaunch) return;
    const launch = pendingLaunch;
    onConsumePendingLaunch?.();
    setMode(launch.mode);
    if (launch.reviewSession !== undefined) {
      setReviewSession(launch.reviewSession || "");
    }
    if (launch.reviewRev !== undefined) {
      setReviewRev(launch.reviewRev || "");
    }
    if (launch.title) {
      setTitle(launch.title);
    }
    if (launch.initialPrompt) {
      setInitialPrompt(launch.initialPrompt);
    }
    setCreateError("");
    setSubmittingNew(true);
    createChatSession(launch)
      .then((detail) => {
        syncSessionInList(detail);
        setActiveSession(detail);
        setActiveId(detail.id);
        setCreatingNew(false);
        setDrawer("none");
        setTitle("");
        setInitialPrompt("");
        onToast?.(`Started ${detail.modeLabel} chat session.`);
      })
      .catch((err: any) => {
        setCreatingNew(true);
        setCreateError(err?.message || String(err));
      })
      .finally(() => {
        setSubmittingNew(false);
      });
  }, [isServerMode, pendingLaunch]);

  async function handleCreateSession(e: React.FormEvent) {
    e.preventDefault();
    setSubmittingNew(true);
    setCreateError("");
    try {
      const detail = await createChatSession(draftParams);
      syncSessionInList(detail);
      setActiveSession(detail);
      setActiveId(detail.id);
      setCreatingNew(false);
      setDrawer("none");
      setTitle("");
      setInitialPrompt("");
      onToast?.(`Started ${detail.modeLabel} chat session.`);
    } catch (err: any) {
      setCreateError(err?.message || String(err));
    } finally {
      setSubmittingNew(false);
    }
  }

  async function handleDeleteSession(id: string) {
    try {
      await deleteChatSession(id);
      const remaining = sessions.filter((s) => s.id !== id);
      setSessions(remaining);
      if (activeId === id) {
        if (remaining.length > 0) {
          setActiveId(remaining[0].id);
          setCreatingNew(false);
        } else {
          setActiveId(null);
          setActiveSession(null);
          setCreatingNew(true);
        }
      }
    } catch (err: any) {
      onToast?.(err?.message || "Failed to delete session.");
    }
  }

  async function handleSend(textOverride?: string) {
    if (!activeId) return;
    const text = (textOverride ?? composer).trim();
    if (!text) return;
    setSending(true);
    setSendError("");
    try {
      await sendChatMessage(activeId, text);
      if (!textOverride) setComposer("");
    } catch (err: any) {
      setSendError(err?.message || String(err));
    } finally {
      setSending(false);
    }
  }

  async function handleCancel() {
    if (!activeId) return;
    try {
      await cancelChatTurn(activeId);
    } catch {
      // ignore
    }
  }

  async function handleRunQuickTool(tool: ChatToolInfo) {
    const argsStr = quickToolArgs.trim() || "{}";
    setDrawer("none");
    await handleSend(`/tool ${tool.name} ${argsStr}`);
  }

  if (!isServerMode) {
    return (
      <div className="chat-unavailable">
        <Bot size={28} />
        <h2>Git Chat requires the local git-scope server</h2>
        <p>
          Launch GitScope via <code>git scope</code> in your repository to use
          live <code>git chat</code> sessions with MCP tools and your configured
          LLM provider.
        </p>
      </div>
    );
  }

  const isRunning = activeSession?.status === "running";

  return (
    <div className="chat-workspace">
      {/* Left Sidebar: Sessions List */}
      <aside className="chat-sidebar" aria-label="Chat sessions">
        <div className="chat-sidebar-header">
          <div className="chat-sidebar-title">
            <Bot size={15} />
            <span>Sessions</span>
            {sessions.length > 0 && (
              <span className="chat-count-badge">{sessions.length}</span>
            )}
          </div>
          <button
            type="button"
            className="primary small"
            onClick={() => {
              setCreatingNew(true);
              setCreateError("");
            }}
          >
            <MessageSquarePlus size={13} />
            New
          </button>
        </div>

        <div className="chat-session-list">
          {sessions.length === 0 ? (
            <div className="chat-sidebar-empty">
              <p>No active chat sessions yet.</p>
              <span className="muted">
                Choose a <code>git chat</code> mode on the right to start one or
                more concurrent sessions.
              </span>
            </div>
          ) : (
            sessions.map((sess) => {
              const selected = !creatingNew && activeId === sess.id;
              return (
                <div
                  key={sess.id}
                  className={"chat-session-item " + (selected ? "active" : "")}
                  onClick={() => {
                    setActiveId(sess.id);
                    setCreatingNew(false);
                    setDrawer("none");
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setActiveId(sess.id);
                      setCreatingNew(false);
                      setDrawer("none");
                    }
                  }}
                >
                  <div className="chat-session-item-top">
                    <span className="chat-session-mode-icon">
                      {modeIcon(sess.mode, 13)}
                    </span>
                    <span className="chat-session-title" title={sess.title}>
                      {sess.title}
                    </span>
                    <span
                      className={"chat-status-dot " + sess.status}
                      title={`Status: ${sess.status}`}
                    />
                    <button
                      type="button"
                      className="chat-session-delete"
                      aria-label={`Delete session ${sess.title}`}
                      title="Close session"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteSession(sess.id);
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                  <div className="chat-session-item-meta">
                    <span className="chat-session-mode-tag">
                      {sess.modeLabel}
                    </span>
                    <span className="chat-session-model" title={sess.model}>
                      {shortModelName(sess.model)}
                    </span>
                    <span className="chat-session-count">
                      {sess.messageCount} msg{sess.messageCount === 1 ? "" : "s"}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="chat-sidebar-footer">
          <button
            type="button"
            className="secondary small"
            style={{ width: "100%" }}
            onClick={async () => {
              try {
                const [cfg, list] = await Promise.all([
                  fetchChatConfig(),
                  listChatSessions(),
                ]);
                setConfig(cfg);
                setSessions(list);
              } catch {
                // ignore
              }
            }}
          >
            <RefreshCw size={12} />
            Refresh sessions
          </button>
        </div>
      </aside>

      {/* Main Content Area: New Session Studio OR Active Realtime Chat */}
      <section className="chat-main">
        {configError && (
          <div role="alert" className="alert" style={{ margin: "14px 16px 0" }}>
            <span>{configError}</span>
            <button onClick={() => setConfigError("")}>
              <X size={15} />
            </button>
          </div>
        )}

        {creatingNew || !activeSession ? (
          <form className="chat-studio" onSubmit={handleCreateSession}>
            <div className="chat-studio-header">
              <div>
                <h2>
                  <Sparkles size={17} />
                  New Git Chat Session
                </h2>
                <p className="muted">
                  Select a <code>git chat</code> mode and configure its
                  parameters to launch a live MCP-powered session for{" "}
                  <code>{snapshot.name}</code>.
                </p>
              </div>
              {sessions.length > 0 && activeId && (
                <button
                  type="button"
                  className="secondary small"
                  onClick={() => setCreatingNew(false)}
                >
                  Back to session
                </button>
              )}
            </div>

            {createError && (
              <div role="alert" className="alert">
                <span>{createError}</span>
                <button type="button" onClick={() => setCreateError("")}>
                  <X size={15} />
                </button>
              </div>
            )}

            {/* Step 1: Mode Selector Grid */}
            <div className="chat-studio-section">
              <div className="chat-section-label">1. Select Mode</div>
              <div className="chat-mode-grid">
                {MODE_CARDS.map((card) => {
                  const Icon = card.icon;
                  const active = mode === card.id;
                  const conflictCount =
                    card.id === "mergetool"
                      ? config?.unmergedFiles.length || 0
                      : 0;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      className={"chat-mode-card " + (active ? "active" : "")}
                      onClick={() => setMode(card.id)}
                    >
                      <div className="chat-mode-card-top">
                        <span className="chat-mode-card-icon">
                          <Icon size={16} />
                        </span>
                        <strong>{card.title}</strong>
                        {card.id === "mergetool" && conflictCount > 0 && (
                          <span className="chat-conflict-badge">
                            {conflictCount} conflict
                            {conflictCount === 1 ? "" : "s"}
                          </span>
                        )}
                      </div>
                      <code className="chat-mode-card-cli">{card.cli}</code>
                      <span className="chat-mode-card-desc">{card.desc}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Step 2: Mode-Specific Parameters */}
            <div className="chat-studio-section">
              <div className="chat-section-label">2. Mode Parameters</div>
              <div className="chat-params-panel">
                {mode === "general" && (
                  <p className="muted" style={{ margin: 0 }}>
                    Starts a general repository session with{" "}
                    <code>git_run</code> MCP command dispatch and an initial{" "}
                    <code>git status --short --branch</code> snapshot.
                  </p>
                )}

                {mode === "log" && (
                  <div className="chat-form-grid">
                    <label>
                      Revision / Range (optional)
                      <input
                        list="chat-refs-datalist"
                        placeholder="e.g. HEAD, main..feature, v1.0..HEAD"
                        value={revRange}
                        onChange={(e) => setRevRange(e.target.value)}
                      />
                    </label>
                    <label>
                      Initial Commit Limit
                      <input
                        type="number"
                        min={1}
                        max={200}
                        value={logLimit}
                        onChange={(e) =>
                          setLogLimit(
                            Math.max(1, Math.min(200, Number(e.target.value) || 20)),
                          )
                        }
                      />
                    </label>
                    <label>
                      Path Filter (optional)
                      <input
                        list="chat-files-datalist"
                        placeholder="e.g. src/ or README.md"
                        value={logPath}
                        onChange={(e) => setLogPath(e.target.value)}
                      />
                    </label>
                    <label>
                      Author Filter (optional)
                      <input
                        placeholder="Name or email pattern"
                        value={logAuthor}
                        onChange={(e) => setLogAuthor(e.target.value)}
                      />
                    </label>
                    <label className="chat-form-span-2">
                      Extra git log flags (optional)
                      <input
                        placeholder="e.g. --first-parent --no-merges"
                        value={extraArgs}
                        onChange={(e) => setExtraArgs(e.target.value)}
                      />
                    </label>
                  </div>
                )}

                {mode === "diff" && (
                  <div className="chat-diff-params">
                    <div className="chat-diff-scope-row">
                      <span className="chat-inline-label">Diff Scope</span>
                      <div
                        className="segmented-toggle"
                        role="group"
                        aria-label="Diff target"
                      >
                        <button
                          type="button"
                          className={diffTarget === "working" ? "active" : ""}
                          onClick={() => setDiffTarget("working")}
                        >
                          Working tree
                        </button>
                        <button
                          type="button"
                          className={diffTarget === "staged" ? "active" : ""}
                          onClick={() => setDiffTarget("staged")}
                        >
                          Staged (--cached)
                        </button>
                        <button
                          type="button"
                          className={diffTarget === "range" ? "active" : ""}
                          onClick={() => setDiffTarget("range")}
                        >
                          Branch / Commit range
                        </button>
                      </div>
                    </div>

                    {diffTarget === "range" && (
                      <div className="chat-form-grid">
                        <label>
                          Base Ref
                          <select
                            value={baseRef}
                            onChange={(e) => setBaseRef(e.target.value)}
                          >
                            <option value="">Select base…</option>
                            {allRefs.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Compare Ref
                          <select
                            value={compareRef}
                            onChange={(e) => setCompareRef(e.target.value)}
                          >
                            <option value="">Select compare…</option>
                            {allRefs.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="chat-form-span-2">
                          Or custom revision expression (overrides dropdowns)
                          <input
                            placeholder="e.g. HEAD~3..HEAD or main...feature"
                            value={revRange}
                            onChange={(e) => setRevRange(e.target.value)}
                          />
                        </label>
                      </div>
                    )}

                    <div className="chat-checkbox-row">
                      <label className="chat-checkbox">
                        <input
                          type="checkbox"
                          checked={mergeBase}
                          onChange={(e) => setMergeBase(e.target.checked)}
                        />
                        <span>Use merge-base (<code>--merge-base</code> / <code>...</code>)</span>
                      </label>
                      <label className="chat-checkbox">
                        <input
                          type="checkbox"
                          checked={ignoreWhitespace}
                          onChange={(e) =>
                            setIgnoreWhitespace(e.target.checked)
                          }
                        />
                        <span>Ignore whitespace (<code>-w</code>)</span>
                      </label>
                    </div>

                    <div className="chat-form-grid">
                      <label>
                        Pathspecs (comma-separated, optional)
                        <input
                          list="chat-files-datalist"
                          placeholder="e.g. src/, Cargo.toml"
                          value={pathspecsText}
                          onChange={(e) => setPathspecsText(e.target.value)}
                        />
                      </label>
                      <label>
                        Extra git diff flags (optional)
                        <input
                          placeholder="e.g. -M --histogram"
                          value={extraArgs}
                          onChange={(e) => setExtraArgs(e.target.value)}
                        />
                      </label>
                    </div>
                  </div>
                )}

                {mode === "mergetool" && (
                  <div className="chat-mergetool-params">
                    {config && config.unmergedFiles.length > 0 ? (
                      <>
                        <div className="chat-inline-label">
                          Detected Unmerged Files ({config.unmergedFiles.length})
                          — select specific files or leave unchecked for all:
                        </div>
                        <div className="chat-conflict-list">
                          {config.unmergedFiles.map((file) => {
                            const checked = selectedConflicts.includes(file);
                            return (
                              <label key={file} className="chat-checkbox">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) =>
                                    setSelectedConflicts((prev) =>
                                      e.target.checked
                                        ? [...prev, file]
                                        : prev.filter((f) => f !== file),
                                    )
                                  }
                                />
                                <code>{file}</code>
                              </label>
                            );
                          })}
                        </div>
                      </>
                    ) : (
                      <div className="chat-clean-notice">
                        <Check size={14} />
                        <span>
                          No unmerged files currently detected. You can still
                          start a mergetool session to check merge status.
                        </span>
                      </div>
                    )}
                    <label>
                      Additional Pathspecs (optional)
                      <input
                        placeholder="e.g. src/conflict.rs"
                        value={pathspecsText}
                        onChange={(e) => setPathspecsText(e.target.value)}
                      />
                    </label>
                  </div>
                )}

                {mode === "commit" && (
                  <div className="chat-commit-params">
                    <div className="chat-checkbox-row">
                      <label className="chat-checkbox">
                        <input
                          type="checkbox"
                          checked={commitAll}
                          onChange={(e) => setCommitAll(e.target.checked)}
                        />
                        <span>
                          Stage all modified tracked files (<code>-a</code>)
                        </span>
                      </label>
                      <label className="chat-checkbox">
                        <input
                          type="checkbox"
                          checked={commitAmend}
                          onChange={(e) => setCommitAmend(e.target.checked)}
                        />
                        <span>
                          Amend previous commit (<code>--amend</code>)
                        </span>
                      </label>
                      <label className="chat-checkbox">
                        <input
                          type="checkbox"
                          checked={commitAllowEmpty}
                          onChange={(e) =>
                            setCommitAllowEmpty(e.target.checked)
                          }
                        />
                        <span>
                          Allow empty (<code>--allow-empty</code>)
                        </span>
                      </label>
                    </div>
                    <label>
                      Pathspecs (comma-separated, optional)
                      <input
                        list="chat-files-datalist"
                        placeholder="Restrict commit diff to specific files"
                        value={pathspecsText}
                        onChange={(e) => setPathspecsText(e.target.value)}
                      />
                    </label>
                  </div>
                )}

                {mode === "review" && (
                  <div className="chat-form-grid">
                    <label>
                      Review Session (optional)
                      <input
                        list="chat-review-sessions-datalist"
                        placeholder="Leave blank for all reviews, or select/enter a session"
                        value={reviewSession}
                        onChange={(e) => setReviewSession(e.target.value)}
                      />
                      <datalist id="chat-review-sessions-datalist">
                        {reviewSessions.map((rs) => (
                          <option key={rs.name} value={rs.name}>
                            {rs.name} ({rs.commentCount} comment
                            {rs.commentCount === 1 ? "" : "s"})
                          </option>
                        ))}
                      </datalist>
                    </label>
                    <label>
                      Target Commit / Revision (optional)
                      <input
                        list="chat-refs-datalist"
                        placeholder="e.g. HEAD, main, or commit OID"
                        value={reviewRev}
                        onChange={(e) => setReviewRev(e.target.value)}
                      />
                    </label>
                  </div>
                )}

                {mode === "command" && (
                  <div className="chat-command-params">
                    <label>
                      Git Command (without leading <code>git</code>)
                      <input
                        placeholder="e.g. status --short --branch"
                        value={gitCommand}
                        onChange={(e) => setGitCommand(e.target.value)}
                        required
                      />
                    </label>
                    <div className="chat-chip-row">
                      {COMMAND_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          className={
                            "chat-chip " +
                            (gitCommand.trim() === preset ? "active" : "")
                          }
                          onClick={() => setGitCommand(preset)}
                        >
                          <code>git {preset}</code>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Step 3: Model & Prompt */}
            <div className="chat-studio-section">
              <div className="chat-section-label">3. Model & Initial Prompt</div>
              <div className="chat-params-panel">
                <div className="chat-form-grid">
                  <label className="chat-form-span-2">
                    Model (<code>provider::model-id</code>)
                    <input
                      placeholder={
                        config?.defaultModel ||
                        "e.g. anthropic::claude-sonnet-4-5, openai::gpt-4.1, gemini::gemini-2.5-pro"
                      }
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                    />
                  </label>
                </div>

                {config && (
                  <div className="chat-provider-chips">
                    {config.providers.map((p) => (
                      <div key={p.id} className="chat-provider-group">
                        <span
                          className={
                            "chat-provider-badge " +
                            (p.configured ? "ready" : "missing")
                          }
                          title={
                            p.configured
                              ? `${p.label} ready (${p.envVar})`
                              : `Set ${p.envVar} in environment to use ${p.label}`
                          }
                        >
                          <span className="chat-provider-dot" />
                          {p.label}
                        </span>
                        {p.exampleModels.map((ex) => (
                          <button
                            key={ex}
                            type="button"
                            className={
                              "chat-chip " + (model.trim() === ex ? "active" : "")
                            }
                            onClick={() => setModel(ex)}
                          >
                            {shortModelName(ex)}
                          </button>
                        ))}
                      </div>
                    ))}
                  </div>
                )}

                <label style={{ marginTop: 12 }}>
                  {mode === "commit"
                    ? "Optional Commit Hint"
                    : "Optional Initial Prompt (sent automatically on launch)"}
                  <textarea
                    className="chat-initial-prompt"
                    rows={2}
                    placeholder={
                      mode === "commit"
                        ? "e.g. Emphasize the performance fix or mention issue #42"
                        : "Ask an opening question, or leave blank to start chatting interactively…"
                    }
                    value={initialPrompt}
                    onChange={(e) => setInitialPrompt(e.target.value)}
                  />
                </label>

                <button
                  type="button"
                  className="chat-advanced-toggle"
                  onClick={() => setShowAdvanced((v) => !v)}
                >
                  <SlidersHorizontal size={13} />
                  Advanced options (title, context limit, temperature, cassettes)
                  {showAdvanced ? (
                    <ChevronDown size={13} />
                  ) : (
                    <ChevronRight size={13} />
                  )}
                </button>

                {showAdvanced && (
                  <div className="chat-form-grid chat-advanced-grid">
                    <label>
                      Session Title (optional)
                      <input
                        placeholder="Auto-generated from mode & params"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                      />
                    </label>
                    <label>
                      Max Context Bytes ({formatBytes(maxBytes)})
                      <input
                        type="number"
                        min={config?.minMaxBytes || 512}
                        max={config?.maxMaxBytes || 2000000}
                        step={1024}
                        value={maxBytes}
                        onChange={(e) =>
                          setMaxBytes(Number(e.target.value) || 20480)
                        }
                      />
                    </label>
                    <label>
                      Temperature ({temperature.toFixed(2)})
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={temperature}
                        onChange={(e) => setTemperature(Number(e.target.value))}
                      />
                    </label>
                    <label>
                      Replay LLM Cassette Path (optional)
                      <input
                        placeholder="/path/to/cassette.jsonl"
                        value={replayLlm}
                        onChange={(e) => setReplayLlm(e.target.value)}
                      />
                    </label>
                    <label className="chat-form-span-2">
                      Record LLM Cassette Path (optional)
                      <input
                        placeholder="/path/to/record.jsonl"
                        value={recordLlm}
                        onChange={(e) => setRecordLlm(e.target.value)}
                      />
                    </label>
                  </div>
                )}
              </div>
            </div>

            {/* Equivalent CLI Command Preview & Launch */}
            <div className="chat-studio-footer">
              <div className="chat-cli-preview">
                <span className="chat-cli-label">CLI equivalent</span>
                <code>{cliPreview}</code>
                <button
                  type="button"
                  className="chat-code-copy"
                  title="Copy CLI command"
                  onClick={() => {
                    navigator.clipboard?.writeText(cliPreview);
                    setCopiedCli(true);
                    setTimeout(() => setCopiedCli(false), 1500);
                  }}
                >
                  {copiedCli ? <Check size={12} /> : <Copy size={12} />}
                </button>
              </div>
              <button
                type="submit"
                className="primary"
                disabled={submittingNew}
              >
                {submittingNew ? (
                  <LoaderCircle size={15} className="spin" />
                ) : (
                  <Play size={15} />
                )}
                {submittingNew ? "Starting session…" : "Start Chat Session"}
              </button>
            </div>

            {/* Autocomplete datalists populated from live repository snapshot */}
            <datalist id="chat-refs-datalist">
              {allRefs.map((r) => (
                <option key={r} value={r} />
              ))}
            </datalist>
            <datalist id="chat-files-datalist">
              {snapshot.files.slice(0, 300).map((f) => (
                <option key={f} value={f} />
              ))}
            </datalist>
          </form>
        ) : (
          /* Active Realtime Chat Session */
          <div className="chat-conversation">
            <header className="chat-conv-header">
              <div className="chat-conv-header-left">
                <span className="chat-conv-mode-pill">
                  {modeIcon(activeSession.mode, 13)}
                  {activeSession.modeLabel}
                </span>
                <h2 className="chat-conv-title" title={activeSession.title}>
                  {activeSession.title}
                </h2>
                <code
                  className="chat-conv-cmd"
                  title={activeSession.commandDisplay}
                >
                  {activeSession.commandDisplay}
                </code>
              </div>
              <div className="chat-conv-header-right">
                <span
                  className={"chat-live-pill " + (liveConnected ? "live" : "")}
                  title={
                    liveConnected
                      ? "Realtime SSE stream connected"
                      : "Reconnecting to realtime stream…"
                  }
                >
                  <Radio size={12} />
                  {liveConnected ? "Live" : "Syncing"}
                </span>
                <span
                  className="chat-model-pill"
                  title={`Model: ${activeSession.model}`}
                >
                  {shortModelName(activeSession.model)}
                </span>
                <button
                  type="button"
                  className={
                    "secondary small " + (drawer === "context" ? "active-filter-btn" : "")
                  }
                  onClick={() =>
                    setDrawer((d) => (d === "context" ? "none" : "context"))
                  }
                >
                  <FileText size={13} />
                  Context
                </button>
                {activeSession.tools.length > 0 && (
                  <button
                    type="button"
                    className={
                      "secondary small " + (drawer === "tools" ? "active-filter-btn" : "")
                    }
                    onClick={() =>
                      setDrawer((d) => (d === "tools" ? "none" : "tools"))
                    }
                  >
                    <Wrench size={13} />
                    Tools ({activeSession.tools.length})
                  </button>
                )}
              </div>
            </header>

            <div className="chat-conv-body">
              <div className="chat-messages-pane">
                <div className="chat-messages-scroll">
                  {activeSession.messages.length === 0 ? (
                    <div className="chat-empty-conv">
                      <div className="chat-empty-icon">
                        {modeIcon(activeSession.mode, 22)}
                      </div>
                      <h3>{activeSession.title}</h3>
                      <p className="muted">{activeSession.contextSummary}</p>
                      {activeSession.mcpServerName && (
                        <div className="chat-mcp-connected-pill">
                          <Wrench size={12} />
                          MCP server <code>{activeSession.mcpServerName}</code>{" "}
                          connected ({activeSession.tools.length} tool
                          {activeSession.tools.length === 1 ? "" : "s"})
                        </div>
                      )}
                      <div className="chat-starter-grid">
                        {(STARTER_PROMPTS[activeSession.mode] || []).map(
                          (prompt) => (
                            <button
                              key={prompt}
                              type="button"
                              className="chat-starter-card"
                              disabled={isRunning || sending}
                              onClick={() => handleSend(prompt)}
                            >
                              <span>{prompt}</span>
                              <Send size={12} />
                            </button>
                          ),
                        )}
                      </div>
                    </div>
                  ) : (
                    activeSession.messages.map((msg: UiChatMessage) => (
                      <div key={msg.id} className={"chat-msg " + msg.role}>
                        <div className="chat-msg-avatar">
                          {msg.role === "user" ? (
                            <GitBranch size={13} />
                          ) : (
                            <Bot size={14} />
                          )}
                        </div>
                        <div className="chat-msg-bubble">
                          <div className="chat-msg-meta">
                            <strong>
                              {msg.role === "user" ? "You" : "git-chat"}
                            </strong>
                            <span>{formatTime(msg.timestamp)}</span>
                          </div>

                          {msg.toolCalls && msg.toolCalls.length > 0 && (
                            <div className="chat-tool-calls-list">
                              {msg.toolCalls.map((tc) => (
                                <ToolCallCard key={tc.id} tc={tc} />
                              ))}
                            </div>
                          )}

                          {msg.content ? (
                            <MarkdownContent
                              text={msg.content}
                              commitOids={commitOids}
                              onSelectCommit={onSelectCommit}
                            />
                          ) : msg.role === "assistant" &&
                            !msg.error &&
                            isRunning ? (
                            <div className="chat-thinking">
                              <LoaderCircle size={14} className="spin" />
                              <span>
                                {msg.toolCalls?.some(
                                  (t) => t.status === "running",
                                )
                                  ? "Executing MCP tool…"
                                  : "Thinking…"}
                              </span>
                            </div>
                          ) : null}

                          {msg.commitDraft && (
                            <CommitDraftCard
                              sessionId={activeSession.id}
                              draft={msg.commitDraft}
                              onCommitted={(text) => {
                                onToast?.(text);
                                onRefreshRepo().catch(() => {});
                              }}
                            />
                          )}

                          {msg.error && (
                            <div className="chat-msg-error">
                              <AlertCircle size={14} />
                              <div>
                                <div>{msg.error}</div>
                                {msg.hint && (
                                  <div className="chat-msg-hint">
                                    Hint: {msg.hint}
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {/* Composer */}
                <div className="chat-composer-wrap">
                  {sendError && (
                    <div className="chat-inline-error" style={{ marginBottom: 8 }}>
                      {sendError}
                    </div>
                  )}
                  <div className="chat-composer-box">
                    <textarea
                      className="chat-composer-input"
                      rows={2}
                      placeholder={
                        isRunning
                          ? "Assistant is working… click Stop to cancel"
                          : "Ask a question, or type /tools, /context, or /tool <name> {json}… (Enter to send, Shift+Enter for newline)"
                      }
                      value={composer}
                      disabled={isRunning}
                      onChange={(e) => setComposer(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          if (!isRunning && !sending && composer.trim()) {
                            handleSend();
                          }
                        }
                      }}
                    />
                    <div className="chat-composer-actions">
                      <div className="chat-composer-hints">
                        <button
                          type="button"
                          className="chat-slash-btn"
                          disabled={isRunning}
                          onClick={() => handleSend("/context")}
                        >
                          /context
                        </button>
                        {activeSession.tools.length > 0 && (
                          <button
                            type="button"
                            className="chat-slash-btn"
                            disabled={isRunning}
                            onClick={() => handleSend("/tools")}
                          >
                            /tools
                          </button>
                        )}
                      </div>
                      {isRunning ? (
                        <button
                          type="button"
                          className="secondary small chat-stop-btn"
                          onClick={handleCancel}
                        >
                          <Square size={12} />
                          Stop
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="primary small"
                          disabled={sending || !composer.trim()}
                          onClick={() => handleSend()}
                        >
                          {sending ? (
                            <LoaderCircle size={13} className="spin" />
                          ) : (
                            <Send size={13} />
                          )}
                          Send
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Optional Right Drawer: Context or MCP Tools */}
              {drawer !== "none" && (
                <aside className="chat-drawer">
                  <div className="chat-drawer-header">
                    <strong>
                      {drawer === "context" ? (
                        <>
                          <FileCode2 size={14} /> Initial Context
                        </>
                      ) : (
                        <>
                          <Wrench size={14} /> MCP Tools (
                          {activeSession.tools.length})
                        </>
                      )}
                    </strong>
                    <button
                      type="button"
                      className="icon-button"
                      onClick={() => setDrawer("none")}
                    >
                      <X size={15} />
                    </button>
                  </div>
                  <div className="chat-drawer-body">
                    {drawer === "context" ? (
                      <>
                        <div className="chat-drawer-meta">
                          <div>
                            <span className="muted">Summary:</span>{" "}
                            {activeSession.contextSummary}
                          </div>
                          <div>
                            <span className="muted">Budget:</span>{" "}
                            {formatBytes(activeSession.totalContextBytes)} /{" "}
                            {formatBytes(activeSession.maxBytes)}
                            {activeSession.truncated && " (truncated)"}
                          </div>
                          {activeSession.mcpServerName && (
                            <div>
                              <span className="muted">MCP Server:</span>{" "}
                              <code>{activeSession.mcpServerName}</code>
                            </div>
                          )}
                        </div>
                        <pre className="chat-context-pre">
                          {activeSession.initialContext}
                        </pre>
                      </>
                    ) : (
                      <div className="chat-tools-drawer-list">
                        {activeSession.tools.map((tool) => {
                          const isOpen = quickToolName === tool.name;
                          return (
                            <div key={tool.name} className="chat-tool-item">
                              <div className="chat-tool-item-top">
                                <code>{tool.name}</code>
                                <button
                                  type="button"
                                  className="secondary small"
                                  onClick={() => {
                                    if (isOpen) {
                                      setQuickToolName("");
                                    } else {
                                      setQuickToolName(tool.name);
                                      setQuickToolArgs("{}");
                                    }
                                  }}
                                >
                                  {isOpen ? "Close" : "Run"}
                                </button>
                              </div>
                              <p className="muted">{tool.description}</p>
                              {isOpen && (
                                <div className="chat-quick-tool-form">
                                  <label>
                                    JSON Arguments
                                    <textarea
                                      rows={3}
                                      className="chat-commit-textarea"
                                      value={quickToolArgs}
                                      onChange={(e) =>
                                        setQuickToolArgs(e.target.value)
                                      }
                                    />
                                  </label>
                                  <button
                                    type="button"
                                    className="primary small"
                                    disabled={isRunning}
                                    onClick={() => handleRunQuickTool(tool)}
                                  >
                                    <Play size={12} />
                                    Invoke {tool.name}
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </aside>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
