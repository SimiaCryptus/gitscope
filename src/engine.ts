import * as git from "isomorphic-git";
import webHttp from "isomorphic-git/http/web";
import { diffArrays } from "diff";
import { zipSync, unzipSync, strToU8 } from "fflate";
import { safePath, mergeText, topo, tokenize, parseMcsHeader } from "./algorithms";
import {
  normalizeReviewSessionName,
  parseReviewNotePayload,
  REVIEW_NOTE_SUFFIX,
  reviewSessionRef,
  screenCommentForTarget,
  serializeReviewNotePayload,
} from "./review";
import { createFsaAdapter } from "./fs/fsa-adapter";
import {
  createHttpFsAdapter,
  deriveHttpRepoName,
  fetchHttpCatalog,
  fetchHttpManifest,
  normalizeHttpRepoUrl,
  type HttpFsAdapter,
} from "./fs/http-adapter";
import { createLogger, formatError } from "./logger";
import {
  createDefaultRegistry,
  type WorkspaceRecord,
  type WorkspaceRegistry,
} from "./fs/registry";
import {
  STANDARD_GIT_HOOKS,
  STANDARD_HOOK_MAP,
  validateHookName,
} from "./hooksCatalog";
import {
  buildRelativeGitdirPointer,
  classifySubmoduleStatus,
  deriveSubmodulePathFromUrl,
  normalizeSubmodulePath,
  parseGitmodules,
  removeGitmodule,
  resolveGitdirPointer,
  resolveSubmoduleUrl,
  upsertGitmodule,
  validateSubmoduleName,
  validateSubmodulePath,
  type GitmoduleEntry,
} from "./submodules";
import type {
  Snapshot,
  Commit,
  CommitNote,
  Detail,
  BranchComparison,
  McsMetadata,
  WorkspaceBackendKind,
  WorkspaceSummary,
  CatalogRepo,
  HttpCatalog,
  HttpRepoLayout,
  CloneProgress,
  RemoteInfo,
  ReviewComment,
  ReviewCommentSide,
  ReviewData,
  GitHookInfo,
  GitHooksSnapshot,
  GitRemoteBranchInfo,
  GitRemoteDetail,
  GitRemotesSnapshot,
  GitSubmoduleInfo,
  GitSubmodulesSnapshot,
  SubmoduleLogSnapshot,
  ReviewSessionSummary,
  BlameLine,
} from "./types";
const log = createLogger("engine");
const author = { name: "GitScope User", email: "local@gitscope.invalid" };
const PRUNED_DIRS = new Set([
  ".git",
  "node_modules",
  "target",
  "build",
  "dist",
  ".gradle",
  ".next",
  ".nuxt",
  ".venv",
  "venv",
  "__pycache__",
  ".cache",
  ".turbo",
  ".parcel-cache",
]);
const decode = (b: Uint8Array) => {
  if (b.includes(0))
    throw Error(
      "Binary files are preserved in backups but cannot be edited or merged in the text tools.",
    );
  return new TextDecoder("utf-8", { fatal: true }).decode(b);
};
export type EngineOptions = {
  http?: any;
  fetchImpl?: typeof fetch;
  onProgress?: (progress: CloneProgress) => void;
};
export class Engine {
  idbFs: any;
  fs: any;
  registry: WorkspaceRegistry;
  http: any;
  fetchImpl: typeof fetch;
  onProgress?: (progress: CloneProgress) => void;
  backend: WorkspaceBackendKind = "idb";
  httpLayout?: HttpRepoLayout;
  id = "";
  dir = "";
  cache: Record<string, any> = {};
  commitLimit = 500;
  private migratedLegacy = false;
  private detailCache = new Map<string, Detail>();
  private blameCache = new Map<string, { lines: string[]; blame: BlameLine[] }>();
  private refsByOid: Map<string, string[]> | null = null;
  private mcsCache = new Map<string, McsMetadata | null>();
  private resetCaches() {
    this.cache = {};
    this.detailCache.clear();
    this.blameCache.clear();
    this.refsByOid = null;
    this.mcsCache.clear();
  }
  constructor(
    fs: any,
    registry?: WorkspaceRegistry,
    options: EngineOptions = {},
  ) {
    this.idbFs = fs;
    this.fs = fs;
    this.registry = registry || createDefaultRegistry();
    this.http = options.http || webHttp;
    this.fetchImpl = options.fetchImpl || ((...a) => fetch(...a));
    this.onProgress = options.onProgress;
  }
  private resolveProxyUrl(proxyBase = "/git"): string {
    if (/^https?:\/\//i.test(proxyBase)) return proxyBase.replace(/\/+$/, "");
    const origin =
      typeof globalThis.location !== "undefined" && globalThis.location?.origin
        ? globalThis.location.origin
        : "";
    if (!origin) return proxyBase.replace(/\/+$/, "");
    return origin + "/" + proxyBase.replace(/^\/+|\/+$/g, "");
  }
  private shouldUseProxy(url: string, useProxy?: boolean): boolean {
    if (typeof useProxy === "boolean") return useProxy;
    return /^https?:\/\/(www\.)?github\.com\//i.test(url);
  }
  get p() {
    return this.fs.promises;
  }
  get ctx() {
    return { fs: this.fs, dir: this.dir, cache: this.cache };
  }
  async flush() {
    await this.fs?.promises?.flush?.();
    if (this.fs !== this.idbFs) {
      await this.idbFs?.promises?.flush?.();
    }
  }
  joinPath(base: string, child: string) {
    const rel = child.replace(/^\/+/, "");
    if (!base || base === "/") return "/" + rel;
    return base.replace(/\/+$/, "") + "/" + rel;
  }
  relPath(full: string) {
    if (!this.dir || this.dir === "/") return full.replace(/^\/+/, "");
    const prefix = this.dir.endsWith("/") ? this.dir : this.dir + "/";
    return full.startsWith(prefix)
      ? full.slice(prefix.length)
      : full.replace(/^\/+/, "");
  }
  async exists(p: string) {
    try {
      await this.p.stat(p);
      return true;
    } catch {
      return false;
    }
  }
  async mkdir(p: string) {
    let current = "";
    for (const part of p.split("/").filter(Boolean)) {
      current += "/" + part;
      if (!(await this.exists(current))) await this.p.mkdir(current);
    }
  }
  async write(path: string, text: string | Uint8Array) {
    const idx = path.lastIndexOf("/");
    if (idx > 0) await this.mkdir(path.slice(0, idx));
    await this.p.writeFile(path, text);
  }
  private async rmrf(targetPath: string) {
    let stat: any;
    try {
      stat = await this.p.stat(targetPath);
    } catch {
      return;
    }
    if (!stat.isDirectory()) {
      await this.p.unlink(targetPath);
      return;
    }
    const entries: string[] = await this.p.readdir(targetPath);
    for (const entry of entries) {
      await this.rmrf(this.joinPath(targetPath, entry));
    }
    await this.p.rmdir(targetPath);
  }
  private async readGitmodulesText(): Promise<string | null> {
    try {
      const raw = await this.p.readFile(this.joinPath(this.dir, ".gitmodules"));
      return new TextDecoder("utf-8").decode(raw);
    } catch {
      // Fallback to HEAD tree if .gitmodules is not in working tree
      try {
        const head = await this.oid();
        const { blob } = await git.readBlob({
          ...this.ctx,
          oid: head,
          filepath: ".gitmodules",
        });
        return new TextDecoder("utf-8").decode(blob);
      } catch {
        return null;
      }
    }
  }
  private async getSubmodulePaths(): Promise<Set<string>> {
    const text = await this.readGitmodulesText();
    if (!text) return new Set();
    const paths = new Set<string>();
    for (const entry of parseGitmodules(text)) {
      if (entry.path) paths.add(entry.path);
    }
    return paths;
  }
  private isInsideSubmodulePath(
    filepath: string,
    submodulePaths: Set<string>,
  ): boolean {
    if (!submodulePaths.size) return false;
    for (const subPath of submodulePaths) {
      if (filepath === subPath || filepath.startsWith(subPath + "/")) {
        return true;
      }
    }
    return false;
  }
  private async migrateLegacyMeta() {
    if (this.migratedLegacy) return;
    this.migratedLegacy = true;
    try {
      await this.idbFs.promises.stat("/repos");
    } catch {
      return;
    }
    try {
      const ids: string[] = await this.idbFs.promises.readdir("/repos");
      for (const id of ids) {
        if (await this.registry.get(id)) continue;
        try {
          const raw = await this.idbFs.promises.readFile(
            "/meta-" + id + ".json",
            "utf8",
          );
          const parsed = JSON.parse(raw);
          await this.registry.put({
            id: parsed.id || id,
            name: parsed.name || id,
            backend: "idb",
            lab: Boolean(parsed.lab),
          });
        } catch (err) {
          log.warn("Failed to migrate legacy workspace metadata", {
            id,
            error: formatError(err),
          });
        }
      }
    } catch (err) {
      log.warn("Failed to read legacy /repos directory", formatError(err));
    }
  }
  async meta(): Promise<WorkspaceRecord> {
    const rec = await this.registry.get(this.id);
    if (!rec) throw Error("Workspace metadata not found");
    return rec;
  }
  async setMeta(meta: WorkspaceRecord) {
    await this.registry.put(meta);
    if (meta.backend === "idb") {
      try {
        const { handle: _h, ...serializable } = meta;
        await this.idbFs.promises.writeFile(
          "/meta-" + meta.id + ".json",
          JSON.stringify(serializable),
        );
      } catch {}
    }
  }
  async list(): Promise<WorkspaceSummary[]> {
    await this.migrateLegacyMeta();
    const records = await this.registry.list();
    return records.map(
      ({ id, name, backend, lab, permissionMode, remote, httpMount }) => ({
        id,
        name,
        backend: backend || "idb",
        lab: Boolean(lab),
        permissionMode,
        remote,
        httpMount,
      }),
    );
  }
  async catalog(proxyBase = "/git"): Promise<CatalogRepo[]> {
    const proxyUrl = this.resolveProxyUrl(proxyBase) + "/catalog";
    log.debug("Fetching repository catalog via proxy", { proxyUrl });
    try {
      const res = await this.fetchImpl(proxyUrl, {
        headers: { Accept: "application/json" },
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.repos)) {
          log.info("Loaded catalog from proxy", { count: data.repos.length });
          return data.repos;
        }
      } else {
        log.warn("Catalog proxy returned non-OK status, falling back to GitHub API", {
          status: res.status,
          proxyUrl,
        });
      }
    } catch (err) {
      log.warn("Catalog proxy request failed, falling back to GitHub API", {
        proxyUrl,
        error: formatError(err),
      });
    }
    const fallback = await this.fetchImpl(
      "https://api.github.com/users/SimiaCryptus/repos?per_page=100&sort=updated",
      { headers: { Accept: "application/vnd.github+json" } },
    );
    if (!fallback.ok) {
      log.error("GitHub API catalog fallback failed", { status: fallback.status });
      throw Error("Unable to load SimiaCryptus repository catalog.");
    }
    const repos = await fallback.json();
    if (!Array.isArray(repos)) return [];
    const list = repos
      .filter((r: any) => !r.private)
      .map((r: any) => ({
        name: r.name,
        full_name: r.full_name,
        owner: r.owner?.login || "SimiaCryptus",
        description: r.description || "",
        clone_url: r.clone_url,
        html_url: r.html_url,
        default_branch: r.default_branch || "main",
        pushed_at: r.pushed_at || "",
        stargazers_count: r.stargazers_count || 0,
        language: r.language || "",
      }));
    log.info("Loaded catalog from GitHub API fallback", { count: list.length });
    return list;
  }
  async cloneRemote(opts: {
    url: string;
    name?: string;
    proxyBase?: string;
    useProxy?: boolean;
    depth?: number;
    singleBranch?: boolean;
    ref?: string;
    dirHandle?: FileSystemDirectoryHandle;
  }) {
    const rawUrl = (opts.url || "").trim();
    if (!/^https:\/\/[^/\s]+\/.+/i.test(rawUrl)) {
      throw Error("Use an HTTPS repository URL (e.g. https://github.com/SimiaCryptus/gitscope.git).");
    }
    const url = rawUrl.endsWith(".git") ? rawUrl : rawUrl + ".git";
    const derivedName =
      opts.name?.trim() ||
      url
        .replace(/\.git$/i, "")
        .split("/")
        .filter(Boolean)
        .pop() ||
      "cloned-repo";
    const viaProxy = this.shouldUseProxy(url, opts.useProxy);
    const corsProxy = viaProxy
      ? this.resolveProxyUrl(opts.proxyBase || "/git")
      : undefined;

    const prevId = this.id;
    const prevBackend = this.backend;
    const prevFs = this.fs;
    const prevDir = this.dir;

    const id = crypto.randomUUID();
    const isLocal = Boolean(opts.dirHandle);
    this.id = id;
    this.backend = isLocal ? "local-fs" : "idb";
    this.fs = isLocal ? createFsaAdapter(opts.dirHandle!) : this.idbFs;
    this.dir = isLocal ? "/" : "/repos/" + id;
    this.resetCaches();
    this.commitLimit = 500;

    try {
      log.info("Starting remote clone", {
        url,
        backend: this.backend,
        viaProxy,
        depth: opts.depth ?? 50,
        singleBranch: opts.singleBranch ?? true,
      });
      if (!isLocal) await this.mkdir(this.dir);
      await git.clone({
        ...this.ctx,
        http: this.http,
        corsProxy,
        url,
        ref: opts.ref || undefined,
        singleBranch: opts.singleBranch ?? true,
        depth: opts.depth ?? 50,
        onProgress: (ev) => {
          this.onProgress?.({
            phase: ev.phase,
            loaded: ev.loaded,
            total: ev.total,
          });
        },
      });
      const remote: RemoteInfo = { name: "origin", url, viaProxy };
      const record: WorkspaceRecord = {
        id,
        name: derivedName.slice(0, 80),
        backend: this.backend,
        lab: false,
        remote,
        handle: opts.dirHandle,
        permissionMode: isLocal ? "readwrite" : undefined,
        lastOpenedAt: Date.now(),
      };
      await this.setMeta(record);
      log.info("Remote clone completed", { id, name: record.name, url });
      return await this.snapshot();
    } catch (e) {
      log.error("Remote clone failed, restoring previous workspace", {
        url,
        error: formatError(e),
      });
      this.id = prevId;
      this.backend = prevBackend;
      this.fs = prevFs;
      this.dir = prevDir;
      this.resetCaches();
      throw e;
    }
  }
  async fetchRemote(opts?: {
    proxyBase?: string;
    depth?: number;
    singleBranch?: boolean;
    remote?: string;
  }) {
    const meta = await this.meta();
    const requestedRemote = opts?.remote?.trim();
    let remoteName = requestedRemote || "origin";
    let url = "";
    try {
      const remotes = await git.listRemotes(this.ctx);
      if (requestedRemote) {
        const found = remotes.find((r) => r.remote === requestedRemote);
        if (!found) {
          throw Error(`Remote "${requestedRemote}" is not configured.`);
        }
        remoteName = found.remote;
        url = found.url;
      } else {
        const preferred = remotes.find((r) => r.remote === "origin") || remotes[0];
        if (preferred) {
          remoteName = preferred.remote;
          url = preferred.url;
        }
      }
    } catch (e) {
      if (requestedRemote) throw e;
    }
    if (!url) {
      url = meta.remote?.url || "";
    }
    if (!url) throw Error("This workspace has no configured remote.");
    const viaProxy = this.shouldUseProxy(url, meta.remote?.viaProxy);
    const corsProxy = viaProxy
      ? this.resolveProxyUrl(opts?.proxyBase || "/git")
      : undefined;
    log.info("Fetching remote updates", { id: this.id, remote: remoteName, url, viaProxy });
    await git.fetch({
      ...this.ctx,
      http: this.http,
      corsProxy,
      remote: remoteName,
      depth: opts?.depth,
      singleBranch: opts?.singleBranch,
      onProgress: (ev) => {
        this.onProgress?.({
          phase: ev.phase,
          loaded: ev.loaded,
          total: ev.total,
        });
      },
    });
    this.resetCaches();
    this.fs?.clearCache?.();
    log.info("Fetch completed", { id: this.id, remote: remoteName, url });
    return this.snapshot();
  }
  async open(id: string) {
    const started = performance.now();
    if (!/^[a-z0-9-]+$/.test(id)) throw Error("Invalid workspace");
    await this.migrateLegacyMeta();
    const record = await this.registry.get(id);
    if (!record) throw Error("Workspace not found");
    if (record.backend === "local-fs") {
      if (!record.handle)
        throw Error("Local folder handle is missing. Please open the folder again.");
      const mode = record.permissionMode || "readwrite";
      const h = record.handle as any;
      if (typeof h.queryPermission === "function") {
        const perm = await h.queryPermission({ mode });
        if (perm !== "granted") {
          throw Error(`PERMISSION_REQUIRED:${record.id}:${record.name}`);
        }
      }
      this.id = record.id;
      this.backend = "local-fs";
      this.httpLayout = undefined;
      this.fs = createFsaAdapter(record.handle);
      this.dir = "/";
      this.resetCaches();
      this.commitLimit = 500;
      await this.registry.put({ ...record, lastOpenedAt: Date.now() });
      const snap = await this.snapshot();
      log.info("Opened workspace", {
        id: record.id,
        backend: "local-fs",
        totalMs: Math.round(performance.now() - started),
        commits: snap.commits.length,
        files: snap.files.length,
      });
      return snap;
    }
    if (record.backend === "http-fs") {
      if (!record.httpMount?.url) {
        throw Error("HTTP repository URL is missing. Please mount the repository again.");
      }
      const { baseUrl, manifest } = await fetchHttpManifest(
        record.httpMount.url,
        this.fetchImpl,
      );
      const adapter = createHttpFsAdapter(baseUrl, manifest, this.fetchImpl);
      this.id = record.id;
      this.backend = "http-fs";
      this.httpLayout = manifest.layout;
      this.fs = adapter;
      this.dir = "/";
      this.resetCaches();
      this.commitLimit = 500;
      await this.registry.put({
        ...record,
        httpMount: {
          url: baseUrl,
          layout: manifest.layout,
          revision: manifest.revision,
        },
        permissionMode: "read",
        lastOpenedAt: Date.now(),
      });
      const snap = await this.snapshot();
      log.info("Opened workspace", {
        id: record.id,
        backend: "http-fs",
        url: baseUrl,
        layout: manifest.layout,
        totalMs: Math.round(performance.now() - started),
        commits: snap.commits.length,
        files: snap.files.length,
      });
      return snap;
    }
    this.id = record.id;
    this.backend = "idb";
    this.httpLayout = undefined;
    this.fs = this.idbFs;
    this.dir = "/repos/" + record.id;
    this.resetCaches();
    this.commitLimit = 500;
    await this.registry.put({ ...record, lastOpenedAt: Date.now() });
    const snap = await this.snapshot();
    log.info("Opened workspace", {
      id: record.id,
      backend: "idb",
      totalMs: Math.round(performance.now() - started),
      commits: snap.commits.length,
      files: snap.files.length,
    });
    return snap;
  }
  async openLocalDirectory(
    handle: FileSystemDirectoryHandle,
    name?: string,
    permissionMode: "read" | "readwrite" = "readwrite",
    initIfMissing = false,
  ) {
    if (!handle) throw Error("No directory handle provided.");
    const adapter = createFsaAdapter(handle);
    let hasGit = false;
    try {
      await adapter.promises.stat("/.git/HEAD");
      hasGit = true;
    } catch {
      hasGit = false;
    }
    if (!hasGit && !initIfMissing) {
      throw Error(
        "NOT_A_GIT_REPO:Selected folder does not contain a .git directory.",
      );
    }
    // Reuse existing workspace entry if the same directory was previously opened
    const existing = await this.registry.list();
    let record: WorkspaceRecord | undefined;
    for (const item of existing) {
      if (item.backend === "local-fs" && item.handle) {
        try {
          if (await item.handle.isSameEntry(handle)) {
            record = item;
            break;
          }
        } catch {}
      }
    }
    const id = record?.id || crypto.randomUUID();
    const nextRecord: WorkspaceRecord = {
      id,
      name: (name || handle.name || "local-repo").trim().slice(0, 80),
      backend: "local-fs",
      lab: false,
      handle,
      permissionMode,
      lastOpenedAt: Date.now(),
    };
    this.id = id;
    this.backend = "local-fs";
    this.httpLayout = undefined;
    this.fs = adapter;
    this.dir = "/";
    this.resetCaches();
    this.commitLimit = 500;
    if (!hasGit && initIfMissing) {
      await git.init({ ...this.ctx, defaultBranch: "main" });
    }
    await this.registry.put(nextRecord);
    return this.snapshot();
  }
  async openHttpRepo(rawUrl: string, name?: string): Promise<Snapshot> {
    const started = performance.now();
    const { baseUrl, manifest } = await fetchHttpManifest(rawUrl, this.fetchImpl);
    const adapter = createHttpFsAdapter(baseUrl, manifest, this.fetchImpl);
    try {
      await adapter.promises.stat("/.git/HEAD");
    } catch {
      throw Error(
        `NOT_A_GIT_REPO:Remote HTTP manifest at ${baseUrl} does not contain .git/HEAD.`,
      );
    }
    const existing = await this.registry.list();
    let record: WorkspaceRecord | undefined;
    for (const item of existing) {
      if (item.backend === "http-fs" && item.httpMount?.url) {
        try {
          if (normalizeHttpRepoUrl(item.httpMount.url) === baseUrl) {
            record = item;
            break;
          }
        } catch {}
      }
    }
    const id = record?.id || crypto.randomUUID();
    const resolvedName = (
      name ||
      record?.name ||
      deriveHttpRepoName(baseUrl, manifest)
    )
      .trim()
      .slice(0, 80);
    const nextRecord: WorkspaceRecord = {
      id,
      name: resolvedName,
      backend: "http-fs",
      lab: false,
      permissionMode: "read",
      httpMount: {
        url: baseUrl,
        layout: manifest.layout,
        revision: manifest.revision,
      },
      lastOpenedAt: Date.now(),
    };
    this.id = id;
    this.backend = "http-fs";
    this.httpLayout = manifest.layout;
    this.fs = adapter;
    this.dir = "/";
    this.resetCaches();
    this.commitLimit = 500;
    await this.registry.put(nextRecord);
    const snap = await this.snapshot();
    log.info("Mounted HTTP repository", {
      id,
      url: baseUrl,
      layout: manifest.layout,
      totalMs: Math.round(performance.now() - started),
      commits: snap.commits.length,
      files: snap.files.length,
    });
    return snap;
  }
  async fetchHttpCatalog(catalogUrl: string): Promise<HttpCatalog> {
    return fetchHttpCatalog(catalogUrl, this.fetchImpl);
  }
  async removeWorkspace(id: string) {
    await this.registry.delete(id);
    return this.list();
  }
  async refresh(commitLimit?: number) {
    this.resetCaches();
    if (this.backend === "http-fs" && typeof (this.fs as HttpFsAdapter)?.reloadManifest === "function") {
      const fresh = await (this.fs as HttpFsAdapter).reloadManifest();
      this.httpLayout = fresh.layout;
      const rec = await this.registry.get(this.id);
      if (rec?.httpMount) {
        await this.registry.put({
          ...rec,
          httpMount: {
            ...rec.httpMount,
            layout: fresh.layout,
            revision: fresh.revision,
          },
        });
      }
    } else {
      this.fs?.clearCache?.();
    }
    if (commitLimit && commitLimit > 0) this.commitLimit = commitLimit;
    return this.snapshot();
  }
  async create(name: string, lab = false, seed = true) {
    if (!name.trim()) throw Error("Name is required");
    this.id = crypto.randomUUID();
    this.backend = "idb";
    this.fs = this.idbFs;
    this.dir = "/repos/" + this.id;
    this.resetCaches();
    this.commitLimit = 500;
    await this.mkdir(this.dir);
    await git.init({ ...this.ctx, defaultBranch: "main" });
    await this.setMeta({
      id: this.id,
      name: name.trim().slice(0, 80),
      backend: "idb",
      lab,
      lastOpenedAt: Date.now(),
    });
    if (seed) {
      await this.write(
        this.joinPath(this.dir, "README.md"),
        "# " + name + "\n\nA local-first Git workspace.\n",
      );
      await git.add({ ...this.ctx, filepath: "README.md" });
      await git.commit({
        ...this.ctx,
        message: "Initialize workspace",
        author,
      });
    }
    return this.snapshot();
  }
  async walk(
    dir = this.dir,
    includeGit = false,
    submodulePaths?: Set<string>,
  ): Promise<string[]> {
    const limit = this.backend === "local-fs" ? 20000 : 5000;
    const paths: string[] = [];
    const hasTypedReaddir = typeof this.p.readdirWithTypes === "function";
    const skipSubmodules = includeGit
      ? new Set<string>()
      : (submodulePaths ?? (await this.getSubmodulePaths()));
    const visit = async (current: string) => {
      if (paths.length >= limit && this.backend === "local-fs") return;
      if (hasTypedReaddir) {
        const entries: { name: string; isDirectory: boolean }[] =
          await this.p.readdirWithTypes(current);
        for (const entry of entries) {
          if (!includeGit && PRUNED_DIRS.has(entry.name)) continue;
          const full = this.joinPath(current, entry.name);
          if (entry.isDirectory) {
            if (!includeGit && skipSubmodules.has(this.relPath(full))) continue;
            await visit(full);
          } else {
            paths.push(this.relPath(full));
            if (paths.length >= limit) {
              if (this.backend === "local-fs") return;
              throw Error("Workspace limit: 5,000 files");
            }
          }
        }
        return;
      }
      for (const name of await this.p.readdir(current)) {
        if (!includeGit && PRUNED_DIRS.has(name)) continue;
        const full = this.joinPath(current, name);
        let stat: any;
        try {
          stat = await this.p.stat(full);
        } catch {
          continue;
        }
        if (stat.isDirectory()) {
          if (!includeGit && skipSubmodules.has(this.relPath(full))) continue;
          await visit(full);
        } else {
          paths.push(this.relPath(full));
          if (paths.length >= limit) {
            if (this.backend === "local-fs") return;
            throw Error("Workspace limit: 5,000 files");
          }
        }
      }
    };
    await visit(dir);
    return paths;
  }
  async oid(ref = "HEAD") {
    return git.resolveRef({ ...this.ctx, ref });
  }
  async clean() {
    const submodulePaths = await this.getSubmodulePaths();
    const statusFilter = (filepath: string) =>
      !PRUNED_DIRS.has(filepath.split("/")[0]) &&
      !this.isInsideSubmodulePath(filepath, submodulePaths);
    const s = await git.statusMatrix({ ...this.ctx, filter: statusFilter });
    if (s.some(([, h, w, i]) => h !== w || w !== i))
      throw Error("Commit your working changes before switching or merging.");
  }
  async validateTrees(commits: Commit[]) {
    const seen = new Set<string>();
    let entries = 0;
    const visit = async (oid: string) => {
      if (seen.has(oid)) return;
      seen.add(oid);
      const { tree } = await git.readTree({ ...this.ctx, oid });
      for (const entry of tree) {
        if (++entries > 100000)
          throw Error(
            "Repository tree complexity exceeds this edition’s limit.",
          );
        safePath(entry.path);
        if (entry.path.includes("/")) throw Error("Invalid tree entry name.");
        if (entry.mode === "120000")
          throw Error(
            "Symbolic links are not supported in this browser workspace.",
          );
        if (entry.type === "tree") await visit(entry.oid);
      }
    };
    for (const commit of commits) {
      const { commit: c } = await git.readCommit({
        ...this.ctx,
        oid: commit.oid,
      });
      await visit(c.tree);
    }
  }
  async snapshot(limit?: number): Promise<Snapshot> {
    const totalStart = performance.now();
    if (limit && limit > 0) this.commitLimit = limit;
    const meta = await this.meta();

    const branchesStart = performance.now();
    const branches = [];
    for (const name of await git.listBranches(this.ctx))
      branches.push({ name, oid: await this.oid(name) });
    const branchesMs = Math.round(performance.now() - branchesStart);

    const tagsStart = performance.now();
    const tags = [];
    for (const name of await git.listTags(this.ctx)) {
      let oid = await this.oid("refs/tags/" + name);
      try {
        oid = (await git.readTag({ ...this.ctx, oid })).tag.object;
      } catch {}
      tags.push({ name, oid });
    }
    const tagsMs = Math.round(performance.now() - tagsStart);

    // Index refs by OID for fast O(1) lookup in detail()
    const refsByOid = new Map<string, string[]>();
    for (const b of branches) {
      const list = refsByOid.get(b.oid) || [];
      list.push(b.name);
      refsByOid.set(b.oid, list);
    }
    for (const t of tags) {
      const list = refsByOid.get(t.oid) || [];
      list.push(t.name);
      refsByOid.set(t.oid, list);
    }
    this.refsByOid = refsByOid;

    let head = "";
    try {
      head = await this.oid();
    } catch {}

    const commitsStart = performance.now();
    const map = new Map<string, Commit>();
    const queue = [
      head,
      ...branches.map((b) => b.oid),
      ...tags.map((t) => t.oid),
    ].filter(Boolean);
    let hasMoreCommits = false;
    while (queue.length) {
      const oid = queue.shift()!;
      if (map.has(oid)) continue;
      if (map.size >= this.commitLimit) {
        hasMoreCommits = true;
        break;
      }
      try {
        const { commit: c } = await git.readCommit({ ...this.ctx, oid });
        map.set(oid, {
          oid,
          message: c.message.trim(),
          parents: c.parent,
          author: c.author.name,
          time: c.author.timestamp,
        });
        queue.push(...c.parent);
      } catch {
        // Shallow clone boundary or unreachable parent
      }
    }
    await this.attachMcsMetadata(map);
    const commitsMs = Math.round(performance.now() - commitsStart);

    const submodulePaths = await this.getSubmodulePaths();
    const statusFilter = (filepath: string) =>
      !PRUNED_DIRS.has(filepath.split("/")[0]) &&
      !this.isInsideSubmodulePath(filepath, submodulePaths);
    let remote = meta.remote;
    if (!remote) {
      try {
        const remotes = await git.listRemotes(this.ctx);
        const origin = remotes.find((r) => r.remote === "origin") || remotes[0];
        if (origin?.url) {
          remote = {
            name: origin.remote,
            url: origin.url,
            viaProxy: this.shouldUseProxy(origin.url),
          };
        }
      } catch {}
    }

    const walkStart = performance.now();
    let files: string[];
    if (this.backend === "http-fs" && this.httpLayout === "git-only") {
      files = [];
      if (head) {
        try {
          const { commit: headCommit } = await git.readCommit({
            ...this.ctx,
            oid: head,
          });
          const entries = await this.readTreeEntries(headCommit.tree);
          files = [...entries.keys()].sort();
        } catch {}
      }
    } else {
      files = await this.walk(this.dir, false, submodulePaths);
    }
    const walkMs = Math.round(performance.now() - walkStart);

    const statusStart = performance.now();
    const status =
      this.backend === "http-fs"
        ? []
        : (
            await git.statusMatrix({ ...this.ctx, filter: statusFilter })
          ).map(([path, head, work, stage]) => ({ path, head, work, stage }));
    const statusMs = Math.round(performance.now() - statusStart);

    const totalMs = Math.round(performance.now() - totalStart);
    const perfData = {
      backend: meta.backend || "idb",
      commits: map.size,
      files: files.length,
      branches: branches.length,
      tags: tags.length,
      branchesMs,
      tagsMs,
      commitsMs,
      walkMs,
      statusMs,
      totalMs,
    };
    if (totalMs > 1000) {
      log.info("Snapshot performance breakdown", perfData);
    } else {
      log.debug("Snapshot performance breakdown", perfData);
    }

    const { handle: _handle, ...safeMeta } = meta;
    return {
      ...safeMeta,
      remote,
      backend: meta.backend || "idb",
      head,
      branch:
        (await git.currentBranch({ ...this.ctx, fullname: false })) ||
        "detached",
      branches,
      tags,
      commits: topo([...map.values()]),
      hasMoreCommits,
      files,
      status,
    };
  }
  private async readTreeEntries(
    treeOid: string,
  ): Promise<Map<string, { oid: string; mode: string; type: string }>> {
    const entries = new Map<
      string,
      { oid: string; mode: string; type: string }
    >();
    if (!treeOid) return entries;
    const visit = async (oid: string, prefix: string) => {
      let tree;
      try {
        ({ tree } = await git.readTree({ ...this.ctx, oid }));
      } catch (e: any) {
        if (
          e?.code === "NotFoundError" ||
          e?.name === "NotFoundError" ||
          e?.code === "ENOENT"
        ) {
          log.warn("Tree object not found locally", { oid, prefix });
          return;
        }
        throw e;
      }
      for (const entry of tree) {
        const fullPath = prefix ? `${prefix}/${entry.path}` : entry.path;
        if (entry.type === "tree") {
          await visit(entry.oid, fullPath);
        } else {
          entries.set(fullPath, {
            oid: entry.oid,
            mode: entry.mode,
            type: entry.type,
          });
        }
      }
    };
    await visit(treeOid, "");
    return entries;
  }
  private async readEntryText(entry?: {
    oid: string;
    mode: string;
    type: string;
  }): Promise<string> {
    if (!entry) return "";
    if (entry.type === "commit" || entry.mode === "160000") {
      return `Submodule commit ${entry.oid}`;
    }
    try {
      const { blob } = await git.readBlob({ ...this.ctx, oid: entry.oid });
      return decode(blob);
    } catch (e: any) {
      if (
        e?.code === "NotFoundError" ||
        e?.name === "NotFoundError" ||
        e?.code === "ENOENT"
      ) {
        return `[Object ${entry.oid.slice(0, 7)} not available locally]`;
      }
      throw e;
    }
  }
  async tree(ref: string): Promise<Record<string, Uint8Array>> {
    if (!ref) return {};
    const result: Record<string, Uint8Array> = Object.create(null);
    const oid = await this.oid(ref);
    const { commit } = await git.readCommit({ ...this.ctx, oid });
    const entries = await this.readTreeEntries(commit.tree);
    for (const [filepath, entry] of entries) {
      if (entry.type === "commit" || entry.mode === "160000") continue;
      try {
        const b = await git.readBlob({ ...this.ctx, oid: entry.oid });
        result[filepath] = b.blob;
      } catch (e: any) {
        if (e?.code === "NotFoundError" || e?.name === "NotFoundError") {
          log.warn("Skipping missing blob in tree", {
            filepath,
            oid: entry.oid,
          });
          continue;
        }
        throw e;
      }
    }
    return result;
  }
  async file(path: string, ref?: string) {
    const started = performance.now();
    safePath(path);
    try {
      const effectiveRef =
        ref ||
        (this.backend === "http-fs" && this.httpLayout === "git-only"
          ? "HEAD"
          : undefined);
      const raw = effectiveRef
        ? (
            await git.readBlob({
              ...this.ctx,
              oid: await this.oid(effectiveRef),
              filepath: path,
            })
          ).blob
        : await this.p.readFile(this.joinPath(this.dir, path));
      const text = decode(raw);
      const elapsedMs = Math.round(performance.now() - started);
      if (elapsedMs > 250) {
        log.info("Slow file read", {
          path,
          ref: ref || "working-tree",
          bytes: raw.byteLength ?? raw.length,
          elapsedMs,
        });
      } else {
        log.debug("File read", {
          path,
          bytes: raw.byteLength ?? raw.length,
          elapsedMs,
        });
      }
      return text;
    } catch (e: any) {
      if (e.code === "ENOENT" || e.code === "NotFoundError") return "";
      throw e;
    }
  }
  async fileAtCommit(
    path: string,
    ref: string,
  ): Promise<{ exists: boolean; content: string }> {
    safePath(path);
    try {
      const oid = await this.oid(ref);
      const { blob } = await git.readBlob({
        ...this.ctx,
        oid,
        filepath: path,
      });
      try {
        return { exists: true, content: decode(blob) };
      } catch {
        return { exists: true, content: "[Binary file — export to inspect]" };
      }
    } catch (e: any) {
      if (
        e?.code === "NotFoundError" ||
        e?.name === "NotFoundError" ||
        e?.code === "ENOENT"
      ) {
        return { exists: false, content: "" };
      }
      throw e;
    }
  }
  private splitBlameLines(text: string): string[] {
    if (!text) return [];
    const normalized = text.replace(/\r\n/g, "\n");
    const raw = normalized.endsWith("\n")
      ? normalized.slice(0, -1)
      : normalized;
    return raw.length === 0 && !normalized ? [] : raw.split("\n");
  }
  private async resolveFileBlobOid(
    treeOid: string,
    parts: string[],
  ): Promise<string | null> {
    let curTree = treeOid;
    const stats = { treesRead: 0 };
    for (let i = 0; i < parts.length; i++) {
      const entries = await this.readTreeSafe(curTree, "", stats);
      const hit = entries.find((e) => e.path === parts[i]);
      if (!hit) return null;
      if (i === parts.length - 1) {
        return hit.type === "blob" ? hit.oid : null;
      }
      if (hit.type !== "tree") return null;
      curTree = hit.oid;
    }
    return null;
  }
  private async computeCommitBlame(
    path: string,
    startOid: string,
  ): Promise<{ lines: string[]; blame: BlameLine[] }> {
    const cacheKey = `${startOid}:${path}`;
    const cached = this.blameCache.get(cacheKey);
    if (cached) return cached;

    const parts = path.split("/").filter(Boolean);
    const { commit: startCommit } = await git.readCommit({
      ...this.ctx,
      oid: startOid,
    });
    const startBlobOid = await this.resolveFileBlobOid(startCommit.tree, parts);
    if (!startBlobOid) {
      return { lines: [], blame: [] };
    }
    const blobCache = new Map<string, string[]>();
    const readLines = async (blobOid: string): Promise<string[]> => {
      const hit = blobCache.get(blobOid);
      if (hit) return hit;
      const { blob } = await git.readBlob({ ...this.ctx, oid: blobOid });
      const lines = this.splitBlameLines(decode(blob));
      blobCache.set(blobOid, lines);
      return lines;
    };

    const targetLines = await readLines(startBlobOid);
    if (!targetLines.length) {
      const empty = { lines: [], blame: [] };
      this.blameCache.set(cacheKey, empty);
      return empty;
    }

    const result: Array<BlameLine | null> = new Array(targetLines.length).fill(
      null,
    );
    const toBlameInfo = (oid: string, commit: any) => ({
      oid,
      author: commit.author?.name || "Unknown",
      time: commit.author?.timestamp || 0,
      message: (commit.message || "").split(/\r?\n/)[0].trim(),
    });
    const assign = (
      targetIdx: number,
      info: { oid: string; author: string; time: number; message: string },
    ) => {
      if (result[targetIdx] === null) {
        result[targetIdx] = { line: targetIdx + 1, ...info };
      }
    };

    type WorkItem = {
      oid: string;
      time: number;
      blobOid: string;
      lineMap: Array<number | null>;
    };
    const queue = new Map<string, WorkItem>();
    queue.set(startOid, {
      oid: startOid,
      time: startCommit.author?.timestamp || 0,
      blobOid: startBlobOid,
      lineMap: targetLines.map((_, idx) => idx),
    });

    const maxSteps = 500;
    let steps = 0;

    while (queue.size > 0 && steps < maxSteps) {
      steps++;
      let current: WorkItem | null = null;
      for (const item of queue.values()) {
        if (!current || item.time > current.time) current = item;
      }
      if (!current) break;
      queue.delete(current.oid);

      let commit: any;
      try {
        ({ commit } = await git.readCommit({ ...this.ctx, oid: current.oid }));
      } catch {
        continue;
      }
      const info = toBlameInfo(current.oid, commit);
      const parents: string[] = commit.parent || [];

      if (!parents.length) {
        for (const tIdx of current.lineMap) {
          if (tIdx !== null) assign(tIdx, info);
        }
        continue;
      }

      // Check parents for identical blob OID first (fast skip without diff)
      const parentEntries: Array<{
        oid: string;
        time: number;
        blobOid: string;
      }> = [];
      let identicalParent: { oid: string; time: number; blobOid: string } | null =
        null;

      for (const pOid of parents) {
        try {
          const { commit: pCommit } = await git.readCommit({
            ...this.ctx,
            oid: pOid,
          });
          const pBlobOid = await this.resolveFileBlobOid(pCommit.tree, parts);
          if (!pBlobOid) continue;
          const entry = {
            oid: pOid,
            time: pCommit.author?.timestamp || 0,
            blobOid: pBlobOid,
          };
          if (pBlobOid === current.blobOid) {
            identicalParent = entry;
            break;
          }
          parentEntries.push(entry);
        } catch {
          // Shallow boundary or missing parent
        }
      }

      if (identicalParent) {
        const existing = queue.get(identicalParent.oid);
        if (existing) {
          for (let i = 0; i < current.lineMap.length; i++) {
            if (current.lineMap[i] !== null && existing.lineMap[i] === null) {
              existing.lineMap[i] = current.lineMap[i];
            }
          }
        } else {
          queue.set(identicalParent.oid, {
            oid: identicalParent.oid,
            time: identicalParent.time,
            blobOid: identicalParent.blobOid,
            lineMap: current.lineMap,
          });
        }
        continue;
      }

      if (!parentEntries.length) {
        for (const tIdx of current.lineMap) {
          if (tIdx !== null) assign(tIdx, info);
        }
        continue;
      }

      const curLines = await readLines(current.blobOid);
      const remaining = [...current.lineMap];

      for (const parent of parentEntries) {
        let hasRemaining = false;
        for (const tIdx of remaining) {
          if (tIdx !== null) {
            hasRemaining = true;
            break;
          }
        }
        if (!hasRemaining) break;

        let pLines: string[];
        try {
          pLines = await readLines(parent.blobOid);
        } catch {
          continue;
        }
        const hunks = diffArrays(pLines, curLines);
        let pIdx = 0;
        let cIdx = 0;
        const nextMap: Array<number | null> = new Array(pLines.length).fill(
          null,
        );
        let transferred = 0;

        for (const hunk of hunks) {
          const count = hunk.count ?? hunk.value.length;
          if (hunk.added) {
            cIdx += count;
          } else if (hunk.removed) {
            pIdx += count;
          } else {
            for (let k = 0; k < count; k++) {
              const tIdx = remaining[cIdx + k];
              if (tIdx !== null) {
                nextMap[pIdx + k] = tIdx;
                remaining[cIdx + k] = null;
                transferred++;
              }
            }
            pIdx += count;
            cIdx += count;
          }
        }

        if (transferred > 0) {
          const existing = queue.get(parent.oid);
          if (existing) {
            for (let i = 0; i < nextMap.length; i++) {
              if (nextMap[i] !== null && existing.lineMap[i] === null) {
                existing.lineMap[i] = nextMap[i];
              }
            }
          } else {
            queue.set(parent.oid, {
              oid: parent.oid,
              time: parent.time,
              blobOid: parent.blobOid,
              lineMap: nextMap,
            });
          }
        }
      }

      // Any line not matched in any parent was introduced by this commit
      for (const tIdx of remaining) {
        if (tIdx !== null) assign(tIdx, info);
      }
    }

    // Fallback for any lines left unattributed if maxSteps was hit
    const fallbackInfo = toBlameInfo(startOid, startCommit);
    const blame: BlameLine[] = result.map((entry, idx) =>
      entry ? entry : { line: idx + 1, ...fallbackInfo },
    );
    const computed = { lines: targetLines, blame };
    if (this.blameCache.size >= 40) {
      const oldest = this.blameCache.keys().next().value;
      if (oldest !== undefined) this.blameCache.delete(oldest);
    }
    this.blameCache.set(cacheKey, computed);
    return computed;
  }
  async blame(
    path: string,
    ref?: string,
    workingContent?: string,
  ): Promise<BlameLine[]> {
    safePath(path);
    let targetOid = "";
    try {
      targetOid = await this.oid(ref || "HEAD");
    } catch {
      targetOid = "";
    }

    if (workingContent !== undefined) {
      const workLines = this.splitBlameLines(workingContent);
      if (!workLines.length) return [];
      const uncommitted = (line: number): BlameLine => ({
        line,
        oid: "",
        author: "Not Committed Yet",
        time: 0,
        message: "Uncommitted local change",
        uncommitted: true,
      });
      if (!targetOid) {
        return workLines.map((_, i) => uncommitted(i + 1));
      }
      const headBlame = await this.computeCommitBlame(path, targetOid);
      if (!headBlame.lines.length) {
        return workLines.map((_, i) => uncommitted(i + 1));
      }
      const hunks = diffArrays(headBlame.lines, workLines);
      const out: BlameLine[] = [];
      let hIdx = 0;
      let wIdx = 0;
      for (const hunk of hunks) {
        const count = hunk.count ?? hunk.value.length;
        if (hunk.added) {
          for (let k = 0; k < count; k++) {
            out.push(uncommitted(wIdx + k + 1));
          }
          wIdx += count;
        } else if (hunk.removed) {
          hIdx += count;
        } else {
          for (let k = 0; k < count; k++) {
            const base = headBlame.blame[hIdx + k];
            out.push(
              base
                ? { ...base, line: wIdx + k + 1 }
                : uncommitted(wIdx + k + 1),
            );
          }
          hIdx += count;
          wIdx += count;
        }
      }
      return out;
    }

    if (!targetOid) return [];
    return (await this.computeCommitBlame(path, targetOid)).blame;
  }
  async save(path: string, text: string) {
    safePath(path);
    if (new TextEncoder().encode(text).length > 1024 * 1024)
      throw Error("Text files are limited to 1 MiB.");
    await this.write(this.joinPath(this.dir, path), text);
    return this.snapshot();
  }
  async remove(path: string) {
    safePath(path);
    await this.p.unlink(this.joinPath(this.dir, path));
    return this.snapshot();
  }
  async stage(path: string) {
    const statusFilter = (filepath: string) =>
      !PRUNED_DIRS.has(filepath.split("/")[0]);
    const paths =
      path === "."
        ? (await git.statusMatrix({ ...this.ctx, filter: statusFilter })).map(
            (x) => x[0],
          )
        : [safePath(path)];
    for (const filepath of paths) {
      if (await this.exists(this.joinPath(this.dir, filepath)))
        await git.add({ ...this.ctx, filepath });
      else await git.remove({ ...this.ctx, filepath });
    }
    return this.snapshot();
  }
  async commit(message: string) {
    if (!message.trim()) throw Error("Commit message is required.");
    if (!(await git.statusMatrix(this.ctx)).some(([, h, , s]) => h !== s))
      throw Error("Stage changes before committing.");
    await git.commit({ ...this.ctx, message: message.trim(), author });
    this.detailCache.clear();
    return this.snapshot();
  }
  async branch(name: string) {
    if (
      !/^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/.test(name) ||
      name.includes("..") ||
      name.includes("//") ||
      name.endsWith("/") ||
      name.endsWith(".lock")
    )
      throw Error("Use a valid Git branch name.");
    await git.branch({ ...this.ctx, ref: name });
    this.detailCache.clear();
    return this.snapshot();
  }
  async checkout(ref: string) {
    await this.clean();
    await git.checkout({ ...this.ctx, ref });
    this.detailCache.clear();
    return this.snapshot();
  }
  async tag(name: string) {
    await git.tag({ ...this.ctx, ref: name });
    this.detailCache.clear();
    return this.snapshot();
  }
  private async readTreeSafe(
    oid: string,
    prefix: string,
    stats: { treesRead: number },
  ): Promise<{ path: string; oid: string; mode: string; type: string }[]> {
    if (!oid) return [];
    stats.treesRead++;
    try {
      const { tree } = await git.readTree({ ...this.ctx, oid });
      return tree;
    } catch (e: any) {
      if (
        e?.code === "NotFoundError" ||
        e?.name === "NotFoundError" ||
        e?.code === "ENOENT"
      ) {
        log.warn("Tree object not found locally", { oid, prefix });
        return [];
      }
      throw e;
    }
  }
  private async diffTrees(
    prevTreeOid: string,
    curTreeOid: string,
    stats: { treesRead: number },
  ): Promise<
    {
      path: string;
      prev?: { oid: string; mode: string; type: string };
      cur?: { oid: string; mode: string; type: string };
    }[]
  > {
    const diffs: {
      path: string;
      prev?: { oid: string; mode: string; type: string };
      cur?: { oid: string; mode: string; type: string };
    }[] = [];

    const visit = async (prevOid: string, curOid: string, prefix: string) => {
      if (prevOid === curOid) return;
      const [prevTree, curTree] = await Promise.all([
        this.readTreeSafe(prevOid, prefix, stats),
        this.readTreeSafe(curOid, prefix, stats),
      ]);
      const prevMap = new Map(prevTree.map((e) => [e.path, e]));
      const curMap = new Map(curTree.map((e) => [e.path, e]));
      const names = new Set([...prevMap.keys(), ...curMap.keys()]);

      const subTasks: Promise<void>[] = [];
      for (const name of names) {
        const p = prevMap.get(name);
        const c = curMap.get(name);
        if (
          p &&
          c &&
          p.oid === c.oid &&
          p.mode === c.mode &&
          p.type === c.type
        ) {
          continue;
        }
        const fullPath = prefix ? `${prefix}/${name}` : name;
        const pIsTree = p?.type === "tree";
        const cIsTree = c?.type === "tree";
        if (pIsTree && cIsTree) {
          subTasks.push(visit(p.oid, c.oid, fullPath));
        } else if (cIsTree) {
          if (p) diffs.push({ path: fullPath, prev: p, cur: undefined });
          subTasks.push(visit("", c.oid, fullPath));
        } else if (pIsTree) {
          if (c) diffs.push({ path: fullPath, prev: undefined, cur: c });
          subTasks.push(visit(p.oid, "", fullPath));
        } else {
          diffs.push({ path: fullPath, prev: p, cur: c });
        }
      }
      if (subTasks.length) {
        await Promise.all(subTasks);
      }
    };

    await visit(prevTreeOid, curTreeOid, "");
    diffs.sort((a, b) => a.path.localeCompare(b.path));
    return diffs;
  }
  private async attachMcsMetadata(commitMap: Map<string, Commit>) {
    if (!commitMap.size) return;
    let entries: Array<{ target: string; note: string }> = [];
    try {
      entries = await git.listNotes({ ...this.ctx, ref: "refs/notes/mcs" });
    } catch {
      return;
    }
    if (!entries.length) return;
    const relevant = entries.filter((e) => commitMap.has(e.target));
    if (!relevant.length) return;
    await Promise.all(
      relevant.map(async ({ target, note }) => {
        const commit = commitMap.get(target);
        if (!commit) return;
        let parsed = this.mcsCache.get(note);
        if (parsed === undefined) {
          try {
            const { blob } = await git.readBlob({ ...this.ctx, oid: note });
            const text = new TextDecoder("utf-8", { fatal: false }).decode(blob);
            parsed = parseMcsHeader(text);
          } catch {
            parsed = null;
          }
          this.mcsCache.set(note, parsed);
        }
        if (parsed) {
          commit.mcs = parsed;
        }
      }),
    );
  }
  private async readNotesForCommit(oid: string): Promise<CommitNote[]> {
    let noteRefs: string[] = [];
    try {
      noteRefs = await git.listRefs({ ...this.ctx, filepath: "refs/notes" });
    } catch {
      return [];
    }
    if (!noteRefs.length) return [];
    noteRefs.sort((a, b) =>
      a === "commits" ? -1 : b === "commits" ? 1 : a.localeCompare(b),
    );
    const notes: CommitNote[] = [];
    for (const name of noteRefs) {
      try {
        const raw = await git.readNote({
          ...this.ctx,
          ref: `refs/notes/${name}`,
          oid,
        });
        let text: string;
        try {
          text = decode(raw);
        } catch {
          text = "[Binary note]";
        }
        if (text.length > 0) {
          notes.push({ ref: name, text });
        }
      } catch (e: any) {
        if (
          e?.code === "NotFoundError" ||
          e?.name === "NotFoundError" ||
          e?.code === "ENOENT"
        ) {
          continue;
        }
        log.warn("Failed to read git note", {
          ref: `refs/notes/${name}`,
          oid: oid.slice(0, 7),
          error: formatError(e),
        });
      }
    }
    return notes;
  }
  private async readReviewNoteForCommit(
    sessionName: string,
    commitOid: string,
  ): Promise<ReviewComment[]> {
    const ref = reviewSessionRef(sessionName);
    try {
      const raw = await git.readNote({ ...this.ctx, ref, oid: commitOid });
      const text = new TextDecoder("utf-8", { fatal: false }).decode(raw);
      return parseReviewNotePayload(text, sessionName, commitOid);
    } catch (e: any) {
      if (
        e?.code === "NotFoundError" ||
        e?.name === "NotFoundError" ||
        e?.code === "ENOENT"
      ) {
        return [];
      }
      throw e;
    }
  }
  async listReviews(): Promise<ReviewData> {
    let entries: string[] = [];
    try {
      entries = await git.listRefs({
        ...this.ctx,
        filepath: "refs/notes/review",
      });
    } catch {
      return { sessions: [], comments: [] };
    }
    const jsonEntries = entries
      .filter((e) => e.endsWith(REVIEW_NOTE_SUFFIX))
      .sort((a, b) => a.localeCompare(b));
    const sessions: ReviewSessionSummary[] = [];
    const comments: ReviewComment[] = [];
    for (const entry of jsonEntries) {
      const name = entry.slice(0, -REVIEW_NOTE_SUFFIX.length);
      const ref = `refs/notes/review/${entry}`;
      let noteEntries: Array<{ target: string; note: string }> = [];
      try {
        noteEntries = await git.listNotes({ ...this.ctx, ref });
      } catch {
        noteEntries = [];
      }
      let sessionCount = 0;
      for (const { target, note } of noteEntries) {
        try {
          const { blob } = await git.readBlob({ ...this.ctx, oid: note });
          const text = new TextDecoder("utf-8", { fatal: false }).decode(blob);
          const parsed = parseReviewNotePayload(text, name, target);
          sessionCount += parsed.length;
          comments.push(...parsed);
        } catch (err) {
          log.warn("Failed to parse review note blob", {
            ref,
            target: target.slice(0, 7),
            error: formatError(err),
          });
        }
      }
      sessions.push({ name, ref, commentCount: sessionCount });
    }
    comments.sort((a, b) => a.createdAt - b.createdAt);
    return { sessions, comments };
  }
  async startReviewSession(rawName: string): Promise<ReviewData> {
    const session = normalizeReviewSessionName(rawName);
    const ref = reviewSessionRef(session);
    let existing = false;
    try {
      await git.resolveRef({ ...this.ctx, ref });
      existing = true;
    } catch {
      existing = false;
    }
    if (!existing) {
      let headOid = "";
      try {
        headOid = await this.oid("HEAD");
      } catch {
        headOid = "";
      }
      if (!headOid) {
        throw Error("Create at least one commit before starting a review session.");
      }
      const note = serializeReviewNotePayload(session, headOid, []);
      await git.addNote({
        ...this.ctx,
        ref,
        oid: headOid,
        note,
        force: true,
        author,
      });
      this.resetCaches();
    }
    return this.listReviews();
  }
  async addReviewComment(input: {
    session: string;
    commitOid?: string;
    path: string;
    startLine: number;
    startColumn: number;
    endLine: number;
    endColumn: number;
    side?: ReviewCommentSide;
    selectedText?: string;
    body: string;
  }): Promise<ReviewData> {
    const session = normalizeReviewSessionName(input.session);
    const body = (input.body || "").trim();
    if (!body) throw Error("Enter a review comment.");
    const filePath = (input.path || "").trim();
    if (!filePath) throw Error("Select a file to annotate.");
    const commitOid = await this.oid(input.commitOid || "HEAD");
    const ref = reviewSessionRef(session);
    const existing = await this.readReviewNoteForCommit(session, commitOid);
    const startLine = Math.max(1, Math.floor(Number(input.startLine) || 1));
    const startColumn = Math.max(1, Math.floor(Number(input.startColumn) || 1));
    const endLine = Math.max(
      startLine,
      Math.floor(Number(input.endLine) || startLine),
    );
    const endColumn = Math.max(
      1,
      Math.floor(Number(input.endColumn) || startColumn),
    );
    const side: ReviewCommentSide =
      input.side === "original" ? "original" : "modified";
    const comment: ReviewComment = {
      id: crypto.randomUUID(),
      session,
      commitOid,
      path: filePath,
      startLine,
      startColumn,
      endLine,
      endColumn,
      side,
      selectedText: input.selectedText
        ? input.selectedText.slice(0, 400)
        : undefined,
      body,
      author: author.name,
      createdAt: Date.now(),
    };
    const next = [...existing, comment];
    await git.addNote({
      ...this.ctx,
      ref,
      oid: commitOid,
      note: serializeReviewNotePayload(session, commitOid, next),
      force: true,
      author,
    });
    this.resetCaches();
    return this.listReviews();
  }
  async updateReviewComment(input: {
    session: string;
    commitOid: string;
    commentId: string;
    body: string;
  }): Promise<ReviewData> {
    const session = normalizeReviewSessionName(input.session);
    const body = (input.body || "").trim();
    if (!body) throw Error("Review comment cannot be empty.");
    const commitOid = await this.oid(input.commitOid);
    const ref = reviewSessionRef(session);
    const existing = await this.readReviewNoteForCommit(session, commitOid);
    let found = false;
    const next = existing.map((c) => {
      if (c.id !== input.commentId) return c;
      found = true;
      return { ...c, body, updatedAt: Date.now() };
    });
    if (!found) throw Error("Review comment not found.");
    await git.addNote({
      ...this.ctx,
      ref,
      oid: commitOid,
      note: serializeReviewNotePayload(session, commitOid, next),
      force: true,
      author,
    });
    this.resetCaches();
    return this.listReviews();
  }
  async deleteReviewComment(input: {
    session: string;
    commitOid: string;
    commentId: string;
  }): Promise<ReviewData> {
    const session = normalizeReviewSessionName(input.session);
    const commitOid = await this.oid(input.commitOid);
    const ref = reviewSessionRef(session);
    const existing = await this.readReviewNoteForCommit(session, commitOid);
    const next = existing.filter((c) => c.id !== input.commentId);
    if (next.length === existing.length) {
      throw Error("Review comment not found.");
    }
    await git.addNote({
      ...this.ctx,
      ref,
      oid: commitOid,
      note: serializeReviewNotePayload(session, commitOid, next),
      force: true,
      author,
    });
    this.resetCaches();
    return this.listReviews();
  }
  async recollectReview(input: {
    session: string;
    targetCommitOid?: string;
    targetRev?: string;
    forkSession?: string;
    dryRun?: boolean;
  }) {
    const sourceSession = normalizeReviewSessionName(input.session);
    const sourceRef = reviewSessionRef(sourceSession);
    const forkRaw = (input.forkSession || "").trim();
    const forked = Boolean(forkRaw);
    const targetSession = forked
      ? normalizeReviewSessionName(forkRaw)
      : sourceSession;
    if (forked && targetSession === sourceSession) {
      throw Error(
        `Fork session name "${targetSession}" must differ from source session "${sourceSession}".`,
      );
    }
    const targetRef = reviewSessionRef(targetSession);
    const targetCommitOid = await this.oid(
      input.targetCommitOid || input.targetRev || "HEAD",
    );

    let targetParentOid = "";
    try {
      const { commit } = await git.readCommit({
        ...this.ctx,
        oid: targetCommitOid,
      });
      targetParentOid = commit.parent[0] || "";
    } catch {}

    const allData = await this.listReviews();
    const sourceComments = allData.comments
      .filter((c) => c.session === sourceSession)
      .sort((a, b) => a.createdAt - b.createdAt);

    const blobCache = new Map<string, string | null>();
    const keptComments: ReviewComment[] = [];
    const outcomes = [];
    let unchangedCount = 0;
    let relocatedCount = 0;
    let droppedCount = 0;

    for (const c of sourceComments) {
      const cacheKey = `${c.side}:${c.path}`;
      let content: string | null = null;
      if (blobCache.has(cacheKey)) {
        content = blobCache.get(cacheKey) ?? null;
      } else {
        const lookupOid =
          c.side === "original" ? targetParentOid : targetCommitOid;
        if (lookupOid) {
          const res = await this.fileAtCommit(c.path, lookupOid);
          content = res.exists ? res.content : null;
        }
        blobCache.set(cacheKey, content);
      }
      const { kept, outcome } = screenCommentForTarget(
        c,
        targetCommitOid,
        targetSession,
        content,
      );
      if (outcome.status === "unchanged") unchangedCount++;
      else if (outcome.status === "relocated") relocatedCount++;
      else droppedCount++;
      if (kept) keptComments.push(kept);
      outcomes.push(outcome);
    }

    let existingTargetNotes: { target: string }[] = [];
    try {
      existingTargetNotes = await git.listNotes({ ...this.ctx, ref: targetRef });
    } catch {}
    const removedNoteCommits = Array.from(
      new Set(
        existingTargetNotes
          .map((n) => n.target)
          .filter((oid) => oid !== targetCommitOid),
      ),
    ).sort();

    if (!input.dryRun) {
      await git.addNote({
        ...this.ctx,
        ref: targetRef,
        oid: targetCommitOid,
        note: serializeReviewNotePayload(
          targetSession,
          targetCommitOid,
          keptComments,
        ),
        force: true,
        author,
      });
      for (const otherOid of removedNoteCommits) {
        try {
          await git.removeNote({
            ...this.ctx,
            ref: targetRef,
            oid: otherOid,
            author,
          });
        } catch {}
      }
      this.resetCaches();
    }

    const reviewData = await this.listReviews();
    return {
      report: {
        sourceSession,
        targetSession,
        targetCommitOid,
        forked,
        dryRun: Boolean(input.dryRun),
        totalComments: sourceComments.length,
        keptCount: unchangedCount + relocatedCount,
        unchangedCount,
        relocatedCount,
        droppedCount,
        removedNoteCommits,
        outcomes,
      },
      reviewData,
    };
  }
  async detail(ref: string, compare?: string): Promise<Detail> {
    const totalStart = performance.now();
    const oid = await this.oid(ref);
    const cacheKey = `${oid}:${compare || ""}`;
    const cached = this.detailCache.get(cacheKey);
    if (cached) {
      log.debug("Commit detail cache hit", {
        oid: oid.slice(0, 7),
        compare: compare?.slice(0, 7) || null,
        changed: cached.changed.length,
        totalMs: Math.round(performance.now() - totalStart),
      });
      return cached;
    }

    const { commit } = await git.readCommit({ ...this.ctx, oid });
    let prevTreeOid = "";
    const prevRef = compare || commit.parent[0] || "";
    if (prevRef) {
      try {
        const prevOid = await this.oid(prevRef);
        const { commit: prevCommit } = await git.readCommit({
          ...this.ctx,
          oid: prevOid,
        });
        prevTreeOid = prevCommit.tree;
      } catch (e: any) {
        if (
          e?.code === "NotFoundError" ||
          e?.name === "NotFoundError" ||
          e?.code === "ENOENT"
        ) {
          log.warn("Comparison commit not found locally (shallow boundary)", {
            ref,
            prevRef,
          });
        } else {
          throw e;
        }
      }
    }

    const treeStart = performance.now();
    const stats = { treesRead: 0 };
    const diffs = await this.diffTrees(prevTreeOid, commit.tree, stats);
    const treeDiffMs = Math.round(performance.now() - treeStart);

    const blobsStart = performance.now();
    const changed = await Promise.all(
      diffs.map(async ({ path, prev, cur }) => {
        let before = "";
        let after = "";
        try {
          [before, after] = await Promise.all([
            this.readEntryText(prev),
            this.readEntryText(cur),
          ]);
        } catch {
          before = "[Binary file]";
          after = "[Binary file changed — export to inspect]";
        }
        return { path, before, after };
      }),
    );
    const blobsMs = Math.round(performance.now() - blobsStart);

    let refs: string[];
    if (this.refsByOid) {
      refs = [...(this.refsByOid.get(oid) || [])];
    } else {
      refs = [];
      for (const name of await git.listBranches(this.ctx)) {
        try {
          if ((await this.oid(name)) === oid) refs.push(name);
        } catch {}
      }
      for (const name of await git.listTags(this.ctx)) {
        try {
          let tagOid = await this.oid("refs/tags/" + name);
          try {
            tagOid = (await git.readTag({ ...this.ctx, oid: tagOid })).tag.object;
          } catch {}
          if (tagOid === oid) refs.push(name);
        } catch {}
      }
    }

    const notes = compare ? [] : await this.readNotesForCommit(oid);

    const result: Detail = {
      files: changed.map((c) => c.path),
      changed,
      refs,
      notes,
    };

    // Keep LRU cache bounded
    if (this.detailCache.size >= 50) {
      const oldestKey = this.detailCache.keys().next().value;
      if (oldestKey !== undefined) this.detailCache.delete(oldestKey);
    }
    this.detailCache.set(cacheKey, result);

    const totalMs = Math.round(performance.now() - totalStart);
    const perfData = {
      oid: oid.slice(0, 7),
      compare: compare?.slice(0, 7) || null,
      treesRead: stats.treesRead,
      changed: changed.length,
      treeDiffMs,
      blobsMs,
      totalMs,
    };
    if (totalMs > 500) {
      log.info("Commit detail performance breakdown", perfData);
    } else {
      log.debug("Commit detail performance breakdown", perfData);
    }
    return result;
  }
  async filterCommitsByPath(prefix: string, oids?: string[]): Promise<string[]> {
    const normalized = (prefix || "").trim().replace(/^\/+|\/+$/g, "");
    const targetOids = oids && oids.length ? oids : (await this.snapshot()).commits.map((c) => c.oid);
    if (!normalized) return targetOids;

    const parts = normalized.split("/").filter(Boolean);
    if (!parts.length) return targetOids;

    const commitCache = new Map<string, { tree: string; parent: string[] } | null>();
    const treeCache = new Map<string, { path: string; oid: string; mode: string; type: string }[]>();
    const sigCache = new Map<string, string | null>();

    const getCommit = async (oid: string) => {
      if (commitCache.has(oid)) return commitCache.get(oid)!;
      try {
        const { commit } = await git.readCommit({ ...this.ctx, oid });
        const info = { tree: commit.tree, parent: commit.parent };
        commitCache.set(oid, info);
        return info;
      } catch {
        commitCache.set(oid, null);
        return null;
      }
    };

    const getTree = async (oid: string) => {
      if (!oid) return [];
      const cached = treeCache.get(oid);
      if (cached) return cached;
      try {
        const { tree } = await git.readTree({ ...this.ctx, oid });
        treeCache.set(oid, tree);
        return tree;
      } catch {
        treeCache.set(oid, []);
        return [];
      }
    };

    const resolveSignature = async (rootTreeOid: string): Promise<string | null> => {
      if (!rootTreeOid) return null;
      if (sigCache.has(rootTreeOid)) return sigCache.get(rootTreeOid)!;
      let currentTreeOid = rootTreeOid;
      for (let i = 0; i < parts.length - 1; i++) {
        const entries = await getTree(currentTreeOid);
        const next = entries.find((e) => e.path === parts[i] && e.type === "tree");
        if (!next) {
          sigCache.set(rootTreeOid, null);
          return null;
        }
        currentTreeOid = next.oid;
      }
      const last = parts[parts.length - 1];
      const entries = await getTree(currentTreeOid);
      const exact = entries.find((e) => e.path === last);
      if (exact) {
        const sig = `${exact.type}:${exact.oid}`;
        sigCache.set(rootTreeOid, sig);
        return sig;
      }
      const partial = entries
        .filter((e) => e.path.startsWith(last))
        .sort((a, b) => a.path.localeCompare(b.path));
      if (!partial.length) {
        sigCache.set(rootTreeOid, null);
        return null;
      }
      const sig = partial.map((e) => `${e.path}:${e.type}:${e.oid}`).join("|");
      sigCache.set(rootTreeOid, sig);
      return sig;
    };

    const matched: string[] = [];
    for (const oid of targetOids) {
      const info = await getCommit(oid);
      if (!info) continue;
      const curSig = await resolveSignature(info.tree);
      if (!info.parent.length) {
        if (curSig !== null) matched.push(oid);
        continue;
      }
      const parentSigs = await Promise.all(
        info.parent.map(async (pOid) => {
          const pInfo = await getCommit(pOid);
          return pInfo ? resolveSignature(pInfo.tree) : null;
        }),
      );
      // Git TREESAME semantics: include if signature differs from all parents
      if (parentSigs.every((pSig) => pSig !== curSig)) {
        matched.push(oid);
      }
    }
    return matched;
  }
  async compareBranches(
    baseBranch: string,
    compareBranch: string,
  ): Promise<BranchComparison> {
    const baseOid = await this.oid(baseBranch);
    const compareOid = await this.oid(compareBranch);
    let mergeBase: string | null = null;
    try {
      const bases = await git.findMergeBase({
        ...this.ctx,
        oids: [baseOid, compareOid],
      });
      mergeBase = bases[0] || null;
    } catch {
      mergeBase = null;
    }

    const walkReachable = async (startOid: string) => {
      const visited = new Map<string, Commit>();
      const queue = [startOid];
      while (queue.length && visited.size < this.commitLimit) {
        const oid = queue.shift()!;
        if (visited.has(oid)) continue;
        try {
          const { commit: c } = await git.readCommit({ ...this.ctx, oid });
          visited.set(oid, {
            oid,
            message: c.message.trim(),
            parents: c.parent,
            author: c.author.name,
            time: c.author.timestamp,
          });
          queue.push(...c.parent);
        } catch {
          // Shallow boundary
        }
      }
      return visited;
    };

    const [baseMap, compareMap] = await Promise.all([
      walkReachable(baseOid),
      walkReachable(compareOid),
    ]);

    const aheadOids: string[] = [];
    const behindOids: string[] = [];
    const combined = new Map<string, Commit>();

    for (const [oid, commit] of compareMap) {
      if (!baseMap.has(oid)) {
        aheadOids.push(oid);
        combined.set(oid, commit);
      }
    }
    for (const [oid, commit] of baseMap) {
      if (!compareMap.has(oid)) {
        behindOids.push(oid);
        combined.set(oid, commit);
      }
    }
    if (mergeBase) {
      const mbCommit = baseMap.get(mergeBase) || compareMap.get(mergeBase);
      if (mbCommit) combined.set(mergeBase, mbCommit);
    } else if (baseOid === compareOid) {
      const sameCommit = baseMap.get(baseOid);
      if (sameCommit) combined.set(baseOid, sameCommit);
    }

    await this.attachMcsMetadata(combined);

    return {
      base: baseBranch,
      compare: compareBranch,
      baseOid,
      compareOid,
      mergeBase,
      aheadOids,
      behindOids,
      commits: topo([...combined.values()]),
    };
  }
  async merge(target: string, kind: "merge" | "cherry-pick" = "merge") {
    await this.clean();
    const branch = await git.currentBranch({ ...this.ctx, fullname: false });
    if (!branch) throw Error("Check out a branch first.");
    const ours = await this.oid(),
      theirs = await this.oid(target);
    if (ours === theirs) throw Error("Already at this commit.");
    let base = "";
    if (kind === "merge") {
      const bases = await git.findMergeBase({
        ...this.ctx,
        oids: [ours, theirs],
      });
      if (bases.length !== 1)
        throw Error("Only histories with one common merge base are supported.");
      base = bases[0];
      if (base === theirs) return this.snapshot();
      if (base === ours) {
        await git.writeRef({
          ...this.ctx,
          ref: "refs/heads/" + branch,
          value: theirs,
          force: true,
        });
        await git.checkout({ ...this.ctx, ref: branch, force: true });
        return this.snapshot();
      }
    } else {
      const c = (await git.readCommit({ ...this.ctx, oid: theirs })).commit;
      if (c.parent.length !== 1)
        throw Error("Cherry-pick supports single-parent commits only.");
      base = c.parent[0];
    }
    const [b, o, t] = await Promise.all([
      this.tree(base),
      this.tree(ours),
      this.tree(theirs),
    ]);
    const changes: Record<string, string | null> = Object.create(null);
    const conflictPaths: string[] = [];
    for (const path of new Set([
      ...Object.keys(b),
      ...Object.keys(o),
      ...Object.keys(t),
    ])) {
      if (
        String(o[path]) === String(t[path]) ||
        String(b[path]) === String(t[path])
      )
        continue;
      const baseText = b[path] ? decode(b[path]) : null,
        our = o[path] ? decode(o[path]) : null,
        their = t[path] ? decode(t[path]) : null;
      const merged = mergeText(baseText, our, their);
      changes[path] = merged.result;
      if (!merged.clean) conflictPaths.push(path);
    }
    if (conflictPaths.length) {
      throw Error(
        `Automatic ${kind} failed due to conflicts in: ${conflictPaths.join(", ")}.`,
      );
    }
    const message =
      kind === "merge"
        ? `Merge ${target} into ${branch}`
        : (
            await git.readCommit({ ...this.ctx, oid: theirs })
          ).commit.message.trim();
    for (const [path, text] of Object.entries(changes)) {
      safePath(path);
      if (text === null) {
        if (await this.exists(this.joinPath(this.dir, path)))
          await this.p.unlink(this.joinPath(this.dir, path));
        await git.remove({ ...this.ctx, filepath: path });
      } else {
        await this.write(this.joinPath(this.dir, path), text);
        await git.add({ ...this.ctx, filepath: path });
      }
    }
    await git.commit({
      ...this.ctx,
      message,
      author,
      parent: kind === "merge" ? [ours, theirs] : [ours],
    });
    return this.snapshot();
  }
  async export() {
    const files: Record<string, Uint8Array> = Object.create(null);
    let size = 0;
    for (const path of await this.walk(this.dir, true)) {
      const content = new Uint8Array(
        await this.p.readFile(this.joinPath(this.dir, path)),
      );
      size += content.length;
      if (size > 25 * 1024 * 1024)
        throw Error("Backup limit is 25 MiB uncompressed.");
      files["repository/" + path] = content;
    }
    files["gitscope-backup.json"] = strToU8(
      JSON.stringify({ format: "gitscope", version: 1 }),
    );
    return zipSync(files);
  }
  async import(bytes: Uint8Array, name: string) {
    if (bytes.length > 25 * 1024 * 1024) throw Error("ZIP limit is 25 MiB.");
    let size = 0,
      count = 0;
    const files = unzipSync(bytes, {
      filter: (f) => {
        size += f.originalSize;
        if (size > 25 * 1024 * 1024 || ++count > 5000)
          throw Error("Archive exceeds 25 MiB or 5,000 entries.");
        return true;
      },
    });
    const names = Object.keys(files).filter((p) => !p.endsWith("/"));
    const head = names.find((p) => p.endsWith(".git/HEAD"));
    if (!head)
      throw Error(
        "ZIP must contain a .git directory. A GitHub source ZIP has no history.",
      );
    const prefix = head.slice(0, -".git/HEAD".length);
    const prepared = [];
    for (const path of names) {
      if (path === "gitscope-backup.json") continue;
      if (!path.startsWith(prefix))
        throw Error("Archive contains files outside repository root.");
      const rel = path.slice(prefix.length);
      if (
        !rel ||
        rel.startsWith("/") ||
        rel.includes("\\") ||
        rel.includes("\0") ||
        rel.split("/").some((p) => p === ".." || p === "." || !p)
      )
        throw Error("Unsafe archive path.");
      prepared.push([rel, files[path]] as const);
    }
    const previous = this.id;
    await this.create(name, false, false);
    try {
      for (const [path, bytes] of prepared)
        await this.write(this.joinPath(this.dir, path), bytes);
      const snap = await this.snapshot();
      await this.validateTrees(snap.commits);
      return snap;
    } catch (e) {
      await this.registry.delete(this.id);
      try {
        await this.idbFs.promises.unlink("/meta-" + this.id + ".json");
      } catch {}
      if (previous) await this.open(previous);
      throw e;
    }
  }
  async demo() {
    await this.create("atlas-web", true, false);
    const put = async (path: string, text: string, message: string) => {
      await this.save(path, text);
      await this.stage(".");
      await this.commit(message);
    };
    await put(
      "README.md",
      "# Atlas\n\nA lightweight workspace for curious teams.\n",
      "Initialize Atlas workspace",
    );
    await put(
      "src/config.ts",
      'export const config = {\n  theme: "system",\n  sidebar: true,\n  version: "1.0.0",\n};\n',
      "Add application configuration",
    );
    await put(
      "src/search.ts",
      "export function search(items: string[], query: string) {\n  return items.filter(item => item.includes(query));\n}\n",
      "Implement search utility",
    );
    await this.tag("v1.0.0");
    await this.branch("feature/dark-mode");
    await this.checkout("feature/dark-mode");
    await put(
      "src/config.ts",
      'export const config = {\n  theme: "dark",\n  sidebar: true,\n  version: "1.0.0",\n};\n',
      "Introduce dark mode preference",
    );
    await put(
      "src/theme.css",
      ":root {\n  color-scheme: dark;\n  --canvas: #101319;\n  --accent: #b5f477;\n}\n",
      "Define midnight theme tokens",
    );
    await this.checkout("main");
    await put(
      "src/config.ts",
      'export const config = {\n  theme: "light",\n  sidebar: true,\n  version: "1.0.0",\n};\n',
      "Set light theme as default",
    );
    await this.branch("fix/search");
    await this.checkout("fix/search");
    await put(
      "src/search.ts",
      "export function search(items: string[], query: string) {\n  return items.filter(item => item.toLowerCase().includes(query.toLowerCase()));\n}\n",
      "Make search case insensitive",
    );
    await this.checkout("main");
    await this.branch("docs/getting-started");
    await this.checkout("docs/getting-started");
    await put(
      "docs/guide.md",
      "# Getting started\n\n1. Open your workspace.\n2. Pick a theme.\n3. Find something worth building.\n",
      "Write getting started guide",
    );
    await this.checkout("main");
    return this.snapshot();
  }
  async terminal(input: string) {
    const tokens = tokenize(input);
    const [first, ...restTokens] = tokens;
    if (!first || first === "help")
      return 'Supported: status, log, add <path|.>, commit -m "message", branch [name], checkout <branch>, merge <branch>, cherry-pick <oid>, tag <name>, notes <show|add -m "note"|remove> [ref], submodule <status|init|sync|update|add|deinit>. Leading "git" is optional. No system shell, network, reset or push.';
    const supportedBareOps = new Set([
      "status",
      "log",
      "branch",
      "checkout",
      "add",
      "commit",
      "merge",
      "cherry-pick",
      "tag",
      "notes",
      "submodule",
    ]);
    let op: string | undefined;
    let args: string[];
    if (first === "git") {
      [op, ...args] = restTokens;
      if (op === "help") {
        return 'Supported: status, log, add <path|.>, commit -m "message", branch [name], checkout <branch>, merge <branch>, cherry-pick <oid>, tag <name>, notes <show|add -m "note"|remove> [ref], submodule <status|init|sync|update|add|deinit>. Leading "git" is optional. No system shell, network, reset or push.';
      }
    } else if (supportedBareOps.has(first)) {
      op = first;
      args = restTokens;
    } else {
      throw Error("Only supported git commands are available. Type help.");
    }
    switch (op) {
      case "status":
        return (
          (await this.snapshot()).status
            .filter((s) => s.head !== s.work || s.work !== s.stage)
            .map(
              (s) => `${s.head !== s.stage ? "staged" : "unstaged"}  ${s.path}`,
            )
            .join("\n") || "Working tree clean"
        );
      case "log":
        return (await this.snapshot()).commits
          .map((c) => c.oid.slice(0, 7) + " " + c.message)
          .join("\n");
      case "branch":
        if (!args[0])
          return (await this.snapshot()).branches.map((b) => b.name).join("\n");
        await this.branch(args[0]);
        break;
      case "checkout":
        await this.checkout(args[0]);
        break;
      case "add":
        await this.stage(args[0]);
        break;
      case "commit":
        if (args[0] !== "-m" || !args[1])
          throw Error('Use git commit -m "message"');
        await this.commit(args.slice(1).join(" "));
        break;
      case "merge":
        await this.merge(args[0]);
        break;
      case "cherry-pick":
        await this.merge(args[0], "cherry-pick");
        break;
      case "tag":
        await this.tag(args[0]);
        break;
      case "notes": {
        let noteRef: string | undefined;
        const rest = [...args];
        if (rest[0]?.startsWith("--ref=")) {
          const rawRef = rest.shift()!.slice("--ref=".length).trim();
          if (rawRef) {
            noteRef = rawRef.startsWith("refs/notes/")
              ? rawRef
              : `refs/notes/${rawRef}`;
          }
        } else if (rest[0] === "--ref" && rest[1]) {
          rest.shift();
          const rawRef = rest.shift()!.trim();
          if (rawRef) {
            noteRef = rawRef.startsWith("refs/notes/")
              ? rawRef
              : `refs/notes/${rawRef}`;
          }
        }
        const sub = rest[0] || "show";
        if (sub === "show") {
          const targetOid = await this.oid(rest[1] || "HEAD");
          if (noteRef) {
            const raw = await git.readNote({
              ...this.ctx,
              ref: noteRef,
              oid: targetOid,
            });
            return decode(raw);
          }
          const notes = await this.readNotesForCommit(targetOid);
          return notes.length
            ? notes.map((n) => n.text).join("\n\n")
            : "No notes found for commit.";
        }
        if (sub === "add") {
          if (rest[1] !== "-m" || !rest[2])
            throw Error('Use git notes [--ref=<name>] add -m "note" [ref]');
          const targetOid = await this.oid(rest[3] || "HEAD");
          await git.addNote({
            ...this.ctx,
            ...(noteRef ? { ref: noteRef } : {}),
            oid: targetOid,
            note: rest[2],
            force: true,
            author,
          });
          this.resetCaches();
          break;
        }
        if (sub === "remove") {
          const targetOid = await this.oid(rest[1] || "HEAD");
          await git.removeNote({
            ...this.ctx,
            ...(noteRef ? { ref: noteRef } : {}),
            oid: targetOid,
            author,
          });
          this.resetCaches();
          break;
        }
        throw Error('Use git notes [--ref=<name>] <show|add -m "note"|remove> [ref]');
      }
      case "submodule": {
        const sub = args[0] || "status";
        const rest = args.slice(1);
        if (sub === "status") {
          const recursive = rest.includes("--recursive");
          const snap = await this.listSubmodules();
          const list = recursive
            ? snap.submodules
            : snap.submodules.filter((s) => s.depth === 0);
          if (!list.length) {
            return "No submodules configured.";
          }
          return list
            .map((sm) => {
              const prefix = !sm.initialized
                ? "-"
                : sm.status === "modified" || sm.status === "dirty"
                  ? "+"
                  : " ";
              const oid =
                sm.checkedOutOid || sm.recordedOid || "0000000000000000000000000000000000000000";
              const branchInfo = sm.checkedOutBranch
                ? ` (${sm.checkedOutBranch})`
                : sm.branch
                  ? ` (${sm.branch})`
                  : "";
              const dirtyInfo = sm.dirty ? " [dirty]" : "";
              return `${prefix}${oid} ${sm.fullPath}${branchInfo}${dirtyInfo}`;
            })
            .join("\n");
        }
        if (sub === "init") {
          const target = rest.find((a) => !a.startsWith("-"));
          const snap = await this.initSubmodule(target);
          return `Initialized ${snap.submodules.filter((s) => s.configured).length} submodule(s).`;
        }
        if (sub === "sync") {
          const recursive = rest.includes("--recursive");
          const target = rest.find((a) => !a.startsWith("-"));
          const snap = await this.syncSubmodule(target, { recursive });
          return `Synced ${snap.submodules.length} submodule(s).`;
        }
        if (sub === "update") {
          const init = rest.includes("--init");
          const remote = rest.includes("--remote");
          const recursive = rest.includes("--recursive");
          const target = rest.find((a) => !a.startsWith("-"));
          const snap = await this.updateSubmodule({
            nameOrPath: target,
            init,
            remote,
            recursive,
          });
          return `Updated submodules (${snap.submodules.filter((s) => s.initialized).length}/${snap.submodules.length} initialized).`;
        }
        if (sub === "add") {
          let branch: string | undefined;
          const positional: string[] = [];
          for (let i = 0; i < rest.length; i++) {
            if ((rest[i] === "-b" || rest[i] === "--branch") && rest[i + 1]) {
              branch = rest[++i];
            } else if (!rest[i].startsWith("-")) {
              positional.push(rest[i]);
            }
          }
          const url = positional[0];
          if (!url) {
            throw Error("Use git submodule add [-b <branch>] <url> [path]");
          }
          const path = positional[1];
          await this.addSubmodule({ url, path, branch, clone: true });
          return `Added submodule ${path || deriveSubmodulePathFromUrl(url)}.`;
        }
        if (sub === "deinit") {
          const target = rest.find((a) => !a.startsWith("-"));
          if (!target) {
            throw Error("Use git submodule deinit <path>");
          }
          await this.removeSubmodule(target, { removeFiles: true });
          return `Removed submodule ${target}.`;
        }
        throw Error(
          "Use git submodule <status|init|sync|update [--init] [--remote]|add [-b <branch>] <url> [path]|deinit <path>>",
        );
      }
      default:
        throw Error(
          "Unsupported command. Type help for the supported commands.",
        );
    }
    return "Done. Repository updated.";
  }
  private async resolveHooksDir(): Promise<{
    absDir: string;
    displayPath: string;
    configuredHooksPath?: string;
    isCustomPath: boolean;
  }> {
    let configured = "";
    try {
      const val = await git.getConfig({
        fs: this.fs,
        dir: this.dir,
        path: "core.hooksPath",
      });
      if (typeof val === "string") configured = val.trim();
    } catch {
      // ignore unset config
    }
    if (configured) {
      const normalized = configured.replace(/^\.\/+/, "").replace(/\/+$/, "");
      if (
        normalized &&
        !normalized.startsWith("/") &&
        !normalized.includes("\\") &&
        !normalized.split("/").some((p) => !p || p === "." || p === "..")
      ) {
        return {
          absDir: this.joinPath(this.dir, normalized),
          displayPath: normalized,
          configuredHooksPath: configured,
          isCustomPath: true,
        };
      }
      return {
        absDir: this.joinPath(this.dir, ".git/hooks"),
        displayPath: configured,
        configuredHooksPath: configured,
        isCustomPath: true,
      };
    }
    return {
      absDir: this.joinPath(this.dir, ".git/hooks"),
      displayPath: ".git/hooks",
      isCustomPath: false,
    };
  }

  private async readHookText(filePath: string): Promise<string | null> {
    try {
      const raw = await this.p.readFile(filePath);
      return new TextDecoder().decode(raw);
    } catch {
      return null;
    }
  }

  async listHooks(): Promise<GitHooksSnapshot> {
    const { absDir, displayPath, configuredHooksPath, isCustomPath } =
      await this.resolveHooksDir();
    let entries: string[] = [];
    try {
      entries = (await this.p.readdir(absDir)) as string[];
    } catch {
      entries = [];
    }
    const entrySet = new Set(entries);
    const knownNames = new Set<string>(STANDARD_GIT_HOOKS.map((h) => h.name));
    const discoveredCustom: string[] = [];
    for (const entry of entries) {
      if (entry.startsWith(".")) continue;
      let base = entry;
      if (base.endsWith(".sample")) base = base.slice(0, -".sample".length);
      else if (base.endsWith(".disabled"))
        base = base.slice(0, -".disabled".length);
      if (!base || knownNames.has(base)) continue;
      try {
        validateHookName(base);
        if (!discoveredCustom.includes(base)) discoveredCustom.push(base);
      } catch {
        // Ignore non-hook filenames
      }
    }
    discoveredCustom.sort();

    const orderedNames = [
      ...STANDARD_GIT_HOOKS.map((h) => h.name),
      ...discoveredCustom,
    ];
    const hooks: GitHookInfo[] = [];
    for (const name of orderedNames) {
      const activeFile = this.joinPath(absDir, name);
      const disabledFile = this.joinPath(absDir, `${name}.disabled`);
      const sampleFile = this.joinPath(absDir, `${name}.sample`);

      const hasActive = entrySet.has(name);
      const hasDisabled = !hasActive && entrySet.has(`${name}.disabled`);
      const hasSample = entrySet.has(`${name}.sample`);

      let content = "";
      if (hasActive) {
        content = (await this.readHookText(activeFile)) ?? "";
      } else if (hasDisabled) {
        content = (await this.readHookText(disabledFile)) ?? "";
      }
      const sampleContent = hasSample
        ? ((await this.readHookText(sampleFile)) ?? undefined)
        : undefined;

      const exists = hasActive || hasDisabled;
      const enabled = hasActive;
      const relPath = `${displayPath}/${hasDisabled ? `${name}.disabled` : name}`;
      hooks.push({
        name,
        exists,
        enabled,
        hasSample,
        content,
        ...(sampleContent !== undefined ? { sampleContent } : {}),
        path: relPath,
        size: exists ? new TextEncoder().encode(content).byteLength : 0,
        isCustom: !STANDARD_HOOK_MAP.has(name),
      });
    }
    return {
      hooksPath: displayPath,
      ...(configuredHooksPath ? { configuredHooksPath } : {}),
      isCustomPath,
      hooks,
    };
  }

  async saveHook(
    rawName: string,
    content: string,
    enabled = true,
  ): Promise<GitHooksSnapshot> {
    const name = validateHookName(rawName);
    const { absDir } = await this.resolveHooksDir();
    await this.mkdir(absDir);
    const activeFile = this.joinPath(absDir, name);
    const disabledFile = this.joinPath(absDir, `${name}.disabled`);
    const normalized = content.endsWith("\n") ? content : content + "\n";
    if (enabled) {
      await this.write(activeFile, normalized);
      if (await this.exists(disabledFile)) {
        await this.p.unlink(disabledFile);
      }
    } else {
      await this.write(disabledFile, normalized);
      if (await this.exists(activeFile)) {
        await this.p.unlink(activeFile);
      }
    }
    return this.listHooks();
  }

  async toggleHook(
    rawName: string,
    enabled: boolean,
  ): Promise<GitHooksSnapshot> {
    const name = validateHookName(rawName);
    const { absDir } = await this.resolveHooksDir();
    const activeFile = this.joinPath(absDir, name);
    const disabledFile = this.joinPath(absDir, `${name}.disabled`);
    const activeContent = await this.readHookText(activeFile);
    const disabledContent = await this.readHookText(disabledFile);
    if (activeContent === null && disabledContent === null) {
      throw Error(`Hook "${name}" does not exist yet.`);
    }
    const content = activeContent ?? disabledContent ?? "";
    return this.saveHook(name, content, enabled);
  }

  async deleteHook(rawName: string): Promise<GitHooksSnapshot> {
    const name = validateHookName(rawName);
    const { absDir } = await this.resolveHooksDir();
    const activeFile = this.joinPath(absDir, name);
    const disabledFile = this.joinPath(absDir, `${name}.disabled`);
    if (await this.exists(activeFile)) {
      await this.p.unlink(activeFile);
    }
    if (await this.exists(disabledFile)) {
      await this.p.unlink(disabledFile);
    }
    return this.listHooks();
  }

  async setHooksPath(rawPath: string | null): Promise<GitHooksSnapshot> {
    const trimmed = (rawPath || "").trim();
    if (!trimmed) {
      await git.setConfig({
        fs: this.fs,
        dir: this.dir,
        path: "core.hooksPath",
        value: undefined,
      });
    } else {
      const normalized = trimmed.replace(/^\.\/+/, "").replace(/\/+$/, "");
      if (
        !normalized ||
        normalized.startsWith("/") ||
        normalized.includes("\\") ||
        normalized.split("/").some((p) => !p || p === "." || p === "..")
      ) {
        throw Error(
          "Use a relative repository directory path for core.hooksPath (e.g. .githooks).",
        );
      }
      await git.setConfig({
        fs: this.fs,
        dir: this.dir,
        path: "core.hooksPath",
        value: normalized,
      });
    }
    return this.listHooks();
  }

  private validateRemoteName(raw: string): string {
    const name = (raw || "").trim();
    if (!name) throw Error("Remote name is required.");
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) || name.includes("..")) {
      throw Error(
        `Invalid remote name "${name}". Use letters, numbers, ".", "_", or "-".`,
      );
    }
    return name;
  }

  async listRemotes(): Promise<GitRemotesSnapshot> {
    const rawRemotes = await git.listRemotes(this.ctx);
    const remotes: GitRemoteDetail[] = [];

    for (const r of rawRemotes) {
      const name = r.remote;
      const fetchUrl = r.url || "";
      let pushUrl: string | undefined;
      try {
        const rawPush = await git.getConfig({
          ...this.ctx,
          path: `remote.${name}.pushurl`,
        });
        if (typeof rawPush === "string" && rawPush.trim() && rawPush.trim() !== fetchUrl) {
          pushUrl = rawPush.trim();
        }
      } catch {}

      let fetchRefspecs: string[] = [];
      try {
        const rawSpecs = await git.getConfigAll({
          ...this.ctx,
          path: `remote.${name}.fetch`,
        });
        fetchRefspecs = (rawSpecs || [])
          .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
          .map((v) => v.trim());
      } catch {}

      let headBranch: string | undefined;
      try {
        const headRef = await git.resolveRef({
          ...this.ctx,
          ref: `refs/remotes/${name}/HEAD`,
          depth: 2,
        });
        const prefix = `refs/remotes/${name}/`;
        if (headRef && headRef.startsWith(prefix)) {
          headBranch = headRef.slice(prefix.length);
        }
      } catch {}

      const branches: GitRemoteBranchInfo[] = [];
      try {
        const branchNames = await git.listBranches({
          ...this.ctx,
          remote: name,
        });
        for (const b of branchNames) {
          if (b === "HEAD") continue;
          try {
            const oid = await git.resolveRef({
              ...this.ctx,
              ref: `refs/remotes/${name}/${b}`,
            });
            branches.push({
              name: b,
              fullName: `${name}/${b}`,
              oid,
            });
          } catch {}
        }
      } catch {}

      remotes.push({
        name,
        fetchUrl,
        ...(pushUrl ? { pushUrl } : {}),
        fetchRefspecs,
        ...(headBranch ? { headBranch } : {}),
        branches,
      });
    }

    remotes.sort((a, b) => {
      if (a.name === "origin") return -1;
      if (b.name === "origin") return 1;
      return a.name.localeCompare(b.name);
    });

    return { remotes };
  }

  async addRemote(
    rawName: string,
    rawUrl: string,
    rawPushUrl?: string | null,
  ): Promise<GitRemotesSnapshot> {
    const name = this.validateRemoteName(rawName);
    const url = (rawUrl || "").trim();
    if (!url) throw Error("Remote URL is required.");

    const existing = await git.listRemotes(this.ctx);
    if (existing.some((r) => r.remote === name)) {
      throw Error(`Remote "${name}" already exists.`);
    }

    await git.addRemote({
      ...this.ctx,
      remote: name,
      url,
    });

    const pushUrl = (rawPushUrl || "").trim();
    if (pushUrl && pushUrl !== url) {
      await git.setConfig({
        ...this.ctx,
        path: `remote.${name}.pushurl`,
        value: pushUrl,
      });
    }

    this.resetCaches();
    return this.listRemotes();
  }

  async updateRemote(
    rawName: string,
    rawUrl: string,
    rawPushUrl?: string | null,
  ): Promise<GitRemotesSnapshot> {
    const name = this.validateRemoteName(rawName);
    const url = (rawUrl || "").trim();
    if (!url) throw Error("Remote URL is required.");

    await git.addRemote({
      ...this.ctx,
      remote: name,
      url,
      force: true,
    });

    const pushUrl = (rawPushUrl || "").trim();
    if (pushUrl && pushUrl !== url) {
      await git.setConfig({
        ...this.ctx,
        path: `remote.${name}.pushurl`,
        value: pushUrl,
      });
    } else {
      await git.setConfig({
        ...this.ctx,
        path: `remote.${name}.pushurl`,
        value: undefined,
      });
    }

    this.resetCaches();
    return this.listRemotes();
  }

  async deleteRemote(rawName: string): Promise<GitRemotesSnapshot> {
    const name = this.validateRemoteName(rawName);
    await git.deleteRemote({
      ...this.ctx,
      remote: name,
    });
    this.resetCaches();
    return this.listRemotes();
  }

  private async getRemoteUrlIn(
    absDir: string,
    absGitdir: string,
  ): Promise<string | undefined> {
    try {
      const remotes = await git.listRemotes({
        fs: this.fs,
        dir: absDir,
        gitdir: absGitdir,
      });
      const origin = remotes.find((r) => r.remote === "origin") || remotes[0];
      return origin?.url || undefined;
    } catch {
      return undefined;
    }
  }

  private async readGitmodulesTextIn(
    absDir: string,
    absGitdir: string,
  ): Promise<string | null> {
    try {
      const raw = await this.p.readFile(this.joinPath(absDir, ".gitmodules"));
      return new TextDecoder("utf-8").decode(raw);
    } catch {
      try {
        const head = await git.resolveRef({
          fs: this.fs,
          dir: absDir,
          gitdir: absGitdir,
          ref: "HEAD",
        });
        const { blob } = await git.readBlob({
          fs: this.fs,
          dir: absDir,
          gitdir: absGitdir,
          oid: head,
          filepath: ".gitmodules",
        });
        return new TextDecoder("utf-8").decode(blob);
      } catch {
        return null;
      }
    }
  }

  private async resolveSubmoduleGitdir(fullPath: string): Promise<{
    absDir: string;
    absGitdir: string;
    relGitdir: string;
  } | null> {
    const absDir = this.joinPath(this.dir, fullPath);
    const dotGit = this.joinPath(absDir, ".git");
    let stat: any;
    try {
      stat = await this.p.stat(dotGit);
    } catch {
      return null;
    }
    if (stat.isDirectory()) {
      return {
        absDir,
        absGitdir: dotGit,
        relGitdir: `${fullPath}/.git`,
      };
    }
    try {
      const raw = await this.p.readFile(dotGit);
      const text = new TextDecoder("utf-8").decode(raw);
      const relGitdir = resolveGitdirPointer(text, fullPath);
      if (!relGitdir) return null;
      const absGitdir = relGitdir.startsWith("/")
        ? relGitdir
        : this.joinPath(this.dir, relGitdir);
      const gitStat = await this.p.stat(absGitdir);
      if (!gitStat.isDirectory()) return null;
      return { absDir, absGitdir, relGitdir };
    } catch {
      return null;
    }
  }

  private async readHeadGitlinksIn(
    absDir: string,
    absGitdir: string,
  ): Promise<Map<string, string>> {
    const links = new Map<string, string>();
    try {
      const head = await git.resolveRef({
        fs: this.fs,
        dir: absDir,
        gitdir: absGitdir,
        ref: "HEAD",
      });
      const { commit } = await git.readCommit({
        fs: this.fs,
        dir: absDir,
        gitdir: absGitdir,
        oid: head,
      });
      const visit = async (oid: string, prefix: string) => {
        let tree;
        try {
          ({ tree } = await git.readTree({
            fs: this.fs,
            dir: absDir,
            gitdir: absGitdir,
            oid,
          }));
        } catch {
          return;
        }
        for (const entry of tree) {
          const full = prefix ? `${prefix}/${entry.path}` : entry.path;
          if (entry.type === "tree") {
            await visit(entry.oid, full);
          } else if (entry.type === "commit" || entry.mode === "160000") {
            links.set(full, entry.oid);
          }
        }
      };
      await visit(commit.tree, "");
    } catch {
      // Unborn HEAD or missing tree
    }
    return links;
  }

  private async collectSubmodulesRecursive(
    parentAbsDir: string,
    parentAbsGitdir: string,
    parentFullPath: string | undefined,
    depth: number,
    visitedGitdirs: Set<string>,
    out: GitSubmoduleInfo[],
  ): Promise<number> {
    if (depth > 10) return 0;
    const rawGitmodules = await this.readGitmodulesTextIn(
      parentAbsDir,
      parentAbsGitdir,
    );
    const parsed = rawGitmodules ? parseGitmodules(rawGitmodules) : [];
    const headGitlinks = await this.readHeadGitlinksIn(
      parentAbsDir,
      parentAbsGitdir,
    );
    const parentRemoteUrl = await this.getRemoteUrlIn(
      parentAbsDir,
      parentAbsGitdir,
    );

    const byPath = new Map<string, GitmoduleEntry>();
    for (const entry of parsed) {
      const key = entry.path || entry.name;
      byPath.set(key, entry);
    }

    const allKeys = Array.from(
      new Set<string>([...byPath.keys(), ...headGitlinks.keys()]),
    ).sort((a, b) => a.localeCompare(b));

    let directCount = 0;
    for (const key of allKeys) {
      const entry = byPath.get(key);
      const inGitmodules = Boolean(entry);
      const name = entry?.name || key;
      const relPath = entry?.path || key;
      const fullPath = parentFullPath ? `${parentFullPath}/${relPath}` : relPath;
      const url = entry?.url || "";
      const resolvedUrl = url
        ? resolveSubmoduleUrl(url, parentRemoteUrl)
        : undefined;
      const recordedOid = headGitlinks.get(relPath);

      let configured = false;
      try {
        const cfgUrl = await git.getConfig({
          fs: this.fs,
          dir: parentAbsDir,
          gitdir: parentAbsGitdir,
          path: `submodule.${name}.url`,
        });
        configured = typeof cfgUrl === "string" && cfgUrl.trim().length > 0;
      } catch {}

      const gitdirInfo = await this.resolveSubmoduleGitdir(fullPath);
      const initialized = Boolean(gitdirInfo);
      let checkedOutOid: string | undefined;
      let checkedOutBranch: string | undefined;
      let checkedOutMessage: string | undefined;
      let dirty = false;

      if (gitdirInfo) {
        const subCtx = {
          fs: this.fs,
          dir: gitdirInfo.absDir,
          gitdir: gitdirInfo.absGitdir,
        };
        try {
          checkedOutOid = await git.resolveRef({ ...subCtx, ref: "HEAD" });
        } catch {}
        try {
          const branch = await git.currentBranch({
            ...subCtx,
            fullname: false,
          });
          if (branch) checkedOutBranch = branch;
        } catch {}
        if (checkedOutOid) {
          try {
            const { commit } = await git.readCommit({
              ...subCtx,
              oid: checkedOutOid,
            });
            checkedOutMessage = commit.message.trim().split("\n")[0] || "";
          } catch {}
        }
        try {
          const nestedText = await this.readGitmodulesTextIn(
            gitdirInfo.absDir,
            gitdirInfo.absGitdir,
          );
          const nestedPaths = new Set(
            nestedText
              ? parseGitmodules(nestedText)
                  .map((e) => e.path)
                  .filter(Boolean)
              : [],
          );
          const matrix = await git.statusMatrix({
            ...subCtx,
            filter: (fp: string) =>
              !PRUNED_DIRS.has(fp.split("/")[0]) &&
              !this.isInsideSubmodulePath(fp, nestedPaths),
          });
          dirty = matrix.some(([, h, w, i]) => h !== w || w !== i);
        } catch {}
      }

      const status = classifySubmoduleStatus({
        inGitmodules,
        recordedOid,
        initialized,
        checkedOutOid,
        dirty,
      });

      const info: GitSubmoduleInfo = {
        name,
        path: relPath,
        fullPath,
        ...(parentFullPath ? { parentPath: parentFullPath } : {}),
        depth,
        url,
        ...(resolvedUrl && resolvedUrl !== url ? { resolvedUrl } : {}),
        ...(entry?.branch ? { branch: entry.branch } : {}),
        ...(entry?.update ? { update: entry.update } : {}),
        ...(typeof entry?.shallow === "boolean"
          ? { shallow: entry.shallow }
          : {}),
        ...(entry?.ignore ? { ignore: entry.ignore } : {}),
        ...(recordedOid ? { recordedOid } : {}),
        ...(checkedOutOid ? { checkedOutOid } : {}),
        ...(checkedOutBranch ? { checkedOutBranch } : {}),
        ...(checkedOutMessage ? { checkedOutMessage } : {}),
        configured,
        initialized,
        dirty,
        ...(gitdirInfo ? { gitdir: gitdirInfo.relGitdir } : {}),
        status,
      };
      out.push(info);
      directCount++;

      if (gitdirInfo && !visitedGitdirs.has(gitdirInfo.absGitdir)) {
        visitedGitdirs.add(gitdirInfo.absGitdir);
        const childCount = await this.collectSubmodulesRecursive(
          gitdirInfo.absDir,
          gitdirInfo.absGitdir,
          fullPath,
          depth + 1,
          visitedGitdirs,
          out,
        );
        if (childCount > 0) {
          info.nestedCount = childCount;
        }
      }
    }
    return directCount;
  }

  private async resolveParentContextFor(parentPath?: string): Promise<{
    absDir: string;
    absGitdir: string;
  }> {
    if (!parentPath) {
      return {
        absDir: this.dir,
        absGitdir: this.joinPath(this.dir, ".git"),
      };
    }
    const gitdirInfo = await this.resolveSubmoduleGitdir(parentPath);
    if (!gitdirInfo) {
      throw Error(
        `Parent submodule "${parentPath}" is not initialized locally.`,
      );
    }
    return {
      absDir: gitdirInfo.absDir,
      absGitdir: gitdirInfo.absGitdir,
    };
  }

  private matchSubmodule(
    submodules: GitSubmoduleInfo[],
    nameOrPath: string,
  ): GitSubmoduleInfo | undefined {
    const norm = normalizeSubmodulePath(nameOrPath);
    return (
      submodules.find((s) => s.fullPath === norm) ||
      submodules.find((s) => s.path === norm || s.name === nameOrPath || s.name === norm)
    );
  }

  async listSubmodules(): Promise<GitSubmodulesSnapshot> {
    const rootGitdir = this.joinPath(this.dir, ".git");
    const rawGitmodules = await this.readGitmodulesTextIn(this.dir, rootGitdir);
    const hasGitmodules = rawGitmodules !== null;
    const parentRemoteUrl = await this.getRemoteUrlIn(this.dir, rootGitdir);

    const submodules: GitSubmoduleInfo[] = [];
    const visited = new Set<string>([rootGitdir]);
    await this.collectSubmodulesRecursive(
      this.dir,
      rootGitdir,
      undefined,
      0,
      visited,
      submodules,
    );

    return {
      hasGitmodules,
      ...(parentRemoteUrl ? { parentRemoteUrl } : {}),
      ancestors: [],
      submodules,
    };
  }

  async submoduleLog(
    nameOrPath: string,
    limit = 25,
  ): Promise<SubmoduleLogSnapshot> {
    const snap = await this.listSubmodules();
    const target = this.matchSubmodule(snap.submodules, nameOrPath);
    if (!target) {
      throw Error(`Submodule "${nameOrPath}" not found.`);
    }
    const gitdirInfo = await this.resolveSubmoduleGitdir(target.fullPath);
    if (!gitdirInfo) {
      return {
        name: target.name,
        path: target.fullPath,
        commits: [],
      };
    }
    const subCtx = {
      fs: this.fs,
      dir: gitdirInfo.absDir,
      gitdir: gitdirInfo.absGitdir,
    };
    const commits: Commit[] = [];
    try {
      const logs = await git.log({ ...subCtx, depth: Math.max(1, limit) });
      for (const item of logs) {
        commits.push({
          oid: item.oid,
          message: item.commit.message.trim(),
          parents: item.commit.parent,
          author: item.commit.author.name,
          time: item.commit.author.timestamp,
        });
      }
    } catch {}
    return {
      name: target.name,
      path: target.fullPath,
      head: target.checkedOutOid,
      branch: target.checkedOutBranch,
      commits,
    };
  }

  private async cloneOrFetchSubmodule(
    sm: {
      name: string;
      path: string;
      fullPath: string;
      parentPath?: string;
      url: string;
      resolvedUrl?: string;
      branch?: string;
      shallow?: boolean;
      recordedOid?: string;
    },
    opts: {
      remote?: boolean;
      depth?: number;
      proxyBase?: string;
      useProxy?: boolean;
    } = {},
  ) {
    const effectiveUrl = (sm.resolvedUrl || sm.url || "").trim();
    if (!effectiveUrl) {
      throw Error(`Submodule "${sm.name}" has no URL configured.`);
    }
    if (!/^https?:\/\/[^/\s]+\/.+/i.test(effectiveUrl)) {
      throw Error(
        `Submodule "${sm.name}" uses "${effectiveUrl}". Browser cloning requires an HTTP(S) URL.`,
      );
    }

    const viaProxy = this.shouldUseProxy(effectiveUrl, opts.useProxy);
    const corsProxy = viaProxy
      ? this.resolveProxyUrl(opts.proxyBase || "/git")
      : undefined;
    const depth = opts.depth ?? (sm.shallow ? 1 : 50);

    const existingGitdir = await this.resolveSubmoduleGitdir(sm.fullPath);
    if (!existingGitdir) {
      const parentCtx = await this.resolveParentContextFor(sm.parentPath);
      const absDir = this.joinPath(this.dir, sm.fullPath);
      const absGitdir = this.joinPath(
        parentCtx.absGitdir,
        `modules/${sm.name}`,
      );
      await this.mkdir(absDir);
      await this.mkdir(absGitdir);
      await git.clone({
        fs: this.fs,
        dir: absDir,
        gitdir: absGitdir,
        http: this.http,
        corsProxy,
        url: effectiveUrl,
        ref: sm.branch || undefined,
        singleBranch: Boolean(sm.branch || sm.shallow),
        depth,
        onProgress: (ev) => {
          this.onProgress?.({
            phase: `${sm.fullPath}: ${ev.phase}`,
            loaded: ev.loaded,
            total: ev.total,
          });
        },
      });
      // Write standard gitfile pointer `<fullPath>/.git` -> relative path to absGitdir
      const relGitdir = this.relPath(absGitdir);
      const fullDepth = normalizeSubmodulePath(sm.fullPath)
        .split("/")
        .filter(Boolean).length;
      const pointer = sm.parentPath
        ? `${"../".repeat(fullDepth)}${relGitdir}`
        : buildRelativeGitdirPointer(sm.path, sm.name);
      await this.write(
        this.joinPath(absDir, ".git"),
        `gitdir: ${pointer}\n`,
      );
      if (sm.recordedOid && !opts.remote) {
        try {
          await git.checkout({
            fs: this.fs,
            dir: absDir,
            gitdir: absGitdir,
            ref: sm.recordedOid,
            force: true,
          });
        } catch (err) {
          log.warn("Could not checkout recorded submodule OID after clone", {
            name: sm.name,
            recordedOid: sm.recordedOid,
            error: formatError(err),
          });
        }
      }
      return;
    }

    // Already initialized: fetch and checkout
    const subCtx = {
      fs: this.fs,
      dir: existingGitdir.absDir,
      gitdir: existingGitdir.absGitdir,
    };
    await git.fetch({
      ...subCtx,
      http: this.http,
      corsProxy,
      remote: "origin",
      ref: sm.branch || undefined,
      depth,
      singleBranch: Boolean(sm.branch || sm.shallow),
      onProgress: (ev) => {
        this.onProgress?.({
          phase: `${sm.fullPath}: ${ev.phase}`,
          loaded: ev.loaded,
          total: ev.total,
        });
      },
    });
    if (opts.remote) {
      const targetBranch = sm.branch || "main";
      let remoteOid: string | undefined;
      for (const candidate of [
        `refs/remotes/origin/${targetBranch}`,
        "refs/remotes/origin/HEAD",
      ]) {
        try {
          remoteOid = await git.resolveRef({ ...subCtx, ref: candidate });
          if (remoteOid) break;
        } catch {}
      }
      if (remoteOid) {
        await git.checkout({ ...subCtx, ref: remoteOid, force: true });
      }
    } else if (sm.recordedOid) {
      try {
        await git.checkout({ ...subCtx, ref: sm.recordedOid, force: true });
      } catch (err) {
        log.warn("Could not checkout recorded submodule OID after fetch", {
          name: sm.name,
          recordedOid: sm.recordedOid,
          error: formatError(err),
        });
      }
    }
  }

  async addSubmodule(opts: {
    url: string;
    path?: string;
    name?: string;
    branch?: string;
    shallow?: boolean;
    depth?: number;
    clone?: boolean;
    parentPath?: string;
    proxyBase?: string;
    useProxy?: boolean;
  }): Promise<GitSubmodulesSnapshot> {
    const url = (opts.url || "").trim();
    if (!url) throw Error("Submodule URL is required.");

    const rawPath = (opts.path || "").trim() || deriveSubmodulePathFromUrl(url);
    const path = validateSubmodulePath(rawPath);
    const name = validateSubmoduleName((opts.name || "").trim() || path);
    const branch = (opts.branch || "").trim() || undefined;
    const parentPath = opts.parentPath
      ? normalizeSubmodulePath(opts.parentPath)
      : undefined;
    const parentCtx = await this.resolveParentContextFor(parentPath);

    const currentText =
      (await this.readGitmodulesTextIn(parentCtx.absDir, parentCtx.absGitdir)) ||
      "";
    const existing = parseGitmodules(currentText);
    if (existing.some((e) => e.name === name || e.path === path)) {
      throw Error(`Submodule "${name}" (${path}) already exists in .gitmodules.`);
    }

    const nextText = upsertGitmodule(currentText, {
      name,
      path,
      url,
      ...(branch ? { branch } : {}),
      ...(typeof opts.shallow === "boolean" ? { shallow: opts.shallow } : {}),
    });
    await this.write(this.joinPath(parentCtx.absDir, ".gitmodules"), nextText);

    const parentRemoteUrl = await this.getRemoteUrlIn(
      parentCtx.absDir,
      parentCtx.absGitdir,
    );
    const resolvedUrl = resolveSubmoduleUrl(url, parentRemoteUrl);

    await git.setConfig({
      fs: this.fs,
      dir: parentCtx.absDir,
      gitdir: parentCtx.absGitdir,
      path: `submodule.${name}.url`,
      value: resolvedUrl,
    });
    await git.setConfig({
      fs: this.fs,
      dir: parentCtx.absDir,
      gitdir: parentCtx.absGitdir,
      path: `submodule.${name}.active`,
      value: "true",
    });

    const fullPath = parentPath ? `${parentPath}/${path}` : path;
    const shouldClone =
      opts.clone !== false && /^https?:\/\/[^/\s]+\/.+/i.test(resolvedUrl);
    if (shouldClone) {
      await this.cloneOrFetchSubmodule(
        {
          name,
          path,
          fullPath,
          parentPath,
          url,
          resolvedUrl,
          branch,
          shallow: opts.shallow,
        },
        {
          depth: opts.depth,
          proxyBase: opts.proxyBase,
          useProxy: opts.useProxy,
        },
      );
    }

    this.resetCaches();
    return this.listSubmodules();
  }

  async initSubmodule(
    nameOrPath?: string,
    opts?: { recursive?: boolean },
  ): Promise<GitSubmodulesSnapshot> {
    const snap = await this.listSubmodules();
    const recursive = opts?.recursive !== false;
    let targets: GitSubmoduleInfo[];
    if (nameOrPath) {
      const target = this.matchSubmodule(snap.submodules, nameOrPath);
      if (!target) {
        throw Error(`Submodule "${nameOrPath}" not found.`);
      }
      targets = recursive
        ? snap.submodules.filter(
            (s) =>
              s.fullPath === target.fullPath ||
              s.fullPath.startsWith(target.fullPath + "/"),
          )
        : [target];
    } else {
      targets = recursive
        ? snap.submodules
        : snap.submodules.filter((s) => s.depth === 0);
    }
    for (const sm of targets) {
      const parentCtx = await this.resolveParentContextFor(sm.parentPath);
      const effectiveUrl = sm.resolvedUrl || sm.url;
      if (effectiveUrl) {
        await git.setConfig({
          fs: this.fs,
          dir: parentCtx.absDir,
          gitdir: parentCtx.absGitdir,
          path: `submodule.${sm.name}.url`,
          value: effectiveUrl,
        });
      }
      await git.setConfig({
        fs: this.fs,
        dir: parentCtx.absDir,
        gitdir: parentCtx.absGitdir,
        path: `submodule.${sm.name}.active`,
        value: "true",
      });
    }
    this.resetCaches();
    return this.listSubmodules();
  }

  async syncSubmodule(
    nameOrPath?: string,
    opts?: { recursive?: boolean },
  ): Promise<GitSubmodulesSnapshot> {
    const snap = await this.listSubmodules();
    const recursive = opts?.recursive !== false;
    let targets: GitSubmoduleInfo[];
    if (nameOrPath) {
      const target = this.matchSubmodule(snap.submodules, nameOrPath);
      if (!target) {
        throw Error(`Submodule "${nameOrPath}" not found.`);
      }
      targets = recursive
        ? snap.submodules.filter(
            (s) =>
              s.fullPath === target.fullPath ||
              s.fullPath.startsWith(target.fullPath + "/"),
          )
        : [target];
    } else {
      targets = recursive
        ? snap.submodules
        : snap.submodules.filter((s) => s.depth === 0);
    }
    for (const sm of targets) {
      const parentCtx = await this.resolveParentContextFor(sm.parentPath);
      const effectiveUrl = sm.resolvedUrl || sm.url;
      if (!effectiveUrl) continue;
      await git.setConfig({
        fs: this.fs,
        dir: parentCtx.absDir,
        gitdir: parentCtx.absGitdir,
        path: `submodule.${sm.name}.url`,
        value: effectiveUrl,
      });
      const gitdirInfo = await this.resolveSubmoduleGitdir(sm.fullPath);
      if (gitdirInfo) {
        try {
          await git.addRemote({
            fs: this.fs,
            dir: gitdirInfo.absDir,
            gitdir: gitdirInfo.absGitdir,
            remote: "origin",
            url: effectiveUrl,
            force: true,
          });
        } catch {}
      }
    }
    this.resetCaches();
    return this.listSubmodules();
  }

  async updateSubmodule(opts?: {
    nameOrPath?: string;
    init?: boolean;
    remote?: boolean;
    recursive?: boolean;
    depth?: number;
    proxyBase?: string;
    useProxy?: boolean;
  }): Promise<GitSubmodulesSnapshot> {
    const recursive = opts?.recursive !== false;
    if (opts?.init) {
      await this.initSubmodule(opts.nameOrPath, { recursive });
    }
    const processed = new Set<string>();
    const maxPasses = recursive ? 6 : 1;
    for (let pass = 0; pass < maxPasses; pass++) {
      const snap = await this.listSubmodules();
      let targets: GitSubmoduleInfo[];
      if (opts?.nameOrPath) {
        const target = this.matchSubmodule(snap.submodules, opts.nameOrPath);
        if (!target) {
          if (pass === 0) {
            throw Error(`Submodule "${opts.nameOrPath}" not found.`);
          }
          break;
        }
        targets = recursive
          ? snap.submodules.filter(
              (s) =>
                s.fullPath === target.fullPath ||
                s.fullPath.startsWith(target.fullPath + "/"),
            )
          : [target];
      } else {
        targets = recursive
          ? snap.submodules
          : snap.submodules.filter((s) => s.depth === 0);
      }

      const pending = targets.filter((s) => !processed.has(s.fullPath));
      if (!pending.length) break;

      for (const sm of pending) {
        processed.add(sm.fullPath);
        if (!sm.configured && opts?.init !== false) {
          const parentCtx = await this.resolveParentContextFor(sm.parentPath);
          const effectiveUrl = sm.resolvedUrl || sm.url;
          if (effectiveUrl) {
            await git.setConfig({
              fs: this.fs,
              dir: parentCtx.absDir,
              gitdir: parentCtx.absGitdir,
              path: `submodule.${sm.name}.url`,
              value: effectiveUrl,
            });
            await git.setConfig({
              fs: this.fs,
              dir: parentCtx.absDir,
              gitdir: parentCtx.absGitdir,
              path: `submodule.${sm.name}.active`,
              value: "true",
            });
          }
        }
        await this.cloneOrFetchSubmodule(sm, {
          remote: opts?.remote,
          depth: opts?.depth,
          proxyBase: opts?.proxyBase,
          useProxy: opts?.useProxy,
        });
      }
      if (!recursive) break;
    }
    this.resetCaches();
    return this.listSubmodules();
  }

  async editSubmodule(opts: {
    name: string;
    fullPath?: string;
    parentPath?: string;
    url: string;
    branch?: string | null;
    update?: string | null;
    shallow?: boolean | null;
    ignore?: string | null;
    syncConfig?: boolean;
  }): Promise<GitSubmodulesSnapshot> {
    const name = validateSubmoduleName(opts.name);
    const url = (opts.url || "").trim();
    if (!url) throw Error("Submodule URL is required.");

    let parentPath = opts.parentPath
      ? normalizeSubmodulePath(opts.parentPath)
      : undefined;
    if (!parentPath && opts.fullPath) {
      const snap = await this.listSubmodules();
      const matched = this.matchSubmodule(snap.submodules, opts.fullPath);
      parentPath = matched?.parentPath;
    }
    const parentCtx = await this.resolveParentContextFor(parentPath);

    const currentText =
      (await this.readGitmodulesTextIn(parentCtx.absDir, parentCtx.absGitdir)) ||
      "";
    const existing = parseGitmodules(currentText);
    const found = existing.find((e) => e.name === name);
    if (!found) {
      throw Error(`Submodule "${name}" not found in .gitmodules.`);
    }

    const updated: GitmoduleEntry = {
      ...found,
      url,
      branch: opts.branch ? opts.branch.trim() : undefined,
      update: opts.update ? opts.update.trim() : undefined,
      shallow: typeof opts.shallow === "boolean" ? opts.shallow : undefined,
      ignore: opts.ignore ? opts.ignore.trim() : undefined,
    };

    const nextText = upsertGitmodule(currentText, updated);
    await this.write(this.joinPath(parentCtx.absDir, ".gitmodules"), nextText);

    if (opts.syncConfig !== false) {
      const targetFull = parentPath ? `${parentPath}/${found.path}` : found.path;
      return this.syncSubmodule(targetFull, { recursive: false });
    }
    this.resetCaches();
    return this.listSubmodules();
  }

  async removeSubmodule(
    nameOrPath: string,
    opts?: { removeFiles?: boolean },
  ): Promise<GitSubmodulesSnapshot> {
    const snap = await this.listSubmodules();
    const target = this.matchSubmodule(snap.submodules, nameOrPath);
    const name = target?.name || nameOrPath;
    const subFullPath = target?.fullPath || normalizeSubmodulePath(nameOrPath);
    const parentCtx = await this.resolveParentContextFor(target?.parentPath);

    const currentText = await this.readGitmodulesTextIn(
      parentCtx.absDir,
      parentCtx.absGitdir,
    );
    if (currentText !== null) {
      const nextText = removeGitmodule(currentText, name);
      const gitmodulesPath = this.joinPath(parentCtx.absDir, ".gitmodules");
      if (nextText.trim()) {
        await this.write(gitmodulesPath, nextText);
      } else if (await this.exists(gitmodulesPath)) {
        await this.p.unlink(gitmodulesPath);
      }
    }

    try {
      await git.setConfig({
        fs: this.fs,
        dir: parentCtx.absDir,
        gitdir: parentCtx.absGitdir,
        path: `submodule.${name}.url`,
        value: undefined,
      });
    } catch {}
    try {
      await git.setConfig({
        fs: this.fs,
        dir: parentCtx.absDir,
        gitdir: parentCtx.absGitdir,
        path: `submodule.${name}.active`,
        value: undefined,
      });
    } catch {}

    if (opts?.removeFiles !== false) {
      if (subFullPath) {
        await this.rmrf(this.joinPath(this.dir, subFullPath));
      }
      await this.rmrf(this.joinPath(parentCtx.absGitdir, `modules/${name}`));
    }

    this.resetCaches();
    return this.listSubmodules();
  }

  async run(method: string, args: any[]) {
    const allowed = [
      "list",
      "open",
      "openLocalDirectory",
      "openHttpRepo",
      "fetchHttpCatalog",
      "removeWorkspace",
      "refresh",
      "catalog",
      "cloneRemote",
      "fetchRemote",
      "create",
      "snapshot",
      "file",
      "fileAtCommit",
      "save",
      "remove",
      "stage",
      "commit",
      "branch",
      "checkout",
      "tag",
      "detail",
      "filterCommitsByPath",
      "compareBranches",
      "merge",
      "export",
      "import",
      "demo",
      "terminal",
      "listReviews",
      "startReviewSession",
      "addReviewComment",
      "updateReviewComment",
      "deleteReviewComment",
      "recollectReview",
      "blame",
      "listHooks",
      "saveHook",
      "toggleHook",
      "deleteHook",
      "setHooksPath",
      "listRemotes",
      "addRemote",
      "updateRemote",
      "deleteRemote",
      "listSubmodules",
      "submoduleLog",
      "addSubmodule",
      "initSubmodule",
      "syncSubmodule",
      "updateSubmodule",
      "editSubmodule",
      "removeSubmodule",
    ];
    if (!allowed.includes(method)) throw Error("Unknown operation");
    const httpReadOnlyBlocked = new Set([
      "save",
      "remove",
      "stage",
      "commit",
      "branch",
      "checkout",
      "tag",
      "merge",
      "fetchRemote",
      "startReviewSession",
      "addReviewComment",
      "updateReviewComment",
      "deleteReviewComment",
      "recollectReview",
      "saveHook",
      "toggleHook",
      "deleteHook",
      "setHooksPath",
      "addRemote",
      "updateRemote",
      "deleteRemote",
      "addSubmodule",
      "initSubmodule",
      "syncSubmodule",
      "updateSubmodule",
      "editSubmodule",
      "removeSubmodule",
    ]);
    if (this.backend === "http-fs" && httpReadOnlyBlocked.has(method)) {
      throw Error("This HTTP repository is mounted read-only.");
    }
    return (this as any)[method](...args);
  }
}
