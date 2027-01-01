export type McpToolsetId = 'log' | 'diff' | 'review' | 'commit' | 'mergetool' | 'git';

export type McpCommandMode = 'git-subcommand' | 'direct-binary';

export interface McpToolsetMeta {
  id: McpToolsetId;
  label: string;
  description: string;
  hasMutatingTools: boolean;
}

export const MCP_TOOLSETS: readonly McpToolsetMeta[] = [
  {
    id: 'log',
    label: 'Log',
    description: 'Revision-history navigation, search, blame, refs, and notes',
    hasMutatingTools: false,
  },
  {
    id: 'diff',
    label: 'Diff',
    description: 'Scoped diff stats, patches, pickaxe search, and before/after file views',
    hasMutatingTools: false,
  },
  {
    id: 'review',
    label: 'Review',
    description: 'Code review sessions, span-anchored comments, rubrics, and recollection',
    hasMutatingTools: true,
  },
  {
    id: 'commit',
    label: 'Commit',
    description: 'Pending commit inspection, commit prompts, and commit creation',
    hasMutatingTools: true,
  },
  {
    id: 'mergetool',
    label: 'Mergetool',
    description: '3-way merge conflict inspection and resolution',
    hasMutatingTools: true,
  },
  {
    id: 'git',
    label: 'Git Dispatch',
    description: 'General Git command execution via git_run',
    hasMutatingTools: true,
  },
] as const;

export const ALL_MCP_TOOLSET_IDS: readonly McpToolsetId[] = MCP_TOOLSETS.map((t) => t.id);

export interface McpClientTarget {
  name: string;
  configPath: string;
}

export const MCP_CLIENT_TARGETS: readonly McpClientTarget[] = [
  { name: 'Claude Desktop', configPath: 'claude_desktop_config.json' },
  { name: 'Claude Code', configPath: '.mcp.json' },
  { name: 'Cursor', configPath: '.cursor/mcp.json' },
  { name: 'Windsurf', configPath: '~/.codeium/windsurf/mcp_config.json' },
  { name: 'Antigravity', configPath: 'mcp_config.json' },
] as const;

export interface McpConfigOptions {
  serverName?: string;
  /** Selected toolsets; empty array or all 6 toolsets omits `--toolset` (defaults to all). */
  toolsets?: readonly McpToolsetId[];
  readOnly?: boolean;
  includeRepo?: boolean;
  repoPath?: string;
  commandMode?: McpCommandMode;
}

export interface StandardMcpServerEntry {
  command: string;
  args: string[];
}

export interface StandardMcpConfig {
  mcpServers: Record<string, StandardMcpServerEntry>;
}

function normalizeServerName(name?: string): string {
  const trimmed = (name ?? '').trim();
  return trimmed || 'git-mcp';
}

function normalizeToolsets(toolsets?: readonly McpToolsetId[]): McpToolsetId[] {
  if (!toolsets || toolsets.length === 0) return [];
  const validSet = new Set<McpToolsetId>(ALL_MCP_TOOLSET_IDS);
  const deduped: McpToolsetId[] = [];
  for (const id of toolsets) {
    if (validSet.has(id) && !deduped.includes(id)) {
      deduped.push(id);
    }
  }
  if (deduped.length === ALL_MCP_TOOLSET_IDS.length) {
    return [];
  }
  return deduped;
}

/**
 * Builds the standard `mcpServers` JSON configuration object compatible with
 * Claude Desktop, Claude Code, Cursor, Windsurf, Antigravity, and `git mcp config`.
 */
export function buildMcpServerConfig(options: McpConfigOptions = {}): StandardMcpConfig {
  const serverName = normalizeServerName(options.serverName);
  const commandMode = options.commandMode ?? 'git-subcommand';
  const repoPath = (options.repoPath ?? '').trim();
  const includeRepo = options.includeRepo ?? Boolean(repoPath);
  const selectedToolsets = normalizeToolsets(options.toolsets);

  const command = commandMode === 'direct-binary' ? 'git-mcp' : 'git';
  const args: string[] = commandMode === 'direct-binary' ? ['serve'] : ['mcp', 'serve'];

  if (includeRepo && repoPath) {
    args.push('--repo', repoPath);
  }
  if (selectedToolsets.length > 0) {
    args.push('--toolset', selectedToolsets.join(','));
  }
  if (options.readOnly) {
    args.push('--read-only');
  }

  return {
    mcpServers: {
      [serverName]: {
        command,
        args,
      },
    },
  };
}

export function formatMcpConfigJson(options: McpConfigOptions = {}): string {
  return JSON.stringify(buildMcpServerConfig(options), null, 2);
}

function quoteShellArg(arg: string): string {
  if (/^[A-Za-z0-9_./:@,=-]+$/.test(arg)) {
    return arg;
  }
  return JSON.stringify(arg);
}

/**
 * Builds the equivalent `git mcp config ...` CLI command that prints the same snippet.
 */
export function buildMcpCliCommand(options: McpConfigOptions = {}): string {
  const serverName = normalizeServerName(options.serverName);
  const repoPath = (options.repoPath ?? '').trim();
  const includeRepo = options.includeRepo ?? Boolean(repoPath);
  const selectedToolsets = normalizeToolsets(options.toolsets);

  const parts: string[] = ['git', 'mcp'];
  if (includeRepo && repoPath) {
    parts.push('--repo', quoteShellArg(repoPath));
  }
  parts.push('config');
  if (serverName !== 'git-mcp') {
    parts.push('--name', quoteShellArg(serverName));
  }
  if (selectedToolsets.length > 0) {
    parts.push('--toolset', selectedToolsets.join(','));
  }
  if (options.readOnly) {
    parts.push('--read-only');
  }
  return parts.join(' ');
}
