import { describe, expect, it, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as git from "isomorphic-git";
import { Engine } from "../src/engine";
import {
  buildRelativeGitdirPointer,
  classifySubmoduleStatus,
  deriveSubmodulePathFromUrl,
  parseGitmodules,
  removeGitmodule,
  resolveGitdirPointer,
  resolveSubmoduleUrl,
  serializeGitmodules,
  upsertGitmodule,
  validateSubmodulePath,
} from "../src/submodules";

describe("submodules utilities", () => {
  it("parses and serializes .gitmodules cleanly", () => {
    const raw = `
# Submodules
[submodule "gitscope"]
\tpath = gitscope
\turl = https://github.com/SimiaCryptus/gitscope.git
\tbranch = main
\tshallow = true
[submodule "libs/core"]
\tpath = libs/core
\turl = ../core.git
\tupdate = rebase
\tignore = dirty
`;
    const parsed = parseGitmodules(raw);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      name: "gitscope",
      path: "gitscope",
      url: "https://github.com/SimiaCryptus/gitscope.git",
      branch: "main",
      shallow: true,
    });
    expect(parsed[1]).toMatchObject({
      name: "libs/core",
      path: "libs/core",
      url: "../core.git",
      update: "rebase",
      ignore: "dirty",
    });

    const roundTrip = parseGitmodules(serializeGitmodules(parsed));
    expect(roundTrip).toEqual(parsed);
  });

  it("upserts and removes entries from .gitmodules", () => {
    const initial = upsertGitmodule("", {
      name: "a",
      path: "libs/a",
      url: "https://github.com/org/a.git",
    });
    const withB = upsertGitmodule(initial, {
      name: "b",
      path: "libs/b",
      url: "https://github.com/org/b.git",
      branch: "dev",
    });
    expect(parseGitmodules(withB)).toHaveLength(2);

    const updatedA = upsertGitmodule(withB, {
      name: "a",
      path: "libs/a",
      url: "https://github.com/org/a-new.git",
    });
    expect(parseGitmodules(updatedA).find((e) => e.name === "a")?.url).toBe(
      "https://github.com/org/a-new.git",
    );

    const withoutA = removeGitmodule(updatedA, "libs/a");
    expect(parseGitmodules(withoutA).map((e) => e.name)).toEqual(["b"]);
  });

  it("resolves relative submodule URLs against HTTPS and SCP parent remotes", () => {
    expect(
      resolveSubmoduleUrl(
        "../sibling.git",
        "https://github.com/SimiaCryptus/git-untangle.git",
      ),
    ).toBe("https://github.com/SimiaCryptus/sibling.git");

    expect(
      resolveSubmoduleUrl(
        "../sibling.git",
        "git@github.com:SimiaCryptus/git-untangle.git",
      ),
    ).toBe("git@github.com:SimiaCryptus/sibling.git");

    expect(
      resolveSubmoduleUrl(
        "https://github.com/other/repo.git",
        "https://github.com/SimiaCryptus/git-untangle.git",
      ),
    ).toBe("https://github.com/other/repo.git");
  });

  it("resolves and builds gitdir pointers for nested submodule paths", () => {
    expect(
      buildRelativeGitdirPointer("libs/sub", "libs/sub"),
    ).toBe("../../.git/modules/libs/sub");

    expect(
      resolveGitdirPointer("gitdir: ../../.git/modules/libs/sub\n", "libs/sub"),
    ).toBe(".git/modules/libs/sub");

    expect(
      resolveGitdirPointer("gitdir: ../../../outside", "libs/sub"),
    ).toBeNull();
  });

  it("validates paths, derives names from URLs, and classifies status", () => {
    expect(deriveSubmodulePathFromUrl("https://github.com/org/my-lib.git")).toBe(
      "my-lib",
    );
    expect(() => validateSubmodulePath("../escape")).toThrow();
    expect(() => validateSubmodulePath(".git/foo")).toThrow();
    expect(validateSubmodulePath("./libs/core/")).toBe("libs/core");

    expect(
      classifySubmoduleStatus({
        inGitmodules: true,
        recordedOid: "aaa",
        initialized: false,
        dirty: false,
      }),
    ).toBe("uninitialized");
    expect(
      classifySubmoduleStatus({
        inGitmodules: true,
        recordedOid: "aaa",
        initialized: true,
        checkedOutOid: "aaa",
        dirty: false,
      }),
    ).toBe("clean");
    expect(
      classifySubmoduleStatus({
        inGitmodules: true,
        recordedOid: "aaa",
        initialized: true,
        checkedOutOid: "bbb",
        dirty: false,
      }),
    ).toBe("modified");
    expect(
      classifySubmoduleStatus({
        inGitmodules: true,
        recordedOid: "aaa",
        initialized: true,
        checkedOutOid: "aaa",
        dirty: true,
      }),
    ).toBe("dirty");
  });
});

describe("Submodules in Engine", () => {
  let root: string;
  let engine: Engine;
  let fsObj: any;

  beforeEach(async () => {
    root = await fs.promises.mkdtemp(
      path.join(os.tmpdir(), "gitscope-submodules-"),
    );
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
    fsObj = { promises: p };
    engine = new Engine(fsObj);
  });

  afterEach(async () => {
    await fs.promises.rm(root, { recursive: true, force: true });
  });

  it("adds, lists, edits, syncs, inspects logs, excludes from walk, and removes submodules", async () => {
    await engine.create("superproject");
    await engine.addRemote(
      "origin",
      "https://github.com/SimiaCryptus/superproject.git",
    );

    // Add submodule without network clone
    const added = await engine.addSubmodule({
      url: "../child-lib.git",
      path: "libs/child",
      branch: "main",
      clone: false,
    });
    expect(added.hasGitmodules).toBe(true);
    expect(added.submodules).toHaveLength(1);
    expect(added.submodules[0]).toMatchObject({
      name: "libs/child",
      path: "libs/child",
      url: "../child-lib.git",
      resolvedUrl: "https://github.com/SimiaCryptus/child-lib.git",
      branch: "main",
      configured: true,
      initialized: false,
      status: "missing-gitlink",
    });

    // Initialize a real local git repository at libs/child using a gitfile pointer to .git/modules/libs/child
    const subAbsDir = engine.joinPath(engine.dir, "libs/child");
    const subAbsGitdir = engine.joinPath(engine.dir, ".git/modules/libs/child");
    await engine.mkdir(subAbsDir);
    await engine.mkdir(subAbsGitdir);
    await git.init({
      fs: fsObj,
      dir: subAbsDir,
      gitdir: subAbsGitdir,
      defaultBranch: "main",
    });
    await engine.write(
      engine.joinPath(subAbsDir, ".git"),
      "gitdir: ../../.git/modules/libs/child\n",
    );
    await engine.write(
      engine.joinPath(subAbsDir, "index.ts"),
      "export const answer = 42;\n",
    );
    await git.add({
      fs: fsObj,
      dir: subAbsDir,
      gitdir: subAbsGitdir,
      filepath: "index.ts",
    });
    const subCommitOid = await git.commit({
      fs: fsObj,
      dir: subAbsDir,
      gitdir: subAbsGitdir,
      message: "Initial child commit\n",
      author: {
        name: "Test",
        email: "test@example.com",
        timestamp: 1700000000,
        timezoneOffset: 0,
      },
    });

    // Record a 160000 gitlink commit in superproject HEAD pointing to subCommitOid
    const headOid = await engine.oid();
    const { commit: headCommit } = await git.readCommit({
      ...engine.ctx,
      oid: headOid,
    });
    const { tree: rootTree } = await git.readTree({
      ...engine.ctx,
      oid: headCommit.tree,
    });
    const libsTreeOid = await git.writeTree({
      ...engine.ctx,
      tree: [{ mode: "160000", path: "child", oid: subCommitOid, type: "commit" }],
    });
    const nextRootTreeOid = await git.writeTree({
      ...engine.ctx,
      tree: [
        ...rootTree,
        { mode: "040000", path: "libs", oid: libsTreeOid, type: "tree" },
      ],
    });
    const superCommitOid = await git.writeCommit({
      ...engine.ctx,
      commit: {
        message: "Add libs/child submodule\n",
        tree: nextRootTreeOid,
        parent: [headOid],
        author: {
          name: "Test",
          email: "test@example.com",
          timestamp: 1700000100,
          timezoneOffset: 0,
        },
        committer: {
          name: "Test",
          email: "test@example.com",
          timestamp: 1700000100,
          timezoneOffset: 0,
        },
      },
    });
    await git.writeRef({
      ...engine.ctx,
      ref: "refs/heads/main",
      value: superCommitOid,
      force: true,
    });

    // validateTrees should accept 160000 submodule gitlinks cleanly
    const snap = await engine.refresh();
    await expect(engine.validateTrees(snap.commits)).resolves.toBeUndefined();

    // Superproject working tree walk should NOT include files inside libs/child
    expect(snap.files).not.toContain("libs/child/index.ts");
    expect(snap.files).toContain(".gitmodules");

    // listSubmodules should report clean initialized status
    const listed = await engine.listSubmodules();
    expect(listed.submodules[0]).toMatchObject({
      name: "libs/child",
      path: "libs/child",
      recordedOid: subCommitOid,
      checkedOutOid: subCommitOid,
      checkedOutBranch: "main",
      checkedOutMessage: "Initial child commit",
      initialized: true,
      dirty: false,
      gitdir: ".git/modules/libs/child",
      status: "clean",
    });

    // submoduleLog should return commits from the submodule
    const subLog = await engine.submoduleLog("libs/child", 10);
    expect(subLog.commits).toHaveLength(1);
    expect(subLog.commits[0].oid).toBe(subCommitOid);
    expect(subLog.commits[0].message).toBe("Initial child commit");

    // Dirtying a file inside the submodule should mark status as "dirty"
    await engine.write(
      engine.joinPath(subAbsDir, "index.ts"),
      "export const answer = 43;\n",
    );
    const dirtyList = await engine.listSubmodules();
    expect(dirtyList.submodules[0].dirty).toBe(true);
    expect(dirtyList.submodules[0].status).toBe("dirty");

    // Edit & sync URL should update .gitmodules and submodule's origin remote
    const edited = await engine.editSubmodule({
      name: "libs/child",
      url: "https://github.com/SimiaCryptus/child-renamed.git",
      branch: "develop",
      syncConfig: true,
    });
    expect(edited.submodules[0].url).toBe(
      "https://github.com/SimiaCryptus/child-renamed.git",
    );
    expect(edited.submodules[0].branch).toBe("develop");
    const subRemotes = await git.listRemotes({
      fs: fsObj,
      dir: subAbsDir,
      gitdir: subAbsGitdir,
    });
    expect(subRemotes.find((r) => r.remote === "origin")?.url).toBe(
      "https://github.com/SimiaCryptus/child-renamed.git",
    );

    // Terminal `git submodule status`
    const termStatus = await engine.terminal("git submodule status");
    expect(termStatus).toContain(subCommitOid);
    expect(termStatus).toContain("libs/child");
    expect(termStatus).toContain("[dirty]");

    // Remove submodule
    const afterRemove = await engine.removeSubmodule("libs/child", {
      removeFiles: true,
    });
    // Still shows untracked-gitlink because HEAD commit still has the 160000 tree entry,
    // while .gitmodules and working files are removed
    expect(afterRemove.hasGitmodules).toBe(false);
    expect(afterRemove.submodules[0]?.status).toBe("untracked-gitlink");
    expect(afterRemove.submodules[0]?.initialized).toBe(false);
  });

  it("discovers and manages recursively nested submodules (depth >= 1)", async () => {
    await engine.create("root-super");
    await engine.addRemote(
      "origin",
      "https://github.com/SimiaCryptus/root-super.git",
    );
    await engine.addSubmodule({
      url: "https://github.com/SimiaCryptus/mid.git",
      path: "mid",
      clone: false,
    });

    // Initialize `mid` submodule repo
    const midDir = engine.joinPath(engine.dir, "mid");
    const midGitdir = engine.joinPath(engine.dir, ".git/modules/mid");
    await engine.mkdir(midDir);
    await engine.mkdir(midGitdir);
    await git.init({
      fs: fsObj,
      dir: midDir,
      gitdir: midGitdir,
      defaultBranch: "main",
    });
    await engine.write(
      engine.joinPath(midDir, ".git"),
      "gitdir: ../.git/modules/mid\n",
    );
    await engine.write(
      engine.joinPath(midDir, ".gitmodules"),
      '[submodule "leaf"]\n\tpath = leaf\n\turl = ../leaf.git\n',
    );
    await git.addRemote({
      fs: fsObj,
      dir: midDir,
      gitdir: midGitdir,
      remote: "origin",
      url: "https://github.com/SimiaCryptus/mid.git",
    });

    // Initialize nested `mid/leaf` submodule repo
    const leafDir = engine.joinPath(midDir, "leaf");
    const leafGitdir = engine.joinPath(midGitdir, "modules/leaf");
    await engine.mkdir(leafDir);
    await engine.mkdir(leafGitdir);
    await git.init({
      fs: fsObj,
      dir: leafDir,
      gitdir: leafGitdir,
      defaultBranch: "main",
    });
    await engine.write(
      engine.joinPath(leafDir, ".git"),
      "gitdir: ../../.git/modules/mid/modules/leaf\n",
    );
    await engine.write(engine.joinPath(leafDir, "leaf.txt"), "hello leaf\n");
    await git.add({
      fs: fsObj,
      dir: leafDir,
      gitdir: leafGitdir,
      filepath: "leaf.txt",
    });
    const leafOid = await git.commit({
      fs: fsObj,
      dir: leafDir,
      gitdir: leafGitdir,
      message: "Initial leaf commit\n",
      author: {
        name: "Test",
        email: "test@example.com",
        timestamp: 1700000200,
        timezoneOffset: 0,
      },
    });

    // Commit mid with .gitmodules and 160000 gitlink to leaf
    await git.add({
      fs: fsObj,
      dir: midDir,
      gitdir: midGitdir,
      filepath: ".gitmodules",
    });
    const midBaseOid = await git.commit({
      fs: fsObj,
      dir: midDir,
      gitdir: midGitdir,
      message: "Add .gitmodules\n",
      author: {
        name: "Test",
        email: "test@example.com",
        timestamp: 1700000250,
        timezoneOffset: 0,
      },
    });
    const { commit: midBaseCommit } = await git.readCommit({
      fs: fsObj,
      dir: midDir,
      gitdir: midGitdir,
      oid: midBaseOid,
    });
    const { tree: midBaseTree } = await git.readTree({
      fs: fsObj,
      dir: midDir,
      gitdir: midGitdir,
      oid: midBaseCommit.tree,
    });
    const midTreeWithLeaf = await git.writeTree({
      fs: fsObj,
      dir: midDir,
      gitdir: midGitdir,
      tree: [
        ...midBaseTree,
        { mode: "160000", path: "leaf", oid: leafOid, type: "commit" },
      ],
    });
    const midOid = await git.writeCommit({
      fs: fsObj,
      dir: midDir,
      gitdir: midGitdir,
      commit: {
        message: "Link leaf submodule\n",
        tree: midTreeWithLeaf,
        parent: [midBaseOid],
        author: {
          name: "Test",
          email: "test@example.com",
          timestamp: 1700000300,
          timezoneOffset: 0,
        },
        committer: {
          name: "Test",
          email: "test@example.com",
          timestamp: 1700000300,
          timezoneOffset: 0,
        },
      },
    });
    await git.writeRef({
      fs: fsObj,
      dir: midDir,
      gitdir: midGitdir,
      ref: "refs/heads/main",
      value: midOid,
      force: true,
    });

    const snap = await engine.listSubmodules();
    expect(snap.submodules).toHaveLength(2);
    const mid = snap.submodules.find((s) => s.fullPath === "mid");
    const leaf = snap.submodules.find((s) => s.fullPath === "mid/leaf");
    expect(mid).toMatchObject({
      fullPath: "mid",
      depth: 0,
      nestedCount: 1,
      initialized: true,
    });
    expect(leaf).toMatchObject({
      name: "leaf",
      path: "leaf",
      fullPath: "mid/leaf",
      parentPath: "mid",
      depth: 1,
      resolvedUrl: "https://github.com/SimiaCryptus/leaf.git",
      recordedOid: leafOid,
      checkedOutOid: leafOid,
      initialized: true,
      status: "clean",
    });

    const leafLog = await engine.submoduleLog("mid/leaf", 5);
    expect(leafLog.commits).toHaveLength(1);
    expect(leafLog.commits[0].oid).toBe(leafOid);

    const recStatus = await engine.terminal("git submodule status --recursive");
    expect(recStatus).toContain("mid");
    expect(recStatus).toContain("mid/leaf");

    // Edit nested submodule URL
    const edited = await engine.editSubmodule({
      name: "leaf",
      fullPath: "mid/leaf",
      parentPath: "mid",
      url: "https://github.com/SimiaCryptus/leaf-v2.git",
      syncConfig: true,
    });
    expect(edited.submodules.find((s) => s.fullPath === "mid/leaf")?.url).toBe(
      "https://github.com/SimiaCryptus/leaf-v2.git",
    );
  });
});
