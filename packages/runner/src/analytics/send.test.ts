import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  createFinding,
  resolveConfig,
  SCAN_RESULT_SCHEMA_VERSION,
  summarize,
  type ScanResult,
} from '@clear-a11y/core';
import type { GitRunner } from './git.js';
import { analyticsOffReason, reportRun, sendRunEvent } from './send.js';
import { buildRunEvent } from './event.js';

const finding = createFinding({
  ruleId: 'static/image-alt',
  wcag: ['1.1.1'],
  tier: 'violation',
  confidence: 1,
  engine: 'engine-static',
  page: { url: 'http://127.0.0.1/a.html' },
  target: { selector: '#hero' },
  message: 'Image has no text alternative.',
});
const result: ScanResult = {
  schemaVersion: SCAN_RESULT_SCHEMA_VERSION,
  tool: { name: 'clear-a11y', version: '0.1.0' },
  startedAt: '2026-12-04T10:00:00.000Z',
  finishedAt: '2026-12-04T10:00:01.000Z',
  targets: ['http://127.0.0.1/a.html'],
  pages: [{ url: 'http://127.0.0.1/a.html', viewport: 'desktop', states: ['default'] }],
  findings: [finding],
  errors: [],
  summary: summarize([finding]),
};

const analytics = (endpoint: string, extra: Record<string, string> = {}) =>
  resolveConfig({ analytics: { endpoint, ...extra } }).analytics;
const noGit: GitRunner = async () => undefined;

/** A fetch that records calls instead of touching the network. */
function spyFetch(status = 201) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return { ok: status >= 200 && status < 300, status };
  };
  return { calls, fetch };
}

describe('analyticsOffReason', () => {
  it('is off without an endpoint and with DO_NOT_TRACK', () => {
    expect(analyticsOffReason(undefined, {})).toMatch(/no analytics.endpoint/);
    expect(analyticsOffReason(analytics(''), {})).toMatch(/no analytics.endpoint/);
    expect(analyticsOffReason(analytics('https://a.test/runs'), { DO_NOT_TRACK: '1' })).toBe(
      'DO_NOT_TRACK is set',
    );
    expect(analyticsOffReason(analytics('https://a.test/runs'), { DO_NOT_TRACK: 'true' })).toBe(
      'DO_NOT_TRACK is set',
    );
    expect(analyticsOffReason(analytics('https://a.test/runs'), { DO_NOT_TRACK: '0' })).toBe(
      undefined,
    );
  });
});

describe('reportRun: no network unless configured', () => {
  const realFetch = globalThis.fetch;
  let globalCalls = 0;
  beforeEach(() => {
    globalCalls = 0;
    globalThis.fetch = (async () => {
      globalCalls++;
      throw new Error('network must not be used');
    }) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('makes no network call and runs no git command when the endpoint is empty (the default)', async () => {
    const gitCalls: string[][] = [];
    const warn = vi.fn();
    const outcome = await reportRun({
      result,
      source: 'cli',
      target: 'url',
      analytics: resolveConfig({}).analytics,
      gitDir: '.',
      env: {},
      warn,
      git: async (args) => {
        gitCalls.push([...args]);
        return undefined;
      },
    });
    expect(outcome).toEqual({ status: 'off', reason: 'no analytics.endpoint configured' });
    expect(globalCalls).toBe(0);
    expect(gitCalls).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('makes no network call when DO_NOT_TRACK=1, even with an endpoint', async () => {
    const spy = spyFetch();
    const outcome = await reportRun({
      result,
      source: 'cli',
      target: 'url',
      analytics: analytics('http://127.0.0.1:9/runs'),
      gitDir: '.',
      env: { DO_NOT_TRACK: '1' },
      fetch: spy.fetch,
      git: noGit,
    });
    expect(outcome.status).toBe('off');
    expect(spy.calls).toEqual([]);
    expect(globalCalls).toBe(0);
  });
});

describe('reportRun: sending', () => {
  it('POSTs the event as JSON with the bearer token from tokenEnv', async () => {
    const spy = spyFetch();
    const git: GitRunner = async (args) =>
      args.includes('rev-parse') ? 'abcdef1234567' : 'git@github.com:acme/checkout-web.git';
    const outcome = await reportRun({
      result,
      source: 'cli',
      target: 'url',
      analytics: analytics('https://a11y.internal.test/runs', { tokenEnv: 'A11Y_TOKEN' }),
      gitDir: '.',
      env: { A11Y_TOKEN: 'tok-0123456789abcdef' },
      fetch: spy.fetch,
      git,
    });
    expect(outcome.status).toBe('sent');
    expect(spy.calls).toHaveLength(1);
    const [{ url, init } = { url: '', init: {} }] = spy.calls;
    expect(url).toBe('https://a11y.internal.test/runs');
    expect(init.method).toBe('POST');
    expect(init.redirect).toBe('error');
    expect(init.headers).toMatchObject({
      'Content-Type': 'application/json',
      Authorization: 'Bearer tok-0123456789abcdef',
    });
    const body = JSON.parse(String(init.body));
    expect(body.repo).toEqual({ name: 'acme/checkout-web', commit: 'abcdef1234567' });
    expect(body.findings).toEqual([
      { id: finding.id, ruleId: 'static/image-alt', tier: 'violation' },
    ]);
  });

  it('prefers analytics.repo over the git remote', async () => {
    const spy = spyFetch();
    const outcome = await reportRun({
      result,
      source: 'cli',
      target: 'repo',
      analytics: analytics('https://a.test/runs', { repo: 'payments' }),
      gitDir: '.',
      env: {},
      fetch: spy.fetch,
      git: async (args) => (args.includes('rev-parse') ? undefined : 'https://h.test/x/other.git'),
    });
    expect(outcome.status === 'sent' && outcome.event.repo).toEqual({ name: 'payments' });
  });

  it('warns once and does not throw on an HTTP error', async () => {
    const warn = vi.fn();
    const outcome = await reportRun({
      result,
      source: 'cli',
      target: 'url',
      analytics: analytics('https://a.test/runs'),
      gitDir: '.',
      env: {},
      warn,
      fetch: spyFetch(401).fetch,
      git: noGit,
    });
    expect(outcome).toMatchObject({ status: 'failed', reason: 'HTTP 401' });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toBe(
      'clear-a11y: analytics event not sent (HTTP 401). The scan is unaffected.\n',
    );
  });

  it('does not send when tokenEnv names an empty variable', async () => {
    const spy = spyFetch();
    const warn = vi.fn();
    const outcome = await reportRun({
      result,
      source: 'cli',
      target: 'url',
      analytics: analytics('https://a.test/runs', { tokenEnv: 'MISSING_TOKEN' }),
      gitDir: '.',
      env: {},
      warn,
      fetch: spy.fetch,
      git: noGit,
    });
    expect(outcome).toMatchObject({ status: 'failed' });
    expect(spy.calls).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('never throws when fetch throws', async () => {
    const warn = vi.fn();
    const outcome = await reportRun({
      result,
      source: 'cli',
      target: 'url',
      analytics: analytics('https://a.test/runs'),
      gitDir: '.',
      env: {},
      warn,
      fetch: async () => {
        throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
      },
      git: noGit,
    });
    expect(outcome).toMatchObject({ status: 'failed', reason: 'network error ECONNREFUSED' });
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('sendRunEvent against a real local server', () => {
  let server: Server;
  let base: string;
  let received: { headers: IncomingMessage['headers']; body: string }[];
  let hang = false;

  beforeAll(async () => {
    received = [];
    server = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        received.push({ headers: req.headers, body });
        if (hang) return; // never answer
        res.writeHead(req.url === '/redirect' ? 302 : 201, { Location: '/elsewhere' }).end();
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  });

  const event = buildRunEvent(result, { target: 'url', source: 'cli', scope: 'partial' });

  it('delivers the JSON event', async () => {
    hang = false;
    expect(await sendRunEvent(event, { endpoint: `${base}/runs` })).toEqual({
      ok: true,
      status: 201,
    });
    expect(JSON.parse(received.at(-1)?.body ?? '{}')).toEqual(event);
  });

  it('refuses to follow a redirect', async () => {
    hang = false;
    const out = await sendRunEvent(event, { endpoint: `${base}/redirect`, token: 'x'.repeat(20) });
    expect(out.ok).toBe(false);
  });

  it('gives up after the timeout', async () => {
    hang = true;
    const started = Date.now();
    const out = await sendRunEvent(event, { endpoint: `${base}/runs`, timeoutMs: 200 });
    expect(out).toEqual({ ok: false, reason: 'timed out after 200 ms' });
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe('reportRun: v2 fields', () => {
  const base = {
    result,
    target: 'repo' as const,
    gitDir: '.',
    git: noGit,
  };

  it('passes source and defaults scope to partial', async () => {
    const outcome = await reportRun({
      ...base,
      source: 'action',
      analytics: analytics('https://a.test/runs'),
      env: {},
      fetch: spyFetch().fetch,
    });
    expect(outcome.status === 'sent' && outcome.event.source).toBe('action');
    expect(outcome.status === 'sent' && outcome.event.coverage.scope).toBe('partial');
  });

  it("uses the caller's scope, but analytics.scope wins", async () => {
    const callerFull = await reportRun({
      ...base,
      source: 'cli',
      scope: 'full',
      analytics: analytics('https://a.test/runs'),
      env: {},
      fetch: spyFetch().fetch,
    });
    expect(callerFull.status === 'sent' && callerFull.event.coverage.scope).toBe('full');
    const configWins = await reportRun({
      ...base,
      source: 'cli',
      scope: 'full',
      analytics: analytics('https://a.test/runs', { scope: 'partial' }),
      env: {},
      fetch: spyFetch().fetch,
    });
    expect(configWins.status === 'sent' && configWins.event.coverage.scope).toBe('partial');
  });

  it.each(['retest', 'watch', 'playwright', 'extension'] as const)(
    'ignores analytics.scope for source %s',
    async (source) => {
      const outcome = await reportRun({
        ...base,
        source,
        scope: 'partial',
        analytics: analytics('https://a.test/runs', { scope: 'full' }),
        env: {},
        fetch: spyFetch().fetch,
      });
      expect(outcome.status === 'sent' && outcome.event.coverage.scope).toBe('partial');
    },
  );

  it.each(['action', 'mcp'] as const)(
    'honours analytics.scope for the %s source',
    async (source) => {
      const outcome = await reportRun({
        ...base,
        source,
        scope: 'partial',
        analytics: analytics('https://a.test/runs', { scope: 'full' }),
        env: {},
        fetch: spyFetch().fetch,
      });
      expect(outcome.status === 'sent' && outcome.event.coverage.scope).toBe('full');
    },
  );

  it('sends page hashes when pageHashes is on and the salt variable is set', async () => {
    const spy = spyFetch();
    const outcome = await reportRun({
      ...base,
      source: 'cli',
      analytics: resolveConfig({
        analytics: {
          endpoint: 'https://a.test/runs',
          pageHashes: true,
          pageHashSaltEnv: 'A11Y_SALT',
        },
      }).analytics,
      env: { A11Y_SALT: 'org-salt' },
      fetch: spy.fetch,
    });
    expect(outcome.status).toBe('sent');
    const body = JSON.parse(String(spy.calls[0]?.init.body));
    expect(body.coverage.pages).toHaveLength(1);
    expect(body.findings[0].page).toBe(0);
    expect(String(spy.calls[0]?.init.body)).not.toContain('127.0.0.1');
  });

  it('warns once and sends without hashes when the salt variable is empty', async () => {
    const spy = spyFetch();
    const warn = vi.fn();
    const outcome = await reportRun({
      ...base,
      source: 'cli',
      analytics: resolveConfig({
        analytics: {
          endpoint: 'https://a.test/runs',
          pageHashes: true,
          pageHashSaltEnv: 'A11Y_SALT',
        },
      }).analytics,
      env: {},
      warn,
      fetch: spy.fetch,
    });
    expect(outcome.status).toBe('sent');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain('A11Y_SALT');
    const body = JSON.parse(String(spy.calls[0]?.init.body));
    expect(body.coverage.pages).toBeUndefined();
    expect(body.findings[0].page).toBeUndefined();
  });

  it.each(['pages', 'engines'] as const)(
    'ignores a config scope of full for a run narrowed to %s',
    async (narrowed) => {
      for (const source of ['cli', 'action'] as const) {
        const outcome = await reportRun({
          ...base,
          source,
          scope: 'full',
          narrowed,
          analytics: analytics('https://a.test/runs', { scope: 'full' }),
          env: {},
          fetch: spyFetch().fetch,
        });
        expect(outcome.status === 'sent' && outcome.event.coverage.scope).toBe('partial');
      }
    },
  );

  it('sends no page hashes for an engine-narrowed run, but keeps them for a page-narrowed one', async () => {
    const hashed = resolveConfig({
      analytics: {
        endpoint: 'https://a.test/runs',
        pageHashes: true,
        pageHashSaltEnv: 'A11Y_SALT',
      },
    }).analytics;
    const send = async (narrowed: 'pages' | 'engines') => {
      const spy = spyFetch();
      await reportRun({
        ...base,
        source: 'cli',
        narrowed,
        analytics: hashed,
        env: { A11Y_SALT: 'org-salt' },
        fetch: spy.fetch,
      });
      return JSON.parse(String(spy.calls[0]?.init.body));
    };
    const engines = await send('engines');
    expect(engines.coverage).toEqual({ scope: 'partial' });
    expect(engines.findings[0].page).toBeUndefined();
    const pages = await send('pages');
    expect(pages.coverage.scope).toBe('partial');
    expect(pages.coverage.pages).toHaveLength(1);
    expect(pages.findings[0].page).toBe(0);
  });

  it('sends coverage.optIn only when the caller gives the opt-in families', async () => {
    const withOptIn = async (optIn?: ('ai' | 'pdf' | 'persona')[]) => {
      const outcome = await reportRun({
        ...base,
        source: 'cli',
        ...(optIn === undefined ? {} : { optIn }),
        analytics: analytics('https://a.test/runs'),
        env: {},
        fetch: spyFetch().fetch,
      });
      return outcome.status === 'sent' ? outcome.event.coverage : undefined;
    };
    expect((await withOptIn(['pdf', 'ai']))?.optIn).toEqual(['ai', 'pdf']);
    expect((await withOptIn([]))?.optIn).toEqual([]);
    expect(await withOptIn()).not.toHaveProperty('optIn');
  });

  it('uses options.repo after analytics.repo and before the git remote', async () => {
    const git: GitRunner = async (args) =>
      args.includes('rev-parse') ? undefined : 'https://h.test/x/other.git';
    const viaOption = await reportRun({
      ...base,
      git,
      source: 'action',
      repo: 'acme/from-action',
      analytics: analytics('https://a.test/runs'),
      env: {},
      fetch: spyFetch().fetch,
    });
    expect(viaOption.status === 'sent' && viaOption.event.repo).toEqual({
      name: 'acme/from-action',
    });
    const viaConfig = await reportRun({
      ...base,
      git,
      source: 'action',
      repo: 'acme/from-action',
      analytics: analytics('https://a.test/runs', { repo: 'payments' }),
      env: {},
      fetch: spyFetch().fetch,
    });
    expect(viaConfig.status === 'sent' && viaConfig.event.repo).toEqual({ name: 'payments' });
  });

  it('ignores an options.repo that is not a plain name and falls back to the git remote', async () => {
    const git: GitRunner = async (args) =>
      args.includes('rev-parse') ? undefined : 'https://h.test/x/other.git';
    const outcome = await reportRun({
      ...base,
      git,
      source: 'action',
      repo: 'https://user:token@github.com/acme/web',
      analytics: analytics('https://a.test/runs'),
      env: {},
      fetch: spyFetch().fetch,
    });
    expect(outcome.status).toBe('sent');
    const repo = outcome.status === 'sent' ? outcome.event.repo : undefined;
    expect(repo?.name).not.toMatch(/token|user/);
    expect(repo?.name).toBe('x/other');
  });
});
