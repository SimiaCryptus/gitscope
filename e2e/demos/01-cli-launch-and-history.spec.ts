import path from "node:path";
import { expect, test } from "@playwright/test";
import {
  DIST_SERVER_DIR,
  defineEpisode,
  demoClick,
  installDemoCursor,
  resolveGitScopeBinDir,
  seedSampleWorkspaceRepo,
  showIntroSplash,
  showOutroSplash,
} from "../fixtures/demoHarness";
import {
  openTtyd,
  runTerminalCommand,
  startTtydTerminal,
} from "../fixtures/ttydHelper";

const NARRATION = {
  cliLaunch:
    "Launch GitScope directly from any Git repository by running git scope. The embedded Rust server starts on a local port in milliseconds.",
  historyLoaded:
    "Opening the local URL loads the interactive commit DAG, Commit Inspector, and side-by-side Monaco diff editor.",
  inspectCommit:
    "Select an earlier commit on the graph to inspect its Details, changed Files, and attached Git notes.",
} as const;

defineEpisode(
  test,
  {
    slug: "01-cli-launch-and-history",
    title: "Episode 1 — CLI Launch & Commit History",
    testTitle: "Episode 1: Launch git-scope from ttyd and explore commit history",
    narrationLines: Object.values(NARRATION),
    autoCursor: false,
  },
  async ({ page, demo, narrator, timeline, paced }) => {
    const ttyd = await startTtydTerminal({
      binDirs: [resolveGitScopeBinDir()],
    });
    const repoDir = path.join(ttyd.workDir, "atlas-repo");
    seedSampleWorkspaceRepo(repoDir);

    try {
      await showIntroSplash(page, narrator, {
        badge: "Episode 1",
        title: "Launch git scope & Explore History",
        subtitle:
          "Start the embedded server from the CLI and inspect commits, diffs, and Git notes in the browser.",
        commands: ["git-scope --no-open", "History DAG", "Commit Inspector"],
      });

      // 1. Launch framing intro in ttyd
      // Ignore SIGHUP so navigating away from ttyd to appUrl does not kill git-scope
      // (ttyd.stop() still terminates the whole process group with SIGTERM/SIGKILL in finally).
      const binPath = path.join(resolveGitScopeBinDir(), "git-scope");
      await openTtyd(page, ttyd.url);
      await runTerminalCommand(
        page,
        `cd "${repoDir}" && git-scope() { (trap '' HUP; exec "${binPath}" --assets-dir "${DIST_SERVER_DIR}" "$@"); } && clear`,
        {
          paced: false,
          waitFor: /\$\s*$/,
        },
      );

      let appUrl = "";
      await narrator.speakDuring(page, NARRATION.cliLaunch, async () => {
        const out = await runTerminalCommand(
          page,
          "git-scope --port 0 --no-open",
          {
            paced,
            waitFor: /Press Ctrl\+C to stop/,
          },
        );
        const match = out.match(/http:\/\/127\.0\.0\.1:\d+\/\?otp=[0-9a-f]+/);
        if (!match) {
          throw new Error(`Could not extract git-scope URL from terminal:\n${out}`);
        }
        appUrl = match[0];
      });
      demo.logCommand("git-scope --port 0 --no-open");
      timeline.mark("cli-launched");
      await demo.capture(
        page,
        "cli-launch-banner",
        "Launching the embedded git-scope HTTP server from the terminal.",
      );

      // 2. Seamless handoff from ttyd to the live GitScope Web UI
      await page.goto(appUrl);
      await expect(page.locator(".commit-row").first()).toBeVisible({
        timeout: 20_000,
      });
      await installDemoCursor(page);

      await narrator.say(page, NARRATION.historyLoaded);
      await demo.capture(
        page,
        "history-overview",
        "GitScope History workspace with D3 commit DAG and Monaco diff viewer.",
      );

      await narrator.speakDuring(page, NARRATION.inspectCommit, async () => {
        await demoClick(
          page,
          page.locator(".commit-row", { hasText: "Make search case-insensitive" }),
          paced,
          400,
        );
        const notesTab = page
          .getByRole("tablist", { name: "Commit inspector tabs" })
          .getByRole("tab", { name: /Notes/ });
        if ((await notesTab.count()) > 0) {
          await demoClick(page, notesTab, paced, 400);
        }
      });
      timeline.mark("commit-inspected");
      await demo.capture(
        page,
        "commit-notes",
        "Inspecting commit metadata and attached QA Git notes.",
      );

      await showOutroSplash(page, narrator);
    } finally {
      await ttyd.stop();
    }
  },
);
