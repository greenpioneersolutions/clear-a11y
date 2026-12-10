import { silentLogger } from '@clear-a11y/browser';
import { resolveConfig, type ClearA11yConfigInput, type RunEvent } from '@clear-a11y/core';
import type { GitRunner, LivePageScanResult } from '@clear-a11y/runner';
import { describe, expect, it } from 'vitest';
import { reportTabScan, tabScanNarrowing } from './run-event.js';
import { liveToScanResult } from './scan-tab.js';

const live: LivePageScanResult = {
  url: 'https://example.com/',
  state: 'default',
  viewport: { name: 'desktop', width: 1280, height: 800 },
  findings: [],
  pages: [{ url: 'https://example.com/', viewport: 'desktop', states: ['default'], title: 'Ex' }],
  errors: [],
  passes: [],
  resolved: [],
};
const result = liveToScanResult(live, '2026-01-01T00:00:00.000Z');
const noGit: GitRunner = async () => undefined;
const ENDPOINT = 'https://a11y.internal.test/runs';

/** A fetch that records events instead of touching the network. */
function spyFetch() {
  const events: RunEvent[] = [];
  const fetch = async (_url: string, init: RequestInit) => {
    events.push(JSON.parse(String(init.body)) as RunEvent);
    return { ok: true, status: 201 };
  };
  return { events, fetch };
}

const config = (input: ClearA11yConfigInput = {}) => resolveConfig(input);
const withEndpoint = (extra: Record<string, unknown> = {}, input: ClearA11yConfigInput = {}) =>
  config({ ...input, analytics: { endpoint: ENDPOINT, ...extra } });

describe('tabScanNarrowing', () => {
  it('is not narrowed when the interactive engines ran and the config switches nothing off', () => {
    expect(tabScanNarrowing(config(), true)).toBeUndefined();
  });

  it('is narrowed to engines without the interactive engines (also when unknown)', () => {
    expect(tabScanNarrowing(config(), false)).toBe('engines');
    expect(tabScanNarrowing(config(), undefined)).toBe('engines');
  });

  it('is narrowed to engines when the config switches an engine off', () => {
    expect(tabScanNarrowing(config({ engines: { keyboard: false } }), true)).toBe('engines');
  });
});

describe('reportTabScan', () => {
  it('sends one extension event: partial, target url, with the config opt-ins', async () => {
    const spy = spyFetch();
    const outcome = await reportTabScan(
      { result, interactive: true },
      {
        config: withEndpoint({}, { engines: { pdf: true } }),
        log: silentLogger,
        env: {},
        fetch: spy.fetch,
        git: noGit,
      },
    );
    expect(outcome.status).toBe('sent');
    expect(spy.events).toHaveLength(1);
    expect(spy.events[0]).toMatchObject({
      source: 'extension',
      target: { type: 'url', pages: 1 },
      coverage: { scope: 'partial', optIn: ['pdf'] },
    });
  });

  it('stays partial even when analytics.scope says full', async () => {
    const spy = spyFetch();
    await reportTabScan(
      { result, interactive: true },
      {
        config: withEndpoint({ scope: 'full' }),
        log: silentLogger,
        env: {},
        fetch: spy.fetch,
        git: noGit,
      },
    );
    expect(spy.events[0]?.coverage.scope).toBe('partial');
  });

  it('sends nothing without analytics.endpoint', async () => {
    const spy = spyFetch();
    const outcome = await reportTabScan(
      { result, interactive: true },
      { config: config(), log: silentLogger, env: {}, fetch: spy.fetch, git: noGit },
    );
    expect(outcome.status).toBe('off');
    expect(spy.events).toEqual([]);
  });

  it('sends nothing when DO_NOT_TRACK is set', async () => {
    const spy = spyFetch();
    const outcome = await reportTabScan(
      { result, interactive: true },
      {
        config: withEndpoint(),
        log: silentLogger,
        env: { DO_NOT_TRACK: '1' },
        fetch: spy.fetch,
        git: noGit,
      },
    );
    expect(outcome.status).toBe('off');
    expect(spy.events).toEqual([]);
  });

  it('sends page hashes for a full Local scan, and none when only some engines ran', async () => {
    const hashing = withEndpoint({ pageHashes: true, pageHashSaltEnv: 'SALT' });
    const env = { SALT: 'team-salt-0123456789' };

    const full = spyFetch();
    await reportTabScan(
      { result, interactive: true },
      { config: hashing, log: silentLogger, env, fetch: full.fetch, git: noGit },
    );
    expect(full.events[0]?.coverage.pages).toHaveLength(1);

    // Without interactive checks: narrowed to engines, so no page counts as covered.
    const inPlace = spyFetch();
    await reportTabScan(
      { result, interactive: false },
      { config: hashing, log: silentLogger, env, fetch: inPlace.fetch, git: noGit },
    );
    expect(inPlace.events).toHaveLength(1);
    expect(inPlace.events[0]?.coverage.pages).toBeUndefined();
    expect(inPlace.events[0]?.coverage.scope).toBe('partial');
  });

  it('logs one warning and resolves when the server refuses the event', async () => {
    const warnings: string[] = [];
    const outcome = await reportTabScan(
      { result, interactive: true },
      {
        config: withEndpoint(),
        log: { ...silentLogger, warn: (message: string) => warnings.push(message) },
        env: {},
        fetch: async () => ({ ok: false, status: 400 }),
        git: noGit,
      },
    );
    expect(outcome.status).toBe('failed');
    expect(warnings).toEqual(['analytics event not sent (HTTP 400). The scan is unaffected.']);
  });
});
