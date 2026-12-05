import type { SubmoduleStatusKind } from "./types";

export interface GitmoduleEntry {
  name: string;
  path: string;
  url: string;
  branch?: string;
  update?: string;
  shallow?: boolean;
  ignore?: string;
  fetchRecurseSubmodules?: string;
  extra?: Record<string, string>;
}

const KNOWN_KEYS = new Set([
  "path",
  "url",
  "branch",
  "update",
  "shallow",
  "ignore",
  "fetchrecursesubmodules",
]);

/**
 * Strip inline comments (# or ;) outside of double quotes and unquote a Git config value.
 */
function parseGitConfigValue(raw: string): string {
  let out = "";
  let inQuotes = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (escaped) {
      if (ch === "n") out += "\n";
      else if (ch === "t") out += "\t";
      else if (ch === "b") out += "\b";
      else out += ch;
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (!inQuotes && (ch === "#" || ch === ";")) {
      break;
    }
    out += ch;
  }
  return out.trim();
}

/**
 * Parse a `.gitmodules` file into structured entries.
 */
export function parseGitmodules(content: string): GitmoduleEntry[] {
  if (!content) return [];
  const entries: GitmoduleEntry[] = [];
  const byName = new Map<string, GitmoduleEntry>();
  let current: GitmoduleEntry | null = null;

  const lines = content.replace(/\r\n/g, "\n").split("\n");
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith(";")) {
      continue;
    }

    const sectionMatch = trimmed.match(
      /^\[submodule\s+"((?:[^"\\]|\\.)*)"\s*\]$/i,
    );
    if (sectionMatch) {
      const name = sectionMatch[1].replace(/\\(.)/g, "$1");
      let entry = byName.get(name);
      if (!entry) {
        entry = { name, path: "", url: "" };
        byName.set(name, entry);
        entries.push(entry);
      }
      current = entry;
      continue;
    }

    // Any other [section] ends the current submodule section
    if (/^\[[^\]]+\]$/.test(trimmed)) {
      current = null;
      continue;
    }

    if (!current) continue;

    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const keyLower = key.toLowerCase();
    const val = parseGitConfigValue(trimmed.slice(eqIdx + 1));

    if (keyLower === "path") {
      current.path = normalizeSubmodulePath(val);
    } else if (keyLower === "url") {
      current.url = val;
    } else if (keyLower === "branch") {
      if (val) current.branch = val;
    } else if (keyLower === "update") {
      if (val) current.update = val;
    } else if (keyLower === "shallow") {
      current.shallow = val.toLowerCase() === "true" || val === "1";
    } else if (keyLower === "ignore") {
      if (val) current.ignore = val;
    } else if (keyLower === "fetchrecursesubmodules") {
      if (val) current.fetchRecurseSubmodules = val;
    } else if (!KNOWN_KEYS.has(keyLower)) {
      current.extra = current.extra || {};
      current.extra[key] = val;
    }
  }

  return entries.filter((e) => Boolean(e.name));
}

function escapeSectionName(name: string): string {
  return name.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function formatConfigValue(value: string): string {
  if (/^\s|\s$|[#;"]/.test(value)) {
    return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  }
  return value;
}

/**
 * Serialize submodule entries into canonical `.gitmodules` INI text.
 */
export function serializeGitmodules(entries: GitmoduleEntry[]): string {
  if (!entries.length) return "";
  const blocks: string[] = [];
  for (const entry of entries) {
    const lines: string[] = [`[submodule "${escapeSectionName(entry.name)}"]`];
    if (entry.path) lines.push(`\tpath = ${formatConfigValue(entry.path)}`);
    if (entry.url) lines.push(`\turl = ${formatConfigValue(entry.url)}`);
    if (entry.branch) lines.push(`\tbranch = ${formatConfigValue(entry.branch)}`);
    if (entry.update) lines.push(`\tupdate = ${formatConfigValue(entry.update)}`);
    if (typeof entry.shallow === "boolean") {
      lines.push(`\tshallow = ${entry.shallow ? "true" : "false"}`);
    }
    if (entry.ignore) lines.push(`\tignore = ${formatConfigValue(entry.ignore)}`);
    if (entry.fetchRecurseSubmodules) {
      lines.push(
        `\tfetchRecurseSubmodules = ${formatConfigValue(entry.fetchRecurseSubmodules)}`,
      );
    }
    if (entry.extra) {
      for (const [k, v] of Object.entries(entry.extra)) {
        lines.push(`\t${k} = ${formatConfigValue(v)}`);
      }
    }
    blocks.push(lines.join("\n"));
  }
  return blocks.join("\n") + "\n";
}

export function upsertGitmodule(
  content: string,
  entry: GitmoduleEntry,
): string {
  const existing = parseGitmodules(content);
  const idx = existing.findIndex(
    (e) => e.name === entry.name || (entry.path && e.path === entry.path),
  );
  if (idx >= 0) {
    existing[idx] = { ...existing[idx], ...entry };
  } else {
    existing.push(entry);
  }
  return serializeGitmodules(existing);
}

export function removeGitmodule(content: string, nameOrPath: string): string {
  const target = normalizeSubmodulePath(nameOrPath);
  const existing = parseGitmodules(content);
  const filtered = existing.filter(
    (e) => e.name !== nameOrPath && e.name !== target && e.path !== target,
  );
  return serializeGitmodules(filtered);
}

export function normalizeSubmodulePath(raw: string): string {
  return (raw || "")
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\.\/+/, "")
    .replace(/\/+$/, "");
}

export function validateSubmodulePath(raw: string): string {
  const path = normalizeSubmodulePath(raw);
  if (!path) throw Error("Submodule path is required.");
  if (path.startsWith("/") || path.includes("\0")) {
    throw Error("Submodule path must be relative to the repository root.");
  }
  const parts = path.split("/");
  if (parts.some((p) => !p || p === "." || p === ".." || p === ".git")) {
    throw Error(`Invalid submodule path "${raw}".`);
  }
  return path;
}

export function validateSubmoduleName(raw: string): string {
  const name = (raw || "").trim();
  if (!name) throw Error("Submodule name is required.");
  if (
    name.includes("\0") ||
    name.includes("\n") ||
    name.includes("\r") ||
    name.includes("..")
  ) {
    throw Error(`Invalid submodule name "${raw}".`);
  }
  return name;
}

/**
 * Derive a default submodule path from a Git repository URL.
 * e.g. "https://github.com/SimiaCryptus/gitscope.git" -> "gitscope"
 */
export function deriveSubmodulePathFromUrl(url: string): string {
  const cleaned = (url || "").trim().replace(/\/+$/, "");
  if (!cleaned) return "";
  const lastSlash = Math.max(cleaned.lastIndexOf("/"), cleaned.lastIndexOf(":"));
  const segment = lastSlash >= 0 ? cleaned.slice(lastSlash + 1) : cleaned;
  return segment.replace(/\.git$/i, "").trim();
}

/**
 * Resolve a potentially relative submodule URL (e.g. `../foo.git` or `./bar.git`)
 * against the superproject's remote URL.
 */
export function resolveSubmoduleUrl(
  submoduleUrl: string,
  parentRemoteUrl?: string,
): string {
  const raw = (submoduleUrl || "").trim();
  if (!raw) return "";
  if (!raw.startsWith("./") && !raw.startsWith("../")) {
    return raw;
  }
  if (!parentRemoteUrl) return raw;
  const parent = parentRemoteUrl.trim().replace(/\/+$/, "");

  // Standard URLs (https://, http://, ssh://, git://)
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(parent)) {
    try {
      const base = parent.endsWith("/") ? parent : parent + "/";
      // In Git, relative submodule URLs are resolved relative to the parent repo URL itself
      // (so ../sibling.git from https://github.com/org/repo.git -> https://github.com/org/sibling.git)
      const resolved = new URL(raw, base);
      return resolved.toString().replace(/\/+$/, "");
    } catch {
      return raw;
    }
  }

  // SCP-style SSH: git@host:org/repo.git
  const scpMatch = parent.match(/^([^@]+@[^:]+):(.+)$/);
  if (scpMatch) {
    const [, prefix, repoPath] = scpMatch;
    const baseParts = repoPath.replace(/^\/+/, "").split("/").filter(Boolean);
    const relParts = raw.split("/").filter(Boolean);
    for (const part of relParts) {
      if (part === ".") continue;
      if (part === "..") {
        if (baseParts.length > 0) baseParts.pop();
      } else {
        baseParts.push(part);
      }
    }
    return `${prefix}:${baseParts.join("/")}`;
  }

  return raw;
}

/**
 * Parse a `.git` gitfile (`gitdir: ../.git/modules/foo`) inside a submodule working directory
 * and return the resolved repo-relative gitdir path (e.g. `.git/modules/foo`).
 */
export function resolveGitdirPointer(
  gitFileContent: string,
  submodulePath: string,
): string | null {
  const match = (gitFileContent || "").match(/^\s*gitdir:\s*(.+?)\s*$/im);
  if (!match) return null;
  const target = match[1].trim().replace(/\\/g, "/");
  if (!target) return null;
  if (target.startsWith("/")) return target;

  const baseParts = normalizeSubmodulePath(submodulePath)
    .split("/")
    .filter(Boolean);
  for (const part of target.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (baseParts.length === 0) return null; // escapes repo root
      baseParts.pop();
    } else {
      baseParts.push(part);
    }
  }
  return baseParts.length ? baseParts.join("/") : null;
}

/**
 * Compute the relative `gitdir:` pointer from a submodule working directory to `.git/modules/<name>`.
 */
export function buildRelativeGitdirPointer(
  submodulePath: string,
  submoduleName: string,
): string {
  const depth = normalizeSubmodulePath(submodulePath)
    .split("/")
    .filter(Boolean).length;
  const up = "../".repeat(depth);
  return `${up}.git/modules/${submoduleName}`;
}

/**
 * Compute a concise status classification for a submodule.
 */
export function classifySubmoduleStatus(params: {
  inGitmodules: boolean;
  recordedOid?: string;
  initialized: boolean;
  checkedOutOid?: string;
  dirty: boolean;
}): SubmoduleStatusKind {
  const { inGitmodules, recordedOid, initialized, checkedOutOid, dirty } = params;
  if (!inGitmodules && recordedOid) {
    return "untracked-gitlink";
  }
  if (!recordedOid) {
    return "missing-gitlink";
  }
  if (!initialized) {
    return "uninitialized";
  }
  if (dirty) {
    return "dirty";
  }
  if (checkedOutOid && checkedOutOid !== recordedOid) {
    return "modified";
  }
  return "clean";
}
