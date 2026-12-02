import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import * as monaco from "monaco-editor/editor/editor.api";
import "monaco-editor/languages/features/json/register";
import "monaco-editor/languages/definitions/typescript/register";
import "monaco-editor/languages/definitions/javascript/register";
import "monaco-editor/languages/definitions/yaml/register";
import "monaco-editor/languages/definitions/css/register";
import "monaco-editor/languages/definitions/scss/register";
import "monaco-editor/languages/definitions/less/register";
import "monaco-editor/languages/definitions/html/register";
import "monaco-editor/languages/definitions/xml/register";
import "monaco-editor/languages/definitions/markdown/register";
import "monaco-editor/languages/definitions/mdx/register";
import "monaco-editor/languages/definitions/shell/register";
import "monaco-editor/languages/definitions/python/register";
import "monaco-editor/languages/definitions/rust/register";
import "monaco-editor/languages/definitions/go/register";
import "monaco-editor/languages/definitions/java/register";
import "monaco-editor/languages/definitions/kotlin/register";
import "monaco-editor/languages/definitions/cpp/register";
import "monaco-editor/languages/definitions/csharp/register";
import "monaco-editor/languages/definitions/ruby/register";
import "monaco-editor/languages/definitions/php/register";
import "monaco-editor/languages/definitions/sql/register";
import "monaco-editor/languages/definitions/dockerfile/register";
import "monaco-editor/languages/definitions/hcl/register";
import "monaco-editor/languages/definitions/ini/register";
import "monaco-editor/languages/definitions/powershell/register";
import "monaco-editor/languages/definitions/bat/register";
import "monaco-editor/languages/definitions/graphql/register";
import "monaco-editor/languages/definitions/protobuf/register";
import "monaco-editor/languages/definitions/lua/register";
import "monaco-editor/languages/definitions/perl/register";
import "monaco-editor/languages/definitions/swift/register";
import "monaco-editor/languages/definitions/scala/register";
import "monaco-editor/languages/definitions/r/register";
import "monaco-editor/languages/definitions/dart/register";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";
import JsonWorker from "monaco-editor/languages/features/json/json.worker?worker";
import { MessageSquarePlus, X } from "lucide-react";
import { detectLanguage } from "./language";
import { formatReviewSpan } from "./review";
import type { BlameLine } from "./types";
import {
  extractSelectionDraft,
  ReviewCommentsLayer,
  type ReviewEditorProps,
  type ReviewSelectionDraft,
} from "./reviewEditor";
import { getMonacoTheme, subscribeTheme } from "./theme";

(self as any).MonacoEnvironment = {
  getWorker(_moduleId: string, label: string) {
    if (label === "json") return new JsonWorker();
    return new EditorWorker();
  },
};
subscribeTheme(() => {
  monaco.editor.setTheme(getMonacoTheme());
});

export type { ReviewEditorProps, ReviewSelectionDraft };

export type CodeFocusRange = {
  startLine: number;
  startColumn?: number;
  endLine?: number;
  endColumn?: number;
  key?: string;
};

export type BlameEditorProps = {
  enabled: boolean;
  loading?: boolean;
  lines: BlameLine[];
  onSelectCommit?: (oid: string) => void;
};

export interface DiffHandle {
  nextChange: () => void;
  prevChange: () => void;
}

function formatBlameDate(unixSeconds: number): string {
  if (!unixSeconds) return "";
  const d = new Date(unixSeconds * 1000);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function blameAgeColor(
  line: BlameLine,
  minTime: number,
  maxTime: number,
): string {
  if (line.uncommitted || !line.oid) return "var(--color-warning)";
  if (maxTime <= minTime) return "var(--color-brand)";
  const ratio = Math.max(0, Math.min(1, (line.time - minTime) / (maxTime - minTime)));
  // Interpolate hue from slate-blue (215) for older commits to green (105) for newer commits
  const hue = Math.round(215 - ratio * 110);
  const sat = Math.round(32 + ratio * 38);
  const light = Math.round(44 + ratio * 20);
  return `hsl(${hue} ${sat}% ${light}%)`;
}

function BlameGutter({
  editor,
  lines,
  loading,
  onSelectCommit,
}: {
  editor: monaco.editor.IStandaloneCodeEditor | null;
  lines: BlameLine[];
  loading?: boolean;
  onSelectCommit?: (oid: string) => void;
}) {
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!editor) return;
    let raf = 0;
    const bump = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        setTick((t) => t + 1);
      });
    };
    const subs = [
      editor.onDidScrollChange(bump),
      editor.onDidLayoutChange(bump),
      editor.onDidContentSizeChange(bump),
      editor.onDidChangeModelContent(bump),
    ];
    bump();
    return () => {
      if (raf) cancelAnimationFrame(raf);
      subs.forEach((s) => s.dispose());
    };
  }, [editor, lines]);

  const scrollTop = editor ? editor.getScrollTop() : 0;
  const lineHeight = editor
    ? editor.getOption(monaco.editor.EditorOption.lineHeight) || 18
    : 18;

  let minTime = Infinity;
  let maxTime = 0;
  for (const l of lines) {
    if (!l.uncommitted && l.time > 0) {
      if (l.time < minTime) minTime = l.time;
      if (l.time > maxTime) maxTime = l.time;
    }
  }
  if (!Number.isFinite(minTime)) minTime = 0;

  return (
    <div
      className="blame-gutter"
      role="region"
      aria-label="Git blame annotations"
    >
      {loading && !lines.length ? (
        <div className="blame-gutter-loading">Loading blame…</div>
      ) : !lines.length ? (
        <div className="blame-gutter-loading">No blame data</div>
      ) : (
        lines.map((item, idx) => {
          const prev = idx > 0 ? lines[idx - 1] : null;
          const isGroupStart =
            !prev ||
            prev.oid !== item.oid ||
            Boolean(prev.uncommitted) !== Boolean(item.uncommitted);
          const top = editor
            ? editor.getTopForLineNumber(item.line) - scrollTop
            : idx * lineHeight;
          const color = blameAgeColor(item, minTime, maxTime);
          const tooltip = item.uncommitted
            ? "Not Committed Yet — Uncommitted local change"
            : `${item.oid.slice(0, 7)} · ${item.author} · ${
                item.time ? new Date(item.time * 1000).toLocaleString() : ""
              }\n${item.message}`;
          return (
            <div
              key={item.line}
              className={
                "blame-gutter-row" +
                (isGroupStart ? " group-start" : " group-cont") +
                (item.uncommitted ? " uncommitted" : "")
              }
              data-blame-line={item.line}
              data-blame-oid={item.uncommitted ? "uncommitted" : item.oid}
              style={{
                top: `${top}px`,
                height: `${lineHeight}px`,
                lineHeight: `${lineHeight}px`,
                borderLeftColor: color,
              }}
              title={tooltip}
            >
              {isGroupStart && (
                <>
                  {item.uncommitted || !item.oid ? (
                    <span className="blame-sha uncommitted">local</span>
                  ) : onSelectCommit ? (
                    <button
                      type="button"
                      className="blame-sha"
                      onClick={() => onSelectCommit(item.oid)}
                      title={`Inspect commit ${item.oid.slice(0, 7)}`}
                    >
                      {item.oid.slice(0, 7)}
                    </button>
                  ) : (
                    <span className="blame-sha">{item.oid.slice(0, 7)}</span>
                  )}
                  <span className="blame-author">{item.author}</span>
                  {item.time > 0 && (
                    <span className="blame-date">
                      {formatBlameDate(item.time)}
                    </span>
                  )}
                </>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}

function ReviewComposerBar({
  activeSession,
  isDiff,
  selectionDraft,
  composerDraft,
  onOpenComposer,
  onCancelComposer,
  onSubmitComment,
}: {
  activeSession: string;
  isDiff: boolean;
  selectionDraft: ReviewSelectionDraft | null;
  composerDraft: ReviewSelectionDraft | null;
  onOpenComposer: (draft: ReviewSelectionDraft) => void;
  onCancelComposer: () => void;
  onSubmitComment: (draft: ReviewSelectionDraft, body: string) => Promise<void>;
}) {
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setBody("");
  }, [composerDraft]);

  if (composerDraft) {
    const snippet = (composerDraft.selectedText || "")
      .split(/\r?\n/)
      .slice(0, 2)
      .join("\n")
      .trim();
    const submit = async () => {
      const trimmed = body.trim();
      if (!trimmed || saving) return;
      setSaving(true);
      try {
        await onSubmitComment(composerDraft, trimmed);
        setBody("");
      } finally {
        setSaving(false);
      }
    };
    return (
      <form
        className="review-composer"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="review-composer-header">
          <span className="review-inline-session">{activeSession}</span>
          <span className="review-composer-span">
            {formatReviewSpan(composerDraft)}
            {isDiff ? ` · ${composerDraft.side}` : ""}
          </span>
          <button
            type="button"
            className="dock-ctrl-btn"
            aria-label="Cancel review comment"
            onClick={onCancelComposer}
          >
            <X size={13} />
          </button>
        </div>
        {snippet && <pre className="review-composer-snippet">{snippet}</pre>}
        <textarea
          autoFocus
          rows={2}
          aria-label="Review comment"
          placeholder="Write a review comment for this code span…"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              onCancelComposer();
            } else if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault();
              void submit();
            }
          }}
        />
        <div className="review-composer-actions">
          <button
            type="submit"
            className="primary small"
            disabled={saving || !body.trim()}
          >
            {saving ? "Saving…" : "Save comment"}
          </button>
          <button
            type="button"
            className="secondary small"
            disabled={saving}
            onClick={onCancelComposer}
          >
            Cancel
          </button>
        </div>
      </form>
    );
  }

  if (!selectionDraft) return null;

  return (
    <div className="review-selection-bar" role="region" aria-label="Review selection">
      <span className="review-selection-info">
        Selected <code>{formatReviewSpan(selectionDraft)}</code>
        {isDiff ? ` (${selectionDraft.side})` : ""}
      </span>
      <button
        type="button"
        className="primary small"
        onClick={() => onOpenComposer(selectionDraft)}
      >
        <MessageSquarePlus size={13} />
        Add review comment
      </button>
    </div>
  );
}

export function Code({
  value,
  onChange,
  path = "",
  readOnly = false,
  height = "360px",
  review,
  blame,
  focusRange,
}: {
  value: string;
  onChange?: (s: string) => void;
  path?: string;
  readOnly?: boolean;
  height?: string;
  review?: ReviewEditorProps;
  blame?: BlameEditorProps;
  focusRange?: CodeFocusRange | null;
}) {
  const host = useRef<HTMLDivElement>(null),
    editor = useRef<monaco.editor.IStandaloneCodeEditor | null>(null),
    layerRef = useRef<ReviewCommentsLayer | null>(null),
    callback = useRef(onChange),
    reviewRef = useRef(review);
  callback.current = onChange;
  reviewRef.current = review;
  const [editorInstance, setEditorInstance] =
    useState<monaco.editor.IStandaloneCodeEditor | null>(null);

  const [selectionDraft, setSelectionDraft] =
    useState<ReviewSelectionDraft | null>(null);
  const [composerDraft, setComposerDraft] =
    useState<ReviewSelectionDraft | null>(null);

  useEffect(() => {
    setSelectionDraft(null);
    setComposerDraft(null);
  }, [path]);

  useEffect(() => {
    if (!review?.activeSession) {
      setSelectionDraft(null);
      setComposerDraft(null);
    }
  }, [review?.activeSession]);

  useEffect(() => {
    if (!host.current) return;
    const model = monaco.editor.createModel(value, detectLanguage(path, value));
    const e = monaco.editor.create(host.current, {
      model,
      theme: getMonacoTheme(),
      readOnly,
      minimap: { enabled: false },
      fontFamily: '"JetBrains Mono", "Cascadia Code", "SFMono-Regular", Consolas, monospace',
      fontLigatures: true,
      fontSize: 12,
      scrollBeyondLastLine: false,
      automaticLayout: true,
      wordWrap: "on",
      padding: { top: 14 },
    });
    editor.current = e;
    setEditorInstance(e);
    const layer = new ReviewCommentsLayer(e);
    layerRef.current = layer;

    const subscription = e.onDidChangeModelContent(() =>
      callback.current?.(e.getValue()),
    );
    const selSub = e.onDidChangeCursorSelection(() => {
      if (!reviewRef.current?.activeSession) {
        setSelectionDraft(null);
        return;
      }
      setSelectionDraft(extractSelectionDraft(e, "modified", false));
    });
    const actionSub = e.addAction({
      id: "gitscope.addReviewComment",
      label: "Add Review Comment",
      keybindings: [
        monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyM,
      ],
      contextMenuGroupId: "navigation",
      contextMenuOrder: 1.5,
      run: (ed) => {
        if (!reviewRef.current?.activeSession) return;
        const draft = extractSelectionDraft(
          ed as monaco.editor.IStandaloneCodeEditor,
          "modified",
          true,
        );
        if (draft) setComposerDraft(draft);
      },
    });

    if (reviewRef.current?.comments?.length) {
      layer.update(reviewRef.current.comments, {
        activeSession: reviewRef.current.activeSession,
        onUpdate: reviewRef.current.onUpdateComment,
        onDelete: reviewRef.current.onDeleteComment,
      });
    }

    return () => {
      actionSub.dispose();
      selSub.dispose();
      subscription.dispose();
      layer.dispose();
      layerRef.current = null;
      e.dispose();
      model.dispose();
      editor.current = null;
      setEditorInstance(null);
    };
  }, [path, readOnly]);

  useEffect(() => {
    editor.current?.layout();
  }, [blame?.enabled]);

  useEffect(() => {
    const ed = editor.current;
    if (!ed) return;
    if (ed.getValue() !== value) {
      ed.setValue(value);
    }
    const model = ed.getModel();
    if (model) {
      const nextLang = detectLanguage(path, value);
      if (model.getLanguageId() !== nextLang) {
        monaco.editor.setModelLanguage(model, nextLang);
      }
    }
  }, [value, path]);

  useEffect(() => {
    const ed = editor.current;
    if (!ed || !focusRange) return;
    const model = ed.getModel();
    if (!model) return;
    const maxLine = model.getLineCount();
    const startLine = Math.max(1, Math.min(maxLine, focusRange.startLine));
    const endLine = Math.max(
      startLine,
      Math.min(maxLine, focusRange.endLine ?? startLine),
    );
    const startCol = Math.max(1, focusRange.startColumn ?? 1);
    const endCol = Math.max(
      startCol,
      focusRange.endColumn ?? model.getLineMaxColumn(endLine),
    );
    const range = new monaco.Range(startLine, startCol, endLine, endCol);
    const raf = requestAnimationFrame(() => {
      ed.revealRangeInCenter(range, monaco.editor.ScrollType.Smooth);
      ed.setPosition({ lineNumber: startLine, column: startCol });
    });
    return () => cancelAnimationFrame(raf);
  }, [
    focusRange?.key,
    focusRange?.startLine,
    focusRange?.startColumn,
    focusRange?.endLine,
    focusRange?.endColumn,
    value,
    path,
    readOnly,
  ]);

  useEffect(() => {
    if (!layerRef.current) return;
    layerRef.current.update(review?.comments || [], {
      activeSession: review?.activeSession || null,
      onUpdate: review?.onUpdateComment,
      onDelete: review?.onDeleteComment,
    });
  }, [
    review?.comments,
    review?.activeSession,
    review?.onUpdateComment,
    review?.onDeleteComment,
    value,
    path,
    readOnly,
  ]);

  const handleSubmit = async (draft: ReviewSelectionDraft, body: string) => {
    await review?.onAddComment?.({ ...draft, body });
    setComposerDraft(null);
    setSelectionDraft(null);
  };

  return (
    <div className="editor-review-shell" style={{ height }}>
      {review?.activeSession && (
        <ReviewComposerBar
          activeSession={review.activeSession}
          isDiff={false}
          selectionDraft={selectionDraft}
          composerDraft={composerDraft}
          onOpenComposer={(d) => setComposerDraft(d)}
          onCancelComposer={() => setComposerDraft(null)}
          onSubmitComment={handleSubmit}
        />
      )}
      <div className="editor-code-body">
        {blame?.enabled && (
          <BlameGutter
            editor={editorInstance}
            lines={blame.lines}
            loading={blame.loading}
            onSelectCommit={blame.onSelectCommit}
          />
        )}
        <div
          ref={host}
          className="editor-review-host"
          aria-label={readOnly ? "Read-only code" : "Code editor"}
        />
      </div>
    </div>
  );
}

export const Diff = forwardRef<
  DiffHandle,
  {
    before: string;
    after: string;
    path: string;
    height?: string | number;
    onChangesUpdate?: (info: { count: number; current: number }) => void;
    review?: ReviewEditorProps;
  }
>(function Diff(
  { before, after, path, height = 370, onChangesUpdate, review },
  ref,
) {
  const host = useRef<HTMLDivElement>(null);
  const editorRef = useRef<monaco.editor.IStandaloneDiffEditor | null>(null);
  const origLayerRef = useRef<ReviewCommentsLayer | null>(null);
  const modLayerRef = useRef<ReviewCommentsLayer | null>(null);
  const changesRef = useRef<monaco.editor.ILineChange[]>([]);
  const indexRef = useRef(-1);
  const onUpdateRef = useRef(onChangesUpdate);
  const reviewRef = useRef(review);
  onUpdateRef.current = onChangesUpdate;
  reviewRef.current = review;

  const [selectionDraft, setSelectionDraft] =
    useState<ReviewSelectionDraft | null>(null);
  const [composerDraft, setComposerDraft] =
    useState<ReviewSelectionDraft | null>(null);

  useEffect(() => {
    setSelectionDraft(null);
    setComposerDraft(null);
  }, [path, before, after]);

  useEffect(() => {
    if (!review?.activeSession) {
      setSelectionDraft(null);
      setComposerDraft(null);
    }
  }, [review?.activeSession]);

  const navigate = (delta: 1 | -1) => {
    const editor = editorRef.current;
    const changes = changesRef.current;
    if (!editor || !changes.length) return;
    const nextIndex =
      indexRef.current < 0
        ? delta > 0
          ? 0
          : changes.length - 1
        : (indexRef.current + delta + changes.length) % changes.length;
    indexRef.current = nextIndex;
    onUpdateRef.current?.({ count: changes.length, current: nextIndex + 1 });
    const ch = changes[nextIndex];
    if (ch.modifiedStartLineNumber > 0) {
      const mod = editor.getModifiedEditor();
      mod.revealLineInCenter(ch.modifiedStartLineNumber);
      mod.setPosition({ lineNumber: ch.modifiedStartLineNumber, column: 1 });
      mod.focus();
    } else {
      const orig = editor.getOriginalEditor();
      const origLine = Math.max(1, ch.originalStartLineNumber);
      orig.revealLineInCenter(origLine);
      orig.setPosition({ lineNumber: origLine, column: 1 });
      if (ch.modifiedEndLineNumber > 0) {
        editor.getModifiedEditor().revealLineInCenter(ch.modifiedEndLineNumber);
      }
    }
  };

  useImperativeHandle(ref, () => ({
    nextChange: () => navigate(1),
    prevChange: () => navigate(-1),
  }));

  useEffect(() => {
    if (!host.current) return;
    indexRef.current = -1;
    changesRef.current = [];
    onUpdateRef.current?.({ count: 0, current: 0 });
    const lang = detectLanguage(path, after || before);
    const original = monaco.editor.createModel(before, lang),
      modified = monaco.editor.createModel(after, lang);
    const e = monaco.editor.createDiffEditor(host.current, {
      theme: getMonacoTheme(),
      readOnly: true,
      originalEditable: false,
      minimap: { enabled: false },
      fontFamily: '"JetBrains Mono", "Cascadia Code", "SFMono-Regular", Consolas, monospace',
      fontLigatures: true,
      fontSize: 12,
      automaticLayout: true,
      renderSideBySide: true,
      scrollBeyondLastLine: false,
    });
    editorRef.current = e;
    const origEd = e.getOriginalEditor();
    const modEd = e.getModifiedEditor();
    const origLayer = new ReviewCommentsLayer(origEd);
    const modLayer = new ReviewCommentsLayer(modEd);
    origLayerRef.current = origLayer;
    modLayerRef.current = modLayer;

    const origSelSub = origEd.onDidChangeCursorSelection(() => {
      if (!reviewRef.current?.activeSession) {
        setSelectionDraft(null);
        return;
      }
      const d = extractSelectionDraft(origEd, "original", false);
      if (d) {
        setSelectionDraft(d);
      } else {
        setSelectionDraft((prev) => (prev?.side === "original" ? null : prev));
      }
    });
    const modSelSub = modEd.onDidChangeCursorSelection(() => {
      if (!reviewRef.current?.activeSession) {
        setSelectionDraft(null);
        return;
      }
      const d = extractSelectionDraft(modEd, "modified", false);
      if (d) {
        setSelectionDraft(d);
      } else {
        setSelectionDraft((prev) => (prev?.side === "modified" ? null : prev));
      }
    });
    const origActionSub = origEd.addAction({
      id: "gitscope.addReviewComment.original",
      label: "Add Review Comment",
      keybindings: [
        monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyM,
      ],
      contextMenuGroupId: "navigation",
      contextMenuOrder: 1.5,
      run: () => {
        if (!reviewRef.current?.activeSession) return;
        const draft = extractSelectionDraft(origEd, "original", true);
        if (draft) setComposerDraft(draft);
      },
    });
    const modActionSub = modEd.addAction({
      id: "gitscope.addReviewComment.modified",
      label: "Add Review Comment",
      keybindings: [
        monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyM,
      ],
      contextMenuGroupId: "navigation",
      contextMenuOrder: 1.5,
      run: () => {
        if (!reviewRef.current?.activeSession) return;
        const draft = extractSelectionDraft(modEd, "modified", true);
        if (draft) setComposerDraft(draft);
      },
    });

    const diffSub = e.onDidUpdateDiff(() => {
      const changes = e.getLineChanges() || [];
      changesRef.current = changes;
      if (indexRef.current >= changes.length) indexRef.current = -1;
      onUpdateRef.current?.({
        count: changes.length,
        current: indexRef.current >= 0 ? indexRef.current + 1 : 0,
      });
    });
    e.setModel({ original, modified });

    if (reviewRef.current?.originalComments?.length) {
      origLayer.update(reviewRef.current.originalComments, {
        activeSession: reviewRef.current.activeSession,
        onUpdate: reviewRef.current.onUpdateComment,
        onDelete: reviewRef.current.onDeleteComment,
      });
    }
    if (reviewRef.current?.modifiedComments?.length) {
      modLayer.update(reviewRef.current.modifiedComments, {
        activeSession: reviewRef.current.activeSession,
        onUpdate: reviewRef.current.onUpdateComment,
        onDelete: reviewRef.current.onDeleteComment,
      });
    }

    return () => {
      origActionSub.dispose();
      modActionSub.dispose();
      origSelSub.dispose();
      modSelSub.dispose();
      diffSub.dispose();
      origLayer.dispose();
      modLayer.dispose();
      origLayerRef.current = null;
      modLayerRef.current = null;
      e.setModel(null);
      e.dispose();
      original.dispose();
      modified.dispose();
      editorRef.current = null;
      changesRef.current = [];
    };
  }, [before, after, path]);

  useEffect(() => {
    if (origLayerRef.current) {
      origLayerRef.current.update(review?.originalComments || [], {
        activeSession: review?.activeSession || null,
        onUpdate: review?.onUpdateComment,
        onDelete: review?.onDeleteComment,
      });
    }
    if (modLayerRef.current) {
      modLayerRef.current.update(review?.modifiedComments || [], {
        activeSession: review?.activeSession || null,
        onUpdate: review?.onUpdateComment,
        onDelete: review?.onDeleteComment,
      });
    }
  }, [
    review?.originalComments,
    review?.modifiedComments,
    review?.activeSession,
    review?.onUpdateComment,
    review?.onDeleteComment,
    before,
    after,
    path,
  ]);

  const handleSubmit = async (draft: ReviewSelectionDraft, body: string) => {
    await review?.onAddComment?.({ ...draft, body });
    setComposerDraft(null);
    setSelectionDraft(null);
  };

  return (
    <div
      className="editor-review-shell"
      style={{ height: typeof height === "number" ? `${height}px` : height }}
    >
      {review?.activeSession && (
        <ReviewComposerBar
          activeSession={review.activeSession}
          isDiff
          selectionDraft={selectionDraft}
          composerDraft={composerDraft}
          onOpenComposer={(d) => setComposerDraft(d)}
          onCancelComposer={() => setComposerDraft(null)}
          onSubmitComment={handleSubmit}
        />
      )}
      <div
        ref={host}
        className="editor-review-host"
        aria-label={"Diff for " + path}
      />
    </div>
  );
});
