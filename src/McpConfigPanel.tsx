import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Lock, Plug, Settings2, Terminal } from 'lucide-react';
import {
  ALL_MCP_TOOLSET_IDS,
  MCP_CLIENT_TARGETS,
  MCP_TOOLSETS,
  buildMcpCliCommand,
  formatMcpConfigJson,
  type McpCommandMode,
  type McpToolsetId,
} from './mcpConfig';

export interface McpConfigPanelProps {
  repoPath?: string;
  variant?: 'full' | 'compact';
  onCopySuccess?: (msg: string) => void;
  onOpenSettings?: () => void;
}

export function McpConfigPanel({
  repoPath: initialRepoPath,
  variant = 'full',
  onCopySuccess,
  onOpenSettings,
}: McpConfigPanelProps) {
  const [serverName, setServerName] = useState('git-mcp');
  const [commandMode, setCommandMode] = useState<McpCommandMode>('git-subcommand');
  const [readOnly, setReadOnly] = useState(false);
  const [useAllToolsets, setUseAllToolsets] = useState(true);
  const [selectedToolsets, setSelectedToolsets] = useState<McpToolsetId[]>([
    'log',
    'diff',
    'review',
  ]);
  const [includeRepo, setIncludeRepo] = useState(Boolean(initialRepoPath));
  const [repoPath, setRepoPath] = useState(initialRepoPath ?? '');
  const [copiedJson, setCopiedJson] = useState(false);
  const [copiedCli, setCopiedCli] = useState(false);

  useEffect(() => {
    if (initialRepoPath) {
      setRepoPath(initialRepoPath);
      setIncludeRepo(true);
    }
  }, [initialRepoPath]);

  const effectiveToolsets = useAllToolsets ? ALL_MCP_TOOLSET_IDS : selectedToolsets;

  const configJson = useMemo(
    () =>
      formatMcpConfigJson({
        serverName,
        commandMode,
        readOnly,
        includeRepo,
        repoPath,
        toolsets: effectiveToolsets,
      }),
    [serverName, commandMode, readOnly, includeRepo, repoPath, effectiveToolsets]
  );

  const cliCommand = useMemo(
    () =>
      buildMcpCliCommand({
        serverName,
        readOnly,
        includeRepo,
        repoPath,
        toolsets: effectiveToolsets,
      }),
    [serverName, readOnly, includeRepo, repoPath, effectiveToolsets]
  );

  function toggleToolset(id: McpToolsetId) {
    setUseAllToolsets(false);
    setSelectedToolsets((prev) => {
      if (prev.includes(id)) {
        const next = prev.filter((item) => item !== id);
        return next.length > 0 ? next : [id];
      }
      return [...prev, id];
    });
  }

  function copyText(text: string, kind: 'json' | 'cli') {
    const label = kind === 'json' ? 'MCP configuration JSON' : 'CLI command';
    navigator.clipboard
      ?.writeText(text)
      .then(() => {
        if (kind === 'json') {
          setCopiedJson(true);
          setTimeout(() => setCopiedJson(false), 2500);
        } else {
          setCopiedCli(true);
          setTimeout(() => setCopiedCli(false), 2500);
        }
        onCopySuccess?.(`${label} copied to clipboard.`);
      })
      .catch(() => {
        onCopySuccess?.(`Clipboard unavailable — select and copy the ${label} manually.`);
      });
  }

  const isCompact = variant === 'compact';

  return (
    <div className={`mcp-cfg-panel ${isCompact ? 'mcp-cfg-compact' : 'mcp-cfg-full'}`}>
      {!isCompact && (
        <div className="cfg-card mcp-cfg-controls-card">
          <div className="cfg-card-header">
            <div className="cfg-card-title-row">
              <Plug size={15} className="cfg-ok-icon" />
              <strong>Standard MCP Server Configuration</strong>
              <code className="cfg-key-code">git-mcp</code>
            </div>
            <div className="cfg-origin-badges">
              <span className="cfg-scope-pill default">stdio · JSON-RPC 2.0</span>
            </div>
          </div>

          <p className="cfg-card-desc">
            Expose this repository&apos;s Git history, diffs, code reviews, commit prompts, and
            merge conflict tools to any Model Context Protocol client using{' '}
            <code>git mcp serve</code>.
          </p>

          <div className="mcp-cfg-form-grid">
            <label className="mcp-cfg-field">
              <span>Server key name</span>
              <input
                type="text"
                aria-label="MCP server name"
                value={serverName}
                placeholder="git-mcp"
                onChange={(e) => setServerName(e.target.value)}
              />
            </label>

            <div className="mcp-cfg-field">
              <span>Command invocation</span>
              <div className="segmented-toggle" role="group" aria-label="MCP command mode">
                <button
                  type="button"
                  className={commandMode === 'git-subcommand' ? 'active' : ''}
                  onClick={() => setCommandMode('git-subcommand')}
                >
                  git mcp serve
                </button>
                <button
                  type="button"
                  className={commandMode === 'direct-binary' ? 'active' : ''}
                  onClick={() => setCommandMode('direct-binary')}
                >
                  git-mcp serve
                </button>
              </div>
            </div>
          </div>

          <div className="mcp-cfg-toggles">
            <label className="mcp-cfg-checkbox">
              <input
                type="checkbox"
                checked={readOnly}
                onChange={(e) => setReadOnly(e.target.checked)}
              />
              <span>
                <Lock size={12} /> Read-only mode (<code>--read-only</code>) — disables mutating
                tools (<code>git_run</code>, <code>commit</code>, review &amp; mergetool writes)
              </span>
            </label>

            <label className="mcp-cfg-checkbox">
              <input
                type="checkbox"
                checked={includeRepo}
                onChange={(e) => setIncludeRepo(e.target.checked)}
              />
              <span>
                Pin repository path (<code>--repo</code>)
              </span>
            </label>
          </div>

          {includeRepo && (
            <label className="mcp-cfg-field mcp-cfg-repo-field">
              <span>Repository path</span>
              <input
                type="text"
                aria-label="MCP repository path"
                value={repoPath}
                placeholder="/path/to/your/repository"
                onChange={(e) => setRepoPath(e.target.value)}
              />
            </label>
          )}

          <div className="mcp-cfg-toolsets">
            <div className="mcp-cfg-toolsets-header">
              <span>Toolsets</span>
              <div
                className="segmented-toggle"
                role="group"
                aria-label="MCP toolset selection mode"
              >
                <button
                  type="button"
                  className={useAllToolsets ? 'active' : ''}
                  onClick={() => setUseAllToolsets(true)}
                >
                  All toolsets
                </button>
                <button
                  type="button"
                  className={!useAllToolsets ? 'active' : ''}
                  onClick={() => setUseAllToolsets(false)}
                >
                  Custom subset
                </button>
              </div>
            </div>

            <div className="mcp-cfg-toolset-grid">
              {MCP_TOOLSETS.map((ts) => {
                const active = useAllToolsets || selectedToolsets.includes(ts.id);
                return (
                  <button
                    key={ts.id}
                    type="button"
                    className={`mcp-cfg-toolset-chip ${active ? 'active' : ''}`}
                    aria-pressed={active}
                    onClick={() => toggleToolset(ts.id)}
                  >
                    <div className="mcp-cfg-toolset-chip-top">
                      <strong>{ts.label}</strong>
                      <code>{ts.id}</code>
                      {ts.hasMutatingTools && readOnly && (
                        <span className="mcp-cfg-ro-tag">read-only</span>
                      )}
                    </div>
                    <span className="mcp-cfg-toolset-desc">{ts.description}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {isCompact && (
        <div className="mcp-cfg-compact-controls">
          <label className="mcp-cfg-checkbox">
            <input
              type="checkbox"
              checked={readOnly}
              onChange={(e) => setReadOnly(e.target.checked)}
            />
            <span>
              Read-only (<code>--read-only</code>)
            </span>
          </label>
          {initialRepoPath && (
            <label className="mcp-cfg-checkbox">
              <input
                type="checkbox"
                checked={includeRepo}
                onChange={(e) => setIncludeRepo(e.target.checked)}
              />
              <span>
                Pin active repo (<code>--repo</code>)
              </span>
            </label>
          )}
          {onOpenSettings && (
            <button
              type="button"
              className="secondary small mcp-cfg-settings-link"
              onClick={onOpenSettings}
            >
              <Settings2 size={12} />
              Customize in Settings
            </button>
          )}
        </div>
      )}

      <div className="mcp-cfg-code-card">
        <div className="mcp-cfg-code-header">
          <span className="mcp-cfg-code-title">mcpServers JSON</span>
          <div className="mcp-cfg-code-actions">
            {!isCompact && (
              <button
                type="button"
                className="secondary small"
                onClick={() => copyText(cliCommand, 'cli')}
                title={`Copy equivalent CLI command: ${cliCommand}`}
              >
                {copiedCli ? <Check size={12} /> : <Terminal size={12} />}
                {copiedCli ? 'Copied CLI' : 'Copy CLI'}
              </button>
            )}
            <button
              type="button"
              className="secondary small"
              onClick={() => copyText(configJson, 'json')}
            >
              {copiedJson ? <Check size={12} /> : <Copy size={12} />}
              {copiedJson ? 'Copied JSON' : 'Copy JSON'}
            </button>
          </div>
        </div>
        <pre className="mcp-cfg-pre" aria-label="Standard MCP configuration JSON">
          <code>{configJson}</code>
        </pre>
      </div>

      {!isCompact ? (
        <div className="cfg-card mcp-cfg-clients-card">
          <div className="cfg-card-header">
            <div className="cfg-card-title-row">
              <Terminal size={14} />
              <strong>Client Config Locations &amp; CLI</strong>
            </div>
          </div>
          <p className="cfg-card-desc">
            Paste the JSON snippet above into your MCP client configuration file, or generate it
            from the terminal with <code>{cliCommand}</code>.
          </p>
          <dl className="mcp-cfg-clients-list">
            {MCP_CLIENT_TARGETS.map((target) => (
              <div key={target.name} className="mcp-cfg-client-row">
                <dt>{target.name}</dt>
                <dd>
                  <code>{target.configPath}</code>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ) : (
        <p className="toolchain-note">
          Paste into Claude Desktop, Claude Code (<code>.mcp.json</code>), Cursor (
          <code>.cursor/mcp.json</code>), Windsurf, or Antigravity. Equivalent CLI:{' '}
          <code>{cliCommand}</code>
        </p>
      )}
    </div>
  );
}
