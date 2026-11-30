import type {
  RecollectCommentOutcome,
  RecollectCommentStatus,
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

function indexToLineCol(text: string, index: number): [number, number] {
  const prefix = text.slice(0, index);
  let line = 1;
  let lastNl = -1;
  for (let i = 0; i < prefix.length; i++) {
    if (prefix.charCodeAt(i) === 10) {
      line++;
      lastNl = i;
    }
  }
  return [line, index - lastNl];
}

function extractSpanText(content: string, comment: ReviewComment): string {
  const lines = content.split("\n");
  const startIdx = comment.startLine - 1;
  if (startIdx < 0 || startIdx >= lines.length) return "";
  const endIdx = Math.min(lines.length - 1, Math.max(startIdx, comment.endLine - 1));
  const out: string[] = [];
  for (let idx = startIdx; idx <= endIdx; idx++) {
    const line = lines[idx];
    const colStart = idx === startIdx ? Math.max(0, Math.min(line.length, comment.startColumn - 1)) : 0;
    const colEnd =
      idx === endIdx
        ? Math.max(colStart, Math.min(line.length, comment.endColumn - 1))
        : line.length;
    out.push(line.slice(colStart, colEnd));
  }
  return out.join("\n");
}

function findClosestExactSpan(
  haystack: string,
  needle: string,
  preferredStartLine: number,
): [number, number, number, number] | null {
  if (!needle) return null;
  let bestDist = Infinity;
  let best: [number, number, number, number] | null = null;
  let from = 0;
  while (from <= haystack.length) {
    const idx = haystack.indexOf(needle, from);
    if (idx === -1) break;
    const [sl, sc] = indexToLineCol(haystack, idx);
    const [el, ec] = indexToLineCol(haystack, idx + needle.length);
    const dist = Math.abs(sl - preferredStartLine);
    if (dist < bestDist) {
      bestDist = dist;
      best = [sl, sc, el, ec];
    }
    from = idx + 1;
  }
  return best;
}

function findClosestTrimmedLinesSpan(
  haystack: string,
  needle: string,
  preferredStartLine: number,
): [number, number, number, number] | null {
  const needleLines = needle.split("\n").map((l) => l.trim());
  if (!needleLines.length || needleLines.every((l) => !l)) return null;
  const hayLines = haystack.split("\n");
  if (needleLines.length > hayLines.length) return null;
  let bestDist = Infinity;
  let best: [number, number, number, number] | null = null;
  for (let startIdx = 0; startIdx <= hayLines.length - needleLines.length; startIdx++) {
    let ok = true;
    for (let o = 0; o < needleLines.length; o++) {
      const hl = hayLines[startIdx + o].trim();
      if (needleLines.length === 1) {
        if (!hl.includes(needleLines[0])) {
          ok = false;
          break;
        }
      } else if (hl !== needleLines[o]) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    const sl = startIdx + 1;
    const el = startIdx + needleLines.length;
    const first = hayLines[startIdx];
    const last = hayLines[startIdx + needleLines.length - 1];
    let sc = 1;
    let ec = Math.max(1, last.trimEnd().length + 1);
    if (needleLines.length === 1) {
      const pos = first.indexOf(needleLines[0]);
      if (pos !== -1) {
        sc = pos + 1;
        ec = sc + needleLines[0].length;
      }
    } else {
      sc = first.length - first.trimStart().length + 1;
    }
    const dist = Math.abs(sl - preferredStartLine);
    if (dist < bestDist) {
      bestDist = dist;
      best = [sl, sc, el, ec];
    }
  }
  return best;
}

export function screenCommentForTarget(
  comment: ReviewComment,
  targetCommitOid: string,
  targetSession: string,
  targetFileContent: string | null,
): { kept: ReviewComment | null; outcome: RecollectCommentOutcome } {
  const oldSpan = formatReviewSpan(comment);
  const bodyPreview = comment.body.slice(0, 120);

  if (targetFileContent === null) {
    return {
      kept: null,
      outcome: {
        commentId: comment.id,
        path: comment.path,
        oldCommitOid: comment.commitOid,
        oldSpan,
        status: "dropped",
        reason: "File does not exist in target commit.",
        bodyPreview,
      },
    };
  }

  const content = targetFileContent.replace(/\r\n/g, "\n");
  const lines = content.split("\n");
  const sel = comment.selectedText?.replace(/\r\n/g, "\n");

  if (sel && sel.trim()) {
    const atOrig = extractSpanText(content, comment);
    if (atOrig === sel || atOrig.trim() === sel.trim()) {
      return {
        kept: { ...comment, session: targetSession, commitOid: targetCommitOid },
        outcome: {
          commentId: comment.id,
          path: comment.path,
          oldCommitOid: comment.commitOid,
          oldSpan,
          newSpan: oldSpan,
          status: "unchanged",
          bodyPreview,
        },
      };
    }

    const found =
      findClosestExactSpan(content, sel, comment.startLine) ||
      findClosestTrimmedLinesSpan(content, sel, comment.startLine);
    if (found) {
      const [sl, sc, el, ec] = found;
      const newSpan = formatReviewSpan({
        startLine: sl,
        startColumn: sc,
        endLine: el,
        endColumn: ec,
      });
      const moved =
        sl !== comment.startLine ||
        sc !== comment.startColumn ||
        el !== comment.endLine ||
        ec !== comment.endColumn;
      const status: RecollectCommentStatus = moved ? "relocated" : "unchanged";
      return {
        kept: {
          ...comment,
          session: targetSession,
          commitOid: targetCommitOid,
          startLine: sl,
          startColumn: sc,
          endLine: el,
          endColumn: ec,
        },
        outcome: {
          commentId: comment.id,
          path: comment.path,
          oldCommitOid: comment.commitOid,
          oldSpan,
          newSpan,
          status,
          reason: moved
            ? "Code span moved in target commit; relocated automatically."
            : undefined,
          bodyPreview,
        },
      };
    }

    return {
      kept: null,
      outcome: {
        commentId: comment.id,
        path: comment.path,
        oldCommitOid: comment.commitOid,
        oldSpan,
        status: "dropped",
        reason: "Selected code excerpt no longer exists in target commit.",
        bodyPreview,
      },
    };
  }

  if (comment.startLine >= 1 && comment.endLine <= lines.length) {
    const startMax = Math.max(1, lines[comment.startLine - 1].length + 1);
    const endMax = Math.max(1, lines[comment.endLine - 1].length + 1);
    const next: ReviewComment = {
      ...comment,
      session: targetSession,
      commitOid: targetCommitOid,
      startColumn: Math.max(1, Math.min(comment.startColumn, startMax)),
      endColumn: Math.max(1, Math.min(comment.endColumn, endMax)),
    };
    return {
      kept: next,
      outcome: {
        commentId: comment.id,
        path: comment.path,
        oldCommitOid: comment.commitOid,
        oldSpan,
        newSpan: formatReviewSpan(next),
        status: "unchanged",
        bodyPreview,
      },
    };
  }

  return {
    kept: null,
    outcome: {
      commentId: comment.id,
      path: comment.path,
      oldCommitOid: comment.commitOid,
      oldSpan,
      status: "dropped",
      reason: `Line span exceeds target file length (${lines.length} lines).`,
      bodyPreview,
    },
  };
}
