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
