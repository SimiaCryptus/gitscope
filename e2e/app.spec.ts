import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { DemoReport } from "./demoReport";

const demo = new DemoReport();

test.beforeAll(() => {
  demo.init();
});

test.beforeEach(({}, testInfo) => {
  demo.startSection(testInfo.title);
});

test.afterEach(({}, testInfo) => {
  demo.endSection(
    testInfo.status === "passed" ? "passed" : "failed",
    testInfo.duration,
  );
});

test.afterAll(() => {
  demo.write();
});

test("real worker, floating nav, dockable history, directory tree, persistence, export and offline", async ({
  page,
  context,
}) => {
  const errors: string[] = [];
  const consoleLogs: string[] = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.log("PAGE ERROR", e.message);
  });
  page.on("console", (m) => {
    consoleLogs.push(m.text());
    if (m.type() === "error") console.log("CONSOLE", m.text());
  });

  async function openNavAndClick(label: string) {
    await page.getByRole("button", { name: "Toggle navigation" }).click();
    await page
      .locator(".floating-nav")
      .getByRole("button", { name: label, exact: true })
      .click();
  }

  await page.goto("./");
  await expect(
    page.getByRole("heading", { name: "History" }),
  ).toBeVisible();
  await expect(page.locator(".commit-row")).toHaveCount(8, { timeout: 30000 });
  await expect(page.locator(".monaco-diff-editor")).toBeVisible();

  // Verify consolidated workspace selector in top bar and no fixed left sidebar
  await expect(page.locator(".sidebar")).toHaveCount(0);
  await expect(
    page.locator(".topbar").getByLabel("Workspace", { exact: true }),
  ).toBeVisible();
  await demo.capture(
    page,
    "history-overview",
    "Initial History view loaded with 8 commits, Monaco diff editor, and topbar workspace selector.",
  );

  // Verify dockable history panels & layout presets (Repository stats hidden by default)
  await expect(page.locator(".dock-panel")).toHaveCount(3);
  await page.getByRole("button", { name: "Repository stats" }).click();
  await expect(page.locator(".dock-panel")).toHaveCount(4);
  await page.getByRole("button", { name: "Hide Repository stats" }).click();
  await expect(page.locator(".dock-panel")).toHaveCount(3);
  await page.getByRole("button", { name: "Columns" }).click();
  await expect(page.locator(".dock-panel")).toHaveCount(3);
  await page.getByRole("button", { name: "Reset" }).click();
  demo.log("Verified dockable history panels, Repository stats toggle, and Columns/Reset layout presets.");

  // Verify floating a panel and docking it back
  await page.getByRole("button", { name: "Float Commit inspector" }).click();
  await expect(page.locator(".dock-floating-window")).toHaveCount(1);
  await demo.capture(
    page,
    "floating-inspector",
    "Commit inspector popped out into a floating window before docking back.",
  );
  await page.getByRole("button", { name: "Dock Commit inspector" }).first().click();
  await expect(page.locator(".dock-floating-window")).toHaveCount(0);

  // Verify Commit Diff "Compare against" selector is removed, File Viewer supports Diff/File toggle + next/prev change + File history
  await expect(page.getByLabel("Compare commit against")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Next change" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Previous change" })).toBeVisible();
  await page.getByRole("button", { name: "Next change" }).click();
  await page.getByRole("group", { name: "File viewer mode" }).getByRole("button", { name: "File" }).click();
  await expect(page.getByLabel("Read-only code")).toBeVisible();
  await page.getByRole("group", { name: "File viewer mode" }).getByRole("button", { name: "Diff" }).click();
  await expect(page.locator(".monaco-diff-editor")).toBeVisible();

  // Verify path prefix filter and File history focus button
  await page.getByRole("button", { name: "Focus file history" }).click();
  await expect(page.locator(".path-filter-banner")).toBeVisible();
  await expect(page.locator(".path-filter-banner")).not.toContainText("filtering");
  const filteredCount = await page.locator(".commit-row").count();
  expect(filteredCount).toBeGreaterThan(0);
  expect(filteredCount).toBeLessThan(8);
  await page.getByRole("button", { name: "Clear filter" }).click();
  await expect(page.locator(".commit-row")).toHaveCount(8);

  // Verify Compare branches mode shares History UI
  await page.getByRole("group", { name: "History mode" }).getByRole("button", { name: "Compare branches" }).click();
  await expect(page.getByLabel("Base branch")).toBeVisible();
  await expect(page.getByLabel("Compare branch")).toBeVisible();
  await expect(page.locator(".compare-summary")).toBeVisible();
  await demo.capture(
    page,
    "compare-branches",
    "Compare branches mode active in History view with base/compare selectors and summary.",
  );
  await page.getByRole("group", { name: "History mode" }).getByRole("button", { name: "All" }).click();
  await expect(page.locator(".commit-row")).toHaveCount(8);

  // Verify tabbed Commit Inspector (Details / Files, Notes hidden when absent, selected tab preserved across commit selections)
  const inspectorTabs = page.getByRole("tablist", {
    name: "Commit inspector tabs",
  });
  await expect(inspectorTabs.getByRole("tab", { name: "Details" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(inspectorTabs.getByRole("tab", { name: /Notes/ })).toHaveCount(0);
  await inspectorTabs.getByRole("tab", { name: /Files/ }).click();
  await expect(inspectorTabs.getByRole("tab", { name: /Files/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );

  // Verify Changed Files Tree/List toggle in Commit Inspector
  await page.getByRole("group", { name: "Changed files view mode" }).getByRole("button", { name: "Tree" }).click();
  await expect(page.locator(".inspector-files .changed-files-tree")).toBeVisible();
  await page.getByRole("group", { name: "Changed files view mode" }).getByRole("button", { name: "List" }).click();

  // Verify selected file AND selected inspector tab are preserved across commit changes (switches to File mode when unchanged in target commit)
  const initialViewerTitle = await page.locator('[data-panel-id="diff"] h2').textContent();
  await page.locator(".commit-row", { hasText: "Make search case insensitive" }).click();
  await expect(inspectorTabs.getByRole("tab", { name: /Files/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.locator('[data-panel-id="diff"] h2')).toHaveText(initialViewerTitle!);
  await expect(page.getByLabel("Read-only code")).toBeVisible();
  await inspectorTabs.getByRole("tab", { name: "Details" }).click();

  // Verify graph commit nodes are directly selectable
  const secondNode = page.locator(".graph-node").nth(1);
  const secondOid = await secondNode.getAttribute("data-oid");
  await secondNode.click();
  await expect(page.locator(".graph-node.selected")).toHaveAttribute(
    "data-oid",
    secondOid!,
  );
  await expect(page.locator(".commit-row.selected")).toHaveCount(1);

  // Verify floating nav menu only shows remaining modes and About modal works
  await page.getByRole("button", { name: "Toggle navigation" }).click();
  const floatingNav = page.locator(".floating-nav");
  await expect(floatingNav).toBeVisible();
  await expect(floatingNav.getByText("Rewrite simulator")).toHaveCount(0);
  await expect(floatingNav.getByText("Quick guide")).toHaveCount(0);
  await expect(floatingNav.getByText("Merge lab")).toHaveCount(0);
  await expect(floatingNav.getByText("Time machine")).toHaveCount(0);
  await expect(floatingNav.getByText("Detective")).toHaveCount(0);
  await expect(floatingNav.getByText("Challenges")).toHaveCount(0);
  await floatingNav.getByRole("button", { name: "About" }).click();

  const aboutDialog = page.getByRole("dialog", { name: "About GitScope" });
  await expect(aboutDialog).toBeVisible();
  await expect(aboutDialog).toContainText("github.com/SimiaCryptus/gitscope");
  await expect(aboutDialog).toContainText("Aditya Upadhyay");
  await expect(page).toHaveURL(/modal=about/);
  await demo.capture(
    page,
    "about-modal",
    "About GitScope modal opened from floating navigation and synced to URL state.",
  );
  await page.goBack();
  await expect(aboutDialog).toHaveCount(0);

  // Verify top-right quick button opens About
  await page.locator(".topbar").getByRole("button", { name: "About GitScope" }).click();
  await expect(aboutDialog).toBeVisible();
  await page.goBack();
  await expect(aboutDialog).toHaveCount(0);

  // Verify branch selector is not in the statusbar
  await expect(page.locator(".statusbar select")).toHaveCount(0);

  expect(consoleLogs.some((t) => t.includes("[GitScope:"))).toBe(true);
  demo.log("Verified File/Diff viewer modes, path prefix filter, Commit Inspector tabs, graph node selection, and About modal.");

  // Switch to Working files and verify movable dock panels, directory tree, and branch selector
  await openNavAndClick("Working files");
  await expect(page).toHaveURL(/view=files/);
  await expect(page.locator(".dock-panel")).toHaveCount(3);
  await expect(page.locator(".file-sidebar").getByLabel("Check out branch")).toBeVisible();
  await expect(page.locator(".file-tree")).toBeVisible();
  const srcDir = page.locator(".tree-dir", { hasText: "src" });
  await expect(srcDir).toBeVisible();
  await expect(srcDir).toHaveAttribute("aria-expanded", "true");
  await srcDir.click();
  await expect(srcDir).toHaveAttribute("aria-expanded", "false");
  await srcDir.click();
  await expect(srcDir).toHaveAttribute("aria-expanded", "true");
  await demo.capture(
    page,
    "working-files",
    "Working files view with directory tree, branch selector, and dockable editor panels.",
  );

  // Verify browser Back / Forward and Reload preserve view state
  await page.goBack();
  await expect(
    page.getByRole("heading", { name: "History" }),
  ).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(/view=files/);
  await page.reload();
  await expect(page).toHaveURL(/view=files/);

  // Verify Working files Diff/Source modes, Changes to commit Tree/List toggle, and non-blank diff selection
  await page.getByLabel("New file path").fill("src/notes.txt");
  await page.getByRole("button", { name: "New file" }).click();
  await expect(page.locator('[data-panel-id="staging"] .stage-row')).toHaveCount(1);
  await page.getByRole("group", { name: "Changes to commit view mode" }).getByRole("button", { name: "Tree" }).click();
  await expect(page.locator('[data-panel-id="staging"] .changed-files-tree')).toBeVisible();
  await page.getByRole("group", { name: "Changes to commit view mode" }).getByRole("button", { name: "List" }).click();
  await page.locator(".stage-file-link").first().click();
  await expect(page.locator('[data-panel-id="editor"] .monaco-diff-editor')).toBeVisible();
  await page.locator(".tree-file", { hasText: "README.md" }).click();
  await expect(page.locator('[data-panel-id="editor"] [aria-label="Code editor"]')).toBeVisible();
  await page.getByRole("button", { name: "Stage all" }).click();
  await page.getByLabel("Commit message").fill("Add notes");
  await page.getByRole("button", { name: "Commit staged" }).click();
  await expect(page.locator('[data-panel-id="staging"] .stage-row')).toHaveCount(0);
  demo.log("Created src/notes.txt, staged all changes, and committed \"Add notes\".");

  // Terminal branch creation and git notes
  await openNavAndClick("Terminal");
  await page.getByLabel("Git command").fill("git branch release/v2");
  await page.getByRole("button", { name: "Run command" }).click();
  await expect(page.locator(".terminal-output")).toContainText("Done.");
  await page.getByLabel("Git command").fill('git notes add -m "Reviewed in QA"');
  await page.getByRole("button", { name: "Run command" }).click();
  await expect(page.locator(".terminal-output")).toContainText("Done.");
  await page.getByLabel("Git command").fill('git notes --ref=mcs add -m "# mcs:ratio 0.5292"');
  await page.getByRole("button", { name: "Run command" }).click();
  await expect(page.locator(".terminal-output")).toContainText("Done.");
  await demo.capture(
    page,
    "terminal-git-notes",
    "Terminal view after creating branch release/v2 and attaching QA and MCS git notes.",
  );

  // Export backup
  mkdirSync("artifacts", { recursive: true });
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export backup" }).click();
  const d = await download;
  await d.saveAs("artifacts/atlas.gitscope.zip");
  expect(d.suggestedFilename()).toContain(".zip");
  demo.log(`Exported workspace backup archive (${d.suggestedFilename()}).`);

  // History + notes tab verification + MCS badge & shell script formatting + offline reload
  await openNavAndClick("History");
  const addNotesRow = page.locator(".commit-row", { hasText: "Add notes" });
  await expect(addNotesRow.locator(".ref.mcs")).toHaveText("MCS 47.1%");
  await addNotesRow.click();
  await expect(page.locator(".inspector-body .pill.mcs")).toHaveText("MCS 47.1%");
  const notesTab = page
    .getByRole("tablist", { name: "Commit inspector tabs" })
    .getByRole("tab", { name: /Notes/ });
  await expect(notesTab).toBeVisible();
  await notesTab.click();
  await expect(page.locator(".inspector-note-text")).toContainText("Reviewed in QA");
  await expect(page.locator('.inspector-note-script[data-language="shell"] .monaco-editor')).toBeVisible();
  await demo.capture(
    page,
    "history-notes-mcs",
    "History view showing MCS 47.1% badge and formatted git notes in Commit Inspector.",
  );
  // Selecting a commit without notes hides the Notes tab and falls back to Details
  await page.locator(".commit-row", { hasText: "Make search case insensitive" }).click();
  await expect(notesTab).toHaveCount(0);
  await expect(
    page
      .getByRole("tablist", { name: "Commit inspector tabs" })
      .getByRole("tab", { name: "Details" }),
  ).toHaveAttribute("aria-selected", "true");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect(page.locator(".commit-row")).toHaveCount(9);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator(".commit-row")).toHaveCount(9);
  await context.setOffline(false);
  demo.log("Verified service worker offline reload preserves all 9 commits.");

  // Mobile layout check
  await page.setViewportSize({ width: 390, height: 844 });
  await demo.capture(
    page,
    "mobile-layout",
    "Mobile viewport (390x844) layout check with zero horizontal overflow.",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
  ).toBe(false);
  expect(errors).toEqual([]);
});

test("named review sessions store span comments in refs/notes/review/<name>.json and render in source and diff views", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  async function openNavAndClick(label: string) {
    await page.getByRole("button", { name: "Toggle navigation" }).click();
    await page
      .locator(".floating-nav")
      .getByRole("button", { name: label, exact: true })
      .click();
  }

  await page.goto("./");
  await expect(page.locator(".commit-row")).toHaveCount(8, { timeout: 30000 });
  await expect(page.locator(".monaco-diff-editor")).toBeVisible();

  // Start a named review session
  await page.locator(".topbar").getByRole("button", { name: /^Review/ }).click();
  const dialog = page.getByRole("dialog", { name: "Review session" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Review session name").fill("audit-pass");
  await dialog.getByRole("button", { name: "Start review" }).click();

  await expect(page.locator(".review-active-banner")).toContainText(
    "refs/notes/review/audit-pass.json",
  );
  demo.log("Started named review session \"audit-pass\" stored at refs/notes/review/audit-pass.json.");

  // Select a code span on the modified side of History Diff view
  const modifiedLines = page.locator(
    '[data-panel-id="diff"] .editor.modified .view-lines',
  );
  await expect(modifiedLines).toBeVisible();
  const box = await modifiedLines.boundingBox();
  expect(box).toBeTruthy();
  await page.mouse.move(box!.x + 12, box!.y + 10);
  await page.mouse.down();
  await page.mouse.move(box!.x + 120, box!.y + 28, { steps: 5 });
  await page.mouse.up();

  await expect(
    page.getByRole("button", { name: "Add review comment" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Add review comment" }).click();
  await page
    .getByLabel("Review comment", { exact: true })
    .fill("Double-check edge cases here");
  await page.getByRole("button", { name: "Save comment" }).click();

  // Rendered inline in History Diff view
  await expect(
    page.locator('[data-panel-id="diff"] .review-inline-comment'),
  ).toContainText("Double-check edge cases here");
  await demo.capture(
    page,
    "review-diff-comment",
    "Inline span review comment rendered in History Diff view during active audit-pass session.",
  );

  // Rendered inline in History File source view
  await page
    .getByRole("group", { name: "File viewer mode" })
    .getByRole("button", { name: "File" })
    .click();
  await expect(
    page.locator('[data-panel-id="diff"] .review-inline-comment'),
  ).toContainText("Double-check edge cases here");

  // Capture the reviewed file path from the File viewer panel title
  const reviewedPath = (
    await page.locator('[data-panel-id="diff"] h2').textContent()
  )!.trim();

  // Rendered in Working files Source and Diff views for the same file at HEAD
  await openNavAndClick("Working files");
  await expect(page.locator(".file-tree")).toBeVisible();
  const fileLeaf = reviewedPath.split("/").pop()!;
  await page.locator(".tree-file", { hasText: fileLeaf }).first().click();
  await expect(
    page.locator('[data-panel-id="editor"] .review-inline-comment'),
  ).toContainText("Double-check edge cases here");

  await page
    .getByRole("group", { name: "Working file viewer mode" })
    .getByRole("button", { name: "Diff" })
    .click();
  await expect(
    page.locator('[data-panel-id="editor"] .review-inline-comment'),
  ).toContainText("Double-check edge cases here");

  // Verify Git notes storage at refs/notes/review/audit-pass.json via Terminal
  await openNavAndClick("Terminal");
  await page
    .getByLabel("Git command")
    .fill("git notes --ref=refs/notes/review/audit-pass.json show HEAD");
  await page.getByRole("button", { name: "Run command" }).click();
  await expect(page.locator(".terminal-output")).toContainText(
    "Double-check edge cases here",
  );
  await expect(page.locator(".terminal-output")).toContainText('"session": "audit-pass"');
  await demo.capture(
    page,
    "review-terminal-notes",
    "Git notes JSON payload for review session audit-pass inspected in Terminal.",
  );

  // End review session and verify comment still renders after reload
  await page.getByRole("button", { name: "End review", exact: true }).click();
  await expect(page.locator(".review-active-banner")).toHaveCount(0);
  await openNavAndClick("History");
  await expect(
    page.locator('[data-panel-id="diff"] .review-inline-comment'),
  ).toContainText("Double-check edge cases here");

  await page.reload();
  await expect(page.locator(".commit-row")).toHaveCount(8, { timeout: 30000 });
  await expect(
    page.locator('[data-panel-id="diff"] .review-inline-comment'),
  ).toContainText("Double-check edge cases here");

  // Verify git blame annotations in History File (non-diff) and Working files Source views
  const historyBlameBtn = page
    .locator('[data-panel-id="diff"]')
    .getByRole("button", { name: "Blame" });
  await expect(historyBlameBtn).toHaveCount(0); // hidden in Diff mode
  await page
    .getByRole("group", { name: "File viewer mode" })
    .getByRole("button", { name: "File" })
    .click();
  await expect(historyBlameBtn).toBeVisible();
  await historyBlameBtn.click();
  await expect(historyBlameBtn).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.locator('[data-panel-id="diff"] .blame-gutter-row').first(),
  ).toBeVisible();
  await expect(
    page.locator('[data-panel-id="diff"] .blame-sha').first(),
  ).toHaveText(/^[0-9a-f]{7}$/);
  await demo.capture(
    page,
    "git-blame-annotations",
    "Git blame gutter annotations with 7-character commit SHAs in History File view.",
  );

  await openNavAndClick("Working files");
  const workingBlameBtn = page
    .locator('[data-panel-id="editor"]')
    .getByRole("button", { name: "Blame" });
  await expect(workingBlameBtn).toBeVisible();
  await workingBlameBtn.click();
  await expect(
    page.locator('[data-panel-id="editor"] .blame-gutter-row').first(),
  ).toBeVisible();
  await expect(
    page.locator('[data-panel-id="editor"] .blame-sha').first(),
  ).toHaveText(/^[0-9a-f]{7}$/);
  // Blame button hides when switching to Diff mode
  await page
    .getByRole("group", { name: "Working file viewer mode" })
    .getByRole("button", { name: "Diff" })
    .click();
  await expect(workingBlameBtn).toHaveCount(0);
  demo.log("Verified Blame annotations in History File and Working files Source views, and Blame button hiding in Diff mode.");

  expect(errors).toEqual([]);
});
