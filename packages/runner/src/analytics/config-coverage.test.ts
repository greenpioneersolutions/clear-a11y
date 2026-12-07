import { resolveConfig, type ClearA11yConfigInput } from '@clear-a11y/core';
import { enginesNarrowedByConfig, optInFromConfig } from './config-coverage.js';

const optIn = (input: ClearA11yConfigInput) => optInFromConfig(resolveConfig(input));
const narrowed = (input: ClearA11yConfigInput) => enginesNarrowedByConfig(resolveConfig(input));

const task = (planner?: 'deterministic' | 'ai') => ({
  id: 'checkout',
  goal: 'Buy the shoe',
  match: '/shop',
  constraint: 'keyboard-only',
  success: { text: 'Thanks' },
  steps: [{ name: 'Buy' }],
  ...(planner ? { planner } : {}),
});

describe('optInFromConfig', () => {
  it('is empty for the default config', () => {
    expect(optIn({})).toEqual([]);
  });

  it('has ai with a provider on and every judge running', () => {
    expect(optIn({ ai: { provider: 'ollama' } })).toEqual(['ai']);
    expect(optIn({ ai: { provider: 'none' } })).toEqual([]);
    // A judge subset leaves the other judges' findings unchecked.
    expect(optIn({ ai: { provider: 'ollama', judges: ['alt-text'] } })).toEqual([]);
  });

  it('has pdf with engines.pdf on', () => {
    expect(optIn({ engines: { pdf: true } })).toEqual(['pdf']);
  });

  it('has persona when personas lists tasks that can all run', () => {
    expect(optIn({ personas: { tasks: [task()] } })).toEqual(['persona']);
    expect(optIn({ personas: { tasks: [] } })).toEqual([]);
    // The AI planner is skipped without a provider, so not every task runs.
    expect(optIn({ personas: { tasks: [task(), task('ai')] } })).toEqual([]);
    expect(optIn({ personas: { planner: 'ai', tasks: [task()] } })).toEqual([]);
    expect(optIn({ personas: { planner: 'ai', tasks: [task('deterministic')] } })).toEqual([
      'persona',
    ]);
    expect(optIn({ ai: { provider: 'ollama' }, personas: { tasks: [task('ai')] } })).toEqual([
      'ai',
      'persona',
    ]);
  });

  it('lists every family that is on', () => {
    expect(
      optIn({
        ai: { provider: 'anthropic', apiKeyEnv: 'KEY' },
        engines: { pdf: true },
        personas: { tasks: [task()] },
      }),
    ).toEqual(['ai', 'pdf', 'persona']);
  });
});

describe('enginesNarrowedByConfig', () => {
  it('is false for the default config and for opt-in engines turned on', () => {
    expect(narrowed({})).toBe(false);
    expect(narrowed({ engines: { pdf: true } })).toBe(false);
    expect(narrowed({ engines: { keyboard: true, pdf: false } })).toBe(false);
  });

  it('is true when an engine that runs by default is switched off', () => {
    for (const key of ['static', 'states', 'keyboard', 'visual', 'at', 'widgets', 'voice']) {
      expect(narrowed({ engines: { [key]: false } }), key).toBe(true);
    }
  });

  it("is true when the accessibility-tree engine's virtual screen reader is off", () => {
    expect(narrowed({ at: { virtualScreenReader: false } })).toBe(true);
    expect(narrowed({ at: { guidepup: true } })).toBe(false);
  });
});
