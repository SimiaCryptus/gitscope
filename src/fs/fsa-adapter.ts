/**
 * Node-style `{ promises }` filesystem adapter over the Web File System Access API
 * (`FileSystemDirectoryHandle`), compatible with `isomorphic-git`.
 */

type PosixError = Error & { code: string };

function posixError(code: string, message: string): PosixError {
  const err = new Error(`${code}: ${message}`) as PosixError;
  err.code = code;
  return err;
}

function mapDomError(err: any, path: string, defaultCode = "EIO"): PosixError {
  if (err && typeof err.code === "string") return err as PosixError;
  const name = err?.name || "";
  if (name === "NotFoundError") return posixError("ENOENT", `no such file or directory, '${path}'`);
  if (name === "TypeMismatchError") return posixError("ENOTDIR", `type mismatch, '${path}'`);
  if (name === "NotAllowedError" || name === "SecurityError")
    return posixError("EACCES", `permission denied, '${path}'`);
  if (name === "InvalidModificationError")
    return posixError("ENOTEMPTY", `invalid modification, '${path}'`);
  return posixError(defaultCode, `${err?.message || String(err)} ('${path}')`);
}

function normalizePath(p: string): string[] {
  const cleaned = p.replace(/\\/g, "/");
  const parts: string[] = [];
  for (const seg of cleaned.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return parts;
}

export interface FsaStat {
  type: "file" | "dir";
  mode: number;
  size: number;
  ino: number;
  dev: number;
  uid: number;
  gid: number;
  mtimeMs: number;
  ctimeMs: number;
  isFile(): boolean;
  isDirectory(): boolean;
  isSymbolicLink(): boolean;
}

function makeStat(type: "file" | "dir", size: number, mtimeMs: number): FsaStat {
  return {
    type,
    mode: type === "dir" ? 0o040755 : 0o100644,
    size,
    ino: 0,
    dev: 0,
    uid: 0,
    gid: 0,
    mtimeMs,
    ctimeMs: mtimeMs,
    isFile: () => type === "file",
    isDirectory: () => type === "dir",
    isSymbolicLink: () => false,
  };
}

export interface FsaAdapter {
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
  clearCache(): void;
}

export function createFsaAdapter(root: FileSystemDirectoryHandle): FsaAdapter {
  const dirCache = new Map<string, FileSystemDirectoryHandle>([["", root]]);

  function clearCache() {
    dirCache.clear();
    dirCache.set("", root);
  }

  function invalidatePrefix(parts: string[]) {
    const prefix = parts.join("/");
    for (const key of dirCache.keys()) {
      if (key === prefix || key.startsWith(prefix + "/")) {
        dirCache.delete(key);
      }
    }
  }

  async function resolveDir(
    parts: string[],
    create = false,
  ): Promise<FileSystemDirectoryHandle> {
    const key = parts.join("/");
    const cached = dirCache.get(key);
    if (cached) return cached;

    let current = root;
    let currentKey = "";
    for (const part of parts) {
      currentKey = currentKey ? `${currentKey}/${part}` : part;
      const hit = dirCache.get(currentKey);
      if (hit) {
        current = hit;
        continue;
      }
      try {
        current = await current.getDirectoryHandle(part, { create });
        dirCache.set(currentKey, current);
      } catch (err: any) {
        if (err?.name === "TypeMismatchError") {
          throw posixError("ENOTDIR", `not a directory, '${currentKey}'`);
        }
        throw mapDomError(err, "/" + currentKey);
      }
    }
    return current;
  }

  async function resolveParent(
    path: string,
    createDirs = false,
  ): Promise<{ parent: FileSystemDirectoryHandle; name: string; parts: string[] }> {
    const parts = normalizePath(path);
    if (!parts.length) {
      throw posixError("EISDIR", `illegal operation on root directory, '${path}'`);
    }
    const name = parts[parts.length - 1];
    const parent = await resolveDir(parts.slice(0, -1), createDirs);
    return { parent, name, parts };
  }

  const promises: FsaAdapter["promises"] = {
    async readFile(path, options) {
      const { parent, name } = await resolveParent(path);
      try {
        const fh = await parent.getFileHandle(name);
        const file = await fh.getFile();
        const encoding = typeof options === "string" ? options : options?.encoding;
        if (encoding === "utf8" || encoding === "utf-8") {
          return await file.text();
        }
        return new Uint8Array(await file.arrayBuffer());
      } catch (err: any) {
        if (err?.name === "TypeMismatchError") {
          throw posixError("EISDIR", `illegal operation on a directory, read '${path}'`);
        }
        throw mapDomError(err, path);
      }
    },

    async writeFile(path, data) {
      const { parent, name } = await resolveParent(path, false);
      try {
        const fh = await parent.getFileHandle(name, { create: true });
        const writable = await fh.createWritable();
        try {
          if (typeof data === "string") {
            await writable.write(data);
          } else {
            const bytes =
              data instanceof Uint8Array
                ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
                : new Uint8Array(data);
            await writable.write(bytes as unknown as BufferSource);
          }
          await writable.close();
        } catch (writeErr) {
          try {
            await writable.abort();
          } catch {}
          throw writeErr;
        }
      } catch (err: any) {
        if (err?.name === "TypeMismatchError") {
          throw posixError("EISDIR", `illegal operation on a directory, write '${path}'`);
        }
        throw mapDomError(err, path);
      }
    },

    async unlink(path) {
      const { parent, name, parts } = await resolveParent(path);
      try {
        await parent.removeEntry(name, { recursive: false });
        invalidatePrefix(parts);
      } catch (err: any) {
        throw mapDomError(err, path);
      }
    },

    async readdir(path) {
      const parts = normalizePath(path);
      const dir = await resolveDir(parts);
      const names: string[] = [];
      try {
        for await (const [name] of (dir as any).entries()) {
          names.push(name);
        }
        return names;
      } catch (err: any) {
        throw mapDomError(err, path);
      }
    },

    async readdirWithTypes(path) {
      const parts = normalizePath(path);
      const dir = await resolveDir(parts);
      const prefix = parts.join("/");
      const entries: { name: string; isDirectory: boolean }[] = [];
      try {
        for await (const [name, handle] of (dir as any).entries()) {
          const isDirectory = handle?.kind === "directory";
          if (isDirectory) {
            dirCache.set(prefix ? `${prefix}/${name}` : name, handle);
          }
          entries.push({ name, isDirectory });
        }
        return entries;
      } catch (err: any) {
        throw mapDomError(err, path);
      }
    },

    async mkdir(path, options) {
      const parts = normalizePath(path);
      if (!parts.length) return;
      const recursive = Boolean(options?.recursive);
      if (recursive) {
        await resolveDir(parts, true);
        return;
      }
      const parent = await resolveDir(parts.slice(0, -1), false);
      const name = parts[parts.length - 1];
      // Check if entry already exists
      try {
        await parent.getDirectoryHandle(name);
        throw posixError("EEXIST", `file already exists, mkdir '${path}'`);
      } catch (err: any) {
        if (err?.code === "EEXIST") throw err;
        if (err?.name === "TypeMismatchError") {
          throw posixError("EEXIST", `file already exists, mkdir '${path}'`);
        }
        if (err?.name !== "NotFoundError") {
          throw mapDomError(err, path);
        }
      }
      try {
        const created = await parent.getDirectoryHandle(name, { create: true });
        dirCache.set(parts.join("/"), created);
      } catch (err: any) {
        throw mapDomError(err, path);
      }
    },

    async rmdir(path) {
      const { parent, name, parts } = await resolveParent(path);
      try {
        // Ensure it is an empty directory
        const dir = await parent.getDirectoryHandle(name);
        for await (const _ of (dir as any).entries()) {
          throw posixError("ENOTEMPTY", `directory not empty, rmdir '${path}'`);
        }
        await parent.removeEntry(name, { recursive: false });
        invalidatePrefix(parts);
      } catch (err: any) {
        throw mapDomError(err, path);
      }
    },

    async stat(path) {
      const parts = normalizePath(path);
      if (!parts.length) {
        return makeStat("dir", 0, Date.now());
      }
      const parent = await resolveDir(parts.slice(0, -1));
      const name = parts[parts.length - 1];
      try {
        const fh = await parent.getFileHandle(name);
        const file = await fh.getFile();
        return makeStat("file", file.size, file.lastModified);
      } catch (err: any) {
        if (err?.name === "TypeMismatchError") {
          try {
            const dh = await parent.getDirectoryHandle(name);
            dirCache.set(parts.join("/"), dh);
            return makeStat("dir", 0, 0);
          } catch (dirErr: any) {
            throw mapDomError(dirErr, path);
          }
        }
        if (err?.name === "NotFoundError") {
          throw posixError("ENOENT", `no such file or directory, stat '${path}'`);
        }
        throw mapDomError(err, path);
      }
    },

    async lstat(path) {
      return promises.stat(path);
    },

    async chmod() {
      // File System Access API does not expose POSIX mode bits.
    },

    async readlink(path) {
      throw posixError("ENOENT", `symbolic links not supported in browser FSA, '${path}'`);
    },

    async symlink(_target, path) {
      throw posixError("ENOSYS", `symbolic links not supported in browser FSA, '${path}'`);
    },

    async flush() {
      // Writes complete atomically on FileSystemWritableFileStream.close().
    },
  };

  return { promises, clearCache };
}
