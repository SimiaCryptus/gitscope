import { describe, expect, it } from 'vitest';
import {
  CONFIG_CATEGORIES,
  GIT_CONFIG_SCHEMA,
  GITSCOPE_THEME_CONFIG_KEY,
  MCS_ALLOW_TOOLS_CONFIG_KEY,
  resolveSettingValues,
  type GitConfigEntry,
} from '../src/configApi';
import { parseUrlState, serializeUrlState } from '../src/urlState';

describe('Git Config UI helpers & URL routing', () => {
  it('resolves system, global, and local precedence case-insensitively', () => {
    const entries: GitConfigEntry[] = [
      {
        key: 'core.autocrlf',
        value: 'true',
        scope: 'system',
        origin: 'file:/etc/gitconfig',
        isSecret: false,
      },
      {
        key: 'core.autocrlf',
        value: 'input',
        scope: 'global',
        origin: 'file:/home/user/.gitconfig',
        isSecret: false,
      },
      {
        key: 'untangle.model',
        value: 'openai::gpt-4.1',
        scope: 'global',
        origin: 'file:/home/user/.gitconfig',
        isSecret: false,
      },
      {
        key: 'untangle.model',
        value: 'anthropic::claude-sonnet-4-5',
        scope: 'local',
        origin: 'file:.git/config',
        isSecret: false,
      },
    ];

    const crlf = resolveSettingValues(entries, 'core.autoCRLF');
    expect(crlf.systemValue).toBe('true');
    expect(crlf.globalValue).toBe('input');
    expect(crlf.localValue).toBeUndefined();
    expect(crlf.effectiveValue).toBe('input');
    expect(crlf.effectiveScope).toBe('global');

    const model = resolveSettingValues(entries, 'untangle.model');
    expect(model.globalValue).toBe('openai::gpt-4.1');
    expect(model.localValue).toBe('anthropic::claude-sonnet-4-5');
    expect(model.effectiveValue).toBe('anthropic::claude-sonnet-4-5');
    expect(model.effectiveScope).toBe('local');
  });

  it('has unique keys and self-documenting descriptions in GIT_CONFIG_SCHEMA', () => {
    const keys = new Set<string>();
    for (const doc of GIT_CONFIG_SCHEMA) {
      const lower = doc.key.toLowerCase();
      expect(keys.has(lower)).toBe(false);
      keys.add(lower);
      expect(doc.label.trim().length).toBeGreaterThan(0);
      expect(doc.description.trim().length).toBeGreaterThan(10);
    }
    expect(keys.has('user.name')).toBe(true);
    expect(keys.has('untangle.model')).toBe(true);
    expect(keys.has(GITSCOPE_THEME_CONFIG_KEY)).toBe(true);
    expect(keys.has(MCS_ALLOW_TOOLS_CONFIG_KEY.toLowerCase())).toBe(true);
    expect(CONFIG_CATEGORIES.some((c) => c.id === 'appearance')).toBe(true);
    expect(CONFIG_CATEGORIES.some((c) => c.id === 'mcs')).toBe(true);
    expect(CONFIG_CATEGORIES.some((c) => c.id === 'mcp')).toBe(true);
  });

  it('round-trips the Config view slug in URL state', () => {
    const url = serializeUrlState({ ws: 'repo', view: 'Config' }, '/', '');
    expect(url).toBe('/?ws=repo&view=config');
    const parsed = parseUrlState('?ws=repo&view=config');
    expect(parsed.view).toBe('Config');
    expect(parsed.ws).toBe('repo');
  });
});
