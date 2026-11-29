import * as monaco from "monaco-editor/editor/editor.api";
import { formatReviewSpan } from "./review";
import type { ReviewComment, ReviewCommentSide } from "./types";

export type ReviewSelectionDraft = {
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
  side: ReviewCommentSide;
  selectedText: string;
};

export type ReviewEditorProps = {
  activeSession: string | null;
  comments?: ReviewComment[];
  originalComments?: ReviewComment[];
  modifiedComments?: ReviewComment[];
  onAddComment?: (
    draft: ReviewSelectionDraft & { body: string },
  ) => Promise<void> | void;
  onUpdateComment?: (
    comment: ReviewComment,
    body: string,
  ) => Promise<void> | void;
  onDeleteComment?: (comment: ReviewComment) => Promise<void> | void;
};

type ZoneRecord = {
  id: string;
  zone: monaco.editor.IViewZone;
  card: HTMLDivElement;
};

function clampRange(
  model: monaco.editor.ITextModel,
  c: ReviewComment,
): monaco.Range {
  const maxLine = Math.max(1, model.getLineCount());
  const startLine = Math.min(Math.max(1, c.startLine), maxLine);
  const endLine = Math.min(Math.max(startLine, c.endLine), maxLine);
  const startMaxCol = model.getLineMaxColumn(startLine);
  const endMaxCol = model.getLineMaxColumn(endLine);
  const startColumn = Math.min(Math.max(1, c.startColumn), startMaxCol);
  let endColumn = Math.min(Math.max(1, c.endColumn), endMaxCol);
  if (startLine === endLine && endColumn <= startColumn) {
    endColumn = Math.min(startColumn + 1, endMaxCol);
  }
  return new monaco.Range(startLine, startColumn, endLine, endColumn);
}

/**
 * Renders review comment span decorations and interactive inline comment cards
 * (via Monaco ViewZones + positioned overlay) inside a single Monaco editor.
 */
export class ReviewCommentsLayer {
  private editor: monaco.editor.IStandaloneCodeEditor;
  private decorations: monaco.editor.IEditorDecorationsCollection;
  private overlay: HTMLDivElement | null = null;
  private zones: ZoneRecord[] = [];
  private resizeObserver: ResizeObserver | null = null;
  private layoutSub: monaco.IDisposable;
  private disposed = false;

  constructor(editor: monaco.editor.IStandaloneCodeEditor) {
    this.editor = editor;
    this.decorations = editor.createDecorationsCollection();
    this.ensureOverlay();
    this.layoutSub = editor.onDidLayoutChange(() => this.syncCardGeometry());
    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => this.syncZoneHeights());
    }
  }

  private ensureOverlay(): HTMLDivElement | null {
    if (this.overlay && this.overlay.isConnected) return this.overlay;
    const domNode = this.editor.getDomNode();
    if (!domNode) return null;
    const host =
      (domNode.querySelector(".overflow-guard") as HTMLElement | null) ||
      domNode;
    const overlay = document.createElement("div");
    overlay.className = "review-zones-overlay";
    host.appendChild(overlay);
    this.overlay = overlay;
    return overlay;
  }

  private syncCardGeometry() {
    if (this.disposed || !this.overlay) return;
    const layout = this.editor.getLayoutInfo();
    const left = Math.max(12, layout.contentLeft + 6);
    const width = Math.max(220, layout.width - left - 24);
    for (const rec of this.zones) {
      rec.card.style.left = `${left}px`;
      rec.card.style.width = `${width}px`;
    }
  }

  private syncZoneHeights() {
    if (this.disposed || !this.zones.length) return;
    const updates: ZoneRecord[] = [];
    for (const rec of this.zones) {
      const measured = Math.max(48, Math.ceil(rec.card.offsetHeight) + 10);
      if (Math.abs((rec.zone.heightInPx || 0) - measured) > 1) {
        rec.zone.heightInPx = measured;
        updates.push(rec);
      }
    }
    if (updates.length) {
      this.editor.changeViewZones((accessor) => {
        for (const rec of updates) {
          accessor.layoutZone(rec.id);
        }
      });
    }
  }

  private clearZones() {
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
    }
    if (this.zones.length) {
      const oldZones = this.zones;
      this.zones = [];
      this.editor.changeViewZones((accessor) => {
        for (const rec of oldZones) {
          accessor.removeZone(rec.id);
        }
      });
    }
    if (this.overlay) {
      this.overlay.innerHTML = "";
    }
  }

  update(
    comments: ReviewComment[],
    opts: {
      activeSession: string | null;
      onUpdate?: (comment: ReviewComment, body: string) => Promise<void> | void;
      onDelete?: (comment: ReviewComment) => Promise<void> | void;
    },
  ) {
    if (this.disposed) return;
    const model = this.editor.getModel();
    if (!model || !comments.length) {
      this.decorations.set([]);
      this.clearZones();
      return;
    }

    const decos: monaco.editor.IModelDeltaDecoration[] = [];
    const grouped = new Map<number, ReviewComment[]>();

    for (const c of comments) {
      const range = clampRange(model, c);
      decos.push({
        range,
        options: {
          inlineClassName: "review-span-highlight",
          linesDecorationsClassName: "review-line-marker",
          hoverMessage: {
            value: `**Review \`${c.session}\`** (${formatReviewSpan(c)}) — ${c.author}\n\n${c.body}`,
          },
        },
      });
      const list = grouped.get(range.endLineNumber) || [];
      list.push(c);
      grouped.set(range.endLineNumber, list);
    }

    this.decorations.set(decos);
    this.clearZones();

    const overlay = this.ensureOverlay();
    if (!overlay) return;
    const layout = this.editor.getLayoutInfo();
    const left = Math.max(12, layout.contentLeft + 6);
    const width = Math.max(220, layout.width - left - 24);
    const sortedLines = [...grouped.keys()].sort((a, b) => a - b);

    this.editor.changeViewZones((accessor) => {
      for (const afterLineNumber of sortedLines) {
        const group = grouped.get(afterLineNumber)!;
        const card = document.createElement("div");
        card.className = "review-inline-thread";
        card.dataset.reviewLine = String(afterLineNumber);
        card.style.left = `${left}px`;
        card.style.width = `${width}px`;
        card.style.visibility = "hidden";
        // Prevent Monaco from stealing mouse events when interacting with comment cards
        card.addEventListener("mousedown", (ev) => ev.stopPropagation());

        for (const comment of group) {
          const item = this.buildCommentItem(comment, model, opts);
          card.appendChild(item);
        }

        overlay.appendChild(card);
        const heightInPx = Math.max(
          52,
          Math.ceil(card.getBoundingClientRect().height || card.offsetHeight || 64) + 10,
        );

        const domNode = document.createElement("div");
        domNode.className = "review-zone-spacer";

        const zone: monaco.editor.IViewZone = {
          afterLineNumber,
          heightInPx,
          domNode,
          onDomNodeTop: (top) => {
            card.style.top = `${top + 4}px`;
            card.style.visibility = "visible";
          },
        };
        const id = accessor.addZone(zone);
        this.zones.push({ id, zone, card });
        this.resizeObserver?.observe(card);
      }
    });
  }

  private buildCommentItem(
    comment: ReviewComment,
    model: monaco.editor.ITextModel,
    opts: {
      activeSession: string | null;
      onUpdate?: (comment: ReviewComment, body: string) => Promise<void> | void;
      onDelete?: (comment: ReviewComment) => Promise<void> | void;
    },
  ): HTMLDivElement {
    const item = document.createElement("div");
    item.className = "review-inline-comment";
    item.dataset.reviewCommentId = comment.id;

    const header = document.createElement("div");
    header.className = "review-inline-header";

    const meta = document.createElement("div");
    meta.className = "review-inline-meta";

    const sessionBadge = document.createElement("span");
    sessionBadge.className = "review-inline-session";
    sessionBadge.textContent = comment.session;
    meta.appendChild(sessionBadge);

    const spanBtn = document.createElement("button");
    spanBtn.type = "button";
    spanBtn.className = "review-inline-span";
    spanBtn.textContent = formatReviewSpan(comment);
    spanBtn.title = "Highlight commented span";
    spanBtn.addEventListener("click", () => {
      const range = clampRange(model, comment);
      this.editor.revealRangeInCenter(range);
      this.editor.setSelection(range);
      this.editor.focus();
    });
    meta.appendChild(spanBtn);

    const authorEl = document.createElement("span");
    authorEl.className = "review-inline-author";
    authorEl.textContent = comment.author;
    meta.appendChild(authorEl);

    header.appendChild(meta);

    const bodyEl = document.createElement("div");
    bodyEl.className = "review-inline-body";
    bodyEl.textContent = comment.body;

    const canEdit =
      Boolean(opts.activeSession) && comment.session === opts.activeSession;

    if (canEdit && (opts.onUpdate || opts.onDelete)) {
      const actions = document.createElement("div");
      actions.className = "review-inline-actions";

      if (opts.onUpdate) {
        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "review-inline-action";
        editBtn.textContent = "Edit";
        editBtn.addEventListener("click", () => {
          if (item.querySelector(".review-inline-edit-form")) return;
          bodyEl.style.display = "none";
          const form = document.createElement("form");
          form.className = "review-inline-edit-form";
          const textarea = document.createElement("textarea");
          textarea.value = comment.body;
          textarea.rows = 2;
          textarea.setAttribute("aria-label", "Edit review comment");
          const row = document.createElement("div");
          row.className = "review-inline-edit-actions";
          const saveBtn = document.createElement("button");
          saveBtn.type = "submit";
          saveBtn.className = "primary small";
          saveBtn.textContent = "Save";
          const cancelBtn = document.createElement("button");
          cancelBtn.type = "button";
          cancelBtn.className = "secondary small";
          cancelBtn.textContent = "Cancel";
          cancelBtn.addEventListener("click", () => {
            form.remove();
            bodyEl.style.display = "";
            this.syncZoneHeights();
          });
          row.appendChild(saveBtn);
          row.appendChild(cancelBtn);
          form.appendChild(textarea);
          form.appendChild(row);
          form.addEventListener("submit", async (e) => {
            e.preventDefault();
            const next = textarea.value.trim();
            if (!next) return;
            saveBtn.disabled = true;
            try {
              await opts.onUpdate?.(comment, next);
            } finally {
              saveBtn.disabled = false;
            }
          });
          item.appendChild(form);
          textarea.focus();
          this.syncZoneHeights();
        });
        actions.appendChild(editBtn);
      }

      if (opts.onDelete) {
        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "review-inline-action danger";
        delBtn.textContent = "Delete";
        delBtn.addEventListener("click", async () => {
          delBtn.disabled = true;
          try {
            await opts.onDelete?.(comment);
          } finally {
            delBtn.disabled = false;
          }
        });
        actions.appendChild(delBtn);
      }

      header.appendChild(actions);
    }

    item.appendChild(header);
    item.appendChild(bodyEl);
    return item;
  }

  dispose() {
    this.disposed = true;
    this.clearZones();
    this.decorations.set([]);
    this.layoutSub.dispose();
    this.overlay?.remove();
    this.overlay = null;
  }
}

export function extractSelectionDraft(
  editor: monaco.editor.IStandaloneCodeEditor,
  side: ReviewCommentSide,
  allowCurrentLine = false,
): ReviewSelectionDraft | null {
  const model = editor.getModel();
  const sel = editor.getSelection();
  if (!model || !sel) return null;
  if (sel.isEmpty()) {
    if (!allowCurrentLine) return null;
    const line = sel.startLineNumber;
    const maxCol = Math.max(1, model.getLineMaxColumn(line));
    const lineText = model.getLineContent(line);
    return {
      startLine: line,
      startColumn: 1,
      endLine: line,
      endColumn: maxCol,
      side,
      selectedText: lineText.trim(),
    };
  }
  const range = new monaco.Range(
    sel.startLineNumber,
    sel.startColumn,
    sel.endLineNumber,
    sel.endColumn,
  );
  const selectedText = model.getValueInRange(range);
  return {
    startLine: sel.startLineNumber,
    startColumn: sel.startColumn,
    endLine: sel.endLineNumber,
    endColumn: sel.endColumn,
    side,
    selectedText,
  };
}
