import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Page } from "@playwright/test";
import {
  createDemoHarness,
  demoClick,
  demoFill,
  demoPressKey,
  demoSelect,
  demoType,
  installDemoCursor,
} from "@cognotik/e2e-demo-kit";

export {
  demoClick,
  demoFill,
  demoPressKey,
  demoSelect,
  demoType,
  installDemoCursor,
};

export const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..");
export const TOKENS_CSS_PATH = path.join(REPO_ROOT, "src", "tokens.css");
export const DIST_SERVER_DIR = path.join(REPO_ROOT, "dist-server");
export const UBERREPO_DIR =
  process.env.DEMO_GITHUB_REPO || "/home/andrew/code/cognotik-sites";

export function resolveGitScopeBinDir(): string {
  const releaseDir = path.join(REPO_ROOT, "target", "release");
  if (existsSync(path.join(releaseDir, "git-scope"))) return releaseDir;
  const debugDir = path.join(REPO_ROOT, "target", "debug");
  if (existsSync(path.join(debugDir, "git-scope"))) return debugDir;
  throw new Error(
    `git-scope binary not found in ${releaseDir} or ${debugDir}. Run \`cargo build\` first.`,
  );
}

export const harness = createDemoHarness({
  projectName: "GitScope",
  brandLabel: "GitScope · Visual Git Workspace",
  repoRoot: REPO_ROOT,
  repoUrl: "https://gitscope.cognotik.com/",
  installCmd:
    "curl -fsSL https://raw.githubusercontent.com/SimiaCryptus/gitscope/main/install.sh | sh",
  tokensCssPath: TOKENS_CSS_PATH,
  startServer: async () => ({
    url: "about:blank",
    port: 0,
    stop: async () => {},
  }),
});

export const {
  DEMO_ROOT,
  SERIES_DIR,
  setupEpisode,
  defineEpisode,
  showIntroSplash,
  showOutroSplash,
  buildSeriesIndex,
} = harness;

function gitIn(cwd: string, args: string[]): string {
  return execFileSync("git", ["-C", cwd, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Demo Developer",
      GIT_AUTHOR_EMAIL: "dev@example.com",
      GIT_COMMITTER_NAME: "Demo Developer",
      GIT_COMMITTER_EMAIL: "dev@example.com",
    },
  }).trim();
}

/** Seed a multi-branch Git repository with tags, notes, and realistic diffs. */
export function seedSampleWorkspaceRepo(dir: string): void {
  mkdirSync(path.join(dir, "src"), { recursive: true });
  mkdirSync(path.join(dir, "docs"), { recursive: true });

  writeFileSync(
    path.join(dir, "README.md"),
    "# Atlas Service\n\nLocal-first demo repository for GitScope.\n",
    "utf8",
  );
  writeFileSync(
    path.join(dir, "src", "config.ts"),
    [
      "export interface Config {",
      "  port: number;",
      "  theme: 'light' | 'dark';",
      "}",
      "",
      "export const DEFAULT_CONFIG: Config = {",
      "  port: 8080,",
      "  theme: 'dark',",
      "};",
      "",
    ].join("\n"),
    "utf8",
  );
  writeFileSync(
    path.join(dir, "src", "search.ts"),
    [
      "export function matchQuery(text: string, query: string): boolean {",
      "  return text.includes(query);",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );

  gitIn(dir, ["init", "-b", "main"]);
  gitIn(dir, ["add", "."]);
  gitIn(dir, ["commit", "-m", "Initial Atlas workspace"]);
  gitIn(dir, ["tag", "v0.1.0"]);

  // Second commit on main
  writeFileSync(
    path.join(dir, "src", "search.ts"),
    [
      "export function matchQuery(text: string, query: string): boolean {",
      "  return text.toLowerCase().includes(query.trim().toLowerCase());",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );
  gitIn(dir, ["add", "."]);
  gitIn(dir, ["commit", "-m", "Make search case-insensitive"]);
  gitIn(dir, ["notes", "add", "-m", "Verified by QA: handles leading/trailing whitespace."]);

  // Feature branch with diverged changes
  gitIn(dir, ["checkout", "-b", "feature/telemetry"]);
  writeFileSync(
    path.join(dir, "src", "metrics.ts"),
    [
      "export function recordMetric(name: string, value: number): void {",
      "  console.info(`[metric] ${name}=${value}`);",
      "}",
      "",
    ].join("\n"),
    "utf8",
  );
  writeFileSync(
    path.join(dir, "docs", "telemetry.md"),
    "# Telemetry\n\nRecords lightweight timing metrics.\n",
    "utf8",
  );
  gitIn(dir, ["add", "."]);
  gitIn(dir, ["commit", "-m", "Add lightweight telemetry module"]);

  // Back to main with one more commit so main and feature/telemetry diverge
  gitIn(dir, ["checkout", "main"]);
  writeFileSync(
    path.join(dir, "src", "config.ts"),
    [
      "export interface Config {",
      "  port: number;",
      "  theme: 'light' | 'dark';",
      "  logLevel: 'info' | 'debug';",
      "}",
      "",
      "export const DEFAULT_CONFIG: Config = {",
      "  port: 8080,",
      "  theme: 'dark',",
      "  logLevel: 'info',",
      "};",
      "",
    ].join("\n"),
    "utf8",
  );
  gitIn(dir, ["add", "."]);
  gitIn(dir, ["commit", "-m", "Add configurable logLevel option"]);
}

export interface RunningGitScope {
  url: string;
  repoDir: string;
  stop: () => Promise<void>;
}

/** Start `git-scope` against an existing local repository without mutating or deleting it. */
export async function startGitScopeForRepo(
  repoDir: string,
  options?: { limit?: number; env?: NodeJS.ProcessEnv },
): Promise<RunningGitScope> {
  if (!existsSync(repoDir)) {
    throw new Error(`Repository directory does not exist: ${repoDir}`);
  }

  const binPath = path.join(resolveGitScopeBinDir(), "git-scope");
  const args = ["-C", repoDir, "--host", "127.0.0.1", "--port", "0", "--no-open"];
  if (options?.limit && options.limit > 0) {
    args.push("--limit", String(options.limit));
  }
  if (existsSync(path.join(DIST_SERVER_DIR, "index.html"))) {
    args.push("--assets-dir", DIST_SERVER_DIR);
  }
  const child: ChildProcess = spawn(binPath, args, {
    stdio: ["ignore", "pipe", "pipe"],
    env: options?.env ? { ...process.env, ...options.env } : process.env,
  });

  const url = await new Promise<string>((resolve, reject) => {
    let buffer = "";
    const timer = setTimeout(
      () => reject(new Error(`Timed out waiting for git-scope URL. Output:\n${buffer}`)),
      20_000,
    );
    const onData = (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      const match = buffer.match(/http:\/\/127\.0\.0\.1:\d+\/\?otp=[0-9a-f]+/);
      if (match) {
        clearTimeout(timer);
        resolve(match[0]);
      }
    };
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    child.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`git-scope exited early (${code}). Output:\n${buffer}`));
    });
  });

  return {
    url,
    repoDir,
    stop: async () => {
      if (!child.killed) {
        child.kill("SIGTERM");
        await new Promise((r) => setTimeout(r, 200));
        if (!child.killed) child.kill("SIGKILL");
      }
    },
  };
}

/** Start `git-scope` directly in the background for web-UI-focused episodes. */
export async function startGitScopeBackground(): Promise<RunningGitScope> {
  const tempRoot = mkdtempSync(path.join(os.tmpdir(), "cognotik-gitscope-"));
  const repoDir = path.join(tempRoot, "atlas-repo");
  mkdirSync(repoDir, { recursive: true });
  seedSampleWorkspaceRepo(repoDir);

  const running = await startGitScopeForRepo(repoDir);
  return {
    ...running,
    stop: async () => {
      await running.stop();
      rmSync(tempRoot, { recursive: true, force: true });
    },
  };
}

export async function openNavAndClick(
  page: Page,
  label: string,
  paced: boolean,
): Promise<void> {
  await demoClick(
    page,
    page.getByRole("button", { name: "Toggle navigation" }),
    paced,
    300,
  );
  await demoClick(
    page,
    page.locator(".floating-nav").getByRole("button", { name: label, exact: true }),
    paced,
    350,
  );
}
