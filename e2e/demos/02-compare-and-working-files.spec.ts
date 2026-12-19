import { expect, test } from "@playwright/test";
import {
  defineEpisode,
  demoClick,
  openNavAndClick,
  showIntroSplash,
  showOutroSplash,
  startGitScopeBackground,
} from "../fixtures/demoHarness";

const NARRATION = {
  compare:
    "Switch History into Compare branches mode to inspect merge-base ancestry and ahead-or-behind commits between main and feature/telemetry.",
  fileToggle:
    "Toggle between side-by-side Diff and read-only File mode right inside the Monaco viewer.",
  workingFiles:
    "Open Working files from the floating navigation menu to browse the directory tree and inspect live workspace files.",
} as const;

defineEpisode(
  test,
  {
    slug: "02-compare-and-working-files",
    title: "Episode 2 — Compare Branches & Working Files",
    testTitle: "Episode 2: Compare branches, toggle file viewer modes, and inspect working files",
    narrationLines: Object.values(NARRATION),
  },
  async ({ page, demo, narrator, timeline, paced }) => {
    const scope = await startGitScopeBackground();

    try {
      await showIntroSplash(page, narrator, {
        badge: "Episode 2",
        title: "Compare Branches & Working Files",
        subtitle:
          "Inspect diverged branch ancestry, switch Diff/File views, and browse the live working tree.",
        commands: ["Compare branches", "Diff / File", "Working files"],
      });

      await page.goto(scope.url);
      await expect(page.locator(".commit-row").first()).toBeVisible({
        timeout: 20_000,
      });

      await narrator.speakDuring(page, NARRATION.compare, async () => {
        await demoClick(
          page,
          page
            .getByRole("group", { name: "History mode" })
            .getByRole("button", { name: "Compare branches" }),
          paced,
          450,
        );
        await expect(page.locator(".compare-summary")).toBeVisible();
      });
      timeline.mark("compare-branches");
      await demo.capture(
        page,
        "compare-branches",
        "Compare branches mode highlighting ahead/behind commits and merge base.",
      );

      await narrator.speakDuring(page, NARRATION.fileToggle, async () => {
        await demoClick(
          page,
          page
            .getByRole("group", { name: "History mode" })
            .getByRole("button", { name: "All" }),
          paced,
          350,
        );
        await demoClick(
          page,
          page
            .getByRole("group", { name: "File viewer mode" })
            .getByRole("button", { name: "File" }),
          paced,
          400,
        );
        await expect(page.getByLabel("Read-only code")).toBeVisible();
      });
      await demo.capture(
        page,
        "file-viewer-mode",
        "Read-only File viewer mode inside the History workspace.",
      );

      await narrator.speakDuring(page, NARRATION.workingFiles, async () => {
        await openNavAndClick(page, "Working files", paced);
        await expect(page.locator(".file-tree")).toBeVisible();
      });
      timeline.mark("working-files");
      await demo.capture(
        page,
        "working-files",
        "Working files view with dockable directory tree and Monaco editor.",
      );

      await showOutroSplash(page, narrator);
    } finally {
      await scope.stop();
    }
  },
);
