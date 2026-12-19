# GitScope Playwright E2E Report

- **Generated:** 2026-11-29T12:57:34.159Z
- **Tests:** 2/2 passed
- **Screenshots:** 11

## 1. real worker, floating nav, dockable history, directory tree, persistence, export and offline

**Status:** PASS (8.0s)

### Initial History view loaded with 8 commits, Monaco diff editor, and topbar workspace selector.

![Initial History view loaded with 8 commits, Monaco diff editor, and topbar workspace selector.](screenshots/01-history-overview.webp)

- Verified dockable history panels, Repository stats toggle, and Columns/Reset layout presets.

### Commit inspector popped out into a floating window before docking back.

![Commit inspector popped out into a floating window before docking back.](screenshots/02-floating-inspector.webp)

### Compare branches mode active in History view with base/compare selectors and summary.

![Compare branches mode active in History view with base/compare selectors and summary.](screenshots/03-compare-branches.webp)

### About GitScope modal opened from floating navigation and synced to URL state.

![About GitScope modal opened from floating navigation and synced to URL state.](screenshots/04-about-modal.webp)

- Verified File/Diff viewer modes, path prefix filter, Commit Inspector tabs, graph node selection, and About modal.

### Working files view with directory tree, branch selector, and dockable editor panels.

![Working files view with directory tree, branch selector, and dockable editor panels.](screenshots/05-working-files.webp)

- Created src/notes.txt, staged all changes, and committed "Add notes".

### Terminal view after creating branch release/v2 and attaching QA and MCS git notes.

![Terminal view after creating branch release/v2 and attaching QA and MCS git notes.](screenshots/06-terminal-git-notes.webp)

- Exported workspace backup archive (atlas-web.gitscope.zip).

### History view showing MCS 47.1% badge and formatted git notes in Commit Inspector.

![History view showing MCS 47.1% badge and formatted git notes in Commit Inspector.](screenshots/07-history-notes-mcs.webp)

- Verified service worker offline reload preserves all 9 commits.

### Mobile viewport (390x844) layout check with zero horizontal overflow.

![Mobile viewport (390x844) layout check with zero horizontal overflow.](screenshots/08-mobile-layout.webp)

## 2. named review sessions store span comments in refs/notes/review/<name>.json and render in source and diff views

**Status:** PASS (4.4s)

- Started named review session "audit-pass" stored at refs/notes/review/audit-pass.json.

### Inline span review comment rendered in History Diff view during active audit-pass session.

![Inline span review comment rendered in History Diff view during active audit-pass session.](screenshots/09-review-diff-comment.webp)

### Git notes JSON payload for review session audit-pass inspected in Terminal.

![Git notes JSON payload for review session audit-pass inspected in Terminal.](screenshots/10-review-terminal-notes.webp)

### Git blame gutter annotations with 7-character commit SHAs in History File view.

![Git blame gutter annotations with 7-character commit SHAs in History File view.](screenshots/11-git-blame-annotations.webp)

- Verified Blame annotations in History File and Working files Source views, and Blame button hiding in Diff mode.
