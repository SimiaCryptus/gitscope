export const VIEW_SLUGS = {
  History: "history",
  Reviews: "reviews",
  "Working files": "files",
  Remotes: "remotes",
  Submodules: "submodules",
  GitHub: "github",
  Hooks: "hooks",
  Terminal: "terminal",
  Chat: "chat",
  Watchers: "watchers",
  Config: "config",
} as const;

export type ViewName = keyof typeof VIEW_SLUGS;
export type ViewSlug = (typeof VIEW_SLUGS)[ViewName];

export const LINKABLE_MODALS = ["about", "clone", "mount"] as const;
export type LinkableModal = (typeof LINKABLE_MODALS)[number];

const SLUG_TO_VIEW = Object.fromEntries(
  Object.entries(VIEW_SLUGS).map(([name, slug]) => [slug, name]),
) as Record<string, ViewName>;

export interface UrlState {
  ws?: string;
  repo?: string;
  view?: ViewName;
  commit?: string;
  ref?: string;
  base?: string;
  head?: string;
  path?: string;
  file?: string;
  q?: string;
  modal?: LinkableModal;
}

export function viewToSlug(view: string): ViewSlug | undefined {
  return (VIEW_SLUGS as Record<string, ViewSlug>)[view];
}

export function slugToView(slug: string | null | undefined): ViewName | undefined {
  if (!slug) return undefined;
  return SLUG_TO_VIEW[slug.toLowerCase()];
}

export function isLinkableModal(modal: string | null | undefined): modal is LinkableModal {
  return Boolean(modal && (LINKABLE_MODALS as readonly string[]).includes(modal));
}

export function parseUrlState(search: string): UrlState {
  const params = new URLSearchParams(search);
  const state: UrlState = {};

  const ws = params.get("ws")?.trim();
  if (ws) state.ws = ws;

  const repo = params.get("repo")?.trim();
  if (repo) state.repo = repo;

  const view = slugToView(params.get("view"));
  if (view) state.view = view;

  const commit = params.get("commit")?.trim();
  if (commit) state.commit = commit;

  const ref = params.get("ref")?.trim();
  if (ref) state.ref = ref;

  const base = params.get("base")?.trim();
  if (base) state.base = base;

  const head = params.get("head")?.trim();
  if (head) state.head = head;

  const path = params.get("path")?.trim();
  if (path) state.path = path;

  const file = params.get("file")?.trim();
  if (file) state.file = file;

  const q = params.get("q");
  if (q) state.q = q;

  const modal = params.get("modal")?.trim();
  if (isLinkableModal(modal)) state.modal = modal;

  return state;
}

export function serializeUrlState(
  state: UrlState,
  pathname = typeof window !== "undefined" ? window.location.pathname : "/",
  currentSearch = typeof window !== "undefined" ? window.location.search : "",
): string {
  const params = new URLSearchParams();

  // Preserve diagnostic flags across navigations
  if (currentSearch) {
    const existing = new URLSearchParams(currentSearch);
    const log = existing.get("log");
    if (log) params.set("log", log);
    if (existing.has("debug")) params.set("debug", existing.get("debug") || "1");
  }

  if (state.ws) params.set("ws", state.ws);
  if (state.repo) params.set("repo", state.repo);
  const slug = state.view ? viewToSlug(state.view) : undefined;
  if (slug && slug !== "history") params.set("view", slug);
  if (state.commit) params.set("commit", state.commit);
  if (state.ref && (!state.view || state.view === "History")) {
    params.set("ref", state.ref);
  }
  if (state.base && (!state.view || state.view === "History")) {
    params.set("base", state.base);
  }
  if (state.head && (!state.view || state.view === "History")) {
    params.set("head", state.head);
  }
  if (state.path && (!state.view || state.view === "History")) {
    params.set("path", state.path);
  }
  if (state.file) params.set("file", state.file);
  if (state.q && (!state.view || state.view === "History")) {
    params.set("q", state.q);
  }
  if (state.modal && isLinkableModal(state.modal)) {
    params.set("modal", state.modal);
  }

  const qs = params.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

export function urlStatesEqual(a: UrlState, b: UrlState): boolean {
  return (
    (a.ws || "") === (b.ws || "") &&
    (a.repo || "") === (b.repo || "") &&
    (a.view || "History") === (b.view || "History") &&
    (a.commit || "") === (b.commit || "") &&
    (a.ref || "") === (b.ref || "") &&
    (a.base || "") === (b.base || "") &&
    (a.head || "") === (b.head || "") &&
    (a.path || "") === (b.path || "") &&
    (a.file || "") === (b.file || "") &&
    (a.q || "") === (b.q || "") &&
    (a.modal || "") === (b.modal || "")
  );
}

export function resolveCommitOid(
  commits: { oid: string }[],
  ref: string | undefined,
): string | undefined {
  if (!ref) return undefined;
  const exact = commits.find((c) => c.oid === ref);
  if (exact) return exact.oid;
  if (ref.length >= 4) {
    const prefix = commits.find((c) => c.oid.startsWith(ref));
    if (prefix) return prefix.oid;
  }
  return undefined;
}

export function syncBrowserUrl(
  state: UrlState,
  mode: "push" | "replace" = "push",
): string | null {
  if (typeof window === "undefined" || !window.history) return null;
  const nextUrl = serializeUrlState(
    state,
    window.location.pathname,
    window.location.search,
  );
  const currentUrl = window.location.pathname + window.location.search;
  if (nextUrl === currentUrl) return null;
  if (mode === "push") {
    window.history.pushState(state, "", nextUrl);
  } else {
    window.history.replaceState(state, "", nextUrl);
  }
  return nextUrl;
}
