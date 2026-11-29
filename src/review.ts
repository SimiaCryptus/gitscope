import type {
  ReviewComment,
  ReviewCommentSide,
  ReviewSessionNotePayload,
} from "./types";

export const REVIEW_NOTES_PREFIX = "refs/notes/review/";
export const REVIEW_NOTE_SUFFIX = ".json";

/**
 * Validates and normalizes a review session name so it maps safely to
 * `refs/notes/review/<name>.json`.
 */
export function normalizeReviewSessionName(raw: string): string {
  let name = (raw || "").trim();
  if (name.startsWith(REVIEW_NOTES_PREFIX)) {
    name = name.slice(REVIEW_NOTES_PREFIX.length);
  } else if (name.startsWith("review/")) {
    name = name.slice("review/".length);
  }
  if (name.endsWith(REVIEW_NOTE_SUFFIX)) {
    name = name.slice(0, -REVIEW_NOTE_SUFFIX.length);
  }
  name = name.trim();
  if (!name) {
    throw Error("Enter a name for the review session.");
  }
  if (
    !/^[a-zA-Z0-9._-]+$/.test(name) ||
    name.startsWith(".") ||
    name.endsWith(".") ||
    name.includes("..") ||
    name.endsWith(".lock")
  ) {
    throw Error(
      "Use letters, numbers, hyphens, underscores, or dots for the review session name.",
    );
  }
  return name;
}

export function reviewSessionRef(sessionName: string): string {
  const normalized = normalizeReviewSessionName(sessionName);
  return `${REVIEW_NOTES_PREFIX}${normalized}${REVIEW_NOTE_SUFFIX}`;
}

export function parseReviewNotePayload(
  rawText: string,
  fallbackSession: string,
  fallbackCommitOid: string,
): ReviewComment[] {
  if (!rawText || !rawText.trim()) return [];
  let parsed: any;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return [];
  }
  const rawList = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.comments)
      ? parsed.comments
      : [];
  const comments: ReviewComment[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== "object") continue;
    const path = typeof item.path === "string" ? item.path : "";
    const body = typeof item.body === "string" ? item.body : "";
    if (!path || !body.trim()) continue;
    const startLine = Math.max(1, Math.floor(Number(item.startLine) || 1));
    const startColumn = Math.max(1, Math.floor(Number(item.startColumn) || 1));
    const endLine = Math.max(startLine, Math.floor(Number(item.endLine) || startLine));
    const endColumn = Math.max(1, Math.floor(Number(item.endColumn) || startColumn));
    const side: ReviewCommentSide =
      item.side === "original" ? "original" : "modified";
    comments.push({
      id:
        typeof item.id === "string" && item.id
          ? item.id
          : `${fallbackSession}-${fallbackCommitOid}-${path}-${startLine}-${comments.length}`,
      session:
        typeof item.session === "string" && item.session
          ? item.session
          : fallbackSession,
      commitOid:
        typeof item.commitOid === "string" && item.commitOid
          ? item.commitOid
          : fallbackCommitOid,
      path,
      startLine,
      startColumn,
      endLine,
      endColumn,
      side,
      selectedText:
        typeof item.selectedText === "string" ? item.selectedText : undefined,
      body,
      author:
        typeof item.author === "string" && item.author
          ? item.author
          : "GitScope User",
      createdAt: Number(item.createdAt) || 0,
      updatedAt: item.updatedAt ? Number(item.updatedAt) : undefined,
    });
  }
  return comments;
}

export function serializeReviewNotePayload(
  session: string,
  commitOid: string,
  comments: ReviewComment[],
): string {
  const payload: ReviewSessionNotePayload = {
    version: 1,
    session,
    commitOid,
    comments,
  };
  return JSON.stringify(payload, null, 2);
}

export function formatReviewSpan(span: {
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
}): string {
  if (span.startLine === span.endLine) {
    return `L${span.startLine}:${span.startColumn}–${span.endColumn}`;
  }
  return `L${span.startLine}:${span.startColumn}–L${span.endLine}:${span.endColumn}`;
}

/**
 * Filter comments visible for a given file source view (single-pane).
 */
export function filterCommentsForSourceView(
  allComments: ReviewComment[],
  opts: {
    commitOid: string;
    path: string;
    activeSession: string | null;
  },
): ReviewComment[] {
  if (!opts.commitOid || !opts.path) return [];
  return allComments.filter((c) => {
    if (opts.activeSession && c.session !== opts.activeSession) return false;
    if (c.path !== opts.path) return false;
    if (c.commitOid !== opts.commitOid) return false;
    return c.side !== "original";
  });
}

/**
 * Partition comments visible for a given diff view (original + modified panes).
 */
export function filterCommentsForDiffView(
  allComments: ReviewComment[],
  opts: {
    modifiedCommitOid: string;
    originalCommitOid?: string;
    path: string;
    activeSession: string | null;
  },
): { original: ReviewComment[]; modified: ReviewComment[] } {
  if (!opts.modifiedCommitOid || !opts.path) {
    return { original: [], modified: [] };
  }
  const original: ReviewComment[] = [];
  const modified: ReviewComment[] = [];
  for (const c of allComments) {
    if (opts.activeSession && c.session !== opts.activeSession) continue;
    if (c.path !== opts.path) continue;
    if (c.commitOid === opts.modifiedCommitOid) {
      if (c.side === "original") {
        original.push(c);
      } else {
        modified.push(c);
      }
    } else if (
      opts.originalCommitOid &&
      opts.originalCommitOid !== opts.modifiedCommitOid &&
      c.commitOid === opts.originalCommitOid &&
      c.side !== "original"
    ) {
      original.push(c);
    }
  }
  return { original, modified };
}
