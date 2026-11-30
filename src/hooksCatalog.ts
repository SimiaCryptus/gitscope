export type HookCategory =
  | "commit"
  | "push-merge"
  | "rebase-checkout"
  | "patch"
  | "server"
  | "custom";

export interface StandardHookDoc {
  name: string;
  category: Exclude<HookCategory, "custom">;
  summary: string;
  description: string;
  argsHint?: string;
  template: string;
}

export const HOOK_CATEGORIES: { id: HookCategory | "all"; label: string }[] = [
  { id: "all", label: "All Hooks" },
  { id: "commit", label: "Commit Workflow" },
  { id: "push-merge", label: "Push & Merge" },
  { id: "rebase-checkout", label: "Rebase & Checkout" },
  { id: "patch", label: "Email & Patch" },
  { id: "server", label: "Server & Refs" },
  { id: "custom", label: "Custom" },
];

export const STANDARD_GIT_HOOKS: StandardHookDoc[] = [
  {
    name: "pre-commit",
    category: "commit",
    summary: "Validate staged changes before creating a commit",
    description:
      "Invoked by `git commit` before obtaining the commit message. Exit non-zero to abort the commit (can be bypassed with `--no-verify`). Ideal for linters, formatters, and fast unit tests.",
    template: `#!/usr/bin/env bash
set -euo pipefail

# Run checks on staged changes before committing.
echo "Running pre-commit checks..."
`,
  },
  {
    name: "prepare-commit-msg",
    category: "commit",
    summary: "Pre-populate or modify the default commit message",
    description:
      "Invoked after the default commit message is prepared and before the editor opens. Receives the commit message file path, message source, and optional SHA.",
    argsHint: "$1: msg-file, $2: source, $3: sha",
    template: `#!/usr/bin/env bash
set -euo pipefail

COMMIT_MSG_FILE="$1"
COMMIT_SOURCE="\${2:-}"

# Example: prepend branch ticket ID when not amending/merging
# BRANCH=$(git symbolic-ref --short HEAD 2>/dev/null || true)
`,
  },
  {
    name: "commit-msg",
    category: "commit",
    summary: "Validate or normalize the final commit message",
    description:
      "Invoked after the commit message is edited. Receives the path to the temporary commit message file. Exit non-zero to reject the commit (e.g., enforce Conventional Commits).",
    argsHint: "$1: msg-file",
    template: `#!/usr/bin/env bash
set -euo pipefail

COMMIT_MSG_FILE="$1"
FIRST_LINE=$(head -n 1 "$COMMIT_MSG_FILE")

if [ -z "$FIRST_LINE" ]; then
  echo "Commit message cannot be empty." >&2
  exit 1
fi
`,
  },
  {
    name: "post-commit",
    category: "commit",
    summary: "Run notifications or side effects after a commit is recorded",
    description:
      "Invoked after a commit is created. Cannot affect the outcome of `git commit`. Useful for notifications, metadata updates, or local build triggers.",
    template: `#!/usr/bin/env bash
set -euo pipefail

# Runs after a commit is created
COMMIT_SHA=$(git rev-parse --short HEAD)
echo "Committed $COMMIT_SHA"
`,
  },
  {
    name: "pre-merge-commit",
    category: "push-merge",
    summary: "Validate a merge before creating the merge commit",
    description:
      "Invoked by `git merge` after the merge succeeds cleanly and before the merge commit is recorded. Exit non-zero to abort.",
    template: `#!/usr/bin/env bash
set -euo pipefail

# Validate merged tree before recording the merge commit
`,
  },
  {
    name: "post-merge",
    category: "push-merge",
    summary: "Sync dependencies or environment after a merge or pull",
    description:
      "Invoked after a successful `git merge` (including `git pull`). Receives a single flag (`1` for squash merge, `0` otherwise).",
    argsHint: "$1: is-squash (0|1)",
    template: `#!/usr/bin/env bash
set -euo pipefail

IS_SQUASH="\${1:-0}"
# Example: reinstall packages if lockfile changed
`,
  },
  {
    name: "pre-push",
    category: "push-merge",
    summary: "Run tests or guards before pushing refs to a remote",
    description:
      "Invoked by `git push` before any objects are transferred. Receives remote name and URL as arguments, and `<local-ref> <local-oid> <remote-ref> <remote-oid>` lines on stdin. Exit non-zero to abort the push.",
    argsHint: "$1: remote-name, $2: remote-url (refs on stdin)",
    template: `#!/usr/bin/env bash
set -euo pipefail

REMOTE_NAME="$1"
REMOTE_URL="$2"

echo "Running pre-push checks for $REMOTE_NAME ($REMOTE_URL)..."
`,
  },
  {
    name: "pre-rebase",
    category: "rebase-checkout",
    summary: "Prevent rebasing protected or published branches",
    description:
      "Invoked by `git rebase` before rewriting history. Receives the upstream branch and optionally the branch being rebased. Exit non-zero to abort.",
    argsHint: "$1: upstream, $2: branch (optional)",
    template: `#!/usr/bin/env bash
set -euo pipefail

UPSTREAM="$1"
BRANCH="\${2:-$(git symbolic-ref --short HEAD 2>/dev/null || true)}"

# Example: block rebasing main
if [ "$BRANCH" = "main" ]; then
  echo "Refusing to rebase main." >&2
  exit 1
fi
`,
  },
  {
    name: "post-checkout",
    category: "rebase-checkout",
    summary: "Run actions after switching branches or checking out files",
    description:
      "Invoked after `git checkout` or `git switch` updates the working tree. Receives previous HEAD, new HEAD, and a flag (`1` for branch checkout, `0` for file checkout).",
    argsHint: "$1: prev-head, $2: new-head, $3: is-branch-checkout",
    template: `#!/usr/bin/env bash
set -euo pipefail

PREV_HEAD="$1"
NEW_HEAD="$2"
IS_BRANCH="$3"

# Runs after checkout/switch
`,
  },
  {
    name: "post-rewrite",
    category: "rebase-checkout",
    summary: "Update metadata when commits are rewritten by amend or rebase",
    description:
      "Invoked by commands that rewrite commits (`git commit --amend`, `git rebase`). Receives the command name and `<old-oid> <new-oid>` pairs on stdin.",
    argsHint: "$1: command (amend|rebase), stdin: old-oid new-oid",
    template: `#!/usr/bin/env bash
set -euo pipefail

COMMAND="$1"
# Read rewritten commit pairs from stdin
`,
  },
  {
    name: "applypatch-msg",
    category: "patch",
    summary: "Validate commit messages applied via `git am`",
    description:
      "Invoked by `git am` before applying a patch. Receives the path to the proposed commit message file.",
    argsHint: "$1: msg-file",
    template: `#!/usr/bin/env bash
set -euo pipefail

MSG_FILE="$1"
`,
  },
  {
    name: "pre-applypatch",
    category: "patch",
    summary: "Inspect the snapshot before `git am` commits a patch",
    description:
      "Invoked by `git am` after applying a patch and before committing it. Exit non-zero to abort.",
    template: `#!/usr/bin/env bash
set -euo pipefail

# Inspect patch snapshot before committing
`,
  },
  {
    name: "post-applypatch",
    category: "patch",
    summary: "Run notifications after `git am` applies a patch",
    description:
      "Invoked by `git am` after a patch is applied and committed.",
    template: `#!/usr/bin/env bash
set -euo pipefail
`,
  },
  {
    name: "pre-receive",
    category: "server",
    summary: "Server-side gate before updating any refs on push",
    description:
      "Invoked on the receiving repository before any refs are updated. Reads `<old-oid> <new-oid> <refname>` lines from stdin. Exit non-zero to reject the entire push.",
    template: `#!/usr/bin/env bash
set -euo pipefail

while read -r oldrev newrev refname; do
  :
done
`,
  },
  {
    name: "update",
    category: "server",
    summary: "Server-side per-ref validation before updating a ref",
    description:
      "Invoked once per ref being updated on the receiving repository. Exit non-zero to reject only that ref.",
    argsHint: "$1: refname, $2: old-oid, $3: new-oid",
    template: `#!/usr/bin/env bash
set -euo pipefail

REFNAME="$1"
OLDREV="$2"
NEWREV="$3"
`,
  },
  {
    name: "post-receive",
    category: "server",
    summary: "Server-side notification or deploy trigger after push",
    description:
      "Invoked on the receiving repository after all refs have been updated.",
    template: `#!/usr/bin/env bash
set -euo pipefail

while read -r oldrev newrev refname; do
  :
done
`,
  },
  {
    name: "post-update",
    category: "server",
    summary: "Server-side post-push hook receiving updated ref names",
    description:
      "Invoked after refs are updated on the receiving repository. Receives the names of updated refs as arguments.",
    template: `#!/usr/bin/env bash
set -euo pipefail

# Updated refs are passed as "$@"
`,
  },
  {
    name: "reference-transaction",
    category: "server",
    summary: "Observe Git reference transaction state changes",
    description:
      "Invoked whenever a reference transaction is prepared, committed, or aborted.",
    argsHint: "$1: prepared|committed|aborted",
    template: `#!/usr/bin/env bash
set -euo pipefail

STATE="$1"
`,
  },
  {
    name: "pre-auto-gc",
    category: "server",
    summary: "Gate automatic garbage collection (`git gc --auto`)",
    description:
      "Invoked before `git gc --auto` runs. Exit non-zero to defer garbage collection.",
    template: `#!/usr/bin/env bash
set -euo pipefail
`,
  },
];

export const STANDARD_HOOK_MAP = new Map<string, StandardHookDoc>(
  STANDARD_GIT_HOOKS.map((h) => [h.name, h]),
);

const HOOK_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;

export function validateHookName(raw: string): string {
  const name = raw.trim();
  if (!name) {
    throw new Error("Hook name cannot be empty.");
  }
  if (!HOOK_NAME_RE.test(name) || name.includes("..")) {
    throw new Error(
      "Hook name must start with a letter or digit and contain only letters, digits, '.', '_', or '-'.",
    );
  }
  if (name.endsWith(".sample") || name.endsWith(".disabled")) {
    throw new Error(
      "Hook name cannot end with .sample or .disabled.",
    );
  }
  return name;
}
