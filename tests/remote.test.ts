import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Engine } from "../src/engine";
import { MemoryWorkspaceRegistry } from "../src/fs/registry";

let root: string;
let nodeFsAdapter: { promises: Record<string, any> };

beforeEach(async () => {
  root = await fs.promises.mkdtemp(path.join(os.tmpdir(), "gitscope-remote-"));
  const p: Record<string, any> = {};
  for (const m of [
    "readFile",
    "writeFile",
    "unlink",
    "readdir",
    "mkdir",
    "rmdir",
    "stat",
    "lstat",
    "readlink",
    "chmod",
    "symlink",
  ]) {
    p[m] = async (...args: any[]) => {
      args[0] = path.join(root, args[0]);
      return (fs.promises as any)[m](...args);
    };
  }
  nodeFsAdapter = { promises: p };
});

afterEach(async () => {
  await fs.promises.rm(root, { recursive: true, force: true });
});

describe("Remote SimiaCryptus catalog & clone/fetch wiring", () => {
  it("loads catalog from /git/catalog and falls back to GitHub API when proxy returns 404", async () => {
    const requested: string[] = [];
    const fetchImpl = async (url: string) => {
      requested.push(String(url));
      if (String(url).endsWith("/catalog")) {
        return new Response("Not Found", { status: 404 });
      }
      return new Response(
        JSON.stringify([
          {
            name: "gitscope",
            full_name: "SimiaCryptus/gitscope",
            owner: { login: "SimiaCryptus" },
            description: "Local-first Git workspace",
            clone_url: "https://github.com/SimiaCryptus/gitscope.git",
            html_url: "https://github.com/SimiaCryptus/gitscope",
            default_branch: "main",
            pushed_at: "2026-11-28T00:00:00Z",
            stargazers_count: 10,
            language: "TypeScript",
            private: false,
          },
        ]),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const engine = new Engine(nodeFsAdapter, new MemoryWorkspaceRegistry(), {
      fetchImpl: fetchImpl as any,
    });

    const repos = await engine.catalog("https://gitscope.cognotik.com/git");
    expect(requested).toEqual([
      "https://gitscope.cognotik.com/git/catalog",
      "https://api.github.com/users/SimiaCryptus/repos?per_page=100&sort=updated",
    ]);
    expect(repos).toHaveLength(1);
    expect(repos[0].full_name).toBe("SimiaCryptus/gitscope");
  });

  it("rejects non-HTTPS clone URLs and restores previous workspace on failure", async () => {
    const engine = new Engine(nodeFsAdapter, new MemoryWorkspaceRegistry(), {
      http: {
        async request() {
          throw new Error("Simulated network error");
        },
      },
    });
    const original = await engine.create("keep-me");
    await expect(
      engine.cloneRemote({ url: "git@github.com:SimiaCryptus/gitscope.git" }),
    ).rejects.toThrow("Use an HTTPS repository URL");

    await expect(
      engine.cloneRemote({
        url: "https://github.com/SimiaCryptus/gitscope.git",
        proxyBase: "https://gitscope.cognotik.com/git",
      }),
    ).rejects.toThrow("Simulated network error");

    // Previous active workspace remains intact
    expect(engine.id).toBe(original.id);
    expect((await engine.snapshot()).name).toBe("keep-me");
  });

  it("rejects fetchRemote when workspace has no configured remote", async () => {
    const engine = new Engine(nodeFsAdapter, new MemoryWorkspaceRegistry());
    await engine.create("local-only");
    await expect(engine.fetchRemote()).rejects.toThrow("no configured remote");
  });
});
