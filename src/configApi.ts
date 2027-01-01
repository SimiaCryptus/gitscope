import { GIT_THEME_CONFIG_KEY, THEME_OPTIONS } from './theme';

export const GITSCOPE_THEME_CONFIG_KEY = GIT_THEME_CONFIG_KEY;
export const MCS_ALLOW_TOOLS_CONFIG_KEY = 'mcs.allowTools';

export interface McsToolProbe {
  command: string;
  label: string;
  category: string;
  description: string;
  available: boolean;
  path?: string;
  realpath?: string;
  isBuiltin: boolean;
  enabledLocal: boolean;
  enabledGlobal: boolean;
  enabledEffective: boolean;
}

export interface McsToolsReport {
  tools: McsToolProbe[];
  builtinTools: string[];
  localAllowTools: string[];
  globalAllowTools: string[];
  effectiveAllowTools: string[];
}

export type ConfigScope = 'local' | 'global';
export type ProviderStorage = 'global' | 'local' | 'session-env';

export interface GitConfigEntry {
  key: string;
  value: string;
  scope: string;
  origin: string;
  isSecret: boolean;
}

export interface ProviderConfigStatus {
  id: string;
  label: string;
  envVar: string;
  baseUrlEnvVar: string;
  gitApiKey: string;
  gitBaseUrlKey: string;
  requiresApiKey: boolean;
  configured: boolean;
  activeSource: 'session-env' | 'env' | 'local' | 'global' | 'none';
  envConfigured: boolean;
  sessionEnvConfigured: boolean;
  localConfigured: boolean;
  globalConfigured: boolean;
  maskedKey?: string;
  defaultBaseUrl: string;
  effectiveBaseUrl?: string;
  baseUrlSource: 'session-env' | 'env' | 'local' | 'global' | 'default';
  exampleModels: string[];
}

export interface ConfigSnapshot {
  repoPath: string;
  entries: GitConfigEntry[];
  effectiveModel?: string;
  effectiveModelSource?: string;
  providers: ProviderConfigStatus[];
}

export type SettingCategoryId =
  | 'ai'
  | 'mcp'
  | 'appearance'
  | 'mcs'
  | 'hooks'
  | 'identity'
  | 'core'
  | 'workflow'
  | 'diff'
  | 'untangle'
  | 'all';

export interface SettingOption {
  value: string;
  label: string;
  hint?: string;
}

export interface GitSettingDoc {
  key: string;
  category: Exclude<SettingCategoryId, 'all'>;
  label: string;
  description: string;
  type: 'string' | 'multiline' | 'boolean' | 'enum' | 'number';
  defaultValue?: string;
  placeholder?: string;
  recommendedScope?: ConfigScope;
  options?: SettingOption[];
}

export const CONFIG_CATEGORIES: {
  id: SettingCategoryId;
  label: string;
  description: string;
}[] = [
  {
    id: 'ai',
    label: 'AI Models & Prompts',
    description:
      'Configure default LLM model selection, provider API keys, and custom prompts/rubrics for `git chat commit` and `git chat review`.',
  },
  {
    id: 'mcp',
    label: 'MCP Server',
    description:
      'Generate a standard `mcpServers` JSON configuration to connect Claude, Cursor, Windsurf, Antigravity, or other MCP clients to `git mcp serve`.',
  },
  {
    id: 'appearance',
    label: 'Appearance & Theme',
    description:
      'Choose the default GitScope color theme read automatically when launching `git scope` (Local overrides Global).',
  },
  {
    id: 'mcs',
    label: 'MCS & Tools',
    description:
      'Enable refactoring, formatting, and scripting tools on your PATH for `git mcs` and tune Minimum Change Script derivation defaults.',
  },
  {
    id: 'hooks',
    label: 'Git Hooks',
    description:
      'Inspect, edit, enable, disable, and configure Git hook scripts and core.hooksPath for this repository.',
  },
  {
    id: 'identity',
    label: 'Identity & Signing',
    description: 'Author identity and cryptographic commit/tag signing settings.',
  },
  {
    id: 'core',
    label: 'Core & Editor',
    description: 'Editor, pager, line endings, default branch name, and core Git behavior.',
  },
  {
    id: 'workflow',
    label: 'Pull, Push & Merge',
    description:
      'Controls how Git pulls, rebases, merges conflicts, pushes branches, and prunes remotes.',
  },
  {
    id: 'diff',
    label: 'Diff, Log & Rerere',
    description:
      'Diff algorithms, rename detection, date formatting, and conflict resolution memory.',
  },
  {
    id: 'untangle',
    label: 'Untangle Pipeline',
    description:
      'Tune git-untangle clustering, build verification, retries, and emission defaults.',
  },
  {
    id: 'all',
    label: 'All & Custom Settings',
    description:
      'Inspect, edit, unset, or add any arbitrary Git config key in Local or Global scope.',
  },
];

export const GIT_CONFIG_SCHEMA: GitSettingDoc[] = [
  {
    key: GITSCOPE_THEME_CONFIG_KEY,
    category: 'appearance',
    label: 'Default Theme',
    description:
      'Default color theme applied automatically when launching embedded GitScope (`git scope`). Set globally in ~/.gitconfig or override per repository in .git/config.',
    type: 'enum',
    defaultValue: 'dark',
    recommendedScope: 'global',
    options: THEME_OPTIONS.map((t) => ({
      value: t.id,
      label: t.label,
      hint: t.description,
    })),
  },

  // MCS & Tools
  {
    key: MCS_ALLOW_TOOLS_CONFIG_KEY,
    category: 'mcs',
    label: 'Allowed MCS Tools',
    description:
      'Comma-separated extra commands whitelisted inside the `git mcs` execution sandbox (e.g. ruff, sg, prettier, rustfmt). Tools must exist on host PATH.',
    type: 'string',
    placeholder: 'ruff,sg,prettier',
    recommendedScope: 'global',
  },
  {
    key: 'mcs.model',
    category: 'mcs',
    label: 'MCS LLM Model',
    description:
      'Override LLM model used specifically by `git mcs` (defaults to `untangle.model` when unset).',
    type: 'string',
    placeholder: 'anthropic::claude-sonnet-4-5',
    recommendedScope: 'global',
  },
  {
    key: 'mcs.metric',
    category: 'mcs',
    label: 'Compression Metric',
    description: 'Objective function minimized by `git mcs` when scoring candidate scripts.',
    type: 'enum',
    defaultValue: 'bytes',
    recommendedScope: 'global',
    options: [
      { value: 'bytes', label: 'Bytes', hint: 'Minimize total byte size' },
      { value: 'lines', label: 'Lines', hint: 'Minimize total line count' },
    ],
  },
  {
    key: 'mcs.shell',
    category: 'mcs',
    label: 'Script Shell',
    description: 'Shell interpreter used to execute Minimum Change Scripts inside the sandbox.',
    type: 'enum',
    defaultValue: 'bash',
    recommendedScope: 'global',
    options: [
      { value: 'bash', label: 'bash', hint: '#!/usr/bin/env bash' },
      { value: 'sh', label: 'sh', hint: '#!/usr/bin/env sh (POSIX)' },
    ],
  },
  {
    key: 'mcs.maxIterations',
    category: 'mcs',
    label: 'Max Derivation Iterations',
    description:
      'Maximum LLM refinement iterations per commit when running `git mcs derive` (1 to 50).',
    type: 'number',
    defaultValue: '8',
    placeholder: '8',
    recommendedScope: 'global',
  },
  {
    key: 'mcs.timeoutSecs',
    category: 'mcs',
    label: 'Sandbox Timeout (seconds)',
    description: 'Maximum execution time allowed per candidate MCS script run (1 to 3600).',
    type: 'number',
    defaultValue: '30',
    placeholder: '30',
    recommendedScope: 'global',
  },
  {
    key: 'mcs.minSavingsBytes',
    category: 'mcs',
    label: 'Min Savings (bytes)',
    description: 'Minimum byte reduction required to accept or retain a derived MCS script.',
    type: 'number',
    defaultValue: '1024',
    placeholder: '1024',
    recommendedScope: 'local',
  },
  {
    key: 'mcs.minCompressionPercent',
    category: 'mcs',
    label: 'Min Compression (%)',
    description:
      'Minimum compression percentage (0 to 100) required for an MCS script to be accepted.',
    type: 'number',
    defaultValue: '10.0',
    placeholder: '10.0',
    recommendedScope: 'local',
  },

  // AI / Chat defaults (also shown in AI section)
  {
    key: 'untangle.model',
    category: 'ai',
    label: 'Default LLM Model',
    description:
      'Default provider-qualified model used by git-chat, git-untangle, and git-mcs (format: provider::model-id).',
    type: 'string',
    placeholder: 'anthropic::claude-sonnet-4-5',
    recommendedScope: 'global',
  },
  {
    key: 'untangle.useLlm',
    category: 'ai',
    label: 'Enable LLM Assistance',
    description:
      'Allow git-untangle to use the configured LLM for semantic clustering, dependency inference, and commit messages.',
    type: 'boolean',
    defaultValue: 'true',
    recommendedScope: 'global',
  },
  {
    key: 'untangle.chatMaxBytes',
    category: 'ai',
    label: 'Chat Context Byte Limit',
    description:
      'Maximum bytes of initial Git output captured per git-chat session (512 to 2,000,000).',
    type: 'number',
    defaultValue: '20480',
    placeholder: '20480',
    recommendedScope: 'global',
  },
  {
    key: 'untangle.commitPrompt',
    category: 'ai',
    label: 'Commit Description Prompt',
    description:
      'Custom instructions directing how `git chat commit` writes commit subjects and bodies (overridable via `--commit-prompt`). Supports multi-line text.',
    type: 'multiline',
    placeholder:
      'Use Conventional Commits with scope.\nInclude a brief Risk / Testing note for non-trivial changes.',
    recommendedScope: 'local',
  },
  {
    key: 'untangle.reviewRubric',
    category: 'ai',
    label: 'Code Review Focus Rubric',
    description:
      'Focus rubric directing what `git chat review` prioritizes when reviewing commits (overridable via `--rubric` / `--review-rubric`; also reads `review.rubric`). Supports multi-line text.',
    type: 'multiline',
    placeholder:
      '1. Correctness & edge cases\n2. Security & input validation\n3. Error handling & concurrency',
    recommendedScope: 'local',
  },

  // Identity & Signing
  {
    key: 'user.name',
    category: 'identity',
    label: 'Author Name',
    description: 'Full name recorded as the author and committer on new commits.',
    type: 'string',
    placeholder: 'Jane Doe',
    recommendedScope: 'global',
  },
  {
    key: 'user.email',
    category: 'identity',
    label: 'Author Email',
    description:
      'Email address recorded on new commits. Override locally for work vs. personal repositories.',
    type: 'string',
    placeholder: 'jane@example.com',
    recommendedScope: 'global',
  },
  {
    key: 'user.signingkey',
    category: 'identity',
    label: 'Signing Key',
    description: 'GPG key ID or SSH public key path used when signing commits and tags.',
    type: 'string',
    placeholder: 'Key ID or ~/.ssh/id_ed25519.pub',
    recommendedScope: 'global',
  },
  {
    key: 'commit.gpgsign',
    category: 'identity',
    label: 'Sign All Commits',
    description: 'Automatically cryptographically sign every new commit created in this scope.',
    type: 'boolean',
    defaultValue: 'false',
    recommendedScope: 'global',
  },
  {
    key: 'tag.gpgsign',
    category: 'identity',
    label: 'Sign Annotated Tags',
    description: 'Automatically sign annotated tags unless overridden with --no-sign.',
    type: 'boolean',
    defaultValue: 'false',
    recommendedScope: 'global',
  },

  // Core & Editor
  {
    key: 'core.editor',
    category: 'core',
    label: 'Commit & Rebase Editor',
    description:
      'Text editor command launched for commit messages, interactive rebases, and tag annotations.',
    type: 'string',
    placeholder: 'code --wait, vim, nano, nvim',
    recommendedScope: 'global',
  },
  {
    key: 'init.defaultBranch',
    category: 'core',
    label: 'Default Initial Branch',
    description: 'Branch name created when initializing new repositories with `git init`.',
    type: 'string',
    defaultValue: 'main',
    placeholder: 'main',
    recommendedScope: 'global',
  },
  {
    key: 'core.autocrlf',
    category: 'core',
    label: 'Line Ending Conversion',
    description: 'Controls automatic CRLF/LF normalization on checkout and commit.',
    type: 'enum',
    defaultValue: 'false',
    recommendedScope: 'global',
    options: [
      { value: 'false', label: 'false', hint: 'No conversion (recommended on Linux/macOS)' },
      { value: 'input', label: 'input', hint: 'Convert CRLF → LF on commit only' },
      { value: 'true', label: 'true', hint: 'Convert LF → CRLF on checkout (Windows)' },
    ],
  },
  {
    key: 'core.pager',
    category: 'core',
    label: 'Output Pager',
    description:
      'Pager used for long Git outputs like `git log` and `git diff` (e.g. `less -FRX`, `delta`, or `cat`).',
    type: 'string',
    placeholder: 'less -FRX',
    recommendedScope: 'global',
  },
  {
    key: 'core.excludesfile',
    category: 'core',
    label: 'Global Ignore File',
    description: 'Path to a global `.gitignore` file applied across all repositories.',
    type: 'string',
    placeholder: '~/.config/git/ignore',
    recommendedScope: 'global',
  },
  {
    key: 'core.hooksPath',
    category: 'core',
    label: 'Git Hooks Directory',
    description:
      'Custom directory where Git looks for hook scripts instead of `.git/hooks` (e.g. `.githooks`). Manage hook scripts visually in the Hooks tab.',
    type: 'string',
    placeholder: '.githooks',
    recommendedScope: 'local',
  },
  {
    key: 'core.ignorecase',
    category: 'core',
    label: 'Case-Insensitive Filesystem',
    description: 'Treat file paths case-insensitively (usually auto-detected per repository).',
    type: 'boolean',
    recommendedScope: 'local',
  },

  // Workflow: Pull, Push & Merge
  {
    key: 'pull.rebase',
    category: 'workflow',
    label: 'Rebase on Pull',
    description:
      'When running `git pull`, rebase local commits on top of upstream instead of creating a merge commit.',
    type: 'enum',
    defaultValue: 'false',
    recommendedScope: 'global',
    options: [
      { value: 'false', label: 'false', hint: 'Merge upstream changes (default)' },
      { value: 'true', label: 'true', hint: 'Linear history via rebase' },
      { value: 'merges', label: 'merges', hint: 'Rebase while preserving local merges' },
    ],
  },
  {
    key: 'pull.ff',
    category: 'workflow',
    label: 'Pull Fast-Forward Policy',
    description:
      'Controls whether `git pull` allows merge commits or strictly requires fast-forward updates.',
    type: 'enum',
    recommendedScope: 'global',
    options: [
      { value: 'only', label: 'only', hint: 'Abort if branch diverged (safest)' },
      { value: 'true', label: 'true', hint: 'Fast-forward when possible' },
      { value: 'false', label: 'false', hint: 'Always create a merge commit' },
    ],
  },
  {
    key: 'merge.conflictstyle',
    category: 'workflow',
    label: 'Merge Conflict Marker Style',
    description:
      'Controls what conflict markers include. `zdiff3` shows the common ancestor alongside ours/theirs.',
    type: 'enum',
    defaultValue: 'merge',
    recommendedScope: 'global',
    options: [
      { value: 'zdiff3', label: 'zdiff3', hint: 'Zealous 3-way with base (recommended)' },
      { value: 'diff3', label: 'diff3', hint: 'Standard 3-way with base' },
      { value: 'merge', label: 'merge', hint: 'Classic 2-way markers' },
    ],
  },
  {
    key: 'rebase.autoStash',
    category: 'workflow',
    label: 'Auto-Stash Before Rebase',
    description:
      'Automatically stash uncommitted changes before starting a rebase and pop them when done.',
    type: 'boolean',
    defaultValue: 'false',
    recommendedScope: 'global',
  },
  {
    key: 'rebase.autoSquash',
    category: 'workflow',
    label: 'Auto-Squash Fixup Commits',
    description: 'Automatically reorder `fixup!` and `squash!` commits during interactive rebase.',
    type: 'boolean',
    defaultValue: 'false',
    recommendedScope: 'global',
  },
  {
    key: 'push.default',
    category: 'workflow',
    label: 'Default Push Behavior',
    description: 'Determines which refs `git push` updates when no refspec is explicitly provided.',
    type: 'enum',
    defaultValue: 'simple',
    recommendedScope: 'global',
    options: [
      { value: 'simple', label: 'simple', hint: 'Push current branch to matching upstream' },
      { value: 'current', label: 'current', hint: 'Push current branch to same name on remote' },
      { value: 'upstream', label: 'upstream', hint: 'Push to tracked upstream branch' },
      { value: 'nothing', label: 'nothing', hint: 'Require explicit refspec' },
    ],
  },
  {
    key: 'push.autoSetupRemote',
    category: 'workflow',
    label: 'Auto-Setup Remote Upstream',
    description:
      'Automatically set upstream tracking (`-u`) when pushing a new local branch for the first time.',
    type: 'boolean',
    defaultValue: 'false',
    recommendedScope: 'global',
  },
  {
    key: 'fetch.prune',
    category: 'workflow',
    label: 'Prune Deleted Remote Branches',
    description:
      'Automatically remove stale remote-tracking branches that no longer exist on the remote during `git fetch`.',
    type: 'boolean',
    defaultValue: 'false',
    recommendedScope: 'global',
  },

  // Diff, Log & Rerere
  {
    key: 'diff.algorithm',
    category: 'diff',
    label: 'Diff Algorithm',
    description:
      'Algorithm used to compute hunks. `histogram` often produces cleaner, more readable diffs than `myers`.',
    type: 'enum',
    defaultValue: 'myers',
    recommendedScope: 'global',
    options: [
      { value: 'histogram', label: 'histogram', hint: 'Fast & readable (recommended)' },
      { value: 'patience', label: 'patience', hint: 'Aligns unique lines cleanly' },
      { value: 'minimal', label: 'minimal', hint: 'Smallest possible diff' },
      { value: 'myers', label: 'myers', hint: 'Git default greedy algorithm' },
    ],
  },
  {
    key: 'diff.colorMoved',
    category: 'diff',
    label: 'Highlight Moved Code',
    description:
      'Visually distinguishes moved blocks of code from newly added or deleted lines in diffs.',
    type: 'enum',
    defaultValue: 'no',
    recommendedScope: 'global',
    options: [
      { value: 'zebra', label: 'zebra', hint: 'Alternate colors for distinct moved blocks' },
      { value: 'default', label: 'default', hint: 'Highlight moved lines' },
      { value: 'plain', label: 'plain', hint: 'Simple moved-line coloring' },
      { value: 'no', label: 'no', hint: 'Disable moved-line highlighting' },
    ],
  },
  {
    key: 'diff.renames',
    category: 'diff',
    label: 'Rename & Copy Detection',
    description: 'Controls whether diffs detect renamed or copied files automatically.',
    type: 'enum',
    defaultValue: 'true',
    recommendedScope: 'global',
    options: [
      { value: 'true', label: 'true', hint: 'Detect file renames' },
      { value: 'copies', label: 'copies', hint: 'Detect both renames and copies' },
      { value: 'false', label: 'false', hint: 'Disable rename detection' },
    ],
  },
  {
    key: 'log.date',
    category: 'diff',
    label: 'Log Date Format',
    description: 'Default timestamp format displayed by `git log`.',
    type: 'enum',
    recommendedScope: 'global',
    options: [
      { value: 'iso', label: 'iso', hint: '2026-11-29 20:55:00 -0500' },
      { value: 'relative', label: 'relative', hint: '2 hours ago' },
      { value: 'short', label: 'short', hint: '2026-11-29' },
      { value: 'human', label: 'human', hint: 'Compact human-friendly date' },
    ],
  },
  {
    key: 'rerere.enabled',
    category: 'diff',
    label: 'Reuse Recorded Conflict Resolutions',
    description:
      'Remembers how you resolved merge conflicts so Git can automatically reapply them if the same conflict recurs.',
    type: 'boolean',
    defaultValue: 'false',
    recommendedScope: 'global',
  },

  // Untangle Pipeline
  {
    key: 'untangle.verifyCommand',
    category: 'untangle',
    label: 'Build Verification Command',
    description:
      'Shell command run on intermediate untangled states to verify each split commit compiles/passes tests.',
    type: 'string',
    placeholder: 'cargo check --tests',
    recommendedScope: 'local',
  },
  {
    key: 'untangle.verifyTimeout',
    category: 'untangle',
    label: 'Verify Timeout (seconds)',
    description: 'Maximum time in seconds allowed for a single verification command execution.',
    type: 'number',
    defaultValue: '120',
    placeholder: '120',
    recommendedScope: 'local',
  },
  {
    key: 'untangle.maxRetries',
    category: 'untangle',
    label: 'Max Verification Repair Retries',
    description:
      'Maximum graph repair iterations attempted when intermediate build verification fails.',
    type: 'number',
    defaultValue: '3',
    placeholder: '3',
    recommendedScope: 'local',
  },
  {
    key: 'untangle.emit',
    category: 'untangle',
    label: 'Default Emit Targets',
    description:
      'Comma-separated outputs for git-untangle (e.g. `branch,report,viewer`, `replace`, or `none`).',
    type: 'string',
    placeholder: 'branch,report',
    recommendedScope: 'local',
  },
  {
    key: 'untangle.branchPrefix',
    category: 'untangle',
    label: 'Output Branch Prefix',
    description: 'Prefix used when creating untangled output branches (default `untangle`).',
    type: 'string',
    defaultValue: 'untangle',
    placeholder: 'untangle',
    recommendedScope: 'local',
  },
  {
    key: 'untangle.mechanicalPlacement',
    category: 'untangle',
    label: 'Mechanical Operations Placement',
    description:
      'Whether mechanical/formatting/bulk-replace operations are placed first or last in the untangled history.',
    type: 'enum',
    defaultValue: 'first',
    recommendedScope: 'local',
    options: [
      { value: 'first', label: 'first', hint: 'Apply mechanical edits before semantic commits' },
      { value: 'last', label: 'last', hint: 'Apply mechanical edits after semantic commits' },
    ],
  },
  {
    key: 'untangle.similarityThreshold',
    category: 'untangle',
    label: 'Clustering Similarity Threshold',
    description: 'Deterministic clustering similarity threshold in (0.0, 2.0].',
    type: 'number',
    placeholder: '0.35',
    recommendedScope: 'local',
  },
  {
    key: 'untangle.bulkMin',
    category: 'untangle',
    label: 'Bulk-Replace Minimum Occurrences',
    description:
      'Minimum identical replacements required to promote a change to a bulk-replace operation.',
    type: 'number',
    placeholder: '3',
    recommendedScope: 'local',
  },
  {
    key: 'untangle.maxClusterSize',
    category: 'untangle',
    label: 'Max Cluster Size',
    description: 'Maximum items per deterministic cluster before recursive splitting.',
    type: 'number',
    placeholder: '25',
    recommendedScope: 'local',
  },
  {
    key: 'untangle.maxLlmOps',
    category: 'untangle',
    label: 'Max LLM Dependency Ops',
    description: 'Maximum operations passed to LLM dependency reasoning.',
    type: 'number',
    placeholder: '60',
    recommendedScope: 'local',
  },
];

export interface ResolvedSettingState {
  localValue?: string;
  globalValue?: string;
  systemValue?: string;
  effectiveValue?: string;
  effectiveScope?: string;
  effectiveOrigin?: string;
}

/** Resolves local, global, system, and effective (last-wins) values for a git config key. */
export function resolveSettingValues(entries: GitConfigEntry[], key: string): ResolvedSettingState {
  const lower = key.toLowerCase();
  const state: ResolvedSettingState = {};
  for (const e of entries) {
    if (e.key.toLowerCase() !== lower) continue;
    const sc = e.scope.toLowerCase();
    if (sc === 'local') state.localValue = e.value;
    else if (sc === 'global') state.globalValue = e.value;
    else if (sc === 'system') state.systemValue = e.value;
    state.effectiveValue = e.value;
    state.effectiveScope = sc;
    state.effectiveOrigin = e.origin;
  }
  return state;
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    if (!res.ok) throw new Error(text || `HTTP ${res.status} ${res.statusText}`);
    throw new Error('Invalid JSON response from server');
  }
  if (!res.ok || data?.error) {
    throw new Error(data?.error || `HTTP ${res.status} ${res.statusText}`);
  }
  return data as T;
}

export function fetchConfigSnapshot(): Promise<ConfigSnapshot> {
  return apiJson<ConfigSnapshot>('/api/config');
}

export function fetchMcsTools(extra?: string[]): Promise<McsToolsReport> {
  const cleaned = (extra || []).map((s) => s.trim()).filter(Boolean);
  const qs = cleaned.length > 0 ? `?extra=${encodeURIComponent(cleaned.join(','))}` : '';
  return apiJson<McsToolsReport>(`/api/config/mcs-tools${qs}`);
}

export function setGitConfig(
  scope: ConfigScope,
  key: string,
  value: string
): Promise<ConfigSnapshot> {
  return apiJson<ConfigSnapshot>('/api/config/set', {
    method: 'POST',
    body: JSON.stringify({ scope, key, value }),
  });
}

export function unsetGitConfig(scope: ConfigScope, key: string): Promise<ConfigSnapshot> {
  return apiJson<ConfigSnapshot>('/api/config/unset', {
    method: 'POST',
    body: JSON.stringify({ scope, key }),
  });
}

export function setProviderConfig(params: {
  provider: string;
  storage: ProviderStorage;
  apiKey?: string;
  clearApiKey?: boolean;
  baseUrl?: string;
  clearBaseUrl?: boolean;
}): Promise<ConfigSnapshot> {
  return apiJson<ConfigSnapshot>('/api/config/provider', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}
