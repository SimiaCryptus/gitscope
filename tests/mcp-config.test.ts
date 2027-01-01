import { describe, expect, it } from 'vitest';
import {
  ALL_MCP_TOOLSET_IDS,
  MCP_CLIENT_TARGETS,
  MCP_TOOLSETS,
  buildMcpCliCommand,
  buildMcpServerConfig,
  formatMcpConfigJson,
} from '../src/mcpConfig';

describe('MCP configuration builder', () => {
  it('generates standard mcpServers JSON with default options matching git mcp config', () => {
    const cfg = buildMcpServerConfig();
    expect(cfg).toEqual({
      mcpServers: {
        'git-mcp': {
          command: 'git',
          args: ['mcp', 'serve'],
        },
      },
    });
    expect(JSON.parse(formatMcpConfigJson())).toEqual(cfg);
  });

  it('includes --repo, --toolset, and --read-only when configured', () => {
    const cfg = buildMcpServerConfig({
      serverName: 'my-repo-mcp',
      repoPath: '/home/dev/my-repo',
      includeRepo: true,
      toolsets: ['log', 'diff', 'review'],
      readOnly: true,
    });
    expect(cfg).toEqual({
      mcpServers: {
        'my-repo-mcp': {
          command: 'git',
          args: [
            'mcp',
            'serve',
            '--repo',
            '/home/dev/my-repo',
            '--toolset',
            'log,diff,review',
            '--read-only',
          ],
        },
      },
    });
  });

  it('omits --toolset when all toolsets are selected', () => {
    const cfg = buildMcpServerConfig({
      toolsets: ALL_MCP_TOOLSET_IDS,
      readOnly: false,
    });
    expect(cfg.mcpServers['git-mcp'].args).toEqual(['mcp', 'serve']);
  });

  it('supports direct-binary command mode (git-mcp serve)', () => {
    const cfg = buildMcpServerConfig({
      commandMode: 'direct-binary',
      repoPath: '/tmp/repo',
      includeRepo: true,
      readOnly: true,
    });
    expect(cfg).toEqual({
      mcpServers: {
        'git-mcp': {
          command: 'git-mcp',
          args: ['serve', '--repo', '/tmp/repo', '--read-only'],
        },
      },
    });
  });

  it('omits --repo when includeRepo is false even if repoPath is provided', () => {
    const cfg = buildMcpServerConfig({
      repoPath: '/tmp/repo',
      includeRepo: false,
    });
    expect(cfg.mcpServers['git-mcp'].args).toEqual(['mcp', 'serve']);
  });

  it('falls back to git-mcp when serverName is blank', () => {
    const cfg = buildMcpServerConfig({ serverName: '   ' });
    expect(Object.keys(cfg.mcpServers)).toEqual(['git-mcp']);
  });

  it('builds equivalent git mcp config CLI commands with safe quoting', () => {
    expect(buildMcpCliCommand()).toBe('git mcp config');
    expect(
      buildMcpCliCommand({
        serverName: 'custom-mcp',
        repoPath: '/tmp/my repo',
        includeRepo: true,
        toolsets: ['review', 'log'],
        readOnly: true,
      })
    ).toBe(
      'git mcp --repo "/tmp/my repo" config --name custom-mcp --toolset review,log --read-only'
    );
  });

  it('exposes all 6 toolsets and standard MCP client targets', () => {
    expect(MCP_TOOLSETS).toHaveLength(6);
    expect(MCP_CLIENT_TARGETS.length).toBeGreaterThanOrEqual(4);
  });
});
