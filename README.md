# GitScope

**See the history. Understand the change.**

A local-first visual Git workspace and installable PWA running real Git objects in your browser—with an interactive commit DAG, dockable workspace panels, branch comparison, Git notes, local folder access, and remote repository cloning. It also serves as the embedded UI for `git scope` in [`git-untangle`](https://github.com/SimiaCryptus/git-untangle), backed by native Git over a local HTTP RPC server.

[Open GitScope](https://git.cognotik.com/scope/) · [Source](https://github.com/SimiaCryptus/gitscope) · [`git-untangle` Suite](https://github.com/SimiaCryptus/git-untangle)

![GitScope repository workspace](demo/screenshots/01-history-overview.webp)
[UI Tour](demo/report.md)

## Quick start

1. Open GitScope. The built-in **Atlas** demo workspace initializes a real, isolated Git repository in your browser.
2. Explore **History**: select commits on the D3 graph or list, inspect details, changed files (list or tree), and Git notes, and switch between Monaco **Diff** and **File** modes.
3. Switch History to **Compare branches** to inspect ahead/behind commits and merge-base ancestry between any two branches, or filter the graph by file/directory path.
4. Open the navigation menu to switch to **Working files** (directory tree, Monaco editor/diff, staging, and commits) or **Terminal** (`git status`, `log`, `branch`, `checkout`, `merge`, `cherry-pick`, `tag`, `notes`).
5. Connect your own repositories via **Open local folder** (File System Access API), **Clone remote** (from the GitHub catalog or a URL), or **Import ZIP**.

## Features

| Area                          | Capabilities                                                                                                                                                                                                                             |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **History**                   | Topologically ordered D3 commit DAG, branches, tags, `HEAD`, **Compare branches** mode (merge-base + ahead/behind badges), and path-prefix / file-history filtering                                                                      |
| **Commit inspector & viewer** | Tabbed inspector (**Details**, **Files** in List or Tree view, and **Notes** when `refs/notes/*` exist); Monaco side-by-side **Diff** (with next/previous change navigation) and read-only **File** viewer                               |
| **Dockable workspace**        | Resizable split panes, drag-and-drop docking, floating windows, hideable panels (including optional **Repository stats**), layout presets (`Default`, `Columns`, `Stacked`), and `localStorage` persistence                              |
| **Working files**             | Dockable file tree with dirty-state badges (`U`, `M`, `S`), branch checkout, Monaco **Source** and **Diff** vs `HEAD` editing, file creation/deletion, and List/Tree staging + commits                                                   |
| **Terminal**                  | Controlled Git command interface: `git status`, `log`, `add`, `commit`, `branch`, `checkout`, `merge`, `cherry-pick`, `tag`, `notes` (`show`, `add -m`, `remove`), and `submodule` (`status`, `init`, `sync`, `update`, `add`, `deinit`) |
| **Submodules**                | Dedicated Submodules view for inspecting `.gitmodules` and `160000` gitlinks, comparing recorded vs checked-out commits, cloning/updating/syncing/editing/removing submodules, and browsing submodule commit logs                        |
| **Storage backends**          | Browser-local **IndexedDB** (`LightningFS`) workspaces, direct **Local folder** workspaces via the Web File System Access API, and portable `.git` ZIP import/export                                                                     |
| **Remote repositories**       | Shallow or full **Clone** and **Fetch** over Git Smart-HTTP via the `/git` CORS proxy (or direct CORS-enabled remotes), plus an allowlisted GitHub repository catalog                                                                    |
| **URL-driven navigation**     | Shareable/bookmarkable state (`ws`, `view`, `commit`, `base`, `head`, `path`, `file`, `q`, `modal`) with browser Back/Forward and reload support                                                                                         |
| **PWA & offline**             | Installable Progressive Web App with Workbox caching, update prompts, and offline reload after first visit                                                                                                                               |
| **Diagnostics**               | About modal (`?modal=about`) with live console log-level controls (`?debug=1` / `?log=debug`) and one-click diagnostics export                                                                                                           |

## Architecture

```text
React 19 + TypeScript + Zustand (main thread)
  ├── DockWorkspace (split / float / preset layout manager)
  ├── D3 commit DAG + FileTree
  ├── Monaco code editor & diff viewer
  └── Typed RPC messages (with cancellation & progress)
          ├── Browser mode (Web Worker + Web Locks)
          │     ├── isomorphic-git (objects, refs, index, commits, notes, Smart-HTTP)
          │     ├── node-diff3 / diff (three-way merge & line diffs)
          │     ├── fflate (ZIP backup import & export)
          │     └── Storage backends:
          │           ├── LightningFS → IndexedDB (browser workspaces)
          │           └── File System Access API adapter (local folders)
          │     ↓ (optional remote clone/fetch)
          │   AWS CloudFront + Lambda Git Smart-HTTP proxy (/git, /git/catalog)
          └── Embedded server mode (`VITE_GITSCOPE_MODE=server`)
                └── `git-scope` local HTTP RPC server (`crates/commit-untangle-cli/src/scope.rs`)
                      └── Native Git backend + `refs/notes/review/*` ([git-untangle](https://github.com/SimiaCryptus/git-untangle))
```

In browser mode, Git operations run off the UI thread inside a Web Worker. A browser lock serializes repository writes across tabs, and `LightningFS` is flushed before operations resolve so an immediate reload preserves state. In embedded server mode (`git scope`), the same UI communicates over HTTP RPC with the Rust `git-scope` server for native Git acceleration and automatic repository context. Commits are ordered topologically by ancestry rather than timestamps.

## Local development

Requires Node.js 24 and npm.

```sh
npm ci
npm run dev
# http://127.0.0.1:5175/

npm test
npm run build
npm run build:server   # outputs dist-server/ embedded by `cargo install --path crates/commit-untangle-cli`
npx playwright install chromium
npm run test:e2e
```

During local development, Vite proxies `/git/github.com/SimiaCryptus` to `https://github.com` (see `vite.config.ts`). You can point to a custom proxy with `VITE_GIT_PROXY_URL`. To test the embedded `git-scope` server integration, build `dist-server/` with `npm run build:server` and run `git scope` (see [`git-untangle` installation](https://github.com/SimiaCryptus/git-untangle/README.md#from-source-cargo)). On Windows, Playwright uses installed Chrome; CI uses Playwright Chromium (`playwright.config.ts`).

## Deployment

GitScope can be hosted either as a static site (e.g. GitHub Pages via `.github/workflows/pages.yml`) or on AWS with the Git Smart-HTTP proxy using the included Terraform stack:

- `terraform/` provisions S3, CloudFront, ACM, Route 53, and the `git-proxy` AWS Lambda function (`terraform/lambda/git-proxy.mjs`).
- The Lambda proxy enforces origin verification, path-traversal/SSRF checks, an allowlist of GitHub owners (`ALLOWED_GITHUB_OWNERS`, defaulting to `SimiaCryptus`), and read-only access by default (`ALLOW_GIT_PUSH=false`).
- `scripts/deploy.sh` builds the PWA with `VITE_BASE_PATH=/`, syncs hashed assets with immutable caching and PWA entrypoints (`index.html`, `sw.js`, `manifest.webmanifest`) with `no-cache`, and invalidates CloudFront.

## Repositories, backups & limits

- **Local folders**: Supported in Chromium-based browsers via `showDirectoryPicker`. GitScope reads and writes directly to the selected folder with browser permission prompts and prunes common build/dependency directories (`node_modules`, `dist`, `target`, `.venv`, etc.) when walking files.
- **ZIP import/export**: ZIP a repository **including its hidden `.git` folder** and use **Import ZIP** (a GitHub "Download ZIP" omits `.git` and has no history). Exports package `.git` objects and working files in a versioned ZIP envelope.
- **Limits**:
  - 500 reachable commits loaded per snapshot by default (expandable)
  - 5,000 files walked in IndexedDB workspaces (20,000 for local folders)
  - 25 MiB uncompressed ZIP import/export limit (5,000 archive entries)
  - 1 MiB per editable text file
  - Symlinks are rejected; submodules (`160000` gitlinks and `.gitmodules`) are supported; binary files are preserved in backups but cannot be edited or diffed in text tools.

## Deliberate boundaries

- No user accounts, hosted database, or analytics. Browser workspaces live in IndexedDB (which browsers can clear or evict—**keep exported backups**).
- Remote proxy defaults to read-only (`git push` is disabled by default).
- The terminal is a controlled Git command runner—no system shell, arbitrary script execution, or Git hooks.
- New local commits use `GitScope User <local@gitscope.invalid>`.

## Verification

- **Unit & integration tests (`npm test`)**: Vitest suites in `tests/` cover the Git engine (`engine.test.ts`), File System Access adapter (`fsa-adapter.test.ts`), remote clone/fetch (`remote.test.ts`), Lambda Git proxy validation (`git-proxy.test.ts`), URL state serialization (`url-state.test.ts`), and structured logging (`logger.test.ts`).
- **End-to-end test (`npm run test:e2e`)**: Playwright (`e2e/app.spec.ts`) exercises the real Web Worker, dockable panels and floating windows, branch comparison, path filtering, file/diff viewer modes, working-file tree and commits, terminal `git branch` and `git notes`, ZIP export, About modal & URL navigation, offline reload, and mobile overflow.

## Stack

React 19 · TypeScript 5.9 · Vite 8 · vite-plugin-pwa · Tailwind CSS 4 · Zustand · D3 · Monaco Editor · isomorphic-git · LightningFS · fflate · node-diff3 · Vitest · Playwright · Terraform (AWS S3 / CloudFront / Lambda)

## Attribution & License

Maintained by **SimiaCryptus (Andrew Charneski)**. Forked from [aadi90392/gitscope](https://github.com/aadi90392/gitscope), originally built by **Aditya Upadhyay**.

MIT License · Copyright © 2026 Aditya Upadhyay & contributors
