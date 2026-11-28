import { describe, it, expect } from "vitest";
import { createFsaAdapter } from "../src/fs/fsa-adapter";
import { MemoryWorkspaceRegistry } from "../src/fs/registry";
import { Engine } from "../src/engine";

/**
 * In-memory mock implementing the Web File System Access API spec
 * (`FileSystemDirectoryHandle` / `FileSystemFileHandle` / `FileSystemWritableFileStream`)
 * including spec-accurate DOMException names.
 */
class MockFileHandle {
  readonly kind = "file" as const;
  private data: Uint8Array;
  private modified: number;
  constructor(
    public readonly name: string,
    initial: Uint8Array = new Uint8Array(),
  ) {
    this.data = initial;
    this.modified = Date.now();
  }
  async getFile() {
    const bytes = this.data;
    const lastModified = this.modified;
    return {
      size: bytes.byteLength,
      lastModified,
      async arrayBuffer() {
        return bytes.slice().buffer;
      },
      async text() {
        return new TextDecoder().decode(bytes);
      },
    };
  }
  async createWritable() {
    let chunks: Uint8Array[] = [];
    const self = this;
    return {
      async write(chunk: string | ArrayBuffer | ArrayBufferView) {
        if (typeof chunk === "string") {
          chunks.push(new TextEncoder().encode(chunk));
        } else if (ArrayBuffer.isView(chunk)) {
          chunks.push(
            new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength).slice(),
          );
        } else {
          chunks.push(new Uint8Array(chunk).slice());
        }
      },
      async close() {
        const total = chunks.reduce((n, c) => n + c.byteLength, 0);
        const merged = new Uint8Array(total);
        let offset = 0;
        for (const c of chunks) {
          merged.set(c, offset);
          offset += c.byteLength;
        }
        self.data = merged;
        self.modified = Date.now();
      },
      async abort() {
        chunks = [];
      },
    };
  }
  async isSameEntry(other: any) {
    return other === this;
  }
}

class MockDirectoryHandle {
  readonly kind = "directory" as const;
  readonly children = new Map<string, MockDirectoryHandle | MockFileHandle>();
  permission: "granted" | "prompt" | "denied" = "granted";

  constructor(public readonly name: string) {}

  async queryPermission() {
    return this.permission;
  }
  async requestPermission() {
    this.permission = "granted";
    return "granted";
  }
  async isSameEntry(other: any) {
    return other === this;
  }
  async getDirectoryHandle(name: string, opts?: { create?: boolean }) {
    const existing = this.children.get(name);
    if (existing) {
      if (existing.kind !== "directory") {
        throw new DOMException("Path is a file", "TypeMismatchError");
      }
      return existing;
    }
    if (!opts?.create) {
      throw new DOMException("Not found", "NotFoundError");
    }
    const created = new MockDirectoryHandle(name);
    this.children.set(name, created);
    return created;
  }
  async getFileHandle(name: string, opts?: { create?: boolean }) {
    const existing = this.children.get(name);
    if (existing) {
      if (existing.kind !== "file") {
        throw new DOMException("Path is a directory", "TypeMismatchError");
      }
      return existing;
    }
    if (!opts?.create) {
      throw new DOMException("Not found", "NotFoundError");
    }
    const created = new MockFileHandle(name);
    this.children.set(name, created);
    return created;
  }
  async removeEntry(name: string, opts?: { recursive?: boolean }) {
    const existing = this.children.get(name);
    if (!existing) {
      throw new DOMException("Not found", "NotFoundError");
    }
    if (
      existing.kind === "directory" &&
      existing.children.size > 0 &&
      !opts?.recursive
    ) {
      throw new DOMException("Directory not empty", "InvalidModificationError");
    }
    this.children.delete(name);
  }
  async *entries(): AsyncIterableIterator<[string, MockDirectoryHandle | MockFileHandle]> {
    for (const entry of this.children.entries()) {
      yield entry;
    }
  }
}

describe("File System Access API adapter", () => {
  it("translates DOMExceptions to POSIX error codes and supports nested IO", async () => {
    const root = new MockDirectoryHandle("project");
    const adapter = createFsaAdapter(root as unknown as FileSystemDirectoryHandle);

    await expect(adapter.promises.stat("/missing.txt")).rejects.toMatchObject({
      code: "ENOENT",
    });

    await adapter.promises.mkdir("/src/nested", { recursive: true });
    await adapter.promises.writeFile("/src/nested/hello.txt", "hello world");

    const text = await adapter.promises.readFile("/src/nested/hello.txt", "utf8");
    expect(text).toBe("hello world");

    const raw = (await adapter.promises.readFile("/src/nested/hello.txt")) as Uint8Array;
    expect(new TextDecoder().decode(raw)).toBe("hello world");

    const st = await adapter.promises.stat("/src/nested/hello.txt");
    expect(st.isFile()).toBe(true);
    expect(st.isDirectory()).toBe(false);
    expect(st.size).toBe(11);

    const dirSt = await adapter.promises.stat("/src/nested");
    expect(dirSt.isDirectory()).toBe(true);

    expect(await adapter.promises.readdir("/src/nested")).toEqual(["hello.txt"]);

    await expect(adapter.promises.rmdir("/src/nested")).rejects.toMatchObject({
      code: "ENOTEMPTY",
    });

    await adapter.promises.unlink("/src/nested/hello.txt");
    await expect(adapter.promises.stat("/src/nested/hello.txt")).rejects.toMatchObject({
      code: "ENOENT",
    });

    await adapter.promises.rmdir("/src/nested");
    expect(await adapter.promises.readdir("/src")).toEqual([]);
  });
});

describe("LocalDirectoryWorkspace via Engine", () => {
  it("runs real Git workflows directly on a local folder without writing metadata files into it", async () => {
    const idbMock = createFsaAdapter(
      new MockDirectoryHandle("idb-root") as unknown as FileSystemDirectoryHandle,
    );
    const registry = new MemoryWorkspaceRegistry();
    const engine = new Engine(idbMock, registry);

    const localDir = new MockDirectoryHandle("my-local-repo");

    // Rejects non-git folder unless initIfMissing=true
    await expect(
      engine.openLocalDirectory(
        localDir as unknown as FileSystemDirectoryHandle,
        "my-local-repo",
        "readwrite",
        false,
      ),
    ).rejects.toThrow("NOT_A_GIT_REPO");

    // Initialize and open directly
    const initial = await engine.openLocalDirectory(
      localDir as unknown as FileSystemDirectoryHandle,
      "my-local-repo",
      "readwrite",
      true,
    );
    expect(initial.backend).toBe("local-fs");
    expect(initial.name).toBe("my-local-repo");

    // Save, stage, commit directly into the local folder
    await engine.save("README.md", "# Local Repo\n");
    await engine.stage(".");
    const first = await engine.commit("Initial local commit");
    expect(first.commits).toHaveLength(1);
    expect(await engine.file("README.md")).toBe("# Local Repo\n");

    // Branch, edit, merge conflict & resolve
    await engine.branch("feature/update");
    await engine.checkout("feature/update");
    await engine.save("README.md", "# Local Repo\nFeature line\n");
    await engine.stage(".");
    await engine.commit("Feature change");

    await engine.checkout("main");
    await engine.save("README.md", "# Local Repo\nMain line\n");
    await engine.stage(".");
    await engine.commit("Main change");

    const conflicting = await engine.merge("feature/update");
    expect(conflicting.pending?.conflicts).toHaveLength(1);

    // Ensure ZERO GitScope metadata files were polluted into the user's local folder
    expect([...localDir.children.keys()].some((k) => k.startsWith("meta-"))).toBe(
      false,
    );

    await engine.resolve("README.md", "# Local Repo\nResolved line\n");
    const merged = await engine.finish();
    expect(merged.pending).toBeNull();
    expect(merged.commits.find((c) => c.oid === merged.head)?.parents).toHaveLength(2);

    // Prunes heavy directories like node_modules from working tree walk
    const nm = await localDir.getDirectoryHandle("node_modules", { create: true });
    const pkg = await nm.getFileHandle("huge.js", { create: true });
    const w = await pkg.createWritable();
    await w.write("console.log('ignored');");
    await w.close();

    const refreshed = await engine.refresh();
    expect(refreshed.files).toContain("README.md");
    expect(refreshed.files.some((f) => f.startsWith("node_modules"))).toBe(false);

    // Permission check on reload
    localDir.permission = "prompt";
    await expect(engine.open(merged.id)).rejects.toThrow("PERMISSION_REQUIRED:");
    localDir.permission = "granted";
    const reopened = await engine.open(merged.id);
    expect(reopened.head).toBe(merged.head);
  });
});
