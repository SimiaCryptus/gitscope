import { describe, expect, it } from "vitest";
import { detectLanguage } from "../src/language";
import { ancestorCommits } from "../src/algorithms";
import type { Commit } from "../src/types";

describe("detectLanguage", () => {
  it("detects JavaScript, TypeScript, JSON, YAML, and Shell extensions", () => {
    expect(detectLanguage("index.js")).toBe("javascript");
    expect(detectLanguage("app.jsx")).toBe("javascript");
    expect(detectLanguage("server.mjs")).toBe("javascript");
    expect(detectLanguage("config.cjs")).toBe("javascript");

    expect(detectLanguage("main.ts")).toBe("typescript");
    expect(detectLanguage("App.tsx")).toBe("typescript");
    expect(detectLanguage("mod.mts")).toBe("typescript");
    expect(detectLanguage("legacy.cts")).toBe("typescript");

    expect(detectLanguage("package.json")).toBe("json");
    expect(detectLanguage("tsconfig.jsonc")).toBe("json");
    expect(detectLanguage(".github/workflows/ci.yml")).toBe("yaml");
    expect(detectLanguage("docker-compose.yaml")).toBe("yaml");

    expect(detectLanguage("deploy.sh")).toBe("shell");
    expect(detectLanguage("scripts/build.bash")).toBe("shell");
    expect(detectLanguage("init.zsh")).toBe("shell");
    expect(detectLanguage("script.ps1")).toBe("powershell");
    expect(detectLanguage("build.bat")).toBe("bat");
  });

  it("detects common systems, web, infra, and special filenames", () => {
    expect(detectLanguage("src/lib.rs")).toBe("rust");
    expect(detectLanguage("main.py")).toBe("python");
    expect(detectLanguage("main.go")).toBe("go");
    expect(detectLanguage("Dockerfile")).toBe("dockerfile");
    expect(detectLanguage("Dockerfile.prod")).toBe("dockerfile");
    expect(detectLanguage("infra/main.tf")).toBe("hcl");
    expect(detectLanguage("Cargo.toml")).toBe("ini");
    expect(detectLanguage("styles.scss")).toBe("scss");
    expect(detectLanguage("schema.graphql")).toBe("graphql");
    expect(detectLanguage("service.proto")).toBe("protobuf");
    expect(detectLanguage(".prettierrc")).toBe("json");
  });

  it("detects language from shebangs and git hook names", () => {
    expect(detectLanguage(".git/hooks/pre-commit")).toBe("shell");
    expect(
      detectLanguage(".git/hooks/pre-commit", "#!/usr/bin/env python3\nprint('ok')\n"),
    ).toBe("python");
    expect(
      detectLanguage(".git/hooks/commit-msg", "#!/usr/bin/env node\nconsole.log(1)\n"),
    ).toBe("javascript");
    expect(
      detectLanguage("bin/tool", "#!/usr/bin/env bash\nset -e\n"),
    ).toBe("shell");
    expect(
      detectLanguage(".git/hooks/pre-push.sample", "#!/bin/sh\nexit 0\n"),
    ).toBe("shell");
    expect(detectLanguage("notes.unknownext")).toBe("plaintext");
  });
});

describe("ancestorCommits", () => {
  const mk = (oid: string, parents: string[], time: number): Commit => ({
    oid,
    message: oid,
    parents,
    author: "tester",
    time,
  });

  it("returns only ancestors of the chosen branch tip and excludes parallel branches", () => {
    // History:
    //   c1 -> c2 -> c3 (main)
    //          \-> f1 -> f2 (feature)
    const commits = [
      mk("f2", ["f1"], 5),
      mk("c3", ["c2"], 4),
      mk("f1", ["c2"], 3),
      mk("c2", ["c1"], 2),
      mk("c1", [], 1),
    ];

    expect(ancestorCommits(commits, "c3").map((c) => c.oid)).toEqual([
      "c3",
      "c2",
      "c1",
    ]);
    expect(ancestorCommits(commits, "f2").map((c) => c.oid)).toEqual([
      "f2",
      "f1",
      "c2",
      "c1",
    ]);
  });

  it("includes both parents of merge commits within ancestry", () => {
    const commits = [
      mk("m1", ["c2", "f1"], 5),
      mk("other", ["c1"], 4),
      mk("f1", ["c1"], 3),
      mk("c2", ["c1"], 2),
      mk("c1", [], 1),
    ];

    expect(ancestorCommits(commits, "m1").map((c) => c.oid)).toEqual([
      "m1",
      "f1",
      "c2",
      "c1",
    ]);
    expect(ancestorCommits(commits, "missing")).toEqual([]);
  });
});
