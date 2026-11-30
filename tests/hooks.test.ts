import { describe, expect, it, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Engine } from "../src/engine";
import { validateHookName } from "../src/hooksCatalog";

let root: string;
let engine: Engine;

beforeEach(async () => {
  root = await fs.promises.mkdtemp(path.join(os.tmpdir(), "gitscope-hooks-"));
  const p: any = {};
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
  engine = new Engine({ promises: p });
});

afterEach(async () => {
  await fs.promises.rm(root, { recursive: true, force: true });
});

describe("Git hooks management in Engine", () => {
  it("lists standard hooks, saves, toggles, deletes, and configures core.hooksPath", async () => {
    await engine.create("hooks-repo");

    const initial = await engine.listHooks();
    expect(initial.hooksPath).toBe(".git/hooks");
    expect(initial.isCustomPath).toBe(false);
    const preCommit0 = initial.hooks.find((h) => h.name === "pre-commit");
    expect(preCommit0?.exists).toBe(false);
    expect(preCommit0?.enabled).toBe(false);

    // Save pre-commit enabled
    const afterSave = await engine.saveHook(
      "pre-commit",
      "#!/usr/bin/env bash\necho ok",
      true,
    );
    const preCommit1 = afterSave.hooks.find((h) => h.name === "pre-commit");
    expect(preCommit1?.exists).toBe(true);
    expect(preCommit1?.enabled).toBe(true);
    expect(preCommit1?.content).toBe("#!/usr/bin/env bash\necho ok\n");

    // Disable pre-commit
    const afterDisable = await engine.toggleHook("pre-commit", false);
    const preCommit2 = afterDisable.hooks.find((h) => h.name === "pre-commit");
    expect(preCommit2?.exists).toBe(true);
    expect(preCommit2?.enabled).toBe(false);
    expect(preCommit2?.content).toBe("#!/usr/bin/env bash\necho ok\n");

    // Re-enable pre-commit
    const afterEnable = await engine.toggleHook("pre-commit", true);
    const preCommit3 = afterEnable.hooks.find((h) => h.name === "pre-commit");
    expect(preCommit3?.exists).toBe(true);
    expect(preCommit3?.enabled).toBe(true);

    // Create custom hook
    const afterCustom = await engine.saveHook(
      "custom-check",
      "#!/bin/sh\nexit 0\n",
      true,
    );
    const custom = afterCustom.hooks.find((h) => h.name === "custom-check");
    expect(custom?.exists).toBe(true);
    expect(custom?.isCustom).toBe(true);

    // Delete pre-commit
    const afterDelete = await engine.deleteHook("pre-commit");
    expect(afterDelete.hooks.find((h) => h.name === "pre-commit")?.exists).toBe(
      false,
    );

    // Configure custom core.hooksPath
    const customPathSnap = await engine.setHooksPath(".githooks");
    expect(customPathSnap.hooksPath).toBe(".githooks");
    expect(customPathSnap.isCustomPath).toBe(true);
    expect(customPathSnap.configuredHooksPath).toBe(".githooks");

    const savedInCustom = await engine.saveHook(
      "commit-msg",
      "#!/bin/sh\nexit 0\n",
      true,
    );
    expect(
      savedInCustom.hooks.find((h) => h.name === "commit-msg")?.path,
    ).toBe(".githooks/commit-msg");

    // Reset core.hooksPath
    const resetSnap = await engine.setHooksPath(null);
    expect(resetSnap.hooksPath).toBe(".git/hooks");
    expect(resetSnap.isCustomPath).toBe(false);
  });

  it("rejects unsafe hook names", () => {
    expect(() => validateHookName("")).toThrow();
    expect(() => validateHookName("../evil")).toThrow();
    expect(() => validateHookName("pre-commit.sample")).toThrow();
    expect(() => validateHookName("pre-commit.disabled")).toThrow();
    expect(() => validateHookName(".hidden")).toThrow();
    expect(validateHookName("pre-commit")).toBe("pre-commit");
  });
});
