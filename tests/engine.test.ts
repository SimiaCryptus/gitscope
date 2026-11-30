import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as git from "isomorphic-git";
import { Engine } from "../src/engine";
import {
  mergeText,
  topo,
  layout,
  safePath,
  filterCommitGraph,
  parseMcsHeader,
  formatCompressionPct,
} from "../src/algorithms";
import {
  filterCommentsForDiffView,
  filterCommentsForSourceView,
  normalizeReviewSessionName,
} from "../src/review";
import { zipSync, strToU8 } from "fflate";
let root: string, e: Engine;
beforeEach(async () => {
  root = await fs.promises.mkdtemp(path.join(os.tmpdir(), "gitscope-test-"));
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
  ])
    p[m] = async (...args: any[]) => {
      args[0] = path.join(root, args[0]);
      return (fs.promises as any)[m](...args);
    };
  e = new Engine({ promises: p });
});
afterEach(async () => {
  await fs.promises.rm(root, { recursive: true, force: true });
});
describe("real Git repository operations", () => {
  it("builds divergent demo history with actual objects and rejects conflicting merges cleanly", async () => {
    const s = await e.demo();
    expect(s.commits).toHaveLength(8);
    expect(s.branches).toHaveLength(4);
    expect(s.tags[0].name).toBe("v1.0.0");
    const head = s.head;
    await expect(e.merge("feature/dark-mode")).rejects.toThrow("conflicts");
    expect((await e.snapshot()).head).toBe(head);
    expect(await e.file("src/config.ts")).toContain('"light"');
  });
  it("rejects branch checkout with uncommitted files", async () => {
    await e.create("real");
    await e.branch("other");
    await e.save("new.txt", "content");
    await expect(e.checkout("other")).rejects.toThrow(
      "Commit your working changes",
    );
    await expect(e.commit("empty")).rejects.toThrow("Stage changes");
    await e.stage(".");
    const committed = await e.commit("add file");
    expect(
      committed.status.every((s) => s.head === s.stage && s.stage === s.work),
    ).toBe(true);
  });
  it("cherry-picks a single-parent change as a new commit", async () => {
    const s = await e.demo();
    const fix = s.branches.find((b) => b.name === "fix/search")!;
    await e.save("extra.txt", "independent change");
    await e.stage(".");
    const current = await e.commit("Independent work");
    const result = await e.merge(fix.oid, "cherry-pick");
    expect(result.head).not.toBe(fix.oid);
    expect(result.commits.find((c) => c.oid === result.head)?.parents).toEqual([
      current.head,
    ]);
    expect(await e.file("src/search.ts")).toContain("toLowerCase");
  });
  it("supports local fast-forward and clean divergent merge", async () => {
    await e.demo();
    const result = await e.merge("docs/getting-started");
    expect(result.head).toBe(
      result.branches.find((b) => b.name === "docs/getting-started")?.oid,
    );
    await e.merge("fix/search");
    expect(await e.file("docs/guide.md")).toContain("Getting started");
    expect(await e.file("src/search.ts")).toContain("toLowerCase");
  });
  it("exports and imports complete Git history into isolated workspace", async () => {
    const s = await e.demo();
    const bytes = await e.export();
    const restored = await e.import(bytes, "restored");
    expect(restored.id).not.toBe(s.id);
    expect(restored.head).toBe(s.head);
    expect(restored.commits).toEqual(s.commits);
    expect(restored.lab).toBe(false);
    await e.save("README.md", "changed");
    await e.open(s.id);
    expect(await e.file("README.md")).toContain("Atlas");
  });
  it("rejects traversal archives and source ZIP without history", async () => {
    await e.create("original");
    await expect(
      e.import(zipSync({ "README.md": strToU8("hi") }), "bad"),
    ).rejects.toThrow(".git");
    await expect(
      e.import(
        zipSync({
          ".git/HEAD": strToU8("ref: refs/heads/main"),
          "../escape": strToU8("x"),
        }),
        "bad",
      ),
    ).rejects.toThrow("Unsafe");
  });
  it("retains staged deletions cleanly", async () => {
    await e.create("repo");
    await e.save("a.txt", "one\ntwo\n");
    await e.stage(".");
    await e.commit("first");
    await e.save("a.txt", "one\nchanged\n");
    await e.stage(".");
    await e.commit("second");
    await e.remove("a.txt");
    await e.stage(".");
    await e.commit("delete");
    expect((await e.snapshot()).files).not.toContain("a.txt");
  });
  it("controlled terminal never executes shell commands", async () => {
    await e.create("repo");
    await expect(e.terminal("rm -rf /")).rejects.toThrow("Only supported");
    await expect(e.terminal("git push")).rejects.toThrow("Unsupported");
    await e.terminal("git branch feature/test");
    expect(await e.terminal("git branch")).toContain("feature/test");
    await e.terminal("branch feature/bare");
    expect(await e.terminal("branch")).toContain("feature/bare");
  });
  it("loads commit detail cleanly when tree contains submodules or missing shallow parents", async () => {
    await e.create("repo-sub");
    const blobOid = await git.writeBlob({
      ...e.ctx,
      blob: new TextEncoder().encode("hello\n"),
    });
    const submoduleOid = "e3f6581dd1cc6b69780be29226764cdc22e7d717";
    const missingParentOid = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const subTreeOid = await git.writeTree({
      ...e.ctx,
      tree: [
        {
          mode: "160000",
          path: "sub",
          oid: submoduleOid,
          type: "commit",
        },
      ],
    });
    const treeOid = await git.writeTree({
      ...e.ctx,
      tree: [
        { mode: "100644", path: "README.md", oid: blobOid, type: "blob" },
        { mode: "040000", path: "libs", oid: subTreeOid, type: "tree" },
      ],
    });
    const commitOid = await git.writeCommit({
      ...e.ctx,
      commit: {
        message: "Commit with submodule and shallow parent\n",
        tree: treeOid,
        parent: [missingParentOid],
        author: {
          name: "Tester",
          email: "t@example.com",
          timestamp: 1700000000,
          timezoneOffset: 0,
        },
        committer: {
          name: "Tester",
          email: "t@example.com",
          timestamp: 1700000000,
          timezoneOffset: 0,
        },
      },
    });
    const detail = await e.detail(commitOid);
    expect(detail.files).toContain("README.md");
    expect(detail.files).toContain("libs/sub");
    const subDiff = detail.changed.find((c) => c.path === "libs/sub");
    expect(subDiff?.after).toContain(submoduleOid);
  });
  it("diffs only changed subtrees in detail() and caches results", async () => {
    await e.create("repo-diff");
    await e.save("dirA/one.txt", "alpha\n");
    await e.save("dirB/two.txt", "beta\n");
    await e.stage(".");
    const first = await e.commit("Add two directories");

    await e.save("dirA/one.txt", "alpha updated\n");
    await e.stage(".");
    const second = await e.commit("Update dirA only");

    const d = await e.detail(second.head);
    expect(d.changed).toHaveLength(1);
    expect(d.changed[0].path).toBe("dirA/one.txt");
    expect(d.changed[0].before).toBe("alpha\n");
    expect(d.changed[0].after).toBe("alpha updated\n");
    expect(d.refs).toContain("main");

    // Repeated call hits detail cache cleanly
    const cached = await e.detail(second.head);
    expect(cached).toEqual(d);

    // Explicit comparison against initial commit still works
    const vsFirst = await e.detail(second.head, first.commits[first.commits.length - 1].oid);
    expect(vsFirst.changed.map((c) => c.path).sort()).toEqual([
      "dirA/one.txt",
      "dirB/two.txt",
    ]);
  });
  it("filters commits by subtree and file path prefix", async () => {
    const s = await e.demo();
    const oids = s.commits.map((c) => c.oid);

    const docsOnly = await e.filterCommitsByPath("docs", oids);
    expect(docsOnly).toHaveLength(1);
    const docsCommit = s.commits.find((c) => c.oid === docsOnly[0]);
    expect(docsCommit?.message).toContain("getting started");

    const searchFile = await e.filterCommitsByPath("src/search.ts", oids);
    expect(searchFile).toHaveLength(2);

    const srcSubtree = await e.filterCommitsByPath("src/", oids);
    expect(srcSubtree.length).toBeGreaterThanOrEqual(5);
    expect(srcSubtree).not.toContain(docsOnly[0]);

    const none = await e.filterCommitsByPath("nonexistent/path", oids);
    expect(none).toEqual([]);
  });
  it("compares two branches with ahead, behind, and merge base commits", async () => {
    await e.demo();
    const cmp = await e.compareBranches("main", "feature/dark-mode");
    expect(cmp.base).toBe("main");
    expect(cmp.compare).toBe("feature/dark-mode");
    expect(cmp.mergeBase).toBeTruthy();
    expect(cmp.aheadOids).toHaveLength(2);
    expect(cmp.behindOids).toHaveLength(1);
    expect(cmp.commits.map((c) => c.oid)).toContain(cmp.mergeBase);
    expect(cmp.commits).toHaveLength(4);
  });
  it("checks file existence and content at a specific commit with fileAtCommit", async () => {
    const s = await e.demo();
    const headRes = await e.fileAtCommit("src/config.ts", s.head);
    expect(headRes.exists).toBe(true);
    expect(headRes.content).toContain('"light"');

    const rootCommit = s.commits[s.commits.length - 1];
    const missingRes = await e.fileAtCommit("src/config.ts", rootCommit.oid);
    expect(missingRes.exists).toBe(false);
    expect(missingRes.content).toBe("");
  });
  it("reads git notes across refs in commit detail and omits them for commits without notes", async () => {
    await e.create("notes-repo");
    await e.save("a.txt", "v1\n");
    await e.stage(".");
    const first = await e.commit("first commit");
    await e.save("a.txt", "v2\n");
    await e.stage(".");
    const second = await e.commit("second commit");

    expect((await e.detail(first.head)).notes).toEqual([]);
    expect((await e.detail(second.head)).notes).toEqual([]);

    await e.terminal(`git notes add -m "Release note for v2" ${second.head}`);
    await git.addNote({
      fs: e.fs,
      dir: e.dir,
      ref: "refs/notes/review",
      oid: second.head,
      note: "Approved by reviewer",
      author: { name: "Reviewer", email: "rev@example.com" },
    });
    // Clear cache via refresh so newly added custom note ref is picked up
    await e.refresh();

    const secondDetail = await e.detail(second.head);
    expect(secondDetail.notes).toEqual([
      { ref: "commits", text: "Release note for v2" },
      { ref: "review", text: "Approved by reviewer" },
    ]);
    expect((await e.detail(first.head)).notes).toEqual([]);
    // Branch diff (compare mode) should not attach single-commit notes
    expect((await e.detail(second.head, first.head)).notes).toEqual([]);
    expect(await e.terminal(`git notes show ${second.head}`)).toContain(
      "Release note for v2",
    );
  });
  it("parses refs/notes/mcs headers and attaches compression metadata to commits", async () => {
    await e.create("mcs-repo");
    await e.save("a.txt", "v1\n");
    await e.stage(".");
    const first = await e.commit("first commit");
    await e.save("a.txt", "v2\n");
    await e.stage(".");
    const second = await e.commit("second commit");

    const sampleMcs = [
      "#!/usr/bin/env bash",
      "# mcs:version 1",
      `# mcs:base ${first.head}`,
      `# mcs:tip ${second.head}`,
      "# mcs:metric bytes",
      "# mcs:baseline-cost 5340",
      "# mcs:body-cost 292",
      "# mcs:residual-cost 2534",
      "# mcs:total-cost 2826",
      "# mcs:ratio 0.5292",
      "# mcs:tools sed",
      "# mcs:model anthropic::claude-haiku-5-5",
      "set -euo pipefail",
      "",
      "# --- MCS BODY ---",
      "sed -i 's/v1/v2/' a.txt",
    ].join("\n");

    const parsed = parseMcsHeader(sampleMcs);
    expect(parsed).toMatchObject({
      ratio: 0.5292,
      baselineCost: 5340,
      bodyCost: 292,
      residualCost: 2534,
      totalCost: 2826,
      metric: "bytes",
      tools: "sed",
      model: "anthropic::claude-haiku-5-5",
    });
    expect(formatCompressionPct(parsed!.compressionPct)).toBe("47.1%");

    await git.addNote({
      fs: e.fs,
      dir: e.dir,
      ref: "refs/notes/mcs",
      oid: second.head,
      note: sampleMcs,
      author: { name: "MCS", email: "mcs@example.com" },
    });

    const snap = await e.refresh();
    const secondCommit = snap.commits.find((c) => c.oid === second.head);
    const firstCommit = snap.commits.find((c) => c.oid === first.head);
    expect(secondCommit?.mcs?.ratio).toBe(0.5292);
    expect(formatCompressionPct(secondCommit!.mcs!.compressionPct)).toBe("47.1%");
    expect(firstCommit?.mcs).toBeUndefined();
  });

  it("persists named review sessions and span comments in refs/notes/review/<name>.json", async () => {
    const first = await e.create("review-repo");
    await e.save("src/app.ts", "export const a = 1;\nexport const b = 2;\n");
    await e.stage("src/app.ts");
    const second = await e.commit("Add app.ts");

    expect(normalizeReviewSessionName("security-audit")).toBe("security-audit");
    expect(normalizeReviewSessionName("refs/notes/review/pr-42.json")).toBe("pr-42");
    expect(() => normalizeReviewSessionName("../bad")).toThrow();
    expect(() => normalizeReviewSessionName("has space")).toThrow();

    const started = await e.startReviewSession("security-audit");
    expect(started.sessions).toEqual([
      {
        name: "security-audit",
        ref: "refs/notes/review/security-audit.json",
        commentCount: 0,
      },
    ]);

    const afterAdd = await e.addReviewComment({
      session: "security-audit",
      commitOid: second.head,
      path: "src/app.ts",
      startLine: 1,
      startColumn: 8,
      endLine: 2,
      endColumn: 20,
      side: "modified",
      selectedText: "const a = 1;\nexport const b = 2;",
      body: "Use readonly constants here",
    });
    expect(afterAdd.sessions[0].commentCount).toBe(1);
    expect(afterAdd.comments).toHaveLength(1);
    const added = afterAdd.comments[0];

    // Verify stored directly in Git under refs/notes/review/security-audit.json
    const rawNote = await git.readNote({
      fs: e.fs,
      dir: e.dir,
      ref: "refs/notes/review/security-audit.json",
      oid: second.head,
    });
    const parsedNote = JSON.parse(new TextDecoder().decode(rawNote));
    expect(parsedNote.version).toBe(1);
    expect(parsedNote.session).toBe("security-audit");
    expect(parsedNote.commitOid).toBe(second.head);
    expect(parsedNote.comments).toHaveLength(1);
    expect(parsedNote.comments[0].body).toBe("Use readonly constants here");

    // Verify original-side comment and diff/source view filtering
    const afterOrig = await e.addReviewComment({
      session: "security-audit",
      commitOid: second.head,
      path: "src/app.ts",
      startLine: 1,
      startColumn: 1,
      endLine: 1,
      endColumn: 5,
      side: "original",
      body: "Removed line note",
    });
    const sourceVisible = filterCommentsForSourceView(afterOrig.comments, {
      commitOid: second.head,
      path: "src/app.ts",
      activeSession: "security-audit",
    });
    expect(sourceVisible).toHaveLength(1);
    expect(sourceVisible[0].side).toBe("modified");

    const diffVisible = filterCommentsForDiffView(afterOrig.comments, {
      modifiedCommitOid: second.head,
      originalCommitOid: first.head,
      path: "src/app.ts",
      activeSession: "security-audit",
    });
    expect(diffVisible.modified).toHaveLength(1);
    expect(diffVisible.original).toHaveLength(1);

    // Update and delete comment
    const afterUpdate = await e.updateReviewComment({
      session: "security-audit",
      commitOid: second.head,
      commentId: added.id,
      body: "Updated review note",
    });
    expect(
      afterUpdate.comments.find((c) => c.id === added.id)?.body,
    ).toBe("Updated review note");

    const afterDelete = await e.deleteReviewComment({
      session: "security-audit",
      commitOid: second.head,
      commentId: added.id,
    });
    expect(afterDelete.comments).toHaveLength(1);
    expect(afterDelete.sessions[0].commentCount).toBe(1);

    // Commit detail notes includes refs/notes/review/security-audit.json
    const d = await e.detail(second.head);
    expect(d.notes.some((n) => n.ref === "review/security-audit.json")).toBe(true);
  });

  it("computes per-line git blame across commits and uncommitted working edits", async () => {
    await e.create("blame-repo");
    await e.save("src/calc.ts", "line1\nline2\nline3\n");
    await e.stage("src/calc.ts");
    const c1 = await e.commit("Initial calc");

    await e.save("src/calc.ts", "line1\nline2-edited\nline3\nline4\n");
    await e.stage("src/calc.ts");
    const c2 = await e.commit("Edit line2 and add line4");

    // Touch an unrelated file to verify identical-blob fast skip
    await e.save("OTHER.md", "unrelated\n");
    await e.stage("OTHER.md");
    const c3 = await e.commit("Touch other file");

    const lines = await e.blame("src/calc.ts", c3.head);
    expect(lines).toHaveLength(4);
    expect(lines.map((l) => l.oid)).toEqual([
      c1.head,
      c2.head,
      c1.head,
      c2.head,
    ]);
    expect(lines[0].message).toBe("Initial calc");
    expect(lines[1].message).toBe("Edit line2 and add line4");

    // Working-tree edit on top of HEAD
    const workingLines = await e.blame(
      "src/calc.ts",
      c3.head,
      "line1\nline2-edited\nline3\nline4\nlocal-only\n",
    );
    expect(workingLines).toHaveLength(5);
    expect(workingLines[0].oid).toBe(c1.head);
    expect(workingLines[3].oid).toBe(c2.head);
    expect(workingLines[4].uncommitted).toBe(true);
    expect(workingLines[4].author).toBe("Not Committed Yet");

    // Untracked file working content
    const untracked = await e.blame("src/new.ts", c3.head, "alpha\nbeta\n");
    expect(untracked).toHaveLength(2);
    expect(untracked.every((l) => l.uncommitted)).toBe(true);
  });
});
describe("merge and graph algorithms", () => {
  it("merges non-overlapping edits and flags same-line/deletion conflicts", () => {
    expect(mergeText("a\nb\nc", "A\nb\nc", "a\nb\nC")).toEqual({
      clean: true,
      result: "A\nb\nC",
    });
    expect(mergeText("a", "b", "c").clean).toBe(false);
    expect(mergeText("a", null, "b").clean).toBe(false);
  });
  it("orders graph topologically even with skewed commit timestamps", () => {
    const commits = [
      { oid: "a", parents: [], time: 100, message: "a", author: "u" },
      { oid: "b", parents: ["a"], time: 1, message: "b", author: "u" },
    ];
    expect(topo(commits).map((c) => c.oid)).toEqual(["b", "a"]);
    expect(layout(topo(commits)).map((n) => n.index)).toEqual([0, 1]);
  });
  it("does not leak lanes for parents outside the loaded commit window", () => {
    const commits = [
      { oid: "c1", parents: ["missing1"], time: 3, message: "1", author: "u" },
      { oid: "c2", parents: ["missing2"], time: 2, message: "2", author: "u" },
      { oid: "c3", parents: ["missing3"], time: 1, message: "3", author: "u" },
    ];
    const laidOut = layout(commits);
    expect(Math.max(...laidOut.map((n) => n.lane))).toBe(0);
  });
  it("rejects unsafe working paths", () => {
    for (const p of ["../x", "/a", ".git/config", "src/../x", "src\\a"])
      expect(() => safePath(p)).toThrow();
    expect(safePath("src/a.ts")).toBe("src/a.ts");
  });
  it("reconnects filtered commit graph parents to nearest matching ancestors", () => {
    const commits = [
      { oid: "c4", parents: ["c3"], time: 4, message: "4", author: "u" },
      { oid: "c3", parents: ["c2"], time: 3, message: "3", author: "u" },
      { oid: "c2", parents: ["c1"], time: 2, message: "2", author: "u" },
      { oid: "c1", parents: [], time: 1, message: "1", author: "u" },
    ];
    const filtered = filterCommitGraph(commits, new Set(["c4", "c1"]));
    expect(filtered.map((c) => c.oid)).toEqual(["c4", "c1"]);
    expect(filtered[0].parents).toEqual(["c1"]);
    expect(filtered[1].parents).toEqual([]);
  });
});
