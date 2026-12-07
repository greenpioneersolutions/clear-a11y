import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import type { RunEvent, RunEventV1 } from '@clear-a11y/core';
import { createMemoryQueue, type ScanJobPayload, type ScanJobResult } from '@clear-a11y/queue';
import request from 'supertest';
import { createApp } from './app.js';
import { loadServerConfig } from './config.js';
import { RunStore } from './storage/run-store.js';
import { capFindings, LIFECYCLE_MAX_FINDINGS } from './runs/runs.controller.js';

const TOKEN = 'test-token-0123456789';
const auth = { Authorization: `Bearer ${TOKEN}` };

function event(
  repo: string | undefined,
  findings: [string, RunEventV1['findings'][number]['tier']][],
  overrides: Partial<RunEventV1> = {},
): RunEventV1 {
  const byTier = { violation: 0, likely: 0, 'needs-review': 0 };
  for (const [, tier] of findings) byTier[tier]++;
  return {
    schemaVersion: 1,
    runId: randomUUID(),
    timestamp: '2026-12-04T10:00:00.000Z',
    tool: { name: 'clear-a11y', version: '0.1.0' },
    ...(repo ? { repo: { name: repo, commit: 'abcdef1' } } : {}),
    target: { type: 'url', pages: 3 },
    counts: { total: findings.length, byTier, bySc: { '1.1.1': findings.length } },
    findings: findings.map(([ruleId, tier], i) => ({ id: `f${i}${ruleId.length}`, ruleId, tier })),
    ...overrides,
  };
}

/** A v2 event with coverage, page hashes and retest/review/fix blocks. */
function eventV2(overrides: Partial<RunEvent> = {}): RunEvent {
  return {
    schemaVersion: 2,
    runId: randomUUID(),
    timestamp: '2026-12-05T10:00:00.000Z',
    tool: { name: 'clear-a11y', version: '0.2.0' },
    repo: { name: 'acme/v2', commit: 'abcdef1' },
    source: 'retest',
    target: { type: 'url', pages: 2 },
    coverage: { scope: 'partial', pages: ['a'.repeat(32), 'b'.repeat(32)] },
    counts: {
      total: 1,
      byTier: { violation: 1, likely: 0, 'needs-review': 0 },
      bySc: { '1.1.1': 1 },
    },
    findings: [{ id: 'f1', ruleId: 'static/image-alt', tier: 'violation', page: 1 }],
    ...overrides,
  };
}

describe('run analytics API', () => {
  let dir: string;
  let app: INestApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'clear-a11y-runs-'));
    const config = loadServerConfig({ DATA_DIR: dir, CLEAR_A11Y_TOKEN: TOKEN });
    app = await createApp(config, {
      logger: false,
      queue: createMemoryQueue<ScanJobPayload, ScanJobResult>(),
      scan: async () => {
        throw new Error('not used');
      },
    });
    await app.init();
  });
  afterAll(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('requires the bearer token for both endpoints', async () => {
    await http().post('/runs').send(event('acme/web', [])).expect(401);
    await http().get('/runs/summary').expect(401);
    await http().get('/runs/lifecycle').expect(401);
    await http()
      .get('/runs/summary')
      .set({ Authorization: 'Bearer wrong-token-xxxxxxxx' })
      .expect(401);
  });

  it('starts with an empty summary', async () => {
    const res = await http().get('/runs/summary').set(auth).expect(200);
    expect(res.body).toEqual({
      runs: 0,
      runsByRepo: [],
      topRecurringRules: [],
      findingsByTier: { violation: 0, likely: 0, 'needs-review': 0, total: 0 },
      bySource: [],
      outcomes: { retest: null, review: null, fix: null },
    });
  });

  it('stores events and summarizes runs per repo, recurring rules and tiers', async () => {
    const posts = [
      event('acme/web', [
        ['static/image-alt', 'violation'],
        ['visual/contrast', 'likely'],
      ]),
      event('acme/web', [
        ['static/image-alt', 'violation'],
        ['keyboard/focus-order-backward', 'needs-review'],
      ]),
      event('acme/app', [
        ['static/image-alt', 'violation'],
        ['visual/contrast', 'likely'],
        ['visual/contrast', 'likely'],
      ]),
      event(undefined, []),
    ];
    for (const e of posts) {
      const res = await http().post('/runs').set(auth).send(e).expect(201);
      expect(res.body).toEqual({ runId: e.runId, stored: true });
    }
    const res = await http().get('/runs/summary').set(auth).expect(200);
    expect(res.body).toEqual({
      runs: 4,
      runsByRepo: [
        { repo: 'acme/web', runs: 2, lastRunAt: '2026-12-04T10:00:00.000Z' },
        { repo: 'acme/app', runs: 1, lastRunAt: '2026-12-04T10:00:00.000Z' },
        { repo: null, runs: 1, lastRunAt: '2026-12-04T10:00:00.000Z' },
      ],
      topRecurringRules: [
        { ruleId: 'static/image-alt', runs: 3, repos: 2, findings: 3 },
        { ruleId: 'visual/contrast', runs: 2, repos: 2, findings: 3 },
        { ruleId: 'keyboard/focus-order-backward', runs: 1, repos: 1, findings: 1 },
      ],
      findingsByTier: { violation: 3, likely: 3, 'needs-review': 1, total: 7 },
      bySource: [{ source: 'cli', runs: 4 }],
      outcomes: { retest: null, review: null, fix: null },
    });
  });

  it('ignores a retried event with the same run id', async () => {
    const e = event('acme/retry', [['static/image-alt', 'violation']]);
    await http().post('/runs').set(auth).send(e).expect(201);
    const again = await http().post('/runs').set(auth).send(e).expect(200);
    expect(again.body).toEqual({ runId: e.runId, stored: false });
    const res = await http().get('/runs/summary').set(auth).expect(200);
    expect(res.body.runsByRepo).toContainEqual(
      expect.objectContaining({ repo: 'acme/retry', runs: 1 }),
    );
  });

  it('accepts v1 and v2 events and refuses a v2 event with an unknown field', async () => {
    await http().post('/runs').set(auth).send(event('acme/v1', [])).expect(201);
    const v2 = eventV2();
    const res = await http().post('/runs').set(auth).send(v2).expect(201);
    expect(res.body).toEqual({ runId: v2.runId, stored: true });
    const bad = { ...eventV2(), url: 'https://shop.test/' };
    await http().post('/runs').set(auth).send(bad).expect(400);
    const badIndex = eventV2({
      findings: [{ id: 'f1', ruleId: 'static/image-alt', tier: 'violation', page: 5 }],
    });
    await http().post('/runs').set(auth).send(badIndex).expect(400);
  });

  it('refuses events with page content or unknown fields', async () => {
    const bad = async (body: unknown) =>
      (
        await http()
          .post('/runs')
          .set(auth)
          .send(body as object)
          .expect(400)
      ).body;
    const withUrl = { ...event('acme/web', []), url: 'https://shop.test/?email=jane' };
    expect((await bad(withUrl)).message).toBe('Invalid run event.');
    const withSelector = event('acme/web', [['static/image-alt', 'violation']]);
    (withSelector.findings[0] as Record<string, unknown>)['selector'] = '#jane';
    await bad(withSelector);
    await bad({ ...event('acme/web', []), repo: { name: 'https://user:pw@github.com/a/b' } });
    await bad({ ...event('acme/web', []), runId: 'not-a-uuid' });
    await bad({});
    await http().post('/runs').set(auth).set('content-type', 'text/plain').send('hi').expect(415);
  });
});

describe('run analytics v2 API', () => {
  let dir: string;
  let app: INestApplication;
  const http = () => request(app.getHttpServer());
  const stream = { name: 'acme/life', commit: 'abcdef1' };
  const when = (timestamp: string, o: Partial<RunEvent>) =>
    eventV2({
      repo: stream,
      timestamp,
      retest: undefined,
      review: undefined,
      fix: undefined,
      ...o,
    });
  const findings = (...ids: string[]): RunEvent['findings'] =>
    ids.map((id) => ({ id, ruleId: 'static/image-alt', tier: 'violation' as const }));
  const counts = (n: number): RunEvent['counts'] => ({
    total: n,
    byTier: { violation: n, likely: 0, 'needs-review': 0 },
    bySc: { '1.1.1': n },
  });

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'clear-a11y-runs2-'));
    const config = loadServerConfig({ DATA_DIR: dir, CLEAR_A11Y_TOKEN: TOKEN });
    app = await createApp(config, {
      logger: false,
      queue: createMemoryQueue<ScanJobPayload, ScanJobResult>(),
      scan: async () => {
        throw new Error('not used');
      },
    });
    await app.init();
    const post = (e: RunEvent) => http().post('/runs').set(auth).send(e).expect(201);
    // Full run finds a, b; a later full run finds only a (b fixed); a partial run finds nothing;
    // then a full run finds b again (reopened).
    await post(
      when('2026-11-02T10:00:00.000Z', {
        source: 'cli',
        coverage: { scope: 'full' },
        counts: counts(2),
        findings: findings('a', 'b'),
      }),
    );
    await post(
      when('2026-11-03T10:00:00.000Z', {
        source: 'cli',
        coverage: { scope: 'full' },
        counts: counts(1),
        findings: findings('a'),
      }),
    );
    await post(
      when('2026-11-10T10:00:00.000Z', {
        source: 'retest',
        coverage: { scope: 'partial' },
        counts: counts(0),
        findings: [],
        retest: {
          counts: {
            resolved: 1,
            'resolved-differently': 0,
            'still-open': 0,
            changed: 0,
            'element-removed': 0,
            'not-verifiable': 0,
          },
          fixed: ['a'],
        },
        review: { confirmed: 1, rejected: 0, skipped: 0, manual: 0 },
      }),
    );
    await post(
      when('2026-11-17T10:00:00.000Z', {
        source: 'action',
        coverage: { scope: 'full' },
        counts: counts(1),
        findings: findings('b'),
        fix: { drafted: 2, kept: 1, dropped: 1, skipped: 0, error: 0 },
      }),
    );
    await post(
      eventV2({
        repo: { name: 'acme/other' },
        timestamp: '2026-11-20T10:00:00.000Z',
        source: 'watch',
      }),
    );
  });
  afterAll(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('filters the summary by repo, source and date range', async () => {
    const get = async (qs: string) =>
      (await http().get(`/runs/summary${qs}`).set(auth).expect(200)).body;
    expect((await get('')).runs).toBe(5);
    expect((await get('?repo=acme/life')).runs).toBe(4);
    expect((await get('?source=retest')).runs).toBe(1);
    expect((await get('?repo=acme/life&source=cli')).runs).toBe(2);
    // Date-only `until` includes the whole day.
    expect((await get('?until=2026-11-03')).runs).toBe(2);
    expect((await get('?until=2026-11-02')).runs).toBe(1);
    expect((await get('?since=2026-11-10&until=2026-11-17')).runs).toBe(2);
    expect((await get('?since=2026-12-01')).runs).toBe(0);
    const narrow = await get('?repo=acme/life&source=cli');
    expect(narrow.runsByRepo).toEqual([
      { repo: 'acme/life', runs: 2, lastRunAt: '2026-11-03T10:00:00.000Z' },
    ]);
    expect(narrow.topRecurringRules).toEqual([
      { ruleId: 'static/image-alt', runs: 2, repos: 1, findings: 3 },
    ]);
  });

  it('stores offset timestamps as UTC so time filters are exact', async () => {
    const offset = '2026-12-01T01:00:00+02:00'; // 2026-11-30T23:00:00.000Z
    await http()
      .post('/runs')
      .set(auth)
      .send(eventV2({ repo: { name: 'acme/offset' }, timestamp: offset }))
      .expect(201);
    await http()
      .post('/runs')
      .set(auth)
      .send(eventV2({ repo: { name: 'acme/offset' }, timestamp: '2026-11-29T12:00:00Z' }))
      .expect(201);
    const get = async (qs: string) =>
      (await http().get(`/runs/summary?repo=acme/offset${qs}`).set(auth).expect(200)).body;
    const byRepo = (await get('')).runsByRepo;
    expect(byRepo[0].lastRunAt).toBe('2026-11-30T23:00:00.000Z');
    expect((await get('&until=2026-11-30')).runs).toBe(2);
    expect((await get('&since=2026-12-01')).runs).toBe(0);
    // A UTC event without milliseconds at exactly the `until` instant is included.
    expect((await get('&until=2026-11-29T12:00:00Z')).runs).toBe(1);
  });

  it('reports runs by source and summed outcomes', async () => {
    const { body } = await http().get('/runs/summary?repo=acme/life').set(auth).expect(200);
    expect(body.bySource).toEqual([
      { source: 'cli', runs: 2 },
      { source: 'action', runs: 1 },
      { source: 'retest', runs: 1 },
    ]);
    expect(body.outcomes.retest).toMatchObject({ resolved: 1, 'still-open': 0 });
    expect(body.outcomes.review).toEqual({ confirmed: 1, rejected: 0, skipped: 0, manual: 0 });
    expect(body.outcomes.fix).toEqual({ drafted: 2, kept: 1, dropped: 1, skipped: 0, error: 0 });
    const cli = await http().get('/runs/summary?source=cli').set(auth).expect(200);
    expect(cli.body.outcomes).toEqual({ retest: null, review: null, fix: null });
  });

  it('rejects bad query parameters with 400 and issues', async () => {
    for (const qs of [
      '?repo=https://user:pw@github.com/a/b',
      '?since=yesterday',
      '?since=2026-12-05&until=2026-12-01',
      '?source=nope',
    ]) {
      const res = await http().get(`/runs/summary${qs}`).set(auth).expect(400);
      expect(res.body.issues.length).toBeGreaterThan(0);
    }
    await http().get('/runs/lifecycle?findings=some').set(auth).expect(400);
    await http().get('/runs/lifecycle?since=nope').set(auth).expect(400);
  });

  it('reports the lifecycle and a weekly trend', async () => {
    const { body } = await http().get('/runs/lifecycle?repo=acme/life').set(auth).expect(200);
    expect(body.findings).toEqual([]);
    expect(body.summary.open.total).toBe(1);
    expect(body.summary.newInWindow).toBe(2);
    expect(body.summary.fixedInWindow).toBe(2);
    expect(body.summary.reopenedInWindow).toBe(1);
    expect(body.trend).toHaveLength(3);
    expect(body.trend[0].weekStart).toBe('2026-11-02T00:00:00.000Z');
    // Week of 11-02: a and b new, b fixed. Week of 11-09: a fixed by the retest. Week of 11-16: b reopened.
    const points = body.trend.map(
      (t: { new: number; fixed: number; reopened: number; open: { total: number } }) => [
        t.new,
        t.fixed,
        t.reopened,
        t.open.total,
      ],
    );
    expect(points).toEqual([
      [2, 1, 0, 1],
      [0, 1, 0, 0],
      [0, 0, 1, 1],
    ]);
  });

  it('lists findings on request, filtered by status', async () => {
    const all = (await http().get('/runs/lifecycle?repo=acme/life&findings=all').set(auth)).body;
    expect(all.findings.map((f: { id: string }) => f.id).sort()).toEqual(['a', 'b']);
    expect(all.findingsTruncated).toBeUndefined();
    const open = (await http().get('/runs/lifecycle?repo=acme/life&findings=open').set(auth)).body;
    expect(open.findings.map((f: { id: string }) => f.id)).toEqual(['b']);
    const fixed = (await http().get('/runs/lifecycle?repo=acme/life&findings=fixed').set(auth))
      .body;
    expect(fixed.findings.map((f: { id: string }) => f.id)).toEqual(['a']);
  });

  it('applies since and until to the lifecycle window and ignores source', async () => {
    const early = (
      await http().get('/runs/lifecycle?repo=acme/life&until=2026-11-03').set(auth).expect(200)
    ).body;
    expect(early.summary.open.total).toBe(1);
    expect(early.window.until).toBe('2026-11-03T23:59:59.999Z');
    const ignored = await http()
      .get('/runs/lifecycle?repo=acme/life&source=retest')
      .set(auth)
      .expect(200);
    expect(ignored.body.summary.newInWindow).toBe(2);
  });

  it('keeps URL and repo runs apart and fixes opt-in findings only from runs with the family on', async () => {
    const repo = { name: 'acme/ai-stream' };
    const post = (e: RunEvent) => http().post('/runs').set(auth).send(e).expect(201);
    const all: RunEvent['findings'] = [
      { id: 'static1', ruleId: 'static/image-alt', tier: 'violation' },
      { id: 'judge1', ruleId: 'ai/alt-text-quality', tier: 'likely' },
      { id: 'pdf1', ruleId: 'pdf/untagged', tier: 'violation' },
    ];
    const status = async () => {
      const { body } = await http()
        .get('/runs/lifecycle?repo=acme/ai-stream&findings=all')
        .set(auth)
        .expect(200);
      return Object.fromEntries(
        (body.findings as { id: string; target: string; status: string }[]).map((f) => [
          `${f.target}:${f.id}`,
          f.status,
        ]),
      );
    };
    const urlRun = (
      timestamp: string,
      optIn: ('ai' | 'pdf' | 'persona')[] | undefined,
      findings: RunEvent['findings'],
    ) =>
      when(timestamp, {
        repo,
        source: 'cli',
        target: { type: 'url', pages: 1 },
        coverage: { scope: 'full', ...(optIn ? { optIn } : {}) },
        counts: counts(findings.length),
        findings,
      });
    await post(urlRun('2026-11-02T10:00:00.000Z', ['ai', 'pdf'], all));
    // A full repo scan of the same repo is another stream: it fixes nothing from URL scans.
    await post(
      when('2026-11-03T10:00:00.000Z', {
        repo,
        source: 'cli',
        target: { type: 'repo', pages: 0 },
        coverage: { scope: 'full', optIn: ['ai', 'pdf'] },
        counts: counts(0),
        findings: [],
      }),
    );
    expect(await status()).toEqual({
      'url:static1': 'open',
      'url:judge1': 'open',
      'url:pdf1': 'open',
    });
    // A full URL run with no opt-in family fixes only the deterministic finding.
    await post(urlRun('2026-11-04T10:00:00.000Z', undefined, []));
    expect(await status()).toEqual({
      'url:static1': 'fixed',
      'url:judge1': 'open',
      'url:pdf1': 'open',
    });
    // PDF checks on, AI off: the PDF finding is fixed, the AI-judge one stays open.
    await post(urlRun('2026-11-05T10:00:00.000Z', ['pdf'], []));
    expect(await status()).toEqual({
      'url:static1': 'fixed',
      'url:judge1': 'open',
      'url:pdf1': 'fixed',
    });
    await post(urlRun('2026-11-06T10:00:00.000Z', ['ai'], []));
    expect(await status()).toEqual({
      'url:static1': 'fixed',
      'url:judge1': 'fixed',
      'url:pdf1': 'fixed',
    });
  });

  it('refuses an event with an unknown or repeated opt-in family', async () => {
    const event = (optIn: unknown) => {
      const e = eventV2();
      return { ...e, coverage: { ...e.coverage, optIn } };
    };
    await http()
      .post('/runs')
      .set(auth)
      .send(event(['ai', 'persona']))
      .expect(201);
    await http()
      .post('/runs')
      .set(auth)
      .send(event(['voice']))
      .expect(400);
    await http()
      .post('/runs')
      .set(auth)
      .send(event(['ai', 'ai']))
      .expect(400);
  });
});

describe('capFindings', () => {
  it('keeps everything at or under the cap', () => {
    expect(capFindings([1, 2, 3], 3)).toEqual({ findings: [1, 2, 3], truncated: false });
  });
  it('cuts to the cap and flags truncation', () => {
    expect(capFindings([1, 2, 3, 4], 3)).toEqual({ findings: [1, 2, 3], truncated: true });
  });
  it('defaults to the exported lifecycle cap', () => {
    expect(LIFECYCLE_MAX_FINDINGS).toBe(5000);
    const big = Array.from({ length: LIFECYCLE_MAX_FINDINGS + 1 }, (_, i) => i);
    const out = capFindings(big);
    expect(out.findings).toHaveLength(LIFECYCLE_MAX_FINDINGS);
    expect(out.truncated).toBe(true);
  });
});

describe('RunStore', () => {
  it('keeps its data across reopen and ranks recurring rules by runs, then findings', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'clear-a11y-runstore-'));
    try {
      const path = join(dir, 'nested', 'analytics.db');
      const store = await RunStore.open(path);
      store.add(
        event('a', [
          ['r/one', 'likely'],
          ['r/two', 'likely'],
          ['r/two', 'likely'],
        ]),
      );
      store.add(event('b', [['r/one', 'likely']]));
      store.close();
      const reopened = await RunStore.open(path);
      const ranked = reopened.summary().topRecurringRules.map((r) => r.ruleId);
      expect(ranked).toEqual(['r/one', 'r/two']);
      reopened.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('returns at most 10 recurring rules', async () => {
    const store = await RunStore.open(':memory:');
    store.add(
      event(
        'a',
        Array.from(
          { length: 15 },
          (_, i) => [`rule/r${String(i).padStart(2, '0')}`, 'likely'] as [string, 'likely'],
        ),
      ),
    );
    expect(store.summary().topRecurringRules).toHaveLength(10);
    store.close();
  });
});

describe('run analytics deletion API', () => {
  let dir: string;
  let app: INestApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'clear-a11y-runs-del-'));
    const config = loadServerConfig({ DATA_DIR: dir, CLEAR_A11Y_TOKEN: TOKEN });
    app = await createApp(config, {
      logger: false,
      queue: createMemoryQueue<ScanJobPayload, ScanJobResult>(),
      scan: async () => {
        throw new Error('not used');
      },
    });
    await app.init();
  });
  afterAll(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const post = (e: RunEvent) => http().post('/runs').set(auth).send(e).expect(201);
  const runsCount = async () =>
    ((await http().get('/runs/summary').set(auth).expect(200)).body as { runs: number }).runs;

  it('requires the bearer token', async () => {
    await http().delete('/runs?repo=acme/web').expect(401);
    await http().delete(`/runs/${randomUUID()}`).expect(401);
  });

  it('deletes one run by id and answers 404 for an unknown id', async () => {
    const e = eventV2({ repo: { name: 'acme/del-one', commit: 'abcdef1' } });
    await post(e);
    const res = await http().delete(`/runs/${e.runId}`).set(auth).expect(200);
    expect(res.body).toEqual({ deleted: 1 });
    await http().delete(`/runs/${e.runId}`).set(auth).expect(404);
    await http().delete(`/runs/${randomUUID()}`).set(auth).expect(404);
  });

  it('refuses a bulk delete with no filter', async () => {
    const before = await runsCount();
    await http().delete('/runs').set(auth).expect(400);
    expect(await runsCount()).toBe(before);
  });

  it('refuses an invalid repo or date', async () => {
    await http().delete('/runs?repo=not%20a%20repo').set(auth).expect(400);
    await http().delete('/runs?before=yesterday').set(auth).expect(400);
  });

  it('deletes by repo, and by repo with a date-only before (start of that UTC day)', async () => {
    const repo = { name: 'acme/del-many', commit: 'abcdef1' };
    await post(eventV2({ repo, timestamp: '2026-03-01T10:00:00.000Z' }));
    await post(eventV2({ repo, timestamp: '2026-03-02T10:00:00.000Z' }));
    await post(eventV2({ repo, timestamp: '2026-03-03T10:00:00.000Z' }));
    const part = await http()
      .delete('/runs?repo=acme/del-many&before=2026-03-02')
      .set(auth)
      .expect(200);
    expect(part.body).toEqual({ deleted: 1 });
    const rest = await http().delete('/runs?repo=acme/del-many').set(auth).expect(200);
    expect(rest.body).toEqual({ deleted: 2 });
  });

  it('deletes by before alone with an ISO datetime', async () => {
    await post(
      eventV2({
        repo: { name: 'acme/del-old', commit: 'abcdef1' },
        timestamp: '2020-01-01T00:00:00.000Z',
      }),
    );
    const res = await http().delete('/runs?before=2021-01-01T00:00:00.000Z').set(auth).expect(200);
    expect(res.body).toEqual({ deleted: 1 });
  });
});

describe('run analytics export API', () => {
  let dir: string;
  let app: INestApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'clear-a11y-runs-export-'));
    const config = loadServerConfig({ DATA_DIR: dir, CLEAR_A11Y_TOKEN: TOKEN });
    app = await createApp(config, {
      logger: false,
      queue: createMemoryQueue<ScanJobPayload, ScanJobResult>(),
      scan: async () => {
        throw new Error('not used');
      },
    });
    await app.init();
    const post = (e: RunEvent) => http().post('/runs').set(auth).send(e).expect(201);
    // acme/exp: finding `a` seen on day 1, gone from the full run on day 2 (fixed).
    // other/exp: one run from a different source, with a repo name that needs no quoting.
    await post(
      eventV2({
        runId: '00000000-0000-4000-8000-000000000001',
        repo: { name: 'acme/exp', commit: 'abc1234' },
        source: 'cli',
        timestamp: '2026-10-01T10:00:00.000Z',
        coverage: { scope: 'full' },
        findings: [{ id: 'a', ruleId: 'static/image-alt', tier: 'violation' }],
      }),
    );
    await post(
      eventV2({
        runId: '00000000-0000-4000-8000-000000000002',
        repo: { name: 'acme/exp', commit: 'def5678' },
        source: 'cli',
        timestamp: '2026-10-02T10:00:00.000Z',
        coverage: { scope: 'full' },
        counts: { total: 0, byTier: { violation: 0, likely: 0, 'needs-review': 0 }, bySc: {} },
        findings: [],
      }),
    );
    await post(
      eventV2({
        runId: '00000000-0000-4000-8000-000000000003',
        repo: { name: 'other/exp', commit: 'abc1234' },
        source: 'action',
        timestamp: '2026-10-03T10:00:00.000Z',
      }),
    );
  });
  afterAll(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('requires the bearer token', async () => {
    await http().get('/runs/export').expect(401);
  });

  it('exports runs as JSON by default, oldest first', async () => {
    const { body } = await http().get('/runs/export').set(auth).expect(200);
    expect(body.map((r: { run_id: string }) => r.run_id)).toEqual([
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002',
      '00000000-0000-4000-8000-000000000003',
    ]);
    expect(body[0]).toEqual({
      run_id: '00000000-0000-4000-8000-000000000001',
      timestamp: '2026-10-01T10:00:00.000Z',
      repo: 'acme/exp',
      commit: 'abc1234',
      source: 'cli',
      scope: 'full',
      target_type: 'url',
      pages: 2,
      total: 1,
      violation: 1,
      likely: 0,
      needs_review: 0,
      truncated: 0,
    });
  });

  it('exports runs as CSV with the right headers and a header row', async () => {
    const res = await http().get('/runs/export?format=csv&kind=runs').set(auth).expect(200);
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.headers['content-disposition']).toBe('attachment; filename="clear-a11y-runs.csv"');
    const lines = res.text.split('\r\n');
    expect(lines[0]).toBe(
      'run_id,timestamp,repo,commit,source,scope,target_type,pages,total,violation,likely,needs_review,truncated',
    );
    expect(lines[1]).toBe(
      '00000000-0000-4000-8000-000000000001,2026-10-01T10:00:00.000Z,acme/exp,abc1234,cli,full,url,2,1,1,0,0,0',
    );
    expect(lines).toHaveLength(5); // header, 3 rows, trailing empty after the final CRLF
  });

  it('applies repo, source, since and until to runs', async () => {
    const ids = async (qs: string) =>
      (
        (await http().get(`/runs/export?${qs}`).set(auth).expect(200)).body as { run_id: string }[]
      ).map((r) => r.run_id);
    expect(await ids('repo=acme/exp')).toEqual([
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002',
    ]);
    expect(await ids('source=action')).toEqual(['00000000-0000-4000-8000-000000000003']);
    expect(await ids('since=2026-10-02')).toEqual([
      '00000000-0000-4000-8000-000000000002',
      '00000000-0000-4000-8000-000000000003',
    ]);
    expect(await ids('until=2026-10-02')).toEqual([
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002',
    ]);
  });

  it('exports the finding lifecycle as JSON', async () => {
    const { body } = await http()
      .get('/runs/export?kind=findings&repo=acme/exp')
      .set(auth)
      .expect(200);
    expect(body).toEqual([
      {
        repo: 'acme/exp',
        target: 'url',
        id: 'a',
        rule_id: 'static/image-alt',
        tier: 'violation',
        status: 'fixed',
        first_seen: '2026-10-01T10:00:00.000Z',
        last_seen: '2026-10-01T10:00:00.000Z',
        fixed_at: '2026-10-02T10:00:00.000Z',
        time_to_fix_ms: 86_400_000,
        reopened: 0,
      },
    ]);
  });

  it('exports the finding lifecycle as CSV; the source filter does not apply', async () => {
    const res = await http()
      .get('/runs/export?kind=findings&format=csv&repo=acme/exp&source=action')
      .set(auth)
      .expect(200);
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.text.split('\r\n').slice(0, 2)).toEqual([
      'repo,target,id,rule_id,tier,status,first_seen,last_seen,fixed_at,time_to_fix_ms,reopened',
      'acme/exp,url,a,static/image-alt,violation,fixed,2026-10-01T10:00:00.000Z,2026-10-01T10:00:00.000Z,2026-10-02T10:00:00.000Z,86400000,0',
    ]);
  });

  it('writes an empty cell for a null repo or fixed_at', async () => {
    const res = await http()
      .get('/runs/export?kind=findings&format=csv&repo=other/exp')
      .set(auth)
      .expect(200);
    const row = res.text.split('\r\n')[1] ?? '';
    expect(row).toMatch(/,open,[^,]+,[^,]+,,,0$/);
  });

  it('refuses a bad format, kind, repo or date with a 400', async () => {
    for (const qs of ['format=xml', 'kind=pages', 'repo=not%20a%20repo', 'since=nope']) {
      const res = await http().get(`/runs/export?${qs}`).set(auth).expect(400);
      expect(res.body.issues.length).toBeGreaterThan(0);
    }
  });
});
