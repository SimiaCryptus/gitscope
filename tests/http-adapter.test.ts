import { describe, it, expect } from "vitest";
import * as git from "isomorphic-git";
import {
  createHttpFsAdapter,
  DEFAULT_INDEX_FILE,
  DEFAULT_MANIFEST_FILE,
  deriveHttpRepoName,
  fetchHttpCatalog,
  fetchHttpManifest,
  isImmutableGitPath,
  normalizeHttpRepoUrl,
} from "../src/fs/http-adapter";
import { MemoryWorkspaceRegistry } from "../src/fs/registry";
import { Engine } from "../src/engine";
import type { HttpDirEntry, HttpRepoLayout, HttpRepoManifest } from "../src/types";

/**
 * Simple in-memory POSIX-like filesystem used to build a real isomorphic-git
 * repository and publish it into a mock static HTTP bucket.
 */
class MemFs {
  files = new Map<string, Uint8Array>();
  dirs = new Set<string>([""]);

  private norm(p: string): string {
    return p
      .replace(/\\/g, "/")
      .split("/")
      .filter((s) => s && s !== ".")
      .join("/");
  }

  private ensureParent(key: string) {
    const parts = key.split("/");
    for (let i = 1; i < parts.length; i++) {
      this.dirs.add(parts.slice(0, i).join("/"));
    }
  }

  promises = {
    readFile: async (p: string, opts?: any) => {
      const k = this.norm(p);
      const data = this.files.get(k);
      if (!data) {
        const e: any = new Error(`ENOENT: ${p}`);
        e.code = "ENOENT";
        throw e;
      }
      const enc = typeof opts === "string" ? opts : opts?.encoding;
      if (enc === "utf8" || enc === "utf-8") {
        return new TextDecoder().decode(data);
      }
      return new Uint8Array(data);
    },
    writeFile: async (p: string, data: Uint8Array | string) => {
      const k = this.norm(p);
      this.ensureParent(k);
      this.files.set(
        k,
        typeof data === "string"
          ? new TextEncoder().encode(data)
          : new Uint8Array(data),
      );
    },
    unlink: async (p: string) => {
      const k = this.norm(p);
      if (!this.files.delete(k)) {
        const e: any = new Error(`ENOENT: ${p}`);
        e.code = "ENOENT";
        throw e;
      }
    },
    readdir: async (p: string) => {
      const k = this.norm(p);
      if (!this.dirs.has(k)) {
        const e: any = new Error(`ENOENT: ${p}`);
        e.code = "ENOENT";
        throw e;
      }
      const prefix = k ? k + "/" : "";
      const names = new Set<string>();
      for (const fk of this.files.keys()) {
        if (fk.startsWith(prefix)) {
          const rest = fk.slice(prefix.length);
          const seg = rest.split("/")[0];
          if (seg) names.add(seg);
        }
      }
      for (const dk of this.dirs) {
        if (dk && dk.startsWith(prefix)) {
          const rest = dk.slice(prefix.length);
          const seg = rest.split("/")[0];
          if (seg) names.add(seg);
        }
      }
      return [...names].sort();
    },
    mkdir: async (p: string) => {
      const k = this.norm(p);
      this.ensureParent(k);
      this.dirs.add(k);
    },
    rmdir: async (p: string) => {
      this.dirs.delete(this.norm(p));
    },
    stat: async (p: string) => {
      const k = this.norm(p);
      if (this.files.has(k)) {
        const size = this.files.get(k)!.byteLength;
        return {
          type: "file",
          mode: 0o100644,
          size,
          ino: 0,
          dev: 0,
          uid: 0,
          gid: 0,
          mtimeMs: 1700000000000,
          ctimeMs: 1700000000000,
          isFile: () => true,
          isDirectory: () => false,
          isSymbolicLink: () => false,
        };
      }
      if (this.dirs.has(k)) {
        return {
          type: "dir",
          mode: 0o040755,
          size: 0,
          ino: 0,
          dev: 0,
          uid: 0,
          gid: 0,
          mtimeMs: 1700000000000,
          ctimeMs: 1700000000000,
          isFile: () => false,
          isDirectory: () => true,
          isSymbolicLink: () => false,
        };
      }
      const e: any = new Error(`ENOENT: ${p}`);
      e.code = "ENOENT";
      throw e;
    },
    lstat: async (p: string) => this.promises.stat(p),
    chmod: async () => {},
    readlink: async (p: string) => {
      const e: any = new Error(`ENOENT: ${p}`);
      e.code = "ENOENT";
      throw e;
    },
    symlink: async () => {},
    flush: async () => {},
  };
}

/**
 * Publishes a MemFs repo into a mock static HTTP bucket map (URL -> bytes)
 * with `.gitscope-manifest.json` and per-directory `.gitscope-index.json`.
 */
function publishMemFsToBucket(
  mem: MemFs,
  baseUrl: string,
  layout: HttpRepoLayout,
  revision = "rev-1",
): Map<string, Uint8Array> {
  const bucket = new Map<string, Uint8Array>();
  const enc = (s: string) => new TextEncoder().encode(s);
  const includedFiles = new Map<string, Uint8Array>();

  for (const [k, bytes] of mem.files.entries()) {
    if (layout === "git-only" && !k.startsWith(".git/")) continue;
    includedFiles.set(k, bytes);
  }

  const dirs = new Set<string>([""]);
  for (const k of includedFiles.keys()) {
    const parts = k.split("/");
    for (let i = 1; i < parts.length; i++) {
      dirs.add(parts.slice(0, i).join("/"));
    }
  }

  const dirEntries = new Map<string, HttpDirEntry[]>();
  for (const d of dirs) {
    const prefix = d ? d + "/" : "";
    const entriesMap = new Map<string, HttpDirEntry>();
    for (const [fk, bytes] of includedFiles.entries()) {
      if (!fk.startsWith(prefix)) continue;
      const rest = fk.slice(prefix.length);
      const slash = rest.indexOf("/");
      if (slash === -1) {
        entriesMap.set(rest, {
          name: rest,
          type: "file",
          size: bytes.byteLength,
          mtimeMs: 1700000000000,
        });
      } else {
        const sub = rest.slice(0, slash);
        if (!entriesMap.has(sub)) {
          entriesMap.set(sub, { name: sub, type: "dir" });
        }
      }
    }
    const sorted = [...entriesMap.values()].sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    dirEntries.set(d, sorted);
    const indexPath = d ? `${d}/${DEFAULT_INDEX_FILE}` : DEFAULT_INDEX_FILE;
    bucket.set(
      `${baseUrl}/${indexPath
        .split("/")
        .map(encodeURIComponent)
        .join("/")}`,
      enc(JSON.stringify({ version: 1, dir: d || ".", entries: sorted })),
    );
  }

  for (const [fk, bytes] of includedFiles.entries()) {
    bucket.set(
      `${baseUrl}/${fk.split("/").map(encodeURIComponent).join("/")}`,
      bytes,
    );
  }

  const inlineDirs: Record<string, HttpDirEntry[]> = {};
  for (const [d, entries] of dirEntries.entries()) {
    if (d === "" || d === ".git" || d.startsWith(".git/refs") || d === ".git/objects" || d === ".git/objects/pack") {
      inlineDirs[d || "."] = entries;
    }
  }

  const manifest: HttpRepoManifest = {
    version: 1,
    name: "sample-http-repo",
    generatedAt: "2026-12-17T15:30:00Z",
    revision,
    layout,
    indexFile: DEFAULT_INDEX_FILE,
    defaultBranch: "main",
    inlineDirs,
  };
  bucket.set(`${baseUrl}/${DEFAULT_MANIFEST_FILE}`, enc(JSON.stringify(manifest)));
  return bucket;
}

function createMockFetch(bucket: Map<string, Uint8Array>) {
  const requests: string[] = [];
  const fetchImpl: typeof fetch = async (input) => {
    const url = typeof input === "string" ? input : input.toString();
    requests.push(url);
    const data = bucket.get(url);
    if (!data) {
      return new Response("Not Found", { status: 404 });
    }
    return new Response(new Uint8Array(data), {
      status: 200,
      headers: {
        "Content-Type": url.endsWith(".json")
          ? "application/json"
          : "application/octet-stream",
      },
    });
  };
  return { fetchImpl, requests };
}

describe("http-adapter utilities", () => {
  it("normalizes HTTP repo URLs and strips manifest suffixes", () => {
    expect(normalizeHttpRepoUrl("https://example.com/repo/")).toBe(
      "https://example.com/repo",
    );
    expect(
      normalizeHttpRepoUrl("https://example.com/repo/.gitscope-manifest.json?x=1#top"),
    ).toBe("https://example.com/repo");
    expect(() => normalizeHttpRepoUrl("ftp://example.com/repo")).toThrow(
      /Unsupported URL protocol/,
    );
    expect(() => normalizeHttpRepoUrl("not a url")).toThrow(/Invalid repository URL/);
  });

  it("derives readable repository names and identifies immutable Git paths", () => {
    expect(deriveHttpRepoName("https://bucket.s3.amazonaws.com/repos/my-app")).toBe(
      "my-app",
    );
    expect(
      deriveHttpRepoName("https://bucket.s3.amazonaws.com/repos/my-app", {
        version: 1,
        layout: "git-only",
        name: "Custom Name",
      }),
    ).toBe("Custom Name");

    expect(isImmutableGitPath(".git/objects/pack/pack-abc123.pack")).toBe(true);
    expect(isImmutableGitPath(".git/objects/pack/pack-abc123.idx")).toBe(true);
    expect(
      isImmutableGitPath(".git/objects/ab/0123456789abcdef0123456789abcdef012345"),
    ).toBe(true);
    expect(isImmutableGitPath(".git/HEAD")).toBe(false);
    expect(isImmutableGitPath(".git/packed-refs")).toBe(false);
  });
});

describe("HttpFsAdapter", () => {
  it("serves listings without 404 probes, hides manifest files, encodes paths, and blocks writes", async () => {
    const baseUrl = "https://static.example.com/demo";
    const enc = (s: string) => new TextEncoder().encode(s);
    const bucket = new Map<string, Uint8Array>();

    const manifest: HttpRepoManifest = {
      version: 1,
      name: "demo",
      revision: "r1",
      layout: "full",
      inlineDirs: {
        ".": [
          { name: "docs", type: "dir" },
          { name: "hello #1.txt", type: "file", size: 5, mtimeMs: 1000 },
          { name: DEFAULT_MANIFEST_FILE, type: "file", size: 99 },
          { name: DEFAULT_INDEX_FILE, type: "file", size: 99 },
        ],
      },
    };
    bucket.set(`${baseUrl}/${DEFAULT_MANIFEST_FILE}`, enc(JSON.stringify(manifest)));
    bucket.set(
      `${baseUrl}/docs/${DEFAULT_INDEX_FILE}`,
      enc(
        JSON.stringify({
          version: 1,
          dir: "docs",
          entries: [{ name: "readme.md", type: "file", size: 7, mtimeMs: 2000 }],
        }),
      ),
    );
    bucket.set(`${baseUrl}/hello%20%231.txt`, enc("world"));
    bucket.set(`${baseUrl}/docs/readme.md`, enc("# hello"));

    const { fetchImpl, requests } = createMockFetch(bucket);
    const loaded = await fetchHttpManifest(baseUrl, fetchImpl);
    const adapter = createHttpFsAdapter(loaded.baseUrl, loaded.manifest, fetchImpl);

    // Inline root directory hides manifest/index files and makes 0 extra HTTP requests
    const countAfterInit = requests.length;
    expect(await adapter.promises.readdir("/")).toEqual(["docs", "hello #1.txt"]);
    expect(await adapter.promises.readdirWithTypes("/")).toEqual([
      { name: "docs", isDirectory: true },
      { name: "hello #1.txt", isDirectory: false },
    ]);
    expect(requests.length).toBe(countAfterInit);

    // Missing file and missing nested directory throw ENOENT with 0 HTTP requests
    await expect(adapter.promises.stat("/does-not-exist")).rejects.toMatchObject({
      code: "ENOENT",
    });
    await expect(
      adapter.promises.readFile("/missing-dir/sub/file.txt"),
    ).rejects.toMatchObject({ code: "ENOENT" });
    expect(requests.length).toBe(countAfterInit);

    // Special characters in filename are URL-encoded properly
    expect(await adapter.promises.readFile("/hello #1.txt", "utf8")).toBe("world");

    // Lazy subdirectory index + file read
    expect(await adapter.promises.readdir("/docs")).toEqual(["readme.md"]);
    const stat = await adapter.promises.stat("/docs/readme.md");
    expect(stat.isFile()).toBe(true);
    expect(stat.size).toBe(7);
    expect(await adapter.promises.readFile("/docs/readme.md", "utf8")).toBe("# hello");

    // All write methods throw EROFS
    await expect(adapter.promises.writeFile("/a.txt", "x")).rejects.toMatchObject({
      code: "EROFS",
    });
    await expect(adapter.promises.unlink("/hello #1.txt")).rejects.toMatchObject({
      code: "EROFS",
    });
    await expect(adapter.promises.mkdir("/newdir")).rejects.toMatchObject({
      code: "EROFS",
    });
    await expect(adapter.promises.rmdir("/docs")).rejects.toMatchObject({
      code: "EROFS",
    });
    await expect(adapter.promises.chmod("/hello #1.txt", 0o755)).rejects.toMatchObject({
      code: "EROFS",
    });
  });

  it("loads a multi-repo catalog JSON", async () => {
    const baseUrl = "https://static.example.com";
    const bucket = new Map<string, Uint8Array>([
      [
        `${baseUrl}/.gitscope-catalog.json`,
        new TextEncoder().encode(
          JSON.stringify({
            version: 1,
            title: "Public Repos",
            repos: [{ name: "alpha", path: "repos/alpha/" }],
          }),
        ),
      ],
    ]);
    const { fetchImpl } = createMockFetch(bucket);
    const catalog = await fetchHttpCatalog(baseUrl, fetchImpl);
    expect(catalog.title).toBe("Public Repos");
    expect(catalog.repos).toHaveLength(1);
    expect(catalog.repos[0].name).toBe("alpha");
  });
});

describe("Engine with http-fs backend", () => {
  async function createSampleGitRepo(): Promise<{ mem: MemFs; secondOid: string }> {
    const mem = new MemFs();
    await git.init({ fs: mem as any, dir: "/", defaultBranch: "main" });
    await mem.promises.writeFile("/README.md", "# HTTP Repo\nInitial line.\n");
    await mem.promises.writeFile("/src/app.ts", "export const v = 1;\n");
    await git.add({ fs: mem as any, dir: "/", filepath: "README.md" });
    await git.add({ fs: mem as any, dir: "/", filepath: "src/app.ts" });
    const author = { name: "Alice", email: "alice@example.com", timestamp: 1700000000, timezoneOffset: 0 };
    await git.commit({ fs: mem as any, dir: "/", message: "Initial commit", author });

    await mem.promises.writeFile("/src/app.ts", "export const v = 2;\n");
    await git.add({ fs: mem as any, dir: "/", filepath: "src/app.ts" });
    const secondOid = await git.commit({
      fs: mem as any,
      dir: "/",
      message: "Bump version to 2",
      author: { ...author, timestamp: 1700000100 },
    });
    await git.tag({ fs: mem as any, dir: "/", ref: "v0.1.0", object: secondOid });
    return { mem, secondOid };
  }

  it("mounts a git-only HTTP repo, skips statusMatrix, reads files from HEAD, and enforces read-only", async () => {
    const { mem, secondOid } = await createSampleGitRepo();
    const baseUrl = "https://repos.example.com/sample";
    const bucket = publishMemFsToBucket(mem, baseUrl, "git-only", "rev-1");
    const { fetchImpl } = createMockFetch(bucket);

    const engine = new Engine(new MemFs(), new MemoryWorkspaceRegistry(), {
      fetchImpl,
    });
    const snap = await engine.openHttpRepo(baseUrl);

    expect(snap.backend).toBe("http-fs");
    expect(snap.permissionMode).toBe("read");
    expect(snap.httpMount?.url).toBe(baseUrl);
    expect(snap.httpMount?.layout).toBe("git-only");
    expect(snap.head).toBe(secondOid);
    expect(snap.commits).toHaveLength(2);
    expect(snap.tags.map((t) => t.name)).toContain("v0.1.0");
    expect(snap.status).toEqual([]);
    expect(snap.files).toEqual(["README.md", "src/app.ts"]);

    // Reads working file via HEAD blob in git-only mode
    expect(await engine.file("src/app.ts")).toBe("export const v = 2;\n");

    // Reads commit diff detail
    const detail = await engine.detail(secondOid);
    expect(detail.changed.map((c) => c.path)).toEqual(["src/app.ts"]);
    expect(detail.changed[0].before).toContain("v = 1");
    expect(detail.changed[0].after).toContain("v = 2");

    // Re-opening same URL reuses workspace record
    const snap2 = await engine.openHttpRepo(baseUrl + "/");
    expect(snap2.id).toBe(snap.id);
    expect((await engine.list()).filter((w) => w.backend === "http-fs")).toHaveLength(1);

    // Re-opening by workspace ID works
    const reopened = await engine.open(snap.id);
    expect(reopened.head).toBe(secondOid);

    // Mutating operations are blocked
    await expect(engine.run("save", ["README.md", "hacked"])).rejects.toThrow(
      /read-only/i,
    );
    await expect(engine.run("commit", ["nope"])).rejects.toThrow(/read-only/i);

    // Publish a 3rd commit and verify refresh() picks it up
    await mem.promises.writeFile("/src/app.ts", "export const v = 3;\n");
    await git.add({ fs: mem as any, dir: "/", filepath: "src/app.ts" });
    const thirdOid = await git.commit({
      fs: mem as any,
      dir: "/",
      message: "Bump version to 3",
      author: { name: "Alice", email: "alice@example.com", timestamp: 1700000200, timezoneOffset: 0 },
    });
    const updatedBucket = publishMemFsToBucket(mem, baseUrl, "git-only", "rev-2");
    bucket.clear();
    for (const [k, v] of updatedBucket.entries()) bucket.set(k, v);

    const refreshed = await engine.refresh();
    expect(refreshed.head).toBe(thirdOid);
    expect(refreshed.commits).toHaveLength(3);
    expect(await engine.file("src/app.ts")).toBe("export const v = 3;\n");
  });

  it("mounts a full layout HTTP repo and reads working tree files directly", async () => {
    const { mem, secondOid } = await createSampleGitRepo();
    const baseUrl = "https://repos.example.com/full-sample";
    const bucket = publishMemFsToBucket(mem, baseUrl, "full", "rev-1");
    const { fetchImpl } = createMockFetch(bucket);

    const engine = new Engine(new MemFs(), new MemoryWorkspaceRegistry(), {
      fetchImpl,
    });
    const snap = await engine.openHttpRepo(baseUrl, "Full Sample");

    expect(snap.name).toBe("Full Sample");
    expect(snap.httpMount?.layout).toBe("full");
    expect(snap.head).toBe(secondOid);
    expect(snap.files.sort()).toEqual(["README.md", "src/app.ts"]);
    expect(await engine.file("README.md")).toContain("# HTTP Repo");
  });
});
