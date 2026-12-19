import { expect, test } from "@playwright/test";
import {
  defineEpisode,
  demoClick,
  demoFill,
  openNavAndClick,
  showIntroSplash,
  showOutroSplash,
  startGitScopeBackground,
} from "../fixtures/demoHarness";

const NARRATION = {
  docking:
    "Every workspace view uses dockable panels. Switch to Columns layout, toggle Repository stats, or pop out the Commit inspector into a floating window.",
  terminal:
    "Open the built-in Terminal to run controlled Git commands such as git status and git log directly against the repository.",
  closing:
    "Dock panels back or reset layouts at any time, with workspace state persisted automatically.",
} as const;

defineEpisode(
  test,
  {
    slug: "03-terminal-and-docking",
    title: "Episode 3 — Dockable Workspace & Built-In Terminal",
    testTitle: "Episode 3: Dockable panel layouts, floating inspector, and built-in Git terminal",
    narrationLines: Object.values(NARRATION),
  },
  async ({ page, demo, narrator, timeline, paced }) => {
    const scope = await startGitScopeBackground();

    try {
      await showIntroSplash(page, narrator, {
        badge: "Episode 3",
        title: "Dockable Workspace & Terminal",
        subtitle:
          "Customize split layouts, float panels, and run Git commands inside GitScope.",
        commands: ["Columns / Float", "Terminal", "git log"],
      });

      await page.goto(scope.url);
      await expect(page.locator(".commit-row").first()).toBeVisible({
        timeout: 20_000,
      });

      await narrator.speakDuring(page, NARRATION.docking, async () => {
        await demoClick(
          page,
          page.getByRole("button", { name: "Repository stats" }),
          paced,
          350,
        );
        await demoClick(
          page,
          page.getByRole("button", { name: "Float Commit inspector" }),
          paced,
          450,
        );
        await expect(page.locator(".dock-floating-window")).toHaveCount(1);
      });
      timeline.mark("floating-inspector");
      await demo.capture(
        page,
        "floating-inspector",
        "Repository stats enabled with Commit inspector popped out as a floating window.",
      );

      await demoClick(
        page,
        page.getByRole("button", { name: "Dock Commit inspector" }).first(),
        paced,
        300,
      );

      await narrator.speakDuring(page, NARRATION.terminal, async () => {
        await openNavAndClick(page, "Terminal", paced);
        await demoFill(
          page,
          page.getByRole("textbox", { name: "Git command", exact: true }),
          "git status",
          paced,
          300,
        );
        await demoClick(
          page,
          page.getByRole("button", { name: "Run command" }),
          paced,
          400,
        );
        await expect(page.locator(".terminal-output")).toBeVisible();
      });
      demo.logCommand("git status");
      timeline.mark("terminal-run");
      await demo.capture(
        page,
        "builtin-terminal",
        "Running Git commands inside GitScope's built-in Terminal view.",
      );

      await narrator.say(page, NARRATION.closing);
      await showOutroSplash(page, narrator);
    } finally {
      await scope.stop();
    }
  },
);
