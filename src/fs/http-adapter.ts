/**
 * Read-only Node-style `{ promises }` filesystem adapter over a static HTTP/S3
 * repository published with `.gitscope-manifest.json` and per-directory
 * `.gitscope-index.json` listing files, compatible with `isomorphic-git`.
 */

import type { HttpCatalog, HttpDirEntry, HttpDirIndex, HttpRepoManifest } from '../types';
import type { FsaStat } from './fsa-adapter';

export const DEFAULT_MANIFEST_FILE = '.gitscope-manifest.json';
export const DEFAULT_INDEX_FILE = '.gitscope-index.json';
export const DEFAULT_CATALOG_FILE = '.gitscope-catalog.json';
const IMMUTABLE_CACHE_NAME = 'gitscope-http-objects-v1';
const MAX_IMMUTABLE_MEM_BYTES = 64 * 1024 * 1024; // 64 MiB in-memory LRU cap

type PosixError = Error & { code: string };

function posixError(code: string, message: string): PosixError {
  const err = new Error(`${code}: ${message}`) as PosixError;
  err.code = code;
  return err;
}

function normalizePath(p: string): string[] {
  const cleaned = p.replace(/\\/g, '/');
  const parts: string[] = [];
  for (const seg of cleaned.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return parts;
}

function normalizeInlineDirKey(key: string): string {
  const parts = normalizePath(key);
  return parts.join('/');
}

function makeStat(type: 'file' | 'dir', size: number, mtimeMs: number): FsaStat {
  return {
    type,
    mode: type === 'dir' ? 0o040755 : 0o100644,
    size,
    ino: 0,
    dev: 0,
    uid: 0,
    gid: 0,
    mtimeMs,
    ctimeMs: mtimeMs,
    isFile: () => type === 'file',
    isDirectory: () => type === 'dir',
    isSymbolicLink: () => false,
  };
}

export function normalizeHttpRepoUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    throw new Error('Please enter an HTTP or HTTPS repository URL.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid repository URL: '${trimmed}'`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(
      `Unsupported URL protocol '${parsed.protocol}'. Only http:// and https:// are supported.`
    );
  }
  parsed.hash = '';
  parsed.search = '';
  let normalized = parsed.toString().replace(/\/+$/, '');
  if (normalized.endsWith('/' + DEFAULT_MANIFEST_FILE)) {
    normalized = normalized.slice(0, -(DEFAULT_MANIFEST_FILE.length + 1));
  }
  return normalized;
}

export function deriveHttpRepoName(url: string, manifest?: HttpRepoManifest): string {
  if (manifest?.name && manifest.name.trim()) {
    return manifest.name.trim().slice(0, 80);
  }
  try {
    const parsed = new URL(url);
    const segs = parsed.pathname.split('/').filter(Boolean);
    const last = segs[segs.length - 1];
    if (last)
      return decodeURIComponent(last)
        .replace(/\.git$/i, '')
        .slice(0, 80);
    return parsed.hostname.slice(0, 80);
  } catch {
    return 'http-repo';
  }
}

export function isImmutableGitPath(relPath: string): boolean {
  if (/^\.git\/objects\/pack\/[^/]+\.(pack|idx)$/i.test(relPath)) return true;
  if (/^\.git\/objects\/[0-9a-f]{2}\/[0-9a-f]{38}$/i.test(relPath)) return true;
  return false;
}

function encodeUrlPath(baseUrl: string, parts: string[]): string {
  if (!parts.length) return baseUrl;
  const encoded = parts.map((seg) => encodeURIComponent(seg)).join('/');
  return `${baseUrl}/${encoded}`;
}

function formatFetchError(err: any, url: string, context: string): Error {
  const msg = err?.message || String(err);
  if (err?.name === 'TypeError' || /failed to fetch|networkerror|load failed/i.test(msg)) {
    return new Error(
      `Failed to fetch ${context} (${url}). Verify the URL is reachable over HTTPS and that the bucket/server allows CORS GET/HEAD requests.`
    );
  }
  return new Error(`Failed to load ${context} (${url}): ${msg}`);
}

export async function fetchHttpManifest(
  rawUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ baseUrl: string; manifest: HttpRepoManifest }> {
  const baseUrl = normalizeHttpRepoUrl(rawUrl);
  const manifestUrl = `${baseUrl}/${DEFAULT_MANIFEST_FILE}`;
  let res: Response;
  try {
    res = await fetchImpl(manifestUrl, { cache: 'no-cache' });
  } catch (err: any) {
    throw formatFetchError(err, manifestUrl, DEFAULT_MANIFEST_FILE);
  }
  if (!res.ok) {
    throw new Error(
      `HTTP ${res.status} loading ${DEFAULT_MANIFEST_FILE} from ${baseUrl}. Ensure the repository was published with 'git scope publish' and allows public GET access.`
    );
  }
  let data: any;
  try {
    data = await res.json();
  } catch (err: any) {
    throw new Error(`Invalid JSON in ${DEFAULT_MANIFEST_FILE}: ${err?.message || String(err)}`);
  }
  if (!data || data.version !== 1 || (data.layout !== 'git-only' && data.layout !== 'full')) {
    throw new Error(
      `Unsupported or malformed ${DEFAULT_MANIFEST_FILE} (expected version 1 with layout 'git-only' or 'full').`
    );
  }
  return { baseUrl, manifest: data as HttpRepoManifest };
}

export async function fetchHttpCatalog(
  rawCatalogUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<HttpCatalog> {
  const trimmed = rawCatalogUrl.trim();
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Catalog URL must use http:// or https://');
  }
  const url = trimmed.endsWith('.json')
    ? trimmed
    : `${trimmed.replace(/\/+$/, '')}/${DEFAULT_CATALOG_FILE}`;
  let res: Response;
  try {
    res = await fetchImpl(url, { cache: 'no-cache' });
  } catch (err: any) {
    throw formatFetchError(err, url, 'catalog');
  }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} loading repository catalog from ${url}`);
  }
  const data = await res.json();
  if (!data || data.version !== 1 || !Array.isArray(data.repos)) {
    throw new Error('Invalid repository catalog format (expected version 1 with repos array).');
  }
  return data as HttpCatalog;
}

export interface HttpFsAdapter {
  promises: {
    readFile(path: string, options?: string | { encoding?: string }): Promise<Uint8Array | string>;
    writeFile(path: string, data: Uint8Array | string, options?: any): Promise<void>;
    unlink(path: string): Promise<void>;
    readdir(path: string): Promise<string[]>;
    readdirWithTypes(path: string): Promise<{ name: string; isDirectory: boolean }[]>;
    mkdir(path: string, options?: any): Promise<void>;
    rmdir(path: string): Promise<void>;
    stat(path: string): Promise<FsaStat>;
    lstat(path: string): Promise<FsaStat>;
    chmod(path: string, mode: number): Promise<void>;
    readlink(path: string): Promise<string>;
    symlink(target: string, path: string): Promise<void>;
    flush(): Promise<void>;
  };
  readonly baseUrl: string;
  manifest: HttpRepoManifest;
  clearCache(): void;
  reloadManifest(): Promise<HttpRepoManifest>;
}

export function createHttpFsAdapter(
  baseUrl: string,
  initialManifest: HttpRepoManifest,
  fetchImpl: typeof fetch = fetch
): HttpFsAdapter {
  const normalizedBase = normalizeHttpRepoUrl(baseUrl);
  let manifest: HttpRepoManifest = initialManifest;
  let indexFile = manifest.indexFile || DEFAULT_INDEX_FILE;
  let hiddenFiles = new Set([DEFAULT_MANIFEST_FILE, DEFAULT_INDEX_FILE, indexFile]);

  const dirCache = new Map<string, Map<string, HttpDirEntry>>();
  const inFlightDir = new Map<string, Promise<Map<string, HttpDirEntry>>>();
  const mutableFileCache = new Map<string, Uint8Array>();
  const immutableFileCache = new Map<string, Uint8Array>();
  let immutableCacheBytes = 0;
  const inFlightFile = new Map<string, Promise<Uint8Array>>();

  function seedInlineDirs(m: HttpRepoManifest) {
    dirCache.clear();
    if (!m.inlineDirs) return;
    for (const [rawKey, entries] of Object.entries(m.inlineDirs)) {
      if (!Array.isArray(entries)) continue;
      const key = normalizeInlineDirKey(rawKey);
      const map = new Map<string, HttpDirEntry>();
      for (const entry of entries) {
        if (!entry?.name || hiddenFiles.has(entry.name)) continue;
        map.set(entry.name, entry);
      }
      dirCache.set(key, map);
    }
  }

  seedInlineDirs(manifest);

  function rememberImmutable(key: string, data: Uint8Array) {
    if (immutableFileCache.has(key)) {
      immutableFileCache.delete(key);
      immutableFileCache.set(key, data);
      return;
    }
    while (
      immutableCacheBytes + data.byteLength > MAX_IMMUTABLE_MEM_BYTES &&
      immutableFileCache.size > 0
    ) {
      const oldestKey = immutableFileCache.keys().next().value;
      if (oldestKey === undefined) break;
      const evicted = immutableFileCache.get(oldestKey);
      immutableFileCache.delete(oldestKey);
      if (evicted) immutableCacheBytes -= evicted.byteLength;
    }
    if (data.byteLength <= MAX_IMMUTABLE_MEM_BYTES) {
      immutableFileCache.set(key, data);
      immutableCacheBytes += data.byteLength;
    }
  }

  async function tryReadCacheApi(url: string): Promise<Uint8Array | null> {
    if (typeof caches === 'undefined') return null;
    try {
      const cache = await caches.open(IMMUTABLE_CACHE_NAME);
      const match = await cache.match(url);
      if (!match) return null;
      return new Uint8Array(await match.arrayBuffer());
    } catch {
      return null;
    }
  }

  async function tryWriteCacheApi(url: string, data: Uint8Array): Promise<void> {
    if (typeof caches === 'undefined') return;
    try {
      const cache = await caches.open(IMMUTABLE_CACHE_NAME);
      const copy = new Uint8Array(data.byteLength);
      copy.set(data);
      await cache.put(
        url,
        new Response(copy, {
          status: 200,
          headers: { 'Content-Type': 'application/octet-stream' },
        })
      );
    } catch {
      // Ignore Cache API quota or opaque-origin errors
    }
  }

  async function loadDirMap(parts: string[]): Promise<Map<string, HttpDirEntry>> {
    const key = parts.join('/');
    const cached = dirCache.get(key);
    if (cached) return cached;

    // Verify this directory exists in its parent first to avoid 404 probes
    if (parts.length > 0) {
      const parentMap = await loadDirMap(parts.slice(0, -1));
      const name = parts[parts.length - 1];
      const entry = parentMap.get(name);
      if (!entry) {
        throw posixError('ENOENT', `no such file or directory, '/${key}'`);
      }
      if (entry.type !== 'dir') {
        throw posixError('ENOTDIR', `not a directory, '/${key}'`);
      }
    }

    const existingPromise = inFlightDir.get(key);
    if (existingPromise) return existingPromise;

    const task = (async () => {
      const indexUrl = encodeUrlPath(normalizedBase, [...parts, indexFile]);
      let res: Response;
      try {
        res = await fetchImpl(indexUrl, { cache: 'no-cache' });
      } catch (err: any) {
        throw posixError('EIO', formatFetchError(err, indexUrl, indexFile).message);
      }
      if (res.status === 404) {
        throw posixError('ENOENT', `no such file or directory, '/${key}'`);
      }
      if (!res.ok) {
        throw posixError('EIO', `HTTP ${res.status} reading directory index '/${key}'`);
      }
      let parsed: HttpDirIndex;
      try {
        parsed = (await res.json()) as HttpDirIndex;
      } catch (err: any) {
        throw posixError(
          'EIO',
          `Invalid JSON in directory index '/${key}/${indexFile}': ${err?.message || String(err)}`
        );
      }
      const map = new Map<string, HttpDirEntry>();
      for (const entry of parsed.entries || []) {
        if (!entry?.name || hiddenFiles.has(entry.name)) continue;
        map.set(entry.name, entry);
      }
      dirCache.set(key, map);
      return map;
    })();

    inFlightDir.set(key, task);
    try {
      return await task;
    } finally {
      inFlightDir.delete(key);
    }
  }

  async function fetchFileBytes(parts: string[]): Promise<Uint8Array> {
    const key = parts.join('/');
    const immutable = isImmutableGitPath(key);

    if (immutable) {
      const hit = immutableFileCache.get(key);
      if (hit) return hit;
    } else {
      const hit = mutableFileCache.get(key);
      if (hit) return hit;
    }

    const existing = inFlightFile.get(key);
    if (existing) return existing;

    const url = encodeUrlPath(normalizedBase, parts);
    const task = (async () => {
      if (immutable) {
        const cachedApi = await tryReadCacheApi(url);
        if (cachedApi) {
          rememberImmutable(key, cachedApi);
          return cachedApi;
        }
      }

      let res: Response;
      try {
        res = await fetchImpl(url, {
          cache: immutable ? 'force-cache' : 'no-cache',
        });
      } catch (err: any) {
        throw posixError('EIO', formatFetchError(err, url, `/${key}`).message);
      }
      if (res.status === 404) {
        throw posixError('ENOENT', `no such file or directory, open '/${key}'`);
      }
      if (!res.ok) {
        throw posixError('EIO', `HTTP ${res.status} reading '/${key}'`);
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (immutable) {
        rememberImmutable(key, bytes);
        void tryWriteCacheApi(url, bytes);
      } else {
        mutableFileCache.set(key, bytes);
      }
      return bytes;
    })();

    inFlightFile.set(key, task);
    try {
      return await task;
    } finally {
      inFlightFile.delete(key);
    }
  }

  function readOnlyError(op: string, path: string): PosixError {
    return posixError('EROFS', `read-only file system, ${op} '${path}'`);
  }

  const promises: HttpFsAdapter['promises'] = {
    async readFile(path, options) {
      const parts = normalizePath(path);
      if (!parts.length) {
        throw posixError('EISDIR', `illegal operation on a directory, read '${path}'`);
      }
      const parentMap = await loadDirMap(parts.slice(0, -1));
      const name = parts[parts.length - 1];
      const entry = parentMap.get(name);
      if (!entry) {
        throw posixError('ENOENT', `no such file or directory, open '${path}'`);
      }
      if (entry.type === 'dir') {
        throw posixError('EISDIR', `illegal operation on a directory, read '${path}'`);
      }
      const bytes = await fetchFileBytes(parts);
      const encoding = typeof options === 'string' ? options : options?.encoding;
      if (encoding === 'utf8' || encoding === 'utf-8') {
        return new TextDecoder('utf-8').decode(bytes);
      }
      return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    },

    async writeFile(path) {
      throw readOnlyError('open', path);
    },

    async unlink(path) {
      throw readOnlyError('unlink', path);
    },

    async readdir(path) {
      const parts = normalizePath(path);
      const map = await loadDirMap(parts);
      return [...map.keys()];
    },

    async readdirWithTypes(path) {
      const parts = normalizePath(path);
      const map = await loadDirMap(parts);
      const entries: { name: string; isDirectory: boolean }[] = [];
      for (const entry of map.values()) {
        entries.push({ name: entry.name, isDirectory: entry.type === 'dir' });
      }
      return entries;
    },

    async mkdir(path) {
      throw readOnlyError('mkdir', path);
    },

    async rmdir(path) {
      throw readOnlyError('rmdir', path);
    },

    async stat(path) {
      const parts = normalizePath(path);
      if (!parts.length) {
        const mtime = manifest.generatedAt ? Date.parse(manifest.generatedAt) || 0 : 0;
        return makeStat('dir', 0, mtime);
      }
      const parentMap = await loadDirMap(parts.slice(0, -1));
      const name = parts[parts.length - 1];
      const entry = parentMap.get(name);
      if (!entry) {
        throw posixError('ENOENT', `no such file or directory, stat '${path}'`);
      }
      return makeStat(entry.type, entry.size ?? 0, entry.mtimeMs ?? 0);
    },

    async lstat(path) {
      return promises.stat(path);
    },

    async chmod(path) {
      throw readOnlyError('chmod', path);
    },

    async readlink(path) {
      throw posixError('ENOENT', `symbolic links not supported in HTTP filesystem, '${path}'`);
    },

    async symlink(_target, path) {
      throw readOnlyError('symlink', path);
    },

    async flush() {
      // Read-only filesystem; nothing to flush.
    },
  };

  function clearCache() {
    mutableFileCache.clear();
    seedInlineDirs(manifest);
  }

  async function reloadManifest(): Promise<HttpRepoManifest> {
    const { manifest: fresh } = await fetchHttpManifest(normalizedBase, fetchImpl);
    manifest = fresh;
    indexFile = manifest.indexFile || DEFAULT_INDEX_FILE;
    hiddenFiles = new Set([DEFAULT_MANIFEST_FILE, DEFAULT_INDEX_FILE, indexFile]);
    mutableFileCache.clear();
    seedInlineDirs(manifest);
    return manifest;
  }

  return {
    promises,
    baseUrl: normalizedBase,
    get manifest() {
      return manifest;
    },
    set manifest(m: HttpRepoManifest) {
      manifest = m;
    },
    clearCache,
    reloadManifest,
  };
}
