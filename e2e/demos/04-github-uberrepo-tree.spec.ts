import { expect, test } from "@playwright/test";
import {
  UBERREPO_DIR,
  defineEpisode,
  demoClick,
  demoFill,
  openNavAndClick,
  showIntroSplash,
  showOutroSplash,
  startGitScopeForRepo,
} from "../fixtures/demoHarness";

const NARRATION = {
  openGithub:
    "In embedded server mode, GitScope integrates directly with the GitHub CLI to inspect both the uberrepo and every nested submodule recursively.",
  treeOverview:
    "The repository tree mirrors the uberrepo hierarchy, showing primary branches, open pull requests, issues, latest releases, commits since release, and GitHub Actions health at a glance.",
  collapseExpand:
    "Collapse branches to summarize nested submodule counts, or expand the full hierarchy to browse every repository.",
  filterAndInspect:
    "Filter the tree to jump directly to a nested submodule such as gitscope, then inspect its release delta, Actions workflow runs, and open pull requests in the detail panel.",
  closing:
    "Every repository card links straight to GitHub and lets you switch your GitScope workspace into any initialized submodule with a single click.",
} as const;

defineEpisode(
  test,
  {
    slug: "04-github-uberrepo-tree",
    title: "Episode 4 — GitHub Uberrepo Tree & Submodule Telemetry",
    testTitle:
      "Episode 4: Recursive GitHub tree across uberrepo and nested submodules via gh",
    narrationLines: Object.values(NARRATION),
  },
  async ({ page, demo, narrator, timeline, paced }) => {
    test.setTimeout(300_000);
    const scope = await startGitScopeForRepo(UBERREPO_DIR, { limit: 100 });

    try {
      await showIntroSplash(page, narrator, {
        badge: "Episode 4",
        title: "GitHub Uberrepo Tree",
        subtitle:
          "Inspect PRs, issues, releases, commits since release, and Actions across nested submodules via gh.",
        commands: ["git scope", "GitHub", "gh api"],
      });

      await page.goto(scope.url);
      await expect(page.locator(".commit-row").first()).toBeVisible({
        timeout: 30_000,
      });

      await narrator.speakDuring(page, NARRATION.openGithub, async () => {
        await openNavAndClick(page, "GitHub", paced);
        await expect(page.locator(".gh-tree-root")).toBeVisible({
          timeout: 120_000,
        });
      });

      await narrator.say(page, NARRATION.treeOverview);
      timeline.mark("github-tree");
      await demo.capture(
        page,
        "github-uberrepo-tree",
        "Recursive GitHub repository tree mirroring the cognotik-sites uberrepo structure.",
      );

      await narrator.speakDuring(page, NARRATION.collapseExpand, async () => {
        const collapseBtn = page.getByRole("button", {
          name: "Collapse tree nodes",
        });
        if (await collapseBtn.isVisible()) {
          await demoClick(page, collapseBtn, paced, 450);
          await page.waitForTimeout(paced ? 600 : 100);
        }
      });
      timeline.mark("github-tree-collapsed");
      await demo.capture(
        page,
        "github-tree-collapsed",
        "Collapsed uberrepo tree showing nested submodule counts per branch.",
      );

      const expandBtn = page.getByRole("button", {
        name: "Expand all tree nodes",
      });
      if (await expandBtn.isVisible()) {
        await demoClick(page, expandBtn, paced, 350);
      }

      await narrator.speakDuring(page, NARRATION.filterAndInspect, async () => {
        const searchInput = page.locator(".gh-search-wrap input");
        await demoFill(page, searchInput, "gitscope", paced, 350);
        const gitscopeRow = page
          .locator(".gh-repo-row")
          .filter({ hasText: "gitscope" })
          .last();
        await expect(gitscopeRow).toBeVisible({ timeout: 10_000 });
        await demoClick(page, gitscopeRow, paced, 450);
        await expect(page.locator(".gh-detail-pane")).toBeVisible();
      });
      demo.logCommand(`git scope -C ${UBERREPO_DIR}`);
      timeline.mark("github-submodule-inspector");
      await demo.capture(
        page,
        "github-submodule-inspector",
        "Filtered uberrepo tree preserving ancestor path with live GitHub inspector for gitscope.",
      );

      // Clear filter so full tree is visible alongside the selected detail panel
      await demoFill(page, page.locator(".gh-search-wrap input"), "", paced, 250);
      const detailPane = page.locator(".gh-detail-pane");
      await detailPane.evaluate((el) => {
        el.scrollTo({ top: Math.min(320, el.scrollHeight), behavior: "smooth" });
      });
      await page.waitForTimeout(paced ? 600 : 150);
      timeline.mark("github-actions-and-prs");
      await demo.capture(
        page,
        "github-actions-and-prs",
        "GitHub Actions workflow runs, open pull requests, and open issues in the inspector.",
      );

      await narrator.say(page, NARRATION.closing);
      await showOutroSplash(page, narrator);
    } finally {
      await scope.stop();
    }
  },
);
