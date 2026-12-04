import { describe, expect, it, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Engine } from "../src/engine";
import {
  buildRemoteBranchUrl,
  buildRemoteCommitUrl,
  matchHostPattern,
  matchRemoteUrl,
  parseGitRemoteUrl,
  type RemoteProviderRule,
} from "../src/remoteProviders";

describe("parseGitRemoteUrl", () => {
  it("parses HTTPS, SCP SSH, ssh://, git://, and local file URLs", () => {
    expect(parseGitRemoteUrl("https://github.com/octocat/hello-world.git")).toMatchObject({
      protocol: "https",
      host: "github.com",
      repoPath: "octocat/hello-world",
      segments: ["octocat", "hello-world"],
      isLocal: false,
    });

    expect(parseGitRemoteUrl("git@github.com:octocat/hello-world.git")).toMatchObject({
      protocol: "ssh",
      user: "git",
      host: "github.com",
      repoPath: "octocat/hello-world",
      segments: ["octocat", "hello-world"],
      isLocal: false,
    });

    expect(parseGitRemoteUrl("ssh://git@gitlab.com:2222/acme/sub/api.git")).toMatchObject({
      protocol: "ssh",
      user: "git",
      host: "gitlab.com",
      port: "2222",
      repoPath: "acme/sub/api",
      segments: ["acme", "sub", "api"],
    });

    expect(parseGitRemoteUrl("git://github.com/org/repo.git")).toMatchObject({
      protocol: "git",
      host: "github.com",
      repoPath: "org/repo",
    });

    expect(parseGitRemoteUrl("/tmp/my-repo.git")).toMatchObject({
      protocol: "file",
      isLocal: true,
      repoPath: "tmp/my-repo",
    });
  });

  it("strips credentials from HTTPS URLs when generating web links", () => {
    const match = matchRemoteUrl("https://ghp_secret_token@github.com/acme/app.git");
    expect(match.provider).toBe("github");
    expect(match.webUrl).toBe("https://github.com/acme/app");
    expect(match.links.every((l) => !l.url.includes("ghp_secret_token"))).toBe(true);
  });
});

describe("matchRemoteUrl provider rules and links", () => {
  it("matches GitHub URLs and generates contextual PR, compare, commit, and code links", () => {
    const match = matchRemoteUrl("git@github.com:SimiaCryptus/git-untangle.git", {
      branch: "feat/remotes",
      defaultBranch: "main",
      headOid: "abcdef1234567890",
    });

    expect(match.provider).toBe("github");
    expect(match.owner).toBe("SimiaCryptus");
    expect(match.repo).toBe("git-untangle");
    expect(match.webUrl).toBe("https://github.com/SimiaCryptus/git-untangle");

    const byId = Object.fromEntries(match.links.map((l) => [l.id, l.url]));
    expect(byId.pulls).toBe("https://github.com/SimiaCryptus/git-untangle/pulls");
    expect(byId.issues).toBe("https://github.com/SimiaCryptus/git-untangle/issues");
    expect(byId.actions).toBe("https://github.com/SimiaCryptus/git-untangle/actions");
    expect(byId.compare).toBe(
      "https://github.com/SimiaCryptus/git-untangle/compare/main...feat/remotes?expand=1",
    );
    expect(byId.code).toBe(
      "https://github.com/SimiaCryptus/git-untangle/tree/feat/remotes",
    );
    expect(byId["head-commit"]).toBe(
      "https://github.com/SimiaCryptus/git-untangle/commit/abcdef1234567890",
    );
    expect(buildRemoteBranchUrl(match, "release/v1")).toBe(
      "https://github.com/SimiaCryptus/git-untangle/tree/release/v1",
    );
    expect(buildRemoteCommitUrl(match, "1234567")).toBe(
      "https://github.com/SimiaCryptus/git-untangle/commit/1234567",
    );
  });

  it("matches GitLab URLs including nested groups", () => {
    const match = matchRemoteUrl("https://gitlab.com/acme/platform/core/service.git", {
      branch: "dev",
      headOid: "deadbeef",
    });

    expect(match.provider).toBe("gitlab");
    expect(match.owner).toBe("acme/platform/core");
    expect(match.repo).toBe("service");
    expect(match.webUrl).toBe("https://gitlab.com/acme/platform/core/service");
    expect(match.links.find((l) => l.id === "mrs")?.url).toBe(
      "https://gitlab.com/acme/platform/core/service/-/merge_requests",
    );
    expect(match.links.find((l) => l.id === "pipelines")?.url).toBe(
      "https://gitlab.com/acme/platform/core/service/-/pipelines",
    );
    expect(buildRemoteCommitUrl(match, "deadbeef")).toBe(
      "https://gitlab.com/acme/platform/core/service/-/commit/deadbeef",
    );
  });

  it("matches Bitbucket, Azure DevOps, Codeberg, SourceHut, AWS CodeCommit, and Gitiles", () => {
    const bb = matchRemoteUrl("git@bitbucket.org:team/mobile.git", { branch: "main" });
    expect(bb.provider).toBe("bitbucket");
    expect(bb.links.find((l) => l.id === "pulls")?.url).toBe(
      "https://bitbucket.org/team/mobile/pull-requests",
    );

    const adoSsh = matchRemoteUrl("git@ssh.dev.azure.com:v3/contoso/web/frontend");
    expect(adoSsh.provider).toBe("azure-devops");
    expect(adoSsh.owner).toBe("contoso");
    expect(adoSsh.project).toBe("web");
    expect(adoSsh.repo).toBe("frontend");
    expect(adoSsh.webUrl).toBe("https://dev.azure.com/contoso/web/_git/frontend");
    expect(adoSsh.links.find((l) => l.id === "pulls")?.url).toBe(
      "https://dev.azure.com/contoso/web/_git/frontend/pullrequests",
    );

    const codeberg = matchRemoteUrl("https://codeberg.org/forgejo/forgejo.git");
    expect(codeberg.provider).toBe("codeberg");
    expect(codeberg.webUrl).toBe("https://codeberg.org/forgejo/forgejo");

    const srht = matchRemoteUrl("git@git.sr.ht:~sircmpwn/hare");
    expect(srht.provider).toBe("sourcehut");
    expect(srht.webUrl).toBe("https://git.sr.ht/~sircmpwn/hare");

    const aws = matchRemoteUrl(
      "https://git-codecommit.us-east-1.amazonaws.com/v1/repos/payments",
    );
    expect(aws.provider).toBe("aws-codecommit");
    expect(aws.webUrl).toBe(
      "https://us-east-1.console.aws.amazon.com/codesuite/codecommit/repositories/payments/browse",
    );

    const gitiles = matchRemoteUrl("https://chromium.googlesource.com/chromium/src.git");
    expect(gitiles.provider).toBe("googlesource");
    expect(gitiles.webUrl).toBe("https://chromium.googlesource.com/chromium/src");
  });

  it("supports custom host pattern rules (exact, glob, regex) with webBaseUrl override", () => {
    expect(matchHostPattern("git.corp.internal", "git.corp.internal")).toBe(true);
    expect(matchHostPattern("sub.ghe.corp", "*.ghe.corp")).toBe(true);
    expect(matchHostPattern("git-eu.acme.io", "/^git-[a-z]+\\.acme\\.io$/")).toBe(true);

    const customRules: RemoteProviderRule[] = [
      {
        id: "corp-ghe",
        name: "Acme GHE",
        provider: "github",
        hostPattern: "git.acme.internal, *.ghe.acme.internal",
        webBaseUrl: "https://code.acme.internal",
      },
    ];

    const match = matchRemoteUrl(
      "git@git.acme.internal:infra/terraform.git",
      { branch: "main" },
      customRules,
    );
    expect(match.provider).toBe("github");
    expect(match.matchedRule?.id).toBe("corp-ghe");
    expect(match.webUrl).toBe("https://code.acme.internal/infra/terraform");
    expect(match.links.find((l) => l.id === "pulls")?.url).toBe(
      "https://code.acme.internal/infra/terraform/pulls",
    );
  });
});

describe("Engine remote management", () => {
  let root: string;
  let engine: Engine;

  beforeEach(async () => {
    root = await fs.promises.mkdtemp(path.join(os.tmpdir(), "gitscope-remotes-"));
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

  it("lists, adds, updates (including pushUrl), and deletes remotes", async () => {
    await engine.create("remotes-repo");

    const initial = await engine.listRemotes();
    expect(initial.remotes).toEqual([]);

    const added = await engine.addRemote(
      "origin",
      "https://github.com/octocat/hello-world.git",
    );
    expect(added.remotes).toHaveLength(1);
    expect(added.remotes[0]).toMatchObject({
      name: "origin",
      fetchUrl: "https://github.com/octocat/hello-world.git",
    });

    const withUpstream = await engine.addRemote(
      "upstream",
      "https://gitlab.com/acme/hello-world.git",
      "git@gitlab.com:acme/hello-world.git",
    );
    expect(withUpstream.remotes.map((r) => r.name)).toEqual(["origin", "upstream"]);
    expect(withUpstream.remotes[1].pushUrl).toBe("git@gitlab.com:acme/hello-world.git");

    const updated = await engine.updateRemote(
      "upstream",
      "https://codeberg.org/acme/hello-world.git",
      null,
    );
    const up = updated.remotes.find((r) => r.name === "upstream");
    expect(up?.fetchUrl).toBe("https://codeberg.org/acme/hello-world.git");
    expect(up?.pushUrl).toBeUndefined();

    const afterDelete = await engine.deleteRemote("upstream");
    expect(afterDelete.remotes.map((r) => r.name)).toEqual(["origin"]);
  });
});
