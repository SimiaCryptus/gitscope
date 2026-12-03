# GitScope Adoption & Architecture Plan (`gitscope.cognotik.com`)

## 1. Executive Summary & Architectural Goals

This plan outlines how to evolve **GitScope** (`SimiaCryptus/gitscope`) from an IndexedDB-only Git experiment lab hosted on GitHub Pages into an **installable, serverless, local-first Git workspace PWA** hosted at **`https://gitscope.cognotik.com`**, backed by:

1. **Static PWA Hosting (Zero Local Server):** Served from S3 + CloudFront + ACM + Route 53 (`terraform/`), installable as a standalone desktop/mobile Progressive Web App with full offline capability after first load.
2. **Direct Local-Filesystem Workspaces (`File System Access API`):** Open, browse, edit, stage, merge, and commit directly against real `.git` directories on the user's disk (`showDirectoryPicker`) inside the Web Worker via `isomorphic-git`—without a local Node/CLI server and without copying or ZIP-importing repositories.
3. **Org-Scoped Git Smart-HTTP CORS Proxy (`SimiaCryptus/*`):** A lightweight, streaming AWS Lambda proxy mounted behind CloudFront (`/git/*`) that bridges browser CORS restrictions exclusively for `https://github.com/SimiaCryptus/<repo>.git` remotes ("personal deployment, public utility"—no open SSRF proxy, no socialized egress for arbitrary remotes).

### Core Design Principles (from `notes.md`)

- **Git as the database, PWA as the client:** No server-side application state or database. Every workspace is a real `.git` object graph (`repository → refs → commits → trees → blobs`), whether stored in IndexedDB (`LightningFS`) or on the user's local disk (`FileSystemDirectoryHandle`).
- **Deployment defines the trust & cost domain:** The PWA knows _how_ to speak Git Smart-HTTP through a configured proxy endpoint; the deployed AWS proxy enforces _which_ origins and upstream repositories (`SimiaCryptus/*`) it subsidizes.
- **Upstream-clean boundaries:** Keep the `WorkspaceBackend` abstraction and pluggable Git remote transport modular so core improvements (`LocalDirectoryWorkspace` and remote clone/fetch) remain clean, maintainable, and upstream-compatible.

---

## 2. Target System Architecture

```text
                        https://gitscope.cognotik.com
                                      │
                           ┌──────────┴──────────┐
                           │   AWS CloudFront    │
                           └────┬───────────┬────┘
              /* (Static PWA)   │           │   /git/* (Smart-HTTP Proxy)
                                ▼           ▼
                     ┌──────────────┐   ┌───────────────────────────────┐
                     │  S3 Bucket   │   │  Lambda Function URL          │
                     │ (OAC Private)│   │  (RESPONSE_STREAM, up to      │
                     │  dist/ PWA   │   │   200 MB, SimiaCryptus-only)  │
                     └──────────────┘   └───────────────┬───────────────┘
                                                        │ HTTPS
                                                        ▼
                                        https://github.com/SimiaCryptus/*.git

┌─────────────────────────── Installed Browser PWA ───────────────────────────┐
│  React 19 + Zustand + D3 DAG + Monaco Editor + Service Worker (Workbox)     │
│    ├── Directory Handle Picker & Permission Lifecycle (Main Thread)         │
│    └── Typed RPC + Structured-Cloned FileSystemDirectoryHandle              │
│                                     │                                       │
│                                     ▼                                       │
│                  Web Worker (src/git.worker.ts + Web Locks)                 │
│                    ├── Engine (isomorphic-git + cache)                      │
│                    ├── Workspace Metadata Store (IndexedDB, out-of-tree)    │
│                    ├── Backend A: IndexedDBWorkspace (LightningFS)          │
│                    ├── Backend B: LocalDirectoryWorkspace (FSA Adapter)     │
│                    └── Transport: isomorphic-git/http/web → /git/* proxy    │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Current Baseline Audit & Gaps Identified

Inspecting the current repository and `terraform/` skeleton reveals several concrete mismatches that must be addressed:

| Area                    | Current State                                                                                                                                                                                                                                                                                                              | Required Change                                                                                                                                                                                                                                                                              |
| :---------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Vite Base Path**      | `vite.config.ts` hardcodes `base: "/gitscope/"` (for `aadi90392.github.io/gitscope/`); `playwright.config.ts` hardcodes `/gitscope/`.                                                                                                                                                                                      | Default `base` to `"/"` (configurable via `VITE_BASE_PATH` env var) so root-domain hosting at `https://gitscope.cognotik.com/` resolves assets, manifest `scope`, and service worker at `/`.                                                                                                 |
| **PWA Installability**  | `VitePWA` manifest only includes a single SVG icon (`icon.svg`, `sizes: "any"`), and `src/main.tsx` calls `registerSW` without install or update UI.                                                                                                                                                                       | Add `192x192`, `512x512`, and `maskable` PNG icons, explicit `id: "/"`, `start_url: "/"`, `scope: "/"`, a `beforeinstallprompt` **Install App** action, and an `onNeedRefresh` update banner.                                                                                                |
| **Filesystem Coupling** | `src/git.worker.ts` hardcodes `new Engine(new FS("gitscope-v1"))` and unconditionally calls `engine.p.flush()`. `Engine` stores `/meta-<id>.json` in the same `LightningFS` root as `/repos/<id>`.                                                                                                                         | Introduce `WorkspaceBackend` (`idb` vs. `local-fs`), decouple workspace metadata from the repo filesystem (never write `.json` metadata files into a user's real local folder), and make `flush()` optional.                                                                                 |
| **Toy Lab Limits**      | `src/engine.ts` throws hard errors at `> 500` commits, `> 5,000` files, `> 100,000` tree entries, and rejects repos containing any symlink (`120000`) or submodule (`160000`). `ctx` omits `isomorphic-git`'s `cache` object.                                                                                              | Add per-workspace `cache`, prune ignored/heavy directories (`node_modules`, `target`, `dist`, `.gradle`, `.venv`, etc.) during local-disk walks, support paginated/windowed commit graph loading (`limit` / shallow depth), and gracefully tolerate non-editable symlinks/gitlinks/binaries. |
| **Remote Git Support**  | Zero network/remote code (`terminal` explicitly rejects `fetch`/`push`; no `http` client wired).                                                                                                                                                                                                                           | Add `clone`, `fetch`, `pull` (fast-forward / merge lab), remote branch inspection, and a **SimiaCryptus Repository Browser** wired to `/git/*` proxy.                                                                                                                                        |
| **Terraform S3 & CF**   | `terraform/s3.tf` defines placeholder `aws_s3_object.index` and `error` resources that overwrite `index.html` on `terraform apply`. `cloudfront.tf` rewrites non-dot paths to `<uri>/index.html` (404 for SPA routes) and maps 403/404 to `/error.html` (which breaks missing JS/SW requests). No Lambda proxy exists yet. | Remove placeholder `aws_s3_object`s, update CloudFront SPA routing & cache headers (`no-cache` on `sw.js` / `index.html`, `immutable` on `/assets/*`), and add the streaming Lambda proxy origin + `/git/*` behavior.                                                                        |

---

## 4. Workstream 1: Direct Local-Filesystem Backend (`File System Access API`)

### 4.1 Workspace Backend & Out-of-Tree Metadata Registry

Currently, `Engine` assumes every workspace lives at `/repos/<uuid>` inside a single `LightningFS` instance and writes `/meta-<uuid>.json` beside it. For local directories:

1. **Out-of-Tree Metadata Store (`src/fs/registry.ts`):**
   - Store workspace records in a dedicated IndexedDB object store (`gitscope-workspaces-v1`), keyed by `id`:
     ```ts
     export type WorkspaceRecord = {
       id: string;
       name: string;
       backend: 'idb' | 'local-fs';
       lab: boolean;
       pending: Pending | null;
       remote?: { name: string; url: string; viaProxy: boolean };
       handle?: FileSystemDirectoryHandle; // Structured-cloned into IndexedDB!
       permissionMode?: 'read' | 'readwrite';
       lastOpenedAt: number;
     };
     ```
   - Migrate legacy `/meta-<id>.json` records from `LightningFS` transparently on startup so existing browser workspaces continue working.
   - **Zero Working-Tree Pollution:** Pending merge state (`Pending`) and workspace metadata stay in IndexedDB, never writing `meta-*.json` into the user's real local disk directory.

### 4.2 `FileSystemDirectoryHandle` Node-FS Adapter (`src/fs/fsa-adapter.ts`)

Implement an `isomorphic-git`-compatible `{ promises }` adapter backed by a root `FileSystemDirectoryHandle`:

- **Supported Operations:** `readFile(path, opts)`, `writeFile(path, data, opts)`, `unlink(path)`, `readdir(path)`, `mkdir(path)`, `rmdir(path)`, `stat(path)`, `lstat(path)`, plus no-op `chmod` and graceful `readlink`/`symlink` stubs (throwing `ENOSYS` on write, reporting file/regular stat on read).
- **POSIX Error Code Translation (Critical for `isomorphic-git`):**
  - `isomorphic-git` branches internally on Node error codes (`err.code === "ENOENT"`, `"ENOTDIR"`, `"EISDIR"`, `"EEXIST"`), whereas Web File System Access throws `DOMException` names.
  - Map:
    - `NotFoundError` → `Object.assign(new Error(...), { code: "ENOENT" })`
    - `TypeMismatchError` → `ENOTDIR` or `EISDIR` depending on operation context
    - `NotAllowedError` / `SecurityError` → `EACCES`
    - `InvalidModificationError` → `ENOTEMPTY` / `EINVAL`
- **Stat Object Shape:** Return `Stats`-compatible objects (`isFile()`, `isDirectory()`, `isSymbolicLink() => false`, `size`, `mtimeMs: file.lastModified`, `ctimeMs: file.lastModified`, `mode: isDir ? 0o040755 : 0o100644`, `ino`, `dev`, `uid`, `gid`).
- **Directory Handle Caching & Batching:**
  - Resolving `.git/objects/ab/cdef...` repeatedly via `root.getDirectoryHandle('.git') → getDirectoryHandle('objects') → ...` incurs async IPC overhead per segment.
  - Maintain an in-memory `Map<string, FileSystemDirectoryHandle>` per operation inside the worker lock, invalidating entries on `unlink`/`rmdir` and clearing across external refresh calls.
- **Locking & Flushing:**
  - Scope Web Locks per workspace (`navigator.locks.request("gitscope-repo-" + workspaceId, ...)`).
  - Guard `await engine.p.flush?.()` so `LightningFS` flushes while `LocalDirectoryWorkspace` (which writes directly to OS disk handles via `FileSystemWritableFileStream` → `write()` → `close()`) completes atomically on stream close.

### 4.3 Main-Thread Picker, Permission Re-Grant & External Refresh UX

Because `window.showDirectoryPicker()` and `handle.requestPermission()` require a transient user gesture on `window` (unavailable directly inside a Web Worker):

1. **Opening a Folder (`src/main.tsx`):**
   - Add an **Open Local Folder** button in the workspace switcher and toolbar (feature-detected via `"showDirectoryPicker" in window`).
   - Invoke `const handle = await window.showDirectoryPicker({ mode: "readwrite" })` (with a `"read"` read-only fallback toggle if the user wants pure inspection).
   - Verify `.git` presence (or offer `git init` if empty/uninitialized, after explicit confirmation).
   - Send `{ handle, name: handle.name }` via `rpc("openLocalDirectory", handle)`—`postMessage` clones `FileSystemDirectoryHandle` directly to `git.worker.ts`, which persists it in `gitscope-workspaces-v1`.
2. **Reload & Reconnect Flow:**
   - When reloading a session whose active workspace has `backend === "local-fs"`, query `await handle.queryPermission({ mode: "readwrite" })`.
   - If `"granted"`, open immediately.
   - If `"prompt"`, show a clean **Reconnect `<folder-name>`** banner/button so a single click calls `await handle.requestPermission({ mode: "readwrite" })` and resumes the workspace.
3. **External Disk Change Sync:**
   - Because the user may run `git` or an IDE in the same folder externally, add a **Refresh from disk** button (and optional `visibilitychange` / window-focus refresh when idle) that clears the `isomorphic-git` `cache` object and re-runs `snapshot()`.
4. **Real-World Repository Scale Adjustments (`src/engine.ts`):**
   - Pass a persistent per-workspace `cache: Record<string, any>` in `this.ctx = { fs: this.fs, dir: this.dir, cache: this.cache }` for `isomorphic-git`.
   - Update `walk()` and status checks to respect `.gitignore` (`git.isIgnored`) and fast-skip heavy build/dependency directories (`.git`, `node_modules`, `target`, `build`, `dist`, `.gradle`, `.next`, `.venv`, `__pycache__`) before descending into them.
   - Replace the hard 500-commit crash (`throw Error("This edition supports repositories with up to 500 reachable commits")`) with a configurable commit window (defaulting to the latest `500` commits in topological order with a `"Load older commits"` option, rather than throwing and refusing to open the repo).
   - Relax `validateTrees()` on local/cloned repos so symlinks (`120000`) and submodules (`160000`) are displayed as non-editable special entries rather than blocking workspace load.

---

## 5. Workstream 2: CORS Git Smart-HTTP Proxy for `SimiaCryptus` Repositories

### 5.1 Proxy Routing & Protocol Design

`isomorphic-git` uses Git's Smart-HTTP protocol (`GET <repo>/info/refs?service=git-upload-pack` and `POST <repo>/git-upload-pack`). GitHub does not return CORS headers on these endpoints.

Rather than deploying an open proxy (`?url=...`), we deploy an **org-scoped streaming Lambda proxy** behind the same CloudFront distribution at `/git/*`:

- **Proxy Base URL:** `https://gitscope.cognotik.com/git`
- **`isomorphic-git` Compatibility:** When `corsProxy: "/git"` (or `"https://gitscope.cognotik.com/git"`) is passed to `git.clone` / `git.fetch`, `isomorphic-git` automatically requests:
  - `GET https://gitscope.cognotik.com/git/github.com/SimiaCryptus/<repo>.git/info/refs?service=git-upload-pack`
  - `POST https://gitscope.cognotik.com/git/github.com/SimiaCryptus/<repo>.git/git-upload-pack`
- **Bonus Endpoint — Repository Catalog (`GET /git/catalog`):**
  - Queries `https://api.github.com/users/SimiaCryptus/repos?per_page=100&sort=updated` (with fallback/merge for `/orgs/SimiaCryptus/repos`), caches the JSON list in Lambda memory + HTTP `Cache-Control: public, max-age=300`, and returns `{ name, description, clone_url, default_branch, pushed_at, stargazers_count }[]`.
  - Allows the GitScope UI to present a one-click **"Browse & Clone SimiaCryptus Repositories"** modal without hitting unauthenticated per-IP GitHub REST rate limits.

### 5.2 Security, SSRF Prevention & Cost Controls (`terraform/lambda/git-proxy.mjs`)

1. **Strict Regex Allowlist & URL Reconstruction:**
   - Parse incoming request path against:
     ```
     ^/git/github\.com/(?<owner>[A-Za-z0-9-]+)/(?<repo>[A-Za-z0-9._-]+?)(?:\.git)?/(?<endpoint>info/refs|git-upload-pack|git-receive-pack)$
     ```
   - Verify `owner.toLowerCase()` is in `ALLOWED_GITHUB_OWNERS` (default: `["simiacryptus"]`).
   - Reject any path containing `..`, `\`, `@`, encoded slashes (`%2f`, `%5c`), or unexpected query parameters.
   - Reconstruct the upstream URL strictly from validated tokens:
     `https://github.com/${owner}/${repo}.git/${endpoint}${validatedQuery}` (`redirect: "manual"`—never follow redirects to arbitrary hosts).
2. **Read-Only Default Policy (with Optional Auth Push Toggle):**
   - By default (`ALLOW_GIT_PUSH = "false"`):
     - Only `GET` with `?service=git-upload-pack` on `info/refs` and `POST` with `Content-Type: application/x-git-upload-pack-request` on `git-upload-pack` are permitted.
     - `git-receive-pack` returns `403 Forbidden`.
   - If `ALLOW_GIT_PUSH = "true"` is ever enabled in Terraform variables, `git-receive-pack` is allowed only when the caller supplies their own `Authorization` header (user PAT passed ephemerally over TLS, never logged or stored).
3. **Origin Verification & Header Sanitization:**
   - Verify `X-Origin-Verify` shared secret header injected by CloudFront (preventing direct Function URL bypass) **and** validate `Origin` / `Referer` when present against `ALLOWED_ORIGINS` (`https://gitscope.cognotik.com`).
   - Forward only allowlisted Git headers upstream: `Accept`, `Content-Type`, `Git-Protocol` (enables Git Wire Protocol v2 for fast shallow/single-branch fetches), and `User-Agent: git/isomorphic-git (gitscope.cognotik.com)`.
4. **Response Streaming & Cost Guardrails:**
   - Use Node.js 22 native `fetch()` + `awslambda.streamifyResponse` + `pipeline(Readable.fromWeb(upstream.body), responseStream)` with `invoke_mode = "RESPONSE_STREAM"`, supporting packfiles up to **200 MB** within a modest `256 MB` Lambda memory footprint.
   - Set `reserved_concurrent_executions = 10`, Lambda timeout `60s`, and cap incoming `POST` request body (`want`/`have` negotiation) to `2 MiB` to bound worst-case AWS spend.

### 5.3 Client-Side Clone / Fetch / Sync Features

Extend `Engine` (`src/engine.ts`) and UI (`src/main.tsx`, `src/Panels.tsx`):

- **New Engine RPC Methods:**
  - `catalog()`: Fetches `/git/catalog` (with direct `api.github.com/users/SimiaCryptus/repos` fallback offline/dev).
  - `cloneSimiaRepo({ repoUrl, name, depth, singleBranch, targetBackend, dirHandle? })`:
    - Supports cloning into **IndexedDB** _or_ directly into an empty **Local Folder** chosen via File System Access API!
    - Uses `import http from "isomorphic-git/http/web"` with `corsProxy` configured via `import.meta.env.VITE_GIT_PROXY_URL || "/git"`.
    - Defaults to `depth: 50, singleBranch: true` for near-instant initial clones of large `SimiaCryptus` repositories, with an option for full history (`depth: undefined`) and `"Deepen / Fetch all branches"`.
    - Streams clone progress (`onProgress` phase/loaded/total) from `git.worker.ts` to the UI via progress events (`{ type: "progress", phase, loaded, total }`) so large clones show live progress bars.
  - `fetchRemote({ prune, depth })`: Runs `git.fetch` from `origin`, updates `refs/remotes/origin/*`, and surfaces upstream ahead/behind status in the top bar and **Merge lab** (allowing three-way merge or fast-forward of `origin/<branch>` into local branches!).

---

## 6. Workstream 3: Installable Static PWA Refinements

To ensure `https://gitscope.cognotik.com` is genuinely installable on desktop (Chrome/Edge/macOS/Linux/Windows) and mobile (Android/iOS) with zero local server:

1. **Root Base Path (`vite.config.ts` & `playwright.config.ts`):**
   - Change `base: process.env.VITE_BASE_PATH || "/"` in `vite.config.ts`.
   - Update `playwright.config.ts` `baseURL` and `webServer.url` to match `"http://127.0.0.1:5175/"` by default.
2. **Complete Web App Manifest & Icons (`public/` + `vite.config.ts`):**
   - Generate crisp PNG icons from `public/icon.svg`:
     - `public/pwa-192x192.png` (`192x192`, `purpose: "any"`)
     - `public/pwa-512x512.png` (`512x512`, `purpose: "any"`)
     - `public/pwa-maskable-512x512.png` (`512x512`, `purpose: "maskable"`)
     - `public/apple-touch-icon.png` (`180x180`) + `<link rel="apple-touch-icon">` in `index.html`.
   - Set manifest fields explicitly:
     - `id: "/"`, `start_url: "/"`, `scope: "/"`, `display: "standalone"`, `display_override: ["window-controls-overlay", "standalone"]`, `categories: ["developer tools", "productivity"]`.
3. **Service Worker Caching & Offline Guarantees:**
   - Configure Workbox `globPatterns` to precache app shell, Monaco editor worker chunks, fonts, and icons.
   - Add `navigateFallbackDenylist: [/^\/git\//]` in `VitePWA({ workbox })` so Service Worker navigation fallback never intercepts `/git/*` proxy requests!
4. **Install & Update UX (`src/main.tsx`):**
   - Capture `window` `beforeinstallprompt` event and render an **Install App** button in the top bar when not yet running in `display-mode: standalone`.
   - Wire `registerSW({ onNeedRefresh, onOfflineReady })` to a non-intrusive toast allowing one-click `"Reload to update"` when a new static deployment is published.
5. **Local Vite Dev Proxy (`vite.config.ts`):**
   - Add `server.proxy["/git"]` in `vite.config.ts` (used _only_ during `npm run dev` locally to mirror CloudFront + Lambda behavior against `github.com/SimiaCryptus/*`, while production uses CloudFront → Lambda with zero local server).

---

## 7. Workstream 4: AWS Terraform Infrastructure (`terraform/`)

Build directly on the existing skeleton in `terraform/` (`providers.tf`, `variables.tf`, `s3.tf`, `cloudfront.tf`, `acm.tf`, `route53.tf`, `outputs.tf`):

### 7.1 Updates to Existing Terraform Files

- **`terraform/providers.tf`:**
  - Add `hashicorp/archive` (`~> 2.4`) and `hashicorp/random` (`~> 3.6`) providers for deterministic Lambda zip packaging and the CloudFront → Lambda `X-Origin-Verify` secret.
- **`terraform/variables.tf`:**
  - Keep existing defaults (`domain_name = "gitscope.cognotik.com"`, `hosted_zone_id`, `hosted_zone_name = "cognotik.com"`, `aws_region = "us-east-1"`).
  - Add:
    - `allowed_github_owners` (`list(string)`, default `["SimiaCryptus"]`)
    - `allow_git_push` (`bool`, default `false`)
    - `proxy_reserved_concurrency` (`number`, default `10`)
- **`terraform/s3.tf`:**
  - Remove `aws_s3_object.index` and `aws_s3_object.error` placeholder HTML resources (and `aws_s3_bucket_website_configuration.website`, which is unused by OAC REST origins) so `terraform apply` never overwrites the deployed Vite PWA build.
- **`terraform/cloudfront.tf`:**
  - **Fix SPA Rewrite Function (`rewrite_index`):** For a Vite SPA, rewrite extensionless viewer navigation paths (excluding `/git/*`) directly to `/index.html` instead of `${uri}/index.html`.
  - **Remove 404 → `/error.html` HTML Masking on Assets:** Remove `custom_error_response` blocks that turn missing asset keys into `/error.html`, preventing broken service-worker/script MIME responses during rollouts.
  - **Cache Policy Upgrade:** Replace legacy `forwarded_values` on `default_cache_behavior` with AWS Managed `CachingOptimized` (`658327ea-f89d-4fab-a63d-7e88639e58f6`) so S3 `Cache-Control` metadata governs TTLs (`immutable` for hashed `/assets/*`, `no-cache` for `index.html`, `sw.js`, `manifest.webmanifest`).
  - **Add `/git/*` Proxy Origin & Ordered Cache Behavior:**
    - Origin `git-proxy-lambda`: points to `aws_lambda_function_url.git_proxy` domain name, HTTPS-only, injecting custom header `X-Origin-Verify = random_password.origin_verify.result`.
    - `ordered_cache_behavior` for `path_pattern = "/git/*"`:
      - `allowed_methods = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]`
      - `cache_policy_id = "4135ea2d-6df8-44a3-9df3-4b5a84be39ad"` (`Managed-CachingDisabled`)
      - `origin_request_policy_id = "b689b0a8-53d0-40ab-baf2-68738e2966ac"` (`Managed-AllViewerExceptHostHeader`)
      - `viewer_protocol_policy = "redirect-to-https"`
      - `compress = false` (Git packfiles are already zlib-compressed binary streams).

### 7.2 New Terraform Files

- **`terraform/lambda_proxy.tf` & `terraform/lambda/git-proxy.mjs`:**
  - Zero-dependency ESM handler (`nodejs22.x`, `arm64`, `256 MB` RAM, `60s` timeout) packaged via `data "archive_file"`.
  - `aws_iam_role` + `AWSLambdaBasicExecutionRole` + `aws_cloudwatch_log_group` (`retention_in_days = 14`).
  - `aws_lambda_function_url` with `authorization_type = "NONE"`, `invoke_mode = "RESPONSE_STREAM"`, and `cors` scoped to `https://${var.domain_name}`.
- **`terraform/outputs.tf`:**
  - Export `git_proxy_endpoint` (`https://${var.domain_name}/git`) and `lambda_function_arn`.

### 7.3 Build & Deployment Pipeline (`scripts/deploy.sh` + `.github/workflows/deploy.yml`)

Replace/supplement `.github/workflows/pages.yml` with an S3 + CloudFront deployment workflow:

1. `npm ci && npm test && npm run build && npm run test:e2e`
2. Sync hashed immutable assets first:
   ```bash
   aws s3 sync dist/ s3://gitscope.cognotik.com/ \
     --delete \
     --exclude "index.html" \
     --exclude "sw.js" \
     --exclude "workbox-*.js" \
     --exclude "registerSW.js" \
     --exclude "manifest.webmanifest" \
     --cache-control "public, max-age=31536000, immutable"
   ```
3. Upload entrypoints & service worker with `no-cache` so updates activate cleanly:
   ```bash
   aws s3 sync dist/ s3://gitscope.cognotik.com/ \
     --exclude "*" \
     --include "index.html" \
     --include "sw.js" \
     --include "workbox-*.js" \
     --include "registerSW.js" \
     --include "manifest.webmanifest" \
     --cache-control "no-cache, no-store, must-revalidate"
   ```
4. Create targeted CloudFront invalidation on `["/index.html", "/sw.js", "/manifest.webmanifest"]`.

---

## 8. Phased Implementation Roadmap

### Phase 1: Root-Hosted Installable PWA Foundation

1. Parameterize `base` in `vite.config.ts` (`/` default) and update `playwright.config.ts`.
2. Generate `192x192`, `512x512`, `maskable`, and `apple-touch-icon` PNGs from `public/icon.svg`; update `VitePWA` manifest & Workbox `navigateFallbackDenylist: [/^\/git\//]`.
3. Add **Install App** (`beforeinstallprompt`) and Service Worker **Update Ready** UI in `src/main.tsx`.

### Phase 2: `WorkspaceBackend` & Direct Local-FS (`File System Access API`)

1. Implement `src/fs/registry.ts` (out-of-tree IndexedDB workspace metadata + persisted `FileSystemDirectoryHandle` storage + legacy `/meta-*.json` migration).
2. Implement `src/fs/fsa-adapter.ts` (`FileSystemDirectoryHandle` → `isomorphic-git` `{ promises }` with POSIX error mapping and handle caching).
3. Refactor `src/git.worker.ts` and `src/engine.ts` to support multi-backend workspaces (`idb` and `local-fs`), `isomorphic-git` `cache`, `.gitignore` / heavy-directory pruning, non-fatal symlink/submodule tolerance, and raised/windowed commit limits.
4. Add **Open Local Folder**, **Reconnect Folder**, and **Refresh from Disk** UI flows in `src/main.tsx` (with clean feature-detection badge when `Local` vs `Browser` storage is active).

### Phase 3: AWS Infrastructure & `SimiaCryptus` CORS Git Proxy

1. Implement `terraform/lambda/git-proxy.mjs` (streaming Smart-HTTP relay + `/git/catalog` endpoint + strict `SimiaCryptus` allowlist + unit tests).
2. Update `terraform/providers.tf`, `variables.tf`, `s3.tf`, `cloudfront.tf`, `outputs.tf`, and add `terraform/lambda_proxy.tf`.
3. Validate with `terraform fmt -check` and `terraform validate`, then apply infrastructure and add `scripts/deploy.sh` / CI deployment workflow.

### Phase 4: Remote Clone / Fetch UI & End-to-End Verification

1. Wire `isomorphic-git/http/web` into `src/engine.ts` (`catalog`, `cloneSimiaRepo`, `fetchRemote`) with worker progress streaming.
2. Add the **Clone from SimiaCryptus** modal (searchable org repo list, shallow/full toggle, target backend selector: _Browser IndexedDB_ vs. _Local Folder_) and **Fetch / Sync Origin** action in the toolbar.
3. Expand Vitest & Playwright suites to cover the new capabilities.

---

## 9. Verification & Acceptance Criteria

1. **Unit & Integration Tests (`vitest`):**
   - `fsa-adapter.test.ts`: Mocked/in-memory `FileSystemDirectoryHandle` verifying `ENOENT`/`ENOTDIR`/`EISDIR` translation, nested `mkdir`/`writeFile`/`unlink`, binary + UTF-8 reads, and `Engine` operations (`status`, `stage`, `commit`, `merge`, `checkout`) with zero metadata files written into the target directory.
   - `git-proxy.test.ts`: Verifies `SimiaCryptus/*` `info/refs` and `git-upload-pack` pass-through, rejection (`403`) of non-`SimiaCryptus` owners, path-traversal (`..`, `%2e%2e`) rejection, `git-receive-pack` rejection when `ALLOW_GIT_PUSH=false`, and missing `X-Origin-Verify` rejection.
2. **End-to-End Browser & PWA Tests (`playwright`):**
   - App loads cleanly at root `/`, registers Service Worker, passes manifest installability checks, and reloads offline without errors.
   - Mocked `showDirectoryPicker` opens a real `.git` fixture into `LocalDirectoryWorkspace`, edits a file, commits, and reflects changes directly in the underlying handle.
   - Cloning a `SimiaCryptus` repository through `/git/*` populates the commit DAG, branches, tags, file viewer, and diffs, and remains browsable when `context.setOffline(true)` is enabled.
3. **Production Smoke Check (`https://gitscope.cognotik.com`):**
   - Chrome/Edge shows the native **Install GitScope** omnibox/app-bar button; installed PWA launches standalone with zero local server running.
   - Opening a local repository on disk via **Open Local Folder** displays real commit history and working status without copying or uploading files.
   - Cloning a `SimiaCryptus` GitHub repository succeeds in-browser over HTTPS via `https://gitscope.cognotik.com/git/...`, while attempting to proxy any other GitHub org or arbitrary URL returns `403 Forbidden`.
