import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Cpu,
  Eye,
  EyeOff,
  GitBranch,
  Globe,
  HardDrive,
  KeyRound,
  LoaderCircle,
  Monitor,
  Palette,
  Plug,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings2,
  ShieldAlert,
  Sliders,
  Sparkles,
  Terminal,
  Trash2,
  User,
  Webhook,
  Wrench,
  X,
  Info,
} from 'lucide-react';
import { Hooks } from './Hooks';
import { McpConfigPanel } from './McpConfigPanel';
import type { Snapshot } from './types';
import {
  CONFIG_CATEGORIES,
  GIT_CONFIG_SCHEMA,
  GITSCOPE_THEME_CONFIG_KEY,
  MCS_ALLOW_TOOLS_CONFIG_KEY,
  fetchConfigSnapshot,
  fetchMcsTools,
  resolveSettingValues,
  setGitConfig,
  setProviderConfig,
  unsetGitConfig,
  type ConfigScope,
  type ConfigSnapshot,
  type GitConfigEntry,
  type GitSettingDoc,
  type McsToolProbe,
  type McsToolsReport,
  type ProviderConfigStatus,
  type ProviderStorage,
  type SettingCategoryId,
} from './configApi';
import {
  THEME_OPTIONS,
  THEME_SWATCHES,
  normalizeThemePreference,
  setThemePreference,
  type ResolvedTheme,
  type ThemeOption,
  type ThemePreference,
} from './theme';

interface ConfigProps {
  snapshot: Snapshot;
  isServerMode: boolean;
  repoName?: string;
  initialCategory?: SettingCategoryId;
  onConsumeInitialCategory?: () => void;
  onToast?: (msg: string) => void;
}

function categoryIcon(id: SettingCategoryId) {
  switch (id) {
    case 'ai':
      return <Sparkles size={14} />;
    case 'mcp':
      return <Plug size={14} />;
    case 'appearance':
      return <Palette size={14} />;
    case 'mcs':
      return <Cpu size={14} />;
    case 'hooks':
      return <Webhook size={14} />;
    case 'identity':
      return <User size={14} />;
    case 'core':
      return <Settings2 size={14} />;
    case 'workflow':
      return <GitBranch size={14} />;
    case 'diff':
      return <Sliders size={14} />;
    case 'untangle':
      return <Wrench size={14} />;
    case 'all':
      return <Terminal size={14} />;
  }
}

function sourceLabel(source: string): string {
  switch (source) {
    case 'session-env':
      return 'Session Env (ephemeral)';
    case 'env':
      return 'Shell Env';
    case 'local':
      return 'Local Git Config';
    case 'global':
      return 'Global Git Config';
    case 'system':
      return 'System Git Config';
    case 'default':
      return 'Default';
    default:
      return 'Not set';
  }
}

// ---------------------------------------------------------------------------
// Self-Documenting Standard Setting Card
// ---------------------------------------------------------------------------

function SettingCard({
  doc,
  entries,
  scope,
  onSave,
  onUnset,
}: {
  doc: GitSettingDoc;
  entries: GitConfigEntry[];
  scope: ConfigScope;
  onSave: (scope: ConfigScope, key: string, value: string) => Promise<void>;
  onUnset: (scope: ConfigScope, key: string) => Promise<void>;
}) {
  const resolved = useMemo(() => resolveSettingValues(entries, doc.key), [entries, doc.key]);
  const currentScopeVal = scope === 'local' ? resolved.localValue : resolved.globalValue;
  const inheritedVal =
    scope === 'local' ? (resolved.globalValue ?? resolved.systemValue) : resolved.systemValue;

  const [draft, setDraft] = useState(currentScopeVal ?? '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(currentScopeVal ?? '');
  }, [currentScopeVal, scope]);

  const isDirty = draft !== (currentScopeVal ?? '');
  const isSetInScope = currentScopeVal !== undefined;

  async function handleSave(valOverride?: string) {
    const val = valOverride ?? draft;
    if (!val.trim() && doc.type !== 'string' && doc.type !== 'multiline') return;
    setSaving(true);
    try {
      await onSave(scope, doc.key, val);
    } finally {
      setSaving(false);
    }
  }

  async function handleUnset() {
    setSaving(true);
    try {
      await onUnset(scope, doc.key);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="cfg-card">
      <div className="cfg-card-header">
        <div className="cfg-card-title-row">
          <strong>{doc.label}</strong>
          <code className="cfg-key-code">{doc.key}</code>
          {doc.recommendedScope && (
            <span className="cfg-rec-pill" title={`Usually set in ${doc.recommendedScope} scope`}>
              typically {doc.recommendedScope}
            </span>
          )}
        </div>
        <div className="cfg-origin-badges">
          {resolved.effectiveValue !== undefined ? (
            <span
              className={'cfg-scope-pill ' + (resolved.effectiveScope || '')}
              title={
                doc.type === 'multiline'
                  ? `${resolved.effectiveOrigin ? resolved.effectiveOrigin + '\n' : ''}${resolved.effectiveValue}`
                  : resolved.effectiveOrigin || undefined
              }
            >
              Effective ({resolved.effectiveScope}):{' '}
              <code>
                {resolved.effectiveValue.length > 64 || resolved.effectiveValue.includes('\n')
                  ? resolved.effectiveValue.replace(/\s+/g, ' ').slice(0, 64) + '…'
                  : resolved.effectiveValue}
              </code>
            </span>
          ) : doc.defaultValue !== undefined ? (
            <span className="cfg-scope-pill default">
              Default: <code>{doc.defaultValue}</code>
            </span>
          ) : (
            <span className="cfg-scope-pill unset">Not set</span>
          )}
        </div>
      </div>

      <p className="cfg-card-desc">{doc.description}</p>

      <div className="cfg-card-controls">
        {doc.type === 'boolean' ? (
          <div className="cfg-bool-row">
            <div className="segmented-toggle" role="group" aria-label={doc.label}>
              <button
                type="button"
                className={(currentScopeVal || '').toLowerCase() === 'true' ? 'active' : ''}
                disabled={saving}
                onClick={() => handleSave('true')}
              >
                true
              </button>
              <button
                type="button"
                className={(currentScopeVal || '').toLowerCase() === 'false' ? 'active' : ''}
                disabled={saving}
                onClick={() => handleSave('false')}
              >
                false
              </button>
            </div>
            {isSetInScope && (
              <button
                type="button"
                className="secondary small"
                disabled={saving}
                onClick={handleUnset}
              >
                <Trash2 size={12} />
                Unset ({scope})
              </button>
            )}
          </div>
        ) : doc.type === 'enum' && doc.options ? (
          <div className="cfg-input-row">
            <select
              aria-label={doc.label}
              value={draft}
              disabled={saving}
              onChange={(e) => setDraft(e.target.value)}
            >
              <option value="">
                {inheritedVal !== undefined
                  ? `— Inherit (${inheritedVal}) —`
                  : doc.defaultValue
                    ? `— Default (${doc.defaultValue}) —`
                    : '— Select value —'}
              </option>
              {doc.options.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                  {opt.hint ? ` — ${opt.hint}` : ''}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="primary small"
              disabled={saving || !isDirty || !draft}
              onClick={() => handleSave()}
            >
              {saving ? <LoaderCircle size={12} className="spin" /> : <Save size={12} />}
              Save ({scope})
            </button>
            {isSetInScope && (
              <button
                type="button"
                className="secondary small"
                disabled={saving}
                onClick={handleUnset}
              >
                <Trash2 size={12} />
                Unset
              </button>
            )}
          </div>
        ) : doc.type === 'multiline' ? (
          <div className="cfg-textarea-col">
            <textarea
              className="cfg-textarea"
              rows={4}
              aria-label={doc.label}
              placeholder={
                inheritedVal !== undefined
                  ? `Inherited:\n${inheritedVal}`
                  : doc.placeholder || doc.defaultValue || 'Enter prompt or rubric…'
              }
              value={draft}
              disabled={saving}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && isDirty && draft.trim()) {
                  e.preventDefault();
                  handleSave();
                }
              }}
            />
            <div className="cfg-textarea-actions">
              <button
                type="button"
                className="primary small"
                disabled={saving || !isDirty || !draft.trim()}
                onClick={() => handleSave()}
              >
                {saving ? <LoaderCircle size={12} className="spin" /> : <Save size={12} />}
                Save ({scope})
              </button>
              {isSetInScope && (
                <button
                  type="button"
                  className="secondary small"
                  disabled={saving}
                  onClick={handleUnset}
                >
                  <Trash2 size={12} />
                  Unset
                </button>
              )}
              <span className="cfg-textarea-hint">Ctrl/Cmd+Enter to save</span>
            </div>
          </div>
        ) : (
          <div className="cfg-input-row">
            <input
              type={doc.type === 'number' ? 'number' : 'text'}
              aria-label={doc.label}
              placeholder={
                inheritedVal !== undefined
                  ? `Inherited: ${inheritedVal}`
                  : doc.placeholder || doc.defaultValue || 'Enter value…'
              }
              value={draft}
              disabled={saving}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && isDirty && draft.trim()) {
                  e.preventDefault();
                  handleSave();
                }
              }}
            />
            <button
              type="button"
              className="primary small"
              disabled={saving || !isDirty || !draft.trim()}
              onClick={() => handleSave()}
            >
              {saving ? <LoaderCircle size={12} className="spin" /> : <Save size={12} />}
              Save ({scope})
            </button>
            {isSetInScope && (
              <button
                type="button"
                className="secondary small"
                disabled={saving}
                onClick={handleUnset}
              >
                <Trash2 size={12} />
                Unset
              </button>
            )}
          </div>
        )}

        {scope === 'local' && resolved.globalValue !== undefined && (
          <div className="cfg-inherited-note">
            Global value: <code>{resolved.globalValue}</code>
            {resolved.localValue !== undefined && ' (overridden locally)'}
          </div>
        )}
        {scope === 'global' && resolved.localValue !== undefined && (
          <div className="cfg-inherited-note">
            Local repo override active: <code>{resolved.localValue}</code>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Provider API Key & Endpoint Card
// ---------------------------------------------------------------------------

function ProviderKeyCard({
  provider,
  defaultStorage,
  onSaveProvider,
}: {
  provider: ProviderConfigStatus;
  defaultStorage: ProviderStorage;
  onSaveProvider: (params: {
    provider: string;
    storage: ProviderStorage;
    apiKey?: string;
    clearApiKey?: boolean;
    baseUrl?: string;
    clearBaseUrl?: boolean;
  }) => Promise<void>;
}) {
  const [storage, setStorage] = useState<ProviderStorage>(defaultStorage);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [baseUrlInput, setBaseUrlInput] = useState(provider.effectiveBaseUrl || '');
  const [showEndpoint, setShowEndpoint] = useState(!provider.requiresApiKey);
  const [saving, setSaving] = useState(false);
  const [copiedEnv, setCopiedEnv] = useState(false);

  useEffect(() => {
    setBaseUrlInput(provider.effectiveBaseUrl || '');
  }, [provider.effectiveBaseUrl]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!apiKeyInput.trim() && !baseUrlInput.trim()) return;
    setSaving(true);
    try {
      await onSaveProvider({
        provider: provider.id,
        storage,
        apiKey: apiKeyInput.trim() || undefined,
        baseUrl: baseUrlInput.trim() || undefined,
      });
      setApiKeyInput('');
    } finally {
      setSaving(false);
    }
  }

  async function handleClear(targetStorage: ProviderStorage) {
    setSaving(true);
    try {
      await onSaveProvider({
        provider: provider.id,
        storage: targetStorage,
        clearApiKey: provider.requiresApiKey,
        clearBaseUrl: !provider.requiresApiKey,
      });
    } finally {
      setSaving(false);
    }
  }

  const exportCmd = provider.requiresApiKey
    ? `export ${provider.envVar}="your-api-key"`
    : `export ${provider.baseUrlEnvVar}="${provider.defaultBaseUrl}"`;

  return (
    <form className="cfg-provider-card" onSubmit={handleSave}>
      <div className="cfg-provider-top">
        <div className="cfg-provider-title">
          <KeyRound size={15} className={provider.configured ? 'cfg-ok-icon' : 'muted'} />
          <strong>{provider.label}</strong>
          <span className={'cfg-status-pill ' + (provider.configured ? 'ready' : 'missing')}>
            {provider.configured ? 'Configured' : 'Not configured'}
          </span>
        </div>
        <span className="cfg-source-tag">
          {provider.requiresApiKey
            ? sourceLabel(provider.activeSource)
            : sourceLabel(provider.baseUrlSource)}
        </span>
      </div>

      {/* Current active sources summary */}
      <div className="cfg-provider-meta">
        {provider.requiresApiKey ? (
          <div className="cfg-provider-kv">
            <span className="muted">Env var:</span> <code>{provider.envVar}</code>
            {provider.envConfigured && <span className="cfg-mini-badge ok">set in shell</span>}
            {provider.sessionEnvConfigured && (
              <span className="cfg-mini-badge warn">session override</span>
            )}
          </div>
        ) : (
          <div className="cfg-provider-kv">
            <span className="muted">Host env:</span> <code>{provider.baseUrlEnvVar}</code>
          </div>
        )}
        <div className="cfg-provider-kv">
          <span className="muted">Git config:</span>{' '}
          <code>{provider.requiresApiKey ? provider.gitApiKey : provider.gitBaseUrlKey}</code>
          {provider.globalConfigured && <span className="cfg-mini-badge ok">global</span>}
          {provider.localConfigured && <span className="cfg-mini-badge accent">local</span>}
        </div>
        {provider.maskedKey && (
          <div className="cfg-provider-kv">
            <span className="muted">Active key:</span>{' '}
            <code className="cfg-masked-key">{provider.maskedKey}</code>
          </div>
        )}
      </div>

      {/* Storage destination selector */}
      <div className="cfg-storage-row">
        <span className="muted">Store in:</span>
        <div className="segmented-toggle" role="group" aria-label={`${provider.label} storage`}>
          <button
            type="button"
            className={storage === 'global' ? 'active' : ''}
            onClick={() => setStorage('global')}
            title="Persist in ~/.gitconfig (available across all repos)"
          >
            Global git config
          </button>
          <button
            type="button"
            className={storage === 'local' ? 'active' : ''}
            onClick={() => setStorage('local')}
            title="Persist in this repository's .git/config"
          >
            Local git config
          </button>
          <button
            type="button"
            className={storage === 'session-env' ? 'active' : ''}
            onClick={() => setStorage('session-env')}
            title="In-memory for this git-scope server session only (not persisted to disk)"
          >
            Session env
          </button>
        </div>
      </div>

      {storage === 'session-env' && (
        <div className="cfg-ephemeral-note">
          <Info size={13} />
          <span>
            Session env variables live in memory for this <code>git-scope</code> process only and
            are cleared when the server stops. To persist via shell env, add{' '}
            <code>{exportCmd}</code> to your shell profile.
          </span>
          <button
            type="button"
            className="chat-code-copy"
            title="Copy export command"
            onClick={() => {
              navigator.clipboard?.writeText(exportCmd);
              setCopiedEnv(true);
              setTimeout(() => setCopiedEnv(false), 1500);
            }}
          >
            {copiedEnv ? <Check size={12} /> : <Copy size={12} />}
          </button>
        </div>
      )}

      {storage === 'local' && provider.requiresApiKey && (
        <div className="cfg-ephemeral-note">
          <ShieldAlert size={13} />
          <span>
            Stored in this repo&apos;s <code>.git/config</code> (untracked by Git, local to this
            machine). Global <code>~/.gitconfig</code> is usually preferred for API keys.
          </span>
        </div>
      )}

      {provider.requiresApiKey && (
        <div className="cfg-secret-input-wrap">
          <input
            type={showKey ? 'text' : 'password'}
            autoComplete="off"
            spellCheck={false}
            placeholder={
              provider.maskedKey
                ? `Enter new ${provider.label} API key to replace…`
                : `Enter ${provider.label} API key…`
            }
            value={apiKeyInput}
            onChange={(e) => setApiKeyInput(e.target.value)}
            disabled={saving}
          />
          <button
            type="button"
            className="icon-button"
            aria-label={showKey ? 'Hide API key' : 'Show API key'}
            onClick={() => setShowKey((v) => !v)}
          >
            {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
          </button>
        </div>
      )}

      {provider.requiresApiKey && (
        <button
          type="button"
          className="cfg-link-toggle"
          onClick={() => setShowEndpoint((v) => !v)}
        >
          {showEndpoint ? 'Hide custom base URL' : 'Custom base URL (optional)'}
        </button>
      )}

      {showEndpoint && (
        <label className="cfg-endpoint-label">
          {provider.id === 'ollama' ? 'Ollama Host URL' : 'Custom Base URL'}
          <input
            type="text"
            placeholder={provider.defaultBaseUrl}
            value={baseUrlInput}
            onChange={(e) => setBaseUrlInput(e.target.value)}
            disabled={saving}
          />
        </label>
      )}

      <div className="cfg-provider-actions">
        <button
          type="submit"
          className="primary small"
          disabled={saving || (!apiKeyInput.trim() && !baseUrlInput.trim())}
        >
          {saving ? <LoaderCircle size={12} className="spin" /> : <Save size={12} />}
          Save to {storage === 'session-env' ? 'Session Env' : `${storage} config`}
        </button>

        {provider.sessionEnvConfigured && (
          <button
            type="button"
            className="secondary small"
            disabled={saving}
            onClick={() => handleClear('session-env')}
          >
            Clear session env
          </button>
        )}
        {provider.globalConfigured && (
          <button
            type="button"
            className="secondary small"
            disabled={saving}
            onClick={() => handleClear('global')}
          >
            Clear global
          </button>
        )}
        {provider.localConfigured && (
          <button
            type="button"
            className="secondary small"
            disabled={saving}
            onClick={() => handleClear('local')}
          >
            Clear local
          </button>
        )}
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Visual Theme Selector Card (`gitscope.theme`)
// ---------------------------------------------------------------------------

function ThemeSwatchTile({
  option,
  selectedInScope,
  effectiveTheme,
  disabled,
  onSelect,
}: {
  option: ThemeOption;
  selectedInScope: boolean;
  effectiveTheme: ThemePreference | null;
  disabled: boolean;
  onSelect: (id: ThemePreference) => void;
}) {
  const isEffective = effectiveTheme === option.id;
  const isSystem = option.id === 'system';
  const swatch = !isSystem ? THEME_SWATCHES[option.id as ResolvedTheme] : null;
  const darkSwatch = THEME_SWATCHES.dark;
  const lightSwatch = THEME_SWATCHES.light;

  return (
    <button
      type="button"
      className={
        'cfg-theme-tile' + (selectedInScope ? ' selected' : '') + (isEffective ? ' effective' : '')
      }
      aria-pressed={selectedInScope}
      disabled={disabled}
      onClick={() => onSelect(option.id)}
      title={`${option.label} (${option.id}) — ${option.description}`}
    >
      {isSystem ? (
        <div className="cfg-theme-preview system" aria-hidden="true">
          <div
            className="cfg-theme-preview-half"
            style={{
              background: `linear-gradient(135deg, ${darkSwatch.canvas}, ${darkSwatch.canvasSecondary})`,
              color: darkSwatch.text,
            }}
          >
            <span className="cfg-theme-preview-aa">Aa</span>
            <span className="cfg-theme-preview-dots">
              <span
                className="cfg-theme-preview-grad-pill"
                style={{
                  background: `linear-gradient(135deg, ${darkSwatch.brand}, ${darkSwatch.brandSecondary})`,
                }}
              />
              <span
                style={{
                  background: `linear-gradient(135deg, ${darkSwatch.accent}, ${darkSwatch.accentSecondary})`,
                }}
              />
            </span>
          </div>
          <div
            className="cfg-theme-preview-half"
            style={{
              background: `linear-gradient(135deg, ${lightSwatch.canvas}, ${lightSwatch.canvasSecondary})`,
              color: lightSwatch.text,
            }}
          >
            <span className="cfg-theme-preview-aa">Aa</span>
            <span className="cfg-theme-preview-dots">
              <span
                className="cfg-theme-preview-grad-pill"
                style={{
                  background: `linear-gradient(135deg, ${lightSwatch.brand}, ${lightSwatch.brandSecondary})`,
                }}
              />
              <span
                style={{
                  background: `linear-gradient(135deg, ${lightSwatch.accent}, ${lightSwatch.accentSecondary})`,
                }}
              />
            </span>
          </div>
        </div>
      ) : (
        swatch && (
          <div
            className="cfg-theme-preview"
            style={{
              background: `linear-gradient(135deg, ${swatch.canvas}, ${swatch.canvasSecondary})`,
              color: swatch.text,
            }}
            aria-hidden="true"
          >
            <div
              className="cfg-theme-preview-surface"
              style={{
                background: `linear-gradient(135deg, ${swatch.surface}, ${swatch.canvasSecondary})`,
              }}
            >
              <span className="cfg-theme-preview-aa">Aa</span>
              <span className="cfg-theme-preview-dots">
                <span
                  className="cfg-theme-preview-grad-pill"
                  style={{
                    background: `linear-gradient(135deg, ${swatch.brand}, ${swatch.brandSecondary})`,
                  }}
                />
                <span
                  style={{
                    background: `linear-gradient(135deg, ${swatch.accent}, ${swatch.accentSecondary})`,
                  }}
                />
              </span>
            </div>
          </div>
        )
      )}

      <div className="cfg-theme-tile-meta">
        <div className="cfg-theme-tile-top">
          <span className="cfg-theme-tile-name">
            {isSystem && <Monitor size={12} />}
            {option.label}
          </span>
          {selectedInScope ? (
            <span className="cfg-theme-check" title="Saved in current scope">
              <Check size={11} />
            </span>
          ) : isEffective ? (
            <span className="cfg-theme-effective-tag">active</span>
          ) : null}
        </div>
        <span className="cfg-theme-tile-desc">{option.description}</span>
      </div>
    </button>
  );
}

function ThemeSelectorCard({
  entries,
  scope,
  onSave,
  onUnset,
}: {
  entries: GitConfigEntry[];
  scope: ConfigScope;
  onSave: (scope: ConfigScope, key: string, value: string) => Promise<void>;
  onUnset: (scope: ConfigScope, key: string) => Promise<void>;
}) {
  const resolved = useMemo(
    () => resolveSettingValues(entries, GITSCOPE_THEME_CONFIG_KEY),
    [entries]
  );
  const currentScopeRaw = scope === 'local' ? resolved.localValue : resolved.globalValue;
  const currentScopeTheme = normalizeThemePreference(currentScopeRaw);
  const effectiveTheme = normalizeThemePreference(resolved.effectiveValue);
  const inheritedRaw =
    scope === 'local' ? (resolved.globalValue ?? resolved.systemValue) : resolved.systemValue;
  const isSetInScope = currentScopeRaw !== undefined;
  const [saving, setSaving] = useState(false);

  const darkThemes = useMemo(() => THEME_OPTIONS.filter((t) => t.group === 'dark'), []);
  const lightThemes = useMemo(() => THEME_OPTIONS.filter((t) => t.group === 'light'), []);
  const autoThemes = useMemo(() => THEME_OPTIONS.filter((t) => t.group === 'auto'), []);

  async function handleSelect(pref: ThemePreference) {
    setSaving(true);
    try {
      await onSave(scope, GITSCOPE_THEME_CONFIG_KEY, pref);
    } finally {
      setSaving(false);
    }
  }

  async function handleUnset() {
    setSaving(true);
    try {
      await onUnset(scope, GITSCOPE_THEME_CONFIG_KEY);
    } finally {
      setSaving(false);
    }
  }

  const effectiveOption = effectiveTheme
    ? THEME_OPTIONS.find((t) => t.id === effectiveTheme)
    : null;

  return (
    <div className="cfg-card cfg-theme-card">
      <div className="cfg-card-header">
        <div className="cfg-card-title-row">
          <Palette size={15} className="cfg-ok-icon" />
          <strong>Default Theme</strong>
          <code className="cfg-key-code">{GITSCOPE_THEME_CONFIG_KEY}</code>
          <span
            className="cfg-rec-pill"
            title="Usually set in global scope, or per repository in local scope"
          >
            typically global
          </span>
        </div>
        <div className="cfg-origin-badges">
          {resolved.effectiveValue !== undefined ? (
            <span
              className={'cfg-scope-pill ' + (resolved.effectiveScope || '')}
              title={resolved.effectiveOrigin || undefined}
            >
              Effective ({resolved.effectiveScope}):{' '}
              <code>{effectiveOption?.label || resolved.effectiveValue}</code>
            </span>
          ) : (
            <span className="cfg-scope-pill default">
              Default: <code>Midnight (dark)</code>
            </span>
          )}
        </div>
      </div>

      <p className="cfg-card-desc">
        Default color theme applied automatically when launching embedded <code>git scope</code>.
        Set globally in <code>~/.gitconfig</code> for all repositories, or override in{' '}
        <code>Local (.git/config)</code> to give individual repositories a distinct visual identity.
      </p>

      <div className="cfg-theme-groups">
        <div className="cfg-theme-group">
          <div className="cfg-theme-group-label">Dark Themes</div>
          <div className="cfg-theme-grid">
            {darkThemes.map((opt) => (
              <ThemeSwatchTile
                key={opt.id}
                option={opt}
                selectedInScope={currentScopeTheme === opt.id}
                effectiveTheme={effectiveTheme}
                disabled={saving}
                onSelect={handleSelect}
              />
            ))}
          </div>
        </div>

        <div className="cfg-theme-group">
          <div className="cfg-theme-group-label">Light Themes</div>
          <div className="cfg-theme-grid">
            {lightThemes.map((opt) => (
              <ThemeSwatchTile
                key={opt.id}
                option={opt}
                selectedInScope={currentScopeTheme === opt.id}
                effectiveTheme={effectiveTheme}
                disabled={saving}
                onSelect={handleSelect}
              />
            ))}
          </div>
        </div>

        <div className="cfg-theme-group">
          <div className="cfg-theme-group-label">Automatic</div>
          <div className="cfg-theme-grid">
            {autoThemes.map((opt) => (
              <ThemeSwatchTile
                key={opt.id}
                option={opt}
                selectedInScope={currentScopeTheme === opt.id}
                effectiveTheme={effectiveTheme}
                disabled={saving}
                onSelect={handleSelect}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="cfg-theme-footer">
        <div className="cfg-inherited-note">
          {!isSetInScope && inheritedRaw !== undefined ? (
            <>
              <Info size={12} />
              <span>
                Inheriting <code>{inheritedRaw}</code> from{' '}
                {scope === 'local' ? 'global/system' : 'system'} config. Click a theme above to
                override in <strong>{scope}</strong> scope.
              </span>
            </>
          ) : isSetInScope ? (
            <>
              <Check size={12} />
              <span>
                Saved in <strong>{scope}</strong> config as <code>{currentScopeRaw}</code>.
              </span>
            </>
          ) : (
            <>
              <Info size={12} />
              <span>
                Click any theme to save <code>{GITSCOPE_THEME_CONFIG_KEY}</code> in{' '}
                <strong>{scope}</strong> config and apply immediately.
              </span>
            </>
          )}
        </div>

        {isSetInScope && (
          <button
            type="button"
            className="secondary small"
            disabled={saving}
            onClick={handleUnset}
            title={`Unset ${GITSCOPE_THEME_CONFIG_KEY} in ${scope} config`}
          >
            <Trash2 size={12} />
            Unset ({scope})
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Guided MCS Tool Availability & Allowlist Card (`mcs.allowTools`)
// ---------------------------------------------------------------------------

function McsToolsCard({
  entries,
  scope,
  onSave,
  onUnset,
}: {
  entries: GitConfigEntry[];
  scope: ConfigScope;
  onSave: (scope: ConfigScope, key: string, value: string) => Promise<void>;
  onUnset: (scope: ConfigScope, key: string) => Promise<void>;
}) {
  const [report, setReport] = useState<McsToolsReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [probeError, setProbeError] = useState('');
  const [saving, setSaving] = useState(false);
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [customProbes, setCustomProbes] = useState<string[]>([]);
  const [customInput, setCustomInput] = useState('');

  async function refreshTools(extraList: string[] = customProbes) {
    setLoading(true);
    setProbeError('');
    try {
      const data = await fetchMcsTools(extraList);
      setReport(data);
    } catch (e: any) {
      setProbeError(e?.message || 'Failed to probe PATH for MCS tools.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refreshTools(customProbes);
    // Re-probe whenever git config entries change (e.g. after save/unset/reload).
  }, [entries, customProbes]);

  const currentScopeList = useMemo(() => {
    if (!report) return [];
    return scope === 'local' ? report.localAllowTools : report.globalAllowTools;
  }, [report, scope]);

  const availableCommonTools = useMemo(() => {
    if (!report) return [];
    return report.tools.filter((t) => t.available && !t.isBuiltin);
  }, [report]);

  const missingEnabledTools = useMemo(() => {
    if (!report) return [];
    return report.tools.filter((t) => t.enabledEffective && !t.available);
  }, [report]);

  const missingInScopeTools = useMemo(() => {
    const scopeSet = new Set(currentScopeList);
    return missingEnabledTools.filter((t) => scopeSet.has(t.command));
  }, [currentScopeList, missingEnabledTools]);

  const groupedTools = useMemo(() => {
    if (!report) return [] as [string, McsToolProbe[]][];
    const groups = new Map<string, McsToolProbe[]>();
    for (const tool of report.tools) {
      if (onlyAvailable && !tool.available && !tool.enabledEffective) continue;
      const list = groups.get(tool.category) || [];
      list.push(tool);
      groups.set(tool.category, list);
    }
    return Array.from(groups.entries());
  }, [report, onlyAvailable]);

  async function writeScopeTools(nextList: string[]) {
    setSaving(true);
    try {
      const deduped = Array.from(new Set(nextList.map((t) => t.trim()).filter(Boolean)));
      if (deduped.length === 0) {
        await onUnset(scope, MCS_ALLOW_TOOLS_CONFIG_KEY);
      } else {
        await onSave(scope, MCS_ALLOW_TOOLS_CONFIG_KEY, deduped.join(','));
      }
    } finally {
      setSaving(false);
    }
  }

  async function toggleTool(command: string) {
    const exists = currentScopeList.includes(command);
    const next = exists
      ? currentScopeList.filter((t) => t !== command)
      : [...currentScopeList, command];
    await writeScopeTools(next);
  }

  async function handleEnableAllDetected() {
    const next = [...currentScopeList, ...availableCommonTools.map((t) => t.command)];
    await writeScopeTools(next);
  }

  async function handleRemoveMissingInScope() {
    const missingSet = new Set(missingInScopeTools.map((t) => t.command));
    const next = currentScopeList.filter((t) => !missingSet.has(t));
    await writeScopeTools(next);
  }

  function handleProbeCustom(e: React.FormEvent) {
    e.preventDefault();
    const cmd = customInput.trim();
    if (!cmd) return;
    if (!customProbes.includes(cmd)) {
      setCustomProbes((prev) => [...prev, cmd]);
    } else {
      refreshTools(customProbes);
    }
    setCustomInput('');
  }

  const allDetectedAlreadyEnabled =
    availableCommonTools.length === 0 ||
    availableCommonTools.every((t) => currentScopeList.includes(t.command));

  return (
    <div className="cfg-card cfg-mcs-card">
      <div className="cfg-card-header">
        <div className="cfg-card-title-row">
          <Cpu size={15} className="cfg-ok-icon" />
          <strong>MCS Sandbox Tools</strong>
          <code className="cfg-key-code">{MCS_ALLOW_TOOLS_CONFIG_KEY}</code>
          <span
            className="cfg-rec-pill"
            title="Set globally for your machine's installed tools, or locally per repository"
          >
            typically global
          </span>
        </div>
        <div className="cfg-origin-badges">
          {report && report.effectiveAllowTools.length > 0 ? (
            <span className="cfg-scope-pill local">
              Effective: <code>{report.effectiveAllowTools.length} enabled</code>
            </span>
          ) : (
            <span className="cfg-scope-pill default">
              Default: <code>built-in POSIX tools only</code>
            </span>
          )}
        </div>
      </div>

      <p className="cfg-card-desc">
        <code>git mcs</code> executes Minimum Change Scripts inside a restricted <code>PATH</code>{' '}
        sandbox. Enable extra formatters, AST rewriters, and scripting tools detected on your
        machine so MCS can derive shorter, cleaner scripts.
      </p>

      {/* Toolbar: availability summary + filter + quick actions */}
      <div className="cfg-mcs-toolbar">
        <div className="cfg-mcs-summary">
          {report ? (
            <>
              <span className="cfg-mcs-stat ready">
                <span className="cfg-mcs-dot" />
                {availableCommonTools.length} detected on PATH
              </span>
              <span className="cfg-mcs-stat muted">
                {currentScopeList.length} enabled in {scope}
              </span>
            </>
          ) : (
            <span className="muted">Scanning host PATH…</span>
          )}
        </div>

        <div className="cfg-mcs-actions">
          <div
            className="segmented-toggle"
            role="group"
            aria-label="Filter MCS tools by availability"
          >
            <button
              type="button"
              className={!onlyAvailable ? 'active' : ''}
              onClick={() => setOnlyAvailable(false)}
            >
              All
            </button>
            <button
              type="button"
              className={onlyAvailable ? 'active' : ''}
              onClick={() => setOnlyAvailable(true)}
            >
              Available
            </button>
          </div>
          <button
            type="button"
            className="primary small"
            disabled={saving || loading || allDetectedAlreadyEnabled}
            onClick={handleEnableAllDetected}
            title={`Enable all detected PATH tools in ${scope} mcs.allowTools`}
          >
            <Sparkles size={12} />
            Enable all detected
          </button>
          <button
            type="button"
            className="secondary small"
            disabled={loading}
            onClick={() => refreshTools(customProbes)}
            title="Re-scan host PATH for installed tools"
          >
            <RefreshCw size={12} className={loading ? 'spin' : ''} />
            Re-scan
          </button>
        </div>
      </div>

      {probeError && (
        <div role="alert" className="alert">
          <span>{probeError}</span>
        </div>
      )}

      {missingEnabledTools.length > 0 && (
        <div className="cfg-mcs-warning">
          <AlertTriangle size={14} />
          <div className="cfg-mcs-warning-body">
            <strong>
              {missingEnabledTools.length} enabled tool
              {missingEnabledTools.length === 1 ? '' : 's'} not found on PATH:
            </strong>{' '}
            {missingEnabledTools.map((t) => (
              <code key={t.command} style={{ marginRight: 4 }}>
                {t.command}
              </code>
            ))}
            <span className="muted">
              — <code>git mcs</code> fails fast if any whitelisted tool is missing.
            </span>
          </div>
          {missingInScopeTools.length > 0 && (
            <button
              type="button"
              className="secondary small"
              disabled={saving}
              onClick={handleRemoveMissingInScope}
            >
              Remove missing ({scope})
            </button>
          )}
        </div>
      )}

      {/* Categorized Tool List */}
      {loading && !report ? (
        <div className="loading" style={{ padding: '16px 0' }}>
          <LoaderCircle className="spin" size={16} />
          Probing host PATH for MCS tools…
        </div>
      ) : (
        <div className="cfg-mcs-groups">
          {groupedTools.map(([category, tools]) => (
            <div key={category} className="cfg-mcs-group">
              <div className="cfg-theme-group-label">{category}</div>
              <div className="cfg-mcs-grid">
                {tools.map((tool) => {
                  const enabledInScope = currentScopeList.includes(tool.command);
                  const inheritedEnabled = !enabledInScope && tool.enabledEffective;
                  const resolvedDisplay = tool.realpath || tool.path;
                  const isSymlinked = tool.path && tool.realpath && tool.path !== tool.realpath;

                  return (
                    <div
                      key={tool.command}
                      className={
                        'cfg-mcs-tile' +
                        (tool.available ? ' available' : ' missing') +
                        (enabledInScope ? ' enabled' : '')
                      }
                    >
                      <div className="cfg-mcs-tile-top">
                        <div className="cfg-mcs-tile-id">
                          <code className="cfg-mcs-cmd">{tool.command}</code>
                          {tool.label !== tool.command && (
                            <span className="cfg-mcs-label">{tool.label}</span>
                          )}
                        </div>
                        <span
                          className={'cfg-mcs-avail-pill ' + (tool.available ? 'ready' : 'missing')}
                        >
                          <span className="cfg-mcs-dot" />
                          {tool.available ? 'On PATH' : 'Not found'}
                        </span>
                      </div>

                      <p className="cfg-mcs-tile-desc">{tool.description}</p>

                      <div
                        className="cfg-mcs-path"
                        title={
                          isSymlinked
                            ? `PATH: ${tool.path}\nrealpath: ${tool.realpath}`
                            : resolvedDisplay || 'Not found on host PATH'
                        }
                      >
                        {resolvedDisplay ? (
                          <code>{resolvedDisplay}</code>
                        ) : (
                          <span className="muted">Not detected in PATH</span>
                        )}
                      </div>

                      <div className="cfg-mcs-tile-foot">
                        {tool.isBuiltin ? (
                          <span className="cfg-scope-pill default">Built-in</span>
                        ) : (
                          <>
                            <button
                              type="button"
                              className={enabledInScope ? 'primary small' : 'secondary small'}
                              disabled={saving || (!tool.available && !enabledInScope)}
                              onClick={() => toggleTool(tool.command)}
                              title={
                                !tool.available && !enabledInScope
                                  ? `Install ${tool.command} on PATH before enabling`
                                  : enabledInScope
                                    ? `Remove ${tool.command} from ${scope} mcs.allowTools`
                                    : `Add ${tool.command} to ${scope} mcs.allowTools`
                              }
                            >
                              {enabledInScope ? (
                                <>
                                  <Check size={12} />
                                  Enabled ({scope})
                                </>
                              ) : (
                                <>
                                  <Plus size={12} />
                                  Enable ({scope})
                                </>
                              )}
                            </button>
                            {inheritedEnabled && (
                              <span className="cfg-theme-effective-tag">
                                via {scope === 'local' ? 'global' : 'local'}
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Custom command probe row */}
      <form className="cfg-mcs-custom-form" onSubmit={handleProbeCustom}>
        <input
          aria-label="Probe custom command on PATH"
          placeholder="Probe another command on PATH (e.g. deno, xmlstarlet, ktlint)…"
          value={customInput}
          onChange={(e) => setCustomInput(e.target.value)}
        />
        <button type="submit" className="secondary small" disabled={!customInput.trim() || loading}>
          <Search size={12} />
          Probe PATH
        </button>
        {currentScopeList.length > 0 && (
          <button
            type="button"
            className="secondary small"
            disabled={saving}
            onClick={() => writeScopeTools([])}
            title={`Clear all mcs.allowTools in ${scope} scope`}
          >
            <Trash2 size={12} />
            Clear ({scope})
          </button>
        )}
      </form>

      {report && report.builtinTools.length > 0 && (
        <details className="cfg-mcs-builtins">
          <summary>
            Built-in sandbox tools ({report.builtinTools.length} always available without
            configuring <code>mcs.allowTools</code>)
          </summary>
          <div className="cfg-mcs-builtin-list">
            {report.builtinTools.map((b) => (
              <code key={b}>{b}</code>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main Config Workspace Component
// ---------------------------------------------------------------------------

export function Config({
  snapshot: repoSnapshot,
  isServerMode,
  repoName,
  initialCategory,
  onConsumeInitialCategory,
  onToast,
}: ConfigProps) {
  const [snapshot, setSnapshot] = useState<ConfigSnapshot | null>(null);
  const [loading, setLoading] = useState(isServerMode);
  const [error, setError] = useState('');
  const [activeCategory, setActiveCategory] = useState<SettingCategoryId>(
    () => initialCategory || (isServerMode ? 'ai' : 'hooks')
  );
  const [scope, setScope] = useState<ConfigScope>('global');
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (initialCategory) {
      setActiveCategory(initialCategory);
      setSearch('');
      onConsumeInitialCategory?.();
    }
  }, [initialCategory, onConsumeInitialCategory]);

  // Default model quick editor state
  const [modelDraft, setModelDraft] = useState('');
  const [savingModel, setSavingModel] = useState(false);

  // All/Custom settings state
  const [rawScopeFilter, setRawScopeFilter] = useState<'all' | 'local' | 'global' | 'system'>(
    'all'
  );
  const [customKey, setCustomKey] = useState('');
  const [customValue, setCustomValue] = useState('');
  const [customScope, setCustomScope] = useState<ConfigScope>('local');
  const [addingCustom, setAddingCustom] = useState(false);
  const [editingRaw, setEditingRaw] = useState<{
    key: string;
    scope: ConfigScope;
    value: string;
  } | null>(null);

  async function reload() {
    setLoading(true);
    setError('');
    try {
      const snap = await fetchConfigSnapshot();
      setSnapshot(snap);
    } catch (e: any) {
      setError(e?.message || 'Failed to load git configuration.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!isServerMode) return;
    reload();
  }, [isServerMode]);

  const modelResolved = useMemo(
    () => (snapshot ? resolveSettingValues(snapshot.entries, 'untangle.model') : {}),
    [snapshot]
  );

  useEffect(() => {
    const val = scope === 'local' ? modelResolved.localValue : modelResolved.globalValue;
    setModelDraft(val ?? '');
  }, [modelResolved.localValue, modelResolved.globalValue, scope]);

  function syncThemeIfAffected(key: string, entries: GitConfigEntry[]) {
    if (key.trim().toLowerCase() !== GITSCOPE_THEME_CONFIG_KEY) return;
    const resolved = resolveSettingValues(entries, GITSCOPE_THEME_CONFIG_KEY);
    const next = normalizeThemePreference(resolved.effectiveValue);
    if (next) {
      setThemePreference(next, { persist: false });
    } else {
      setThemePreference('dark', { persist: false });
    }
  }

  async function handleSaveSetting(targetScope: ConfigScope, key: string, value: string) {
    setError('');
    try {
      const updated = await setGitConfig(targetScope, key, value);
      setSnapshot(updated);
      syncThemeIfAffected(key, updated.entries);
      onToast?.(`Saved ${key} (${targetScope}).`);
    } catch (e: any) {
      setError(e?.message || String(e));
    }
  }

  async function handleUnsetSetting(targetScope: ConfigScope, key: string) {
    setError('');
    try {
      const updated = await unsetGitConfig(targetScope, key);
      setSnapshot(updated);
      syncThemeIfAffected(key, updated.entries);
      onToast?.(`Unset ${key} (${targetScope}).`);
    } catch (e: any) {
      setError(e?.message || String(e));
    }
  }

  async function handleSaveProvider(params: {
    provider: string;
    storage: ProviderStorage;
    apiKey?: string;
    clearApiKey?: boolean;
    baseUrl?: string;
    clearBaseUrl?: boolean;
  }) {
    setError('');
    try {
      const updated = await setProviderConfig(params);
      setSnapshot(updated);
      const action = params.clearApiKey || params.clearBaseUrl ? 'Cleared' : 'Updated';
      onToast?.(`${action} ${params.provider} credentials (${params.storage}).`);
    } catch (e: any) {
      setError(e?.message || String(e));
    }
  }

  async function handleAddCustom(e: React.FormEvent) {
    e.preventDefault();
    if (!customKey.trim()) return;
    setAddingCustom(true);
    setError('');
    try {
      const updated = await setGitConfig(customScope, customKey.trim(), customValue);
      setSnapshot(updated);
      syncThemeIfAffected(customKey, updated.entries);
      onToast?.(`Set ${customKey.trim()} in ${customScope} config.`);
      setCustomKey('');
      setCustomValue('');
    } catch (err: any) {
      setError(err?.message || String(err));
    } finally {
      setAddingCustom(false);
    }
  }

  const normalizedQuery = search.trim().toLowerCase();

  const filteredSchema = useMemo(() => {
    return GIT_CONFIG_SCHEMA.filter((doc) => {
      if (normalizedQuery) {
        return (
          doc.key.toLowerCase().includes(normalizedQuery) ||
          doc.label.toLowerCase().includes(normalizedQuery) ||
          doc.description.toLowerCase().includes(normalizedQuery)
        );
      }
      if (activeCategory === 'all') return false;
      return doc.category === activeCategory;
    });
  }, [activeCategory, normalizedQuery]);

  const filteredRawEntries = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.entries.filter((e) => {
      if (rawScopeFilter !== 'all' && e.scope.toLowerCase() !== rawScopeFilter) {
        return false;
      }
      if (normalizedQuery) {
        return (
          e.key.toLowerCase().includes(normalizedQuery) ||
          e.value.toLowerCase().includes(normalizedQuery) ||
          e.origin.toLowerCase().includes(normalizedQuery)
        );
      }
      return true;
    });
  }, [snapshot, rawScopeFilter, normalizedQuery]);

  const configuredProvidersCount = snapshot?.providers.filter((p) => p.configured).length || 0;
  const visibleCategories = isServerMode
    ? CONFIG_CATEGORIES
    : CONFIG_CATEGORIES.filter((c) => c.id === 'mcp' || c.id === 'hooks');
  const isHooksCategory = !normalizedQuery && activeCategory === 'hooks';
  const isMcpCategory = !normalizedQuery && activeCategory === 'mcp';

  return (
    <div className="cfg-workspace">
      {/* Left Sidebar: Categories */}
      <aside className="cfg-sidebar" aria-label="Configuration categories">
        <div className="cfg-sidebar-header">
          <Settings2 size={15} />
          <span>Configuration</span>
        </div>

        <nav className="cfg-nav">
          {visibleCategories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              className={
                'cfg-nav-btn ' + (!normalizedQuery && activeCategory === cat.id ? 'active' : '')
              }
              onClick={() => {
                setActiveCategory(cat.id);
                setSearch('');
              }}
            >
              <span className="cfg-nav-icon">{categoryIcon(cat.id)}</span>
              <span className="cfg-nav-label">{cat.label}</span>
              {cat.id === 'ai' && snapshot && (
                <span className="chat-count-badge">
                  {configuredProvidersCount}/{snapshot.providers.length}
                </span>
              )}
              {cat.id === 'all' && snapshot && (
                <span className="chat-count-badge">{snapshot.entries.length}</span>
              )}
            </button>
          ))}
        </nav>

        {isServerMode && (
          <div className="cfg-sidebar-footer">
            <div className="cfg-scope-explainer">
              <strong>Scope precedence</strong>
              <p className="muted">
                <code>Local</code> (.git/config) overrides <code>Global</code> (~/.gitconfig) which
                overrides <code>System</code>. For API keys, <code>Session Env</code> &gt;{' '}
                <code>Shell Env</code> &gt; <code>Local</code> &gt; <code>Global</code>.
              </p>
            </div>
          </div>
        )}
      </aside>

      {/* Main Panel */}
      <section className="cfg-main">
        {isHooksCategory ? (
          <div className="cfg-hooks-embed">
            <Hooks snapshot={repoSnapshot} onToast={onToast} />
          </div>
        ) : isMcpCategory ? (
          <div className="cfg-scroll">
            <div className="cfg-section-header">
              <h2>{CONFIG_CATEGORIES.find((c) => c.id === 'mcp')?.label}</h2>
              <p className="muted">{CONFIG_CATEGORIES.find((c) => c.id === 'mcp')?.description}</p>
            </div>
            <McpConfigPanel
              repoPath={snapshot?.repoPath || repoSnapshot.repoPath}
              variant="full"
              onCopySuccess={onToast}
            />
          </div>
        ) : !isServerMode ? (
          <div className="chat-unavailable">
            <Settings2 size={28} />
            <h2>Git Config UI requires the local git-scope server</h2>
            <p>
              Launch GitScope via <code>git scope</code> in your repository to view and edit local
              and global Git settings, default AI models, and provider API keys.
            </p>
          </div>
        ) : (
          <>
            {/* Top Bar: Scope Switcher + Search */}
            <header className="cfg-topbar">
              <div className="cfg-topbar-left">
                <span className="cfg-scope-label">Editing scope:</span>
                <div className="segmented-toggle" role="group" aria-label="Target git config scope">
                  <button
                    type="button"
                    className={scope === 'local' ? 'active' : ''}
                    onClick={() => setScope('local')}
                    title={`Write settings to ${repoName || 'this repo'}'s .git/config`}
                  >
                    <HardDrive size={12} />
                    Local ({repoName || 'repo'})
                  </button>
                  <button
                    type="button"
                    className={scope === 'global' ? 'active' : ''}
                    onClick={() => setScope('global')}
                    title="Write settings to your global ~/.gitconfig"
                  >
                    <Globe size={12} />
                    Global (~/.gitconfig)
                  </button>
                </div>
              </div>

              <div className="cfg-topbar-right">
                <label className="search-box">
                  <Search size={14} />
                  <input
                    aria-label="Search git settings"
                    placeholder="Search settings or keys…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  {search && (
                    <button
                      type="button"
                      className="filter-clear-btn"
                      aria-label="Clear search"
                      onClick={() => setSearch('')}
                    >
                      <X size={12} />
                    </button>
                  )}
                </label>
                <button
                  type="button"
                  className="secondary small"
                  disabled={loading}
                  onClick={reload}
                >
                  <RefreshCw size={13} className={loading ? 'spin' : ''} />
                  Reload
                </button>
              </div>
            </header>

            {error && (
              <div role="alert" className="alert" style={{ margin: '12px 18px 0' }}>
                <span>{error}</span>
                <button type="button" onClick={() => setError('')}>
                  <X size={15} />
                </button>
              </div>
            )}

            <div className="cfg-scroll">
              {loading && !snapshot ? (
                <div className="loading">
                  <LoaderCircle className="spin" />
                  Loading Git configuration…
                </div>
              ) : snapshot ? (
                <>
                  {/* Category Header */}
                  {!normalizedQuery && (
                    <div className="cfg-section-header">
                      <h2>{CONFIG_CATEGORIES.find((c) => c.id === activeCategory)?.label}</h2>
                      <p className="muted">
                        {CONFIG_CATEGORIES.find((c) => c.id === activeCategory)?.description}
                      </p>
                    </div>
                  )}

                  {normalizedQuery && (
                    <div className="cfg-section-header">
                      <h2>Search results for &ldquo;{search}&rdquo;</h2>
                      <p className="muted">
                        {filteredSchema.length} documented setting
                        {filteredSchema.length === 1 ? '' : 's'} · {filteredRawEntries.length}{' '}
                        active config entr
                        {filteredRawEntries.length === 1 ? 'y' : 'ies'}
                      </p>
                    </div>
                  )}

                  {/* AI Section: Default Model + Provider API Keys */}
                  {!normalizedQuery && activeCategory === 'ai' && (
                    <div className="cfg-ai-section">
                      {/* Default Model Card */}
                      <div className="cfg-card cfg-model-hero">
                        <div className="cfg-card-header">
                          <div className="cfg-card-title-row">
                            <Sparkles size={15} className="cfg-ok-icon" />
                            <strong>Default LLM Model</strong>
                            <code className="cfg-key-code">untangle.model</code>
                          </div>
                          <div className="cfg-origin-badges">
                            {snapshot.effectiveModel ? (
                              <span
                                className={
                                  'cfg-scope-pill ' + (snapshot.effectiveModelSource || '')
                                }
                              >
                                Effective ({snapshot.effectiveModelSource}):{' '}
                                <code>{snapshot.effectiveModel}</code>
                              </span>
                            ) : (
                              <span className="cfg-scope-pill unset">Not set</span>
                            )}
                          </div>
                        </div>
                        <p className="cfg-card-desc">
                          Default model used automatically by <code>git chat</code>,{' '}
                          <code>git untangle</code>, <code>git mcs</code>, and the GitScope Chat
                          tab. Use <code>provider::model-id</code>.
                        </p>
                        <div className="cfg-input-row">
                          <input
                            aria-label="Default LLM model"
                            placeholder="e.g. anthropic::claude-sonnet-4-5"
                            value={modelDraft}
                            disabled={savingModel}
                            onChange={(e) => setModelDraft(e.target.value)}
                          />
                          <button
                            type="button"
                            className="primary small"
                            disabled={
                              savingModel ||
                              !modelDraft.trim() ||
                              modelDraft ===
                                ((scope === 'local'
                                  ? modelResolved.localValue
                                  : modelResolved.globalValue) ?? '')
                            }
                            onClick={async () => {
                              setSavingModel(true);
                              try {
                                await handleSaveSetting(scope, 'untangle.model', modelDraft.trim());
                              } finally {
                                setSavingModel(false);
                              }
                            }}
                          >
                            <Save size={12} />
                            Save ({scope})
                          </button>
                          {(scope === 'local'
                            ? modelResolved.localValue
                            : modelResolved.globalValue) !== undefined && (
                            <button
                              type="button"
                              className="secondary small"
                              disabled={savingModel}
                              onClick={() => handleUnsetSetting(scope, 'untangle.model')}
                            >
                              <Trash2 size={12} />
                              Unset
                            </button>
                          )}
                        </div>
                        <div className="chat-provider-chips" style={{ marginTop: 4 }}>
                          {snapshot.providers.map((p) => (
                            <div key={p.id} className="chat-provider-group">
                              <span
                                className={
                                  'chat-provider-badge ' + (p.configured ? 'ready' : 'missing')
                                }
                              >
                                <span className="chat-provider-dot" />
                                {p.label}
                              </span>
                              {p.exampleModels.map((ex) => (
                                <button
                                  key={ex}
                                  type="button"
                                  className={
                                    'chat-chip ' + (modelDraft.trim() === ex ? 'active' : '')
                                  }
                                  onClick={() => setModelDraft(ex)}
                                >
                                  {ex.split('::')[1] || ex}
                                </button>
                              ))}
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Provider Keys & Endpoints */}
                      <div className="cfg-subsection-title">
                        <KeyRound size={14} />
                        Provider API Keys & Endpoints
                      </div>
                      <div className="cfg-providers-grid">
                        {snapshot.providers.map((p) => (
                          <ProviderKeyCard
                            key={p.id}
                            provider={p}
                            defaultStorage={scope === 'local' ? 'local' : 'global'}
                            onSaveProvider={handleSaveProvider}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Documented Settings List */}
                  {filteredSchema.length > 0 && (
                    <div className="cfg-cards-list">
                      {filteredSchema
                        .filter(
                          (doc) =>
                            !(
                              !normalizedQuery &&
                              activeCategory === 'ai' &&
                              doc.key === 'untangle.model'
                            )
                        )
                        .map((doc) =>
                          doc.key === GITSCOPE_THEME_CONFIG_KEY ? (
                            <ThemeSelectorCard
                              key={doc.key}
                              entries={snapshot.entries}
                              scope={scope}
                              onSave={handleSaveSetting}
                              onUnset={handleUnsetSetting}
                            />
                          ) : doc.key === MCS_ALLOW_TOOLS_CONFIG_KEY ? (
                            <McsToolsCard
                              key={doc.key}
                              entries={snapshot.entries}
                              scope={scope}
                              onSave={handleSaveSetting}
                              onUnset={handleUnsetSetting}
                            />
                          ) : (
                            <SettingCard
                              key={doc.key}
                              doc={doc}
                              entries={snapshot.entries}
                              scope={scope}
                              onSave={handleSaveSetting}
                              onUnset={handleUnsetSetting}
                            />
                          )
                        )}
                    </div>
                  )}

                  {/* All & Custom Settings Section (or shown alongside search results) */}
                  {(activeCategory === 'all' || normalizedQuery) && (
                    <div className="cfg-raw-section">
                      {activeCategory === 'all' && (
                        <form className="cfg-custom-add-card" onSubmit={handleAddCustom}>
                          <div className="cfg-subsection-title">
                            <Plus size={14} />
                            Add or Update Custom Git Config Setting
                          </div>
                          <div className="cfg-custom-form-row">
                            <select
                              aria-label="Custom setting scope"
                              value={customScope}
                              onChange={(e) => setCustomScope(e.target.value as ConfigScope)}
                            >
                              <option value="local">Local (this repo)</option>
                              <option value="global">Global (~/.gitconfig)</option>
                            </select>
                            <input
                              aria-label="Custom git config key"
                              placeholder="section.key or section.sub.key (e.g. alias.st)"
                              value={customKey}
                              onChange={(e) => setCustomKey(e.target.value)}
                              required
                            />
                            <input
                              aria-label="Custom git config value"
                              placeholder="Value (e.g. status -sb)"
                              value={customValue}
                              onChange={(e) => setCustomValue(e.target.value)}
                            />
                            <button
                              type="submit"
                              className="primary small"
                              disabled={addingCustom || !customKey.trim()}
                            >
                              {addingCustom ? (
                                <LoaderCircle size={12} className="spin" />
                              ) : (
                                <Plus size={12} />
                              )}
                              Set
                            </button>
                          </div>
                        </form>
                      )}

                      <div className="cfg-raw-toolbar">
                        <div className="cfg-subsection-title">
                          <Terminal size={14} />
                          Active Git Config Entries ({filteredRawEntries.length})
                        </div>
                        <div className="segmented-toggle" role="group" aria-label="Filter by scope">
                          {(['all', 'local', 'global', 'system'] as const).map((sc) => (
                            <button
                              key={sc}
                              type="button"
                              className={rawScopeFilter === sc ? 'active' : ''}
                              onClick={() => setRawScopeFilter(sc)}
                            >
                              {sc === 'all' ? 'All scopes' : sc[0].toUpperCase() + sc.slice(1)}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="cfg-raw-table">
                        {filteredRawEntries.length === 0 ? (
                          <div className="cfg-raw-empty muted">
                            No git config entries match the current filter.
                          </div>
                        ) : (
                          filteredRawEntries.map((entry, idx) => {
                            const editableScope =
                              entry.scope === 'local' || entry.scope === 'global'
                                ? (entry.scope as ConfigScope)
                                : null;
                            const isEditing =
                              editingRaw &&
                              editingRaw.key === entry.key &&
                              editingRaw.scope === editableScope;

                            return (
                              <div
                                key={`${entry.scope}-${entry.key}-${idx}`}
                                className="cfg-raw-row"
                              >
                                <div className="cfg-raw-key-col">
                                  <code>{entry.key}</code>
                                  <span
                                    className={'cfg-scope-pill ' + entry.scope}
                                    title={entry.origin}
                                  >
                                    {entry.scope}
                                  </span>
                                </div>
                                <div className="cfg-raw-val-col">
                                  {isEditing ? (
                                    <div className="cfg-raw-edit-inline">
                                      <input
                                        type={entry.isSecret ? 'password' : 'text'}
                                        value={editingRaw.value}
                                        onChange={(e) =>
                                          setEditingRaw({
                                            ...editingRaw,
                                            value: e.target.value,
                                          })
                                        }
                                        onKeyDown={async (e) => {
                                          if (e.key === 'Enter') {
                                            e.preventDefault();
                                            await handleSaveSetting(
                                              editingRaw.scope,
                                              editingRaw.key,
                                              editingRaw.value
                                            );
                                            setEditingRaw(null);
                                          } else if (e.key === 'Escape') {
                                            setEditingRaw(null);
                                          }
                                        }}
                                      />
                                      <button
                                        type="button"
                                        className="primary small"
                                        onClick={async () => {
                                          await handleSaveSetting(
                                            editingRaw.scope,
                                            editingRaw.key,
                                            editingRaw.value
                                          );
                                          setEditingRaw(null);
                                        }}
                                      >
                                        <Check size={12} />
                                      </button>
                                      <button
                                        type="button"
                                        className="secondary small"
                                        onClick={() => setEditingRaw(null)}
                                      >
                                        <X size={12} />
                                      </button>
                                    </div>
                                  ) : (
                                    <code className={entry.isSecret ? 'cfg-masked-key' : ''}>
                                      {entry.value || '(empty)'}
                                    </code>
                                  )}
                                </div>
                                <div className="cfg-raw-actions">
                                  {editableScope && !isEditing && (
                                    <>
                                      <button
                                        type="button"
                                        className="secondary small"
                                        onClick={() =>
                                          setEditingRaw({
                                            key: entry.key,
                                            scope: editableScope,
                                            value: entry.isSecret ? '' : entry.value,
                                          })
                                        }
                                      >
                                        Edit
                                      </button>
                                      <button
                                        type="button"
                                        className="secondary small"
                                        title={`Unset ${entry.key} in ${editableScope}`}
                                        onClick={() => handleUnsetSetting(editableScope, entry.key)}
                                      >
                                        <Trash2 size={12} />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </>
              ) : null}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
