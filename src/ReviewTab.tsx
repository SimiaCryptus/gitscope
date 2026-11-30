import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Check,
  Columns3,
  Edit3,
  ExternalLink,
  FileCode2,
  GitCommitHorizontal,
  GitFork,
  Layers,
  LoaderCircle,
  MessageSquareText,
  PanelLeft,
  RefreshCw,
  Rows3,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { Code } from "./Editor";
import {
  DockWorkspace,
  type DockLayoutPreset,
  type DockPanelConfig,
  type LayoutNode,
} from "./DockWorkspace";
import { rpc, rpcCancelable } from "./store";
import {
  formatReviewSpan,
  normalizeReviewSessionName,
  reviewSessionRef,
} from "./review";
import type {
  RecollectReviewReport,
  RecollectReviewResponse,
  ReviewComment,
  ReviewData,
  ReviewSessionSummary,
  Snapshot,
} from "./types";

interface ReviewTabProps {
  snapshot: Snapshot;
  isServerMode: boolean;
  reviewSessions: ReviewSessionSummary[];
  reviewComments: ReviewComment[];
  activeReviewSession: string | null;
  onRefreshReviews: () => Promise<ReviewData | void>;
  onUpdateReviewData: (data: ReviewData) => void;
  onActivateSession: (name: string | null) => void;
  onUpdateComment: (comment: ReviewComment, body: string) => Promise<void>;
  onDeleteComment: (comment: ReviewComment) => Promise<void>;
  onJumpToHistory: (comment: ReviewComment) => void;
  onChatAboutReview?: (session: string, commitOid?: string) => void;
  onToast?: (msg: string) => void;
}

function createDefaultReviewLayout(): LayoutNode {
  return {
    type: "split",
    id: "rv-root-row",
    direction: "row",
    ratio: 0.22,
    a: { type: "panel", id: "sessions" },
    b: {
      type: "split",
      id: "rv-main-row",
      direction: "row",
      ratio: 0.42,
      a: { type: "panel", id: "comments" },
      b: { type: "panel", id: "preview" },
    },
  };
}

function createSplitReviewLayout(): LayoutNode {
  return {
    type: "split",
    id: "rv-split-outer",
    direction: "row",
    ratio: 0.24,
    a: { type: "panel", id: "sessions" },
    b: {
      type: "split",
      id: "rv-split-inner",
      direction: "column",
      ratio: 0.45,
      a: { type: "panel", id: "comments" },
      b: { type: "panel", id: "preview" },
    },
  };
}

function createStackedReviewLayout(): LayoutNode {
  return {
    type: "split",
    id: "rv-stack-outer",
    direction: "column",
    ratio: 0.26,
    a: { type: "panel", id: "sessions" },
    b: {
      type: "split",
      id: "rv-stack-inner",
      direction: "column",
      ratio: 0.48,
      a: { type: "panel", id: "comments" },
      b: { type: "panel", id: "preview" },
    },
  };
}

const reviewPresets: DockLayoutPreset[] = [
  {
    label: "Default",
    title: "Three-column review layout",
    icon: <Columns3 size={13} />,
    layout: createDefaultReviewLayout,
  },
  {
    label: "Split",
    title: "Sidebar + stacked comments & code view",
    icon: <PanelLeft size={13} />,
    layout: createSplitReviewLayout,
  },
  {
    label: "Stacked",
    title: "Stacked layout",
    icon: <Rows3 size={13} />,
    layout: createStackedReviewLayout,
  },
];

function formatShortTime(ts: number): string {
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export function ReviewTab({
  snapshot,
  isServerMode,
  reviewSessions,
  reviewComments,
  activeReviewSession,
  onRefreshReviews,
  onUpdateReviewData,
  onActivateSession,
  onUpdateComment,
  onDeleteComment,
  onJumpToHistory,
  onChatAboutReview,
  onToast,
}: ReviewTabProps) {
  const [selectedSession, setSelectedSession] = useState<string>(
    () => activeReviewSession || reviewSessions[0]?.name || "",
  );
  const [commitFilter, setCommitFilter] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedCommentId, setSelectedCommentId] = useState<string>("");
  const [scrollTick, setScrollTick] = useState<number>(0);

  // Inline edit state for comment list
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<string>("");
  const [editBusy, setEditBusy] = useState(false);

  // Code preview state for the selected comment's file
  const [previewState, setPreviewState] = useState<{
    loading: boolean;
    exists: boolean;
    content: string;
    path: string;
    commitOid: string;
    error?: string;
  }>({
    loading: false,
    exists: false,
    content: "",
    path: "",
    commitOid: "",
  });

  // Recollect panel state
  const [showRecollect, setShowRecollect] = useState(false);
  const [recollectMode, setRecollectMode] = useState<"in-place" | "fork">(
    "in-place",
  );
  const [targetCommit, setTargetCommit] = useState<string>(
    snapshot.head || "HEAD",
  );
  const [forkName, setForkName] = useState<string>("");
  const [recollectBusy, setRecollectBusy] = useState(false);
  const [recollectError, setRecollectError] = useState("");
  const [recollectReport, setRecollectReport] =
    useState<RecollectReviewReport | null>(null);

  // Keep selectedSession valid as reviewSessions change
  useEffect(() => {
    if (
      selectedSession &&
      reviewSessions.some((s) => s.name === selectedSession)
    ) {
      return;
    }
    if (
      activeReviewSession &&
      reviewSessions.some((s) => s.name === activeReviewSession)
    ) {
      setSelectedSession(activeReviewSession);
    } else if (reviewSessions.length > 0) {
      setSelectedSession(reviewSessions[0].name);
    } else {
      setSelectedSession("");
    }
  }, [reviewSessions, activeReviewSession, selectedSession]);

  // Keep default targetCommit synced with HEAD when HEAD changes
  useEffect(() => {
    if (snapshot.head) {
      setTargetCommit((prev) => prev || snapshot.head);
    }
  }, [snapshot.head]);

  const commitLookup = useMemo(() => {
    const map = new Map<string, { subject: string; author: string }>();
    for (const c of snapshot.commits) {
      map.set(c.oid, {
        subject: c.message.split("\n")[0] || "(no subject)",
        author: c.author,
      });
    }
    return map;
  }, [snapshot.commits]);

  const sessionMeta = useMemo(() => {
    const map = new Map<
      string,
      { commits: Map<string, number>; files: Set<string>; total: number }
    >();
    for (const s of reviewSessions) {
      map.set(s.name, { commits: new Map(), files: new Set(), total: 0 });
    }
    for (const c of reviewComments) {
      let entry = map.get(c.session);
      if (!entry) {
        entry = { commits: new Map(), files: new Set(), total: 0 };
        map.set(c.session, entry);
      }
      entry.total += 1;
      entry.files.add(c.path);
      entry.commits.set(c.commitOid, (entry.commits.get(c.commitOid) || 0) + 1);
    }
    return map;
  }, [reviewSessions, reviewComments]);

  const currentMeta = selectedSession
    ? sessionMeta.get(selectedSession)
    : undefined;

  const sessionCommits = useMemo(() => {
    if (!currentMeta) return [];
    return Array.from(currentMeta.commits.entries()).map(([oid, count]) => ({
      oid,
      count,
      subject: commitLookup.get(oid)?.subject || "(commit outside history window)",
    }));
  }, [currentMeta, commitLookup]);

  const filteredComments = useMemo(() => {
    if (!selectedSession) return [];
    const q = searchQuery.trim().toLowerCase();
    return reviewComments.filter((c) => {
      if (c.session !== selectedSession) return false;
      if (commitFilter && c.commitOid !== commitFilter) return false;
      if (q) {
        const hay =
          `${c.path}\n${c.body}\n${c.author}\n${c.selectedText || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [reviewComments, selectedSession, commitFilter, searchQuery]);

  const selectedComment = useMemo(() => {
    if (!filteredComments.length) return null;
    return (
      filteredComments.find((c) => c.id === selectedCommentId) ||
      filteredComments[0]
    );
  }, [filteredComments, selectedCommentId]);

  // Comments visible in the preview pane for the selected comment's file & commit
  const previewComments = useMemo(() => {
    if (!selectedComment) return [];
    return reviewComments.filter(
      (c) =>
        c.session === selectedComment.session &&
        c.commitOid === selectedComment.commitOid &&
        c.path === selectedComment.path,
    );
  }, [reviewComments, selectedComment]);

  // Load file blob for selected comment
  useEffect(() => {
    if (!selectedComment) {
      setPreviewState({
        loading: false,
        exists: false,
        content: "",
        path: "",
        commitOid: "",
      });
      return;
    }
    const targetPath = selectedComment.path;
    const targetOid = selectedComment.commitOid;
    let active = true;
    setPreviewState((prev) => ({
      ...prev,
      loading: true,
      path: targetPath,
      commitOid: targetOid,
      error: undefined,
    }));
    const req = rpcCancelable<{ exists: boolean; content: string }>(
      "fileAtCommit",
      targetPath,
      targetOid,
    );
    req.promise
      .then((res) => {
        if (!active) return;
        setPreviewState({
          loading: false,
          exists: res.exists,
          content: res.content || "",
          path: targetPath,
          commitOid: targetOid,
        });
      })
      .catch((err: any) => {
        if (!active) return;
        setPreviewState({
          loading: false,
          exists: false,
          content: "",
          path: targetPath,
          commitOid: targetOid,
          error: err?.message || String(err),
        });
      });
    return () => {
      active = false;
      req.cancel();
    };
  }, [selectedComment?.path, selectedComment?.commitOid]);

  async function runRecollect(dryRun: boolean) {
    if (!selectedSession) return;
    setRecollectError("");
    let normalizedFork: string | undefined;
    if (recollectMode === "fork") {
      try {
        normalizedFork = normalizeReviewSessionName(forkName);
      } catch (e: any) {
        setRecollectError(e?.message || "Enter a valid name for the forked review.");
        return;
      }
      if (normalizedFork === selectedSession) {
        setRecollectError(
          "Fork session name must differ from the source session name.",
        );
        return;
      }
    }
    const rev = targetCommit.trim() || snapshot.head || "HEAD";
    setRecollectBusy(true);
    try {
      const res = await rpc<RecollectReviewResponse>("recollectReview", {
        session: selectedSession,
        targetCommitOid: rev,
        forkSession: normalizedFork,
        dryRun,
      });
      setRecollectReport(res.report);
      if (!dryRun) {
        onUpdateReviewData(res.reviewData);
        setCommitFilter("");
        if (res.report.forked) {
          setSelectedSession(res.report.targetSession);
          setForkName("");
          onToast?.(
            `Forked "${res.report.sourceSession}" -> "${res.report.targetSession}" on ${res.report.targetCommitOid.slice(0, 7)} (${res.report.keptCount} kept, ${res.report.droppedCount} dropped).`,
          );
        } else {
          onToast?.(
            `Consolidated "${res.report.sourceSession}" onto ${res.report.targetCommitOid.slice(0, 7)} (${res.report.keptCount} kept, ${res.report.droppedCount} dropped).`,
          );
        }
      }
    } catch (e: any) {
      setRecollectError(e?.message || String(e));
    } finally {
      setRecollectBusy(false);
    }
  }

  const focusRange = useMemo(() => {
    if (!selectedComment) return null;
    return {
      key: `${selectedComment.id}:${scrollTick}`,
      startLine: selectedComment.startLine,
      startColumn: selectedComment.startColumn,
      endLine: selectedComment.endLine,
      endColumn: selectedComment.endColumn,
    };
  }, [selectedComment, scrollTick]);

  const panels: DockPanelConfig[] = [
    {
      id: "sessions",
      title: "Reviews",
      icon: <MessageSquareText size={15} />,
      headerExtra: (
        <div className="review-dock-header-extra">
          <span className="muted">
            {reviewSessions.length} session
            {reviewSessions.length === 1 ? "" : "s"}
          </span>
          <button
            type="button"
            className="dock-ctrl-btn"
            title="Refresh reviews"
            aria-label="Refresh reviews"
            onClick={() => {
              void onRefreshReviews();
            }}
          >
            <RefreshCw size={13} />
          </button>
        </div>
      ),
      content: (
        <div className="review-tab-session-list">
          {reviewSessions.length === 0 ? (
            <div className="review-tab-empty-sidebar">
              <p>No existing reviews found in this repository.</p>
              <p className="muted">
                Reviews are stored in Git notes under{" "}
                <code>refs/notes/review/*.json</code>. Create one from the
                History view, <code>git review start</code>, or{" "}
                <code>git chat review</code>.
              </p>
            </div>
          ) : (
            reviewSessions.map((rs) => {
              const meta = sessionMeta.get(rs.name);
              const commitCount = meta ? meta.commits.size : 0;
              const isSelected = rs.name === selectedSession;
              const isActive = rs.name === activeReviewSession;
              return (
                <button
                  key={rs.name}
                  type="button"
                  className={
                    "review-tab-session-item " + (isSelected ? "active" : "")
                  }
                  onClick={() => {
                    setSelectedSession(rs.name);
                    setCommitFilter("");
                    setSelectedCommentId("");
                    setRecollectReport(null);
                    setRecollectError("");
                  }}
                >
                  <div className="review-tab-session-item-top">
                    <span className="review-tab-session-name">{rs.name}</span>
                    {isActive && <span className="pill accent">active</span>}
                  </div>
                  <div className="review-tab-session-item-meta">
                    <span>
                      {rs.commentCount} comment{rs.commentCount === 1 ? "" : "s"}
                    </span>
                    <span>·</span>
                    <span>
                      {commitCount} commit{commitCount === 1 ? "" : "s"}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      ),
    },
    {
      id: "comments",
      title: selectedSession ? `Comments · ${selectedSession}` : "Comments",
      icon: <Layers size={15} />,
      headerExtra: selectedSession ? (
        <span className="muted">
          {filteredComments.length} / {currentMeta?.total || 0}
        </span>
      ) : undefined,
      content: !selectedSession ? (
        <div className="review-tab-empty-main">
          <MessageSquareText size={32} />
          <h2>Inspect existing code reviews</h2>
          <p className="muted">
            Select a review session to inspect comments across commits, verify
            or edit findings, consolidate or fork a review onto a target commit,
            or open an AI review chat.
          </p>
          {isServerMode && onChatAboutReview && (
            <button
              type="button"
              className="primary"
              onClick={() => onChatAboutReview("", snapshot.head || undefined)}
            >
              <Sparkles size={15} />
              Open `git chat review`
            </button>
          )}
        </div>
      ) : (
        <div className="review-tab-main">
          {/* Session Header Bar */}
          <header className="review-tab-header">
            <div className="review-tab-header-info">
              <div className="review-tab-header-title">
                <h2>{selectedSession}</h2>
                <code>{reviewSessionRef(selectedSession)}</code>
                {sessionCommits.length > 1 && (
                  <span
                    className="pill warn"
                    title="Comments in this review are spread across multiple commits. Use Recollect to consolidate onto one commit."
                  >
                    {sessionCommits.length} commits
                  </span>
                )}
              </div>
              <div className="review-tab-header-sub muted">
                {currentMeta?.total || 0} comment
                {(currentMeta?.total || 0) === 1 ? "" : "s"} across{" "}
                {currentMeta?.files.size || 0} file
                {(currentMeta?.files.size || 0) === 1 ? "" : "s"}
              </div>
            </div>

            <div className="review-tab-header-actions">
              {isServerMode && onChatAboutReview && (
                <button
                  type="button"
                  className="primary small"
                  title="Launch an interactive `git chat review` session pre-scoped to this review"
                  onClick={() =>
                    onChatAboutReview(
                      selectedSession,
                      commitFilter ||
                        (sessionCommits.length === 1
                          ? sessionCommits[0].oid
                          : undefined),
                    )
                  }
                >
                  <Sparkles size={14} />
                  Chat about this review
                </button>
              )}
              <button
                type="button"
                className={
                  "secondary small " + (showRecollect ? "active" : "")
                }
                onClick={() => {
                  setShowRecollect((v) => !v);
                  setRecollectError("");
                }}
              >
                <Layers size={14} />
                Recollect into commit
              </button>
              <button
                type="button"
                className="secondary small"
                onClick={() => {
                  if (activeReviewSession === selectedSession) {
                    onActivateSession(null);
                    onToast?.(`Ended active review “${selectedSession}”.`);
                  } else {
                    onActivateSession(selectedSession);
                    onToast?.(
                      `Activated “${selectedSession}” for commenting in History.`,
                    );
                  }
                }}
              >
                {activeReviewSession === selectedSession
                  ? "Deactivate"
                  : "Activate"}
              </button>
            </div>
          </header>

          {/* Recollect / Consolidate / Fork Drawer */}
          {showRecollect && (
            <div className="review-recollect-panel">
              <div className="review-recollect-head">
                <div>
                  <strong>
                    <Layers size={14} /> Recollect “{selectedSession}” onto a
                    target commit
                  </strong>
                  <p className="muted">
                    Every comment is screened against the target commit&apos;s
                    files: matching spans are kept, shifted code is
                    automatically relocated, and removed/inapplicable comments
                    are dropped.
                  </p>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Close recollect panel"
                  onClick={() => setShowRecollect(false)}
                >
                  <X size={15} />
                </button>
              </div>

              <div className="review-recollect-controls">
                <div className="review-recollect-mode-toggle">
                  <label
                    className={
                      "review-mode-option " +
                      (recollectMode === "in-place" ? "selected" : "")
                    }
                  >
                    <input
                      type="radio"
                      name="recollectMode"
                      checked={recollectMode === "in-place"}
                      onChange={() => {
                        setRecollectMode("in-place");
                        setRecollectReport(null);
                      }}
                    />
                    <div>
                      <b>
                        <Layers size={13} /> Consolidate in-place
                      </b>
                      <span>
                        Replaces/removes notes on other commits in{" "}
                        <code>{selectedSession}</code>.
                      </span>
                    </div>
                  </label>
                  <label
                    className={
                      "review-mode-option " +
                      (recollectMode === "fork" ? "selected" : "")
                    }
                  >
                    <input
                      type="radio"
                      name="recollectMode"
                      checked={recollectMode === "fork"}
                      onChange={() => {
                        setRecollectMode("fork");
                        setRecollectReport(null);
                        if (!forkName) {
                          setForkName(`${selectedSession}-recollected`);
                        }
                      }}
                    />
                    <div>
                      <b>
                        <GitFork size={13} /> Fork review
                      </b>
                      <span>
                        Creates a new review session on the target commit;
                        preserves <code>{selectedSession}</code> untouched.
                      </span>
                    </div>
                  </label>
                </div>

                <div className="review-recollect-fields">
                  <label>
                    Target commit (OID, branch, or HEAD)
                    <input
                      list="review-recollect-commits"
                      value={targetCommit}
                      onChange={(e) => setTargetCommit(e.target.value)}
                      placeholder="HEAD or commit OID"
                    />
                    <datalist id="review-recollect-commits">
                      <option value="HEAD">
                        HEAD ({snapshot.head.slice(0, 7)})
                      </option>
                      {snapshot.branches.map((b) => (
                        <option key={`br-${b.name}`} value={b.name}>
                          branch {b.name} ({b.oid.slice(0, 7)})
                        </option>
                      ))}
                      {snapshot.commits.slice(0, 40).map((c) => (
                        <option key={c.oid} value={c.oid}>
                          {c.oid.slice(0, 7)} — {c.message.split("\n")[0]}
                        </option>
                      ))}
                    </datalist>
                  </label>

                  {recollectMode === "fork" && (
                    <label>
                      New forked review session name
                      <input
                        value={forkName}
                        onChange={(e) => setForkName(e.target.value)}
                        placeholder={`${selectedSession}-v2`}
                      />
                    </label>
                  )}

                  <div className="review-recollect-btns">
                    <button
                      type="button"
                      className="secondary small"
                      disabled={recollectBusy}
                      onClick={() => void runRecollect(true)}
                    >
                      {recollectBusy ? (
                        <LoaderCircle size={13} className="spin" />
                      ) : (
                        <Search size={13} />
                      )}
                      Preview screening
                    </button>
                    <button
                      type="button"
                      className="primary small"
                      disabled={recollectBusy}
                      onClick={() => void runRecollect(false)}
                    >
                      {recollectBusy ? (
                        <LoaderCircle size={13} className="spin" />
                      ) : recollectMode === "fork" ? (
                        <GitFork size={13} />
                      ) : (
                        <Check size={13} />
                      )}
                      {recollectMode === "fork"
                        ? "Fork onto commit"
                        : "Consolidate in-place"}
                    </button>
                  </div>
                </div>
              </div>

              {recollectError && (
                <div className="review-recollect-error" role="alert">
                  <AlertCircle size={14} />
                  <span>{recollectError}</span>
                </div>
              )}

              {recollectReport && (
                <div className="review-recollect-report">
                  <div className="review-recollect-summary">
                    <span className="pill">
                      {recollectReport.dryRun ? "Preview" : "Applied"}
                    </span>
                    <span>
                      Target:{" "}
                      <code>
                        {recollectReport.targetCommitOid.slice(0, 10)}
                      </code>
                    </span>
                    <span className="review-stat keep">
                      {recollectReport.unchangedCount} unchanged
                    </span>
                    <span className="review-stat move">
                      {recollectReport.relocatedCount} relocated
                    </span>
                    <span className="review-stat drop">
                      {recollectReport.droppedCount} dropped
                    </span>
                    {recollectReport.removedNoteCommits.length > 0 && (
                      <span className="muted">
                        {recollectReport.dryRun ? "Will remove" : "Removed"}{" "}
                        notes from{" "}
                        {recollectReport.removedNoteCommits.length} other commit
                        {recollectReport.removedNoteCommits.length === 1
                          ? ""
                          : "s"}
                      </span>
                    )}
                  </div>
                  {recollectReport.outcomes.length > 0 && (
                    <div className="review-recollect-outcomes">
                      {recollectReport.outcomes.map((o) => (
                        <div
                          key={o.commentId}
                          className={`review-outcome-row ${o.status}`}
                        >
                          <span className={`review-outcome-badge ${o.status}`}>
                            {o.status === "unchanged"
                              ? "KEEP"
                              : o.status === "relocated"
                                ? "MOVED"
                                : "DROP"}
                          </span>
                          <code>{o.path}</code>
                          <code className="muted">
                            {o.status === "relocated" && o.newSpan
                              ? `${o.oldSpan} → ${o.newSpan}`
                              : o.newSpan || o.oldSpan}
                          </code>
                          <span className="review-outcome-body">
                            {o.bodyPreview}
                          </span>
                          {o.reason && (
                            <span className="review-outcome-reason muted">
                              {o.reason}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Commit & Search Filter Bar */}
          <div className="review-tab-filters">
            <div className="review-commit-chips">
              <button
                type="button"
                className={
                  "review-commit-chip " + (!commitFilter ? "active" : "")
                }
                onClick={() => setCommitFilter("")}
              >
                All commits ({currentMeta?.total || 0})
              </button>
              {sessionCommits.map((sc) => (
                <button
                  key={sc.oid}
                  type="button"
                  className={
                    "review-commit-chip " +
                    (commitFilter === sc.oid ? "active" : "")
                  }
                  title={`${sc.oid} — ${sc.subject}`}
                  onClick={() =>
                    setCommitFilter(commitFilter === sc.oid ? "" : sc.oid)
                  }
                >
                  <GitCommitHorizontal size={12} />
                  <code>{sc.oid.slice(0, 7)}</code>
                  <span>({sc.count})</span>
                </button>
              ))}
            </div>
            <label className="search-box review-tab-search">
              <Search size={13} />
              <input
                placeholder="Filter comments by path, text, author…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </label>
          </div>

          {/* Comment List */}
          <div className="review-tab-comments">
            {filteredComments.length === 0 ? (
              <div className="review-tab-empty-comments muted">
                No comments match the current filter.
              </div>
            ) : (
              filteredComments.map((c) => {
                const isSelected = selectedComment?.id === c.id;
                const isEditing = editingCommentId === c.id;
                return (
                  <div
                    key={c.id}
                    className={
                      "review-tab-comment-card " +
                      (isSelected ? "selected" : "")
                    }
                    onClick={() => {
                      setSelectedCommentId(c.id);
                      setScrollTick((t) => t + 1);
                    }}
                  >
                    <div className="review-tab-comment-head">
                      <code className="review-tab-comment-path">{c.path}</code>
                      <code className="review-tab-comment-span">
                        {formatReviewSpan(c)}
                      </code>
                      <span className="review-tab-comment-side">{c.side}</span>
                      <code className="review-tab-comment-oid">
                        {c.commitOid.slice(0, 7)}
                      </code>
                    </div>

                    {c.selectedText && (
                      <pre className="review-tab-excerpt">{c.selectedText}</pre>
                    )}

                    {isEditing ? (
                      <div
                        className="review-tab-edit-box"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <textarea
                          rows={3}
                          value={editDraft}
                          onChange={(e) => setEditDraft(e.target.value)}
                          disabled={editBusy}
                        />
                        <div className="review-tab-edit-actions">
                          <button
                            type="button"
                            className="secondary small"
                            disabled={editBusy}
                            onClick={() => setEditingCommentId(null)}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            className="primary small"
                            disabled={editBusy || !editDraft.trim()}
                            onClick={async () => {
                              setEditBusy(true);
                              try {
                                await onUpdateComment(c, editDraft.trim());
                                setEditingCommentId(null);
                              } finally {
                                setEditBusy(false);
                              }
                            }}
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="review-tab-comment-body">{c.body}</div>
                    )}

                    <div
                      className="review-tab-comment-foot"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="muted">
                        {c.author}
                        {c.createdAt ? ` · ${formatShortTime(c.createdAt)}` : ""}
                        {c.updatedAt ? " (edited)" : ""}
                      </span>
                      <div className="review-tab-comment-actions">
                        <button
                          type="button"
                          className="icon-btn"
                          title="Edit comment"
                          onClick={() => {
                            setEditingCommentId(c.id);
                            setEditDraft(c.body);
                          }}
                        >
                          <Edit3 size={12} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          title="Delete comment"
                          onClick={() => void onDeleteComment(c)}
                        >
                          <Trash2 size={12} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          title="Open in History view"
                          onClick={() => onJumpToHistory(c)}
                        >
                          <ExternalLink size={12} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ),
    },
    {
      id: "preview",
      title: "Code view",
      icon: <FileCode2 size={15} />,
      headerExtra: selectedComment ? (
        <div className="review-dock-header-extra">
          <code className="review-dock-preview-path">
            {selectedComment.path}
          </code>
          <span className="muted">@</span>
          <code>{selectedComment.commitOid.slice(0, 7)}</code>
          <button
            type="button"
            className="secondary small"
            onClick={() => onJumpToHistory(selectedComment)}
          >
            Open in History
            <ArrowRight size={13} />
          </button>
        </div>
      ) : undefined,
      content: (
        <div className="review-tab-preview">
          {!selectedComment ? (
            <div className="review-tab-empty-preview muted">
              Select a comment to inspect its file and surrounding code.
            </div>
          ) : (
            <div className="review-tab-preview-body">
              {previewState.loading ? (
                <div className="loading">
                  <LoaderCircle className="spin" size={16} />
                  Loading file at {selectedComment.commitOid.slice(0, 7)}…
                </div>
              ) : previewState.error ? (
                <div className="review-tab-empty-preview muted">
                  Failed to load file: {previewState.error}
                </div>
              ) : !previewState.exists ? (
                <div className="review-tab-empty-preview muted">
                  File <code>{selectedComment.path}</code> does not exist at
                  commit <code>{selectedComment.commitOid.slice(0, 7)}</code>.
                </div>
              ) : (
                <Code
                  path={selectedComment.path}
                  value={previewState.content}
                  height="100%"
                  readOnly
                  focusRange={focusRange}
                  review={{
                    activeSession: null,
                    comments: previewComments,
                    onUpdateComment,
                    onDeleteComment,
                  }}
                />
              )}
            </div>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="review-dock-shell">
      <DockWorkspace
        panels={panels}
        storageKey="gitscope-reviews-dock-v1"
        defaultLayout={createDefaultReviewLayout}
        presets={reviewPresets}
      />
    </div>
  );
}
