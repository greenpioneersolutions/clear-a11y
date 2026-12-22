import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { RunEvent } from '@clear-a11y/core';
import { RunStore } from './run-store.js';

const HASH_A = 'a'.repeat(32);
const HASH_B = 'b'.repeat(32);

function v2(overrides: Partial<RunEvent> = {}): RunEvent {
  return {
    schemaVersion: 2,
    runId: randomUUID(),
    timestamp: '2026-12-05T10:00:00.000Z',
    tool: { name: 'clear-a11y', version: '0.2.0' },
    repo: { name: 'acme/web', commit: 'abcdef1' },
    source: 'retest',
    target: { type: 'url', pages: 2 },
    coverage: { scope: 'full', pages: [HASH_A, HASH_B] },
    counts: {
      total: 2,
      byTier: { violation: 1, likely: 1, 'needs-review': 0 },
      bySc: { '1.1.1': 2 },
    },
    findings: [
      { id: 'f1', ruleId: 'static/image-alt', tier: 'violation', page: 1 },
      { id: 'f2', ruleId: 'visual/contrast', tier: 'likely' },
    ],
    retest: {
      counts: {
        resolved: 1,
        'resolved-differently': 0,
        'still-open': 1,
        changed: 0,
        'element-removed': 0,
        'not-verifiable': 0,
      },
      fixed: ['old1', 'old2'],
    },
    review: { confirmed: 1, rejected: 2, skipped: 3, manual: 4 },
    fix: { drafted: 1, kept: 2, dropped: 3, skipped: 4, error: 5 },
    ...overrides,
  };
}

const V1_SCHEMA = `
CREATE TABLE runs (
  run_id TEXT PRIMARY KEY, received_at TEXT NOT NULL, timestamp TEXT NOT NULL,
  tool_version TEXT NOT NULL, repo TEXT, git_commit TEXT, target_type TEXT NOT NULL,
  pages INTEGER NOT NULL, total INTEGER NOT NULL, violation INTEGER NOT NULL,
  likely INTEGER NOT NULL, needs_review INTEGER NOT NULL, by_sc TEXT NOT NULL,
  truncated INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX runs_repo ON runs (repo);
CREATE TABLE run_findings (
  run_id TEXT NOT NULL REFERENCES runs (run_id) ON DELETE CASCADE,
  finding_id TEXT NOT NULL, rule_id TEXT NOT NULL, tier TEXT NOT NULL,
  PRIMARY KEY (run_id, finding_id)
);
CREATE INDEX run_findings_rule ON run_findings (rule_id);
PRAGMA user_version = 1;
`;

describe('RunStore v2', () => {
  it('migrates a v1 database and keeps its rows as cli/partial', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'clear-a11y-migrate-'));
    try {
      const path = join(dir, 'analytics.db');
      const old = new DatabaseSync(path);
      old.exec(V1_SCHEMA);
      old
        .prepare(
          `INSERT INTO runs VALUES ('r1','2026-12-01T00:00:00Z','2026-12-01T00:00:00Z','0.1.0','acme/old',NULL,'url',1,1,1,0,0,'{}',0)`,
        )
        .run();
      old
        .prepare(`INSERT INTO run_findings VALUES ('r1','f1','static/image-alt','violation')`)
        .run();
      old
        .prepare(
          `INSERT INTO runs VALUES ('r2','2026-12-01T00:00:00Z','2026-12-01T01:00:00+02:00','0.1.0','acme/old',NULL,'url',1,0,0,0,0,'{}',0)`,
        )
        .run();
      old.close();

      const store = await RunStore.open(path);
      const runs = store.lifecycleRuns({});
      expect(runs).toHaveLength(2);
      // The offset v1 row is normalized to UTC with milliseconds (and sorts first).
      expect(runs[0]?.timestamp).toBe('2026-11-30T23:00:00.000Z');
      expect(runs[1]?.timestamp).toBe('2026-12-01T00:00:00.000Z');
      expect(runs[1]).toMatchObject({
        runId: 'r1',
        repo: 'acme/old',
        target: 'url',
        source: 'cli',
        scope: 'partial',
        truncated: false,
        findings: [{ id: 'f1', ruleId: 'static/image-alt', tier: 'violation' }],
      });
      // v1 events never listed opt-in families.
      expect(runs[1]).not.toHaveProperty('optIn');
      expect(store.summary().runs).toBe(2);
      // The migrated table takes v2 events with coverage.optIn.
      expect(
        store.add(v2({ coverage: { scope: 'full', optIn: ['ai', 'pdf'] }, findings: [] })),
      ).toBe(true);
      expect(store.lifecycleRuns({}).at(-1)?.optIn).toEqual(['ai', 'pdf']);
      store.close();

      const check = new DatabaseSync(path);
      expect(
        (check.prepare('PRAGMA user_version').get() as { user_version: number }).user_version,
      ).toBe(3);
      check.close();
      // Reopening a migrated database is a no-op.
      (await RunStore.open(path)).close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('stores timestamps as UTC with milliseconds', async () => {
    const store = await RunStore.open(':memory:');
    store.add(v2({ timestamp: '2026-12-01T01:00:00+02:00' }));
    store.add(v2({ timestamp: '2026-12-01T00:00:00Z' }));
    expect(store.lifecycleRuns({}).map((r) => r.timestamp)).toEqual([
      '2026-11-30T23:00:00.000Z',
      '2026-12-01T00:00:00.000Z',
    ]);
    store.close();
  });

  it('refuses a database newer than the supported schema', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'clear-a11y-newer-'));
    try {
      const path = join(dir, 'analytics.db');
      const db = new DatabaseSync(path);
      db.exec('PRAGMA user_version = 4');
      db.close();
      await expect(RunStore.open(path)).rejects.toThrow(/newer server/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('round-trips source, scope, page hashes, finding pages and retest/review/fix blocks', async () => {
    const store = await RunStore.open(':memory:');
    const e = v2();
    expect(store.add(e)).toBe(true);
    const [run] = store.lifecycleRuns({});
    expect(run).toEqual({
      runId: e.runId,
      repo: 'acme/web',
      target: 'url',
      timestamp: e.timestamp,
      source: 'retest',
      scope: 'full',
      truncated: false,
      pages: [HASH_A, HASH_B],
      findings: [
        { id: 'f1', ruleId: 'static/image-alt', tier: 'violation', page: HASH_B },
        { id: 'f2', ruleId: 'visual/contrast', tier: 'likely' },
      ],
      retestFixed: ['old1', 'old2'],
    });
    store.close();
  });

  it('stores the target type and coverage.optIn (families, empty or not given)', async () => {
    const store = await RunStore.open(':memory:');
    const at = (timestamp: string, o: Partial<RunEvent>) =>
      v2({ timestamp, findings: [], retest: undefined, ...o });
    store.add(
      at('2026-12-01T00:00:00.000Z', {
        target: { type: 'repo', pages: 0 },
        coverage: { scope: 'full', optIn: ['ai', 'persona'] },
      }),
    );
    store.add(at('2026-12-02T00:00:00.000Z', { coverage: { scope: 'full', optIn: [] } }));
    store.add(at('2026-12-03T00:00:00.000Z', { coverage: { scope: 'full' } }));
    const runs = store.lifecycleRuns({});
    expect(runs.map((r) => [r.target, r.optIn])).toEqual([
      ['repo', ['ai', 'persona']],
      ['url', []],
      ['url', undefined],
    ]);
    expect(runs[2]).not.toHaveProperty('optIn');
    store.close();
  });

  it('round-trips coverage.unchecked with page indexes stored as hashes (ADR 0026 Amendment 2)', async () => {
    const store = await RunStore.open(':memory:');
    const e = v2({
      coverage: {
        scope: 'full',
        pages: [HASH_A, HASH_B],
        unchecked: [{ ruleId: 'at/page-language-mismatch', page: 1 }, { ruleId: 'at/other-rule' }],
      },
    });
    expect(store.add(e)).toBe(true);
    // An empty list is stored as none, like an event without it.
    store.add(
      v2({
        timestamp: '2026-12-06T10:00:00.000Z',
        coverage: { scope: 'full', unchecked: [] },
        findings: [],
      }),
    );
    const [run, empty] = store.lifecycleRuns({});
    expect(run?.unchecked).toEqual([
      { ruleId: 'at/page-language-mismatch', page: HASH_B },
      { ruleId: 'at/other-rule' },
    ]);
    expect(run?.pages).toEqual([HASH_A, HASH_B]);
    expect(empty).not.toHaveProperty('unchecked');
    store.close();
  });

  it('migrates a v2 database: older runs have no unchecked list and keep working', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'clear-a11y-migrate-v2-'));
    try {
      const path = join(dir, 'analytics.db');
      // A database as a v2 server left it: every v2 column, no `unchecked`.
      const old = new DatabaseSync(path);
      old.exec(V1_SCHEMA.replace('PRAGMA user_version = 1;', ''));
      old.exec(`
ALTER TABLE runs ADD COLUMN source TEXT NOT NULL DEFAULT 'cli';
ALTER TABLE runs ADD COLUMN scope TEXT NOT NULL DEFAULT 'partial';
ALTER TABLE runs ADD COLUMN page_hashes TEXT;
ALTER TABLE runs ADD COLUMN retest TEXT;
ALTER TABLE runs ADD COLUMN review TEXT;
ALTER TABLE runs ADD COLUMN fix TEXT;
ALTER TABLE runs ADD COLUMN opt_in TEXT;
ALTER TABLE run_findings ADD COLUMN page_hash TEXT;
PRAGMA user_version = 2;
`);
      old
        .prepare(
          `INSERT INTO runs (run_id, received_at, timestamp, tool_version, repo, git_commit,
             target_type, pages, total, violation, likely, needs_review, by_sc, truncated,
             source, scope, page_hashes)
           VALUES ('r1','2026-12-01T00:00:00.000Z','2026-12-01T00:00:00.000Z','0.2.0','acme/web',
             NULL,'url',1,1,0,0,1,'{}',0,'cli','full',?)`,
        )
        .run(JSON.stringify([HASH_A]));
      old
        .prepare(
          `INSERT INTO run_findings VALUES ('r1','f1','at/page-language-mismatch','needs-review',?)`,
        )
        .run(HASH_A);
      old.close();

      const store = await RunStore.open(path);
      const [before] = store.lifecycleRuns({});
      expect(before).toMatchObject({ runId: 'r1', scope: 'full', pages: [HASH_A] });
      expect(before).not.toHaveProperty('unchecked');
      // The migrated table takes events with the list.
      expect(
        store.add(
          v2({
            timestamp: '2026-12-02T00:00:00.000Z',
            source: 'cli',
            coverage: {
              scope: 'full',
              pages: [HASH_A],
              unchecked: [{ ruleId: 'at/page-language-mismatch', page: 0 }],
            },
            findings: [],
            retest: undefined,
          }),
        ),
      ).toBe(true);
      expect(store.lifecycleRuns({}).at(-1)?.unchecked).toEqual([
        { ruleId: 'at/page-language-mismatch', page: HASH_A },
      ]);
      store.close();

      const check = new DatabaseSync(path);
      expect(
        (check.prepare('PRAGMA user_version').get() as { user_version: number }).user_version,
      ).toBe(3);
      check.close();
      (await RunStore.open(path)).close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('drops malformed stored unchecked entries, and a malformed page claims less', async () => {
    const store = await RunStore.open(':memory:');
    const e = v2({ findings: [], retest: undefined });
    store.add(e);
    const db = (store as unknown as { db: DatabaseSync }).db;
    db.prepare('UPDATE runs SET unchecked = ? WHERE run_id = ?').run(
      JSON.stringify([
        { ruleId: 'at/a', page: 3 },
        { page: HASH_A },
        'x',
        null,
        { ruleId: 'at/b' },
      ]),
      e.runId,
    );
    expect(store.lifecycleRuns({})[0]?.unchecked).toEqual([{ ruleId: 'at/a' }, { ruleId: 'at/b' }]);
    db.prepare('UPDATE runs SET unchecked = ? WHERE run_id = ?').run('not json', e.runId);
    expect(store.lifecycleRuns({})[0]?.unchecked).toEqual([]);
    store.close();
  });

  it('stores the review and fix blocks as JSON', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'clear-a11y-blocks-'));
    try {
      const path = join(dir, 'analytics.db');
      const store = await RunStore.open(path);
      store.add(v2());
      store.close();
      const db = new DatabaseSync(path);
      const row = db.prepare('SELECT review, fix FROM runs').get() as {
        review: string;
        fix: string;
      };
      expect(JSON.parse(row.review)).toEqual({ confirmed: 1, rejected: 2, skipped: 3, manual: 4 });
      expect(JSON.parse(row.fix)).toEqual({
        drafted: 1,
        kept: 2,
        dropped: 3,
        skipped: 4,
        error: 5,
      });
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('lifecycleRuns returns oldest first and filters by repo and until', async () => {
    const store = await RunStore.open(':memory:');
    const at = (timestamp: string, name: string) =>
      v2({ timestamp, repo: { name }, retest: undefined, review: undefined, fix: undefined });
    const late = at('2026-12-03T00:00:00.000Z', 'acme/web');
    const early = at('2026-12-01T00:00:00.000Z', 'acme/web');
    const other = at('2026-12-02T00:00:00.000Z', 'acme/other');
    for (const e of [late, early, other]) store.add(e);
    expect(store.lifecycleRuns({}).map((r) => r.runId)).toEqual([
      early.runId,
      other.runId,
      late.runId,
    ]);
    expect(store.lifecycleRuns({ repo: 'acme/web' }).map((r) => r.runId)).toEqual([
      early.runId,
      late.runId,
    ]);
    expect(store.lifecycleRuns({ until: '2026-12-02T00:00:00.000Z' }).map((r) => r.runId)).toEqual([
      early.runId,
      other.runId,
    ]);
    expect(
      store.lifecycleRuns({ repo: 'acme/web', until: '2026-12-02T00:00:00.000Z' }),
    ).toHaveLength(1);
    expect(store.lifecycleRuns({ repo: 'nope' })).toEqual([]);
    expect(store.lifecycleRuns({})[0]?.retestFixed).toBeUndefined();
    store.close();
  });

  it('deleting a run cascades to its findings', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'clear-a11y-cascade-'));
    try {
      const path = join(dir, 'analytics.db');
      const store = await RunStore.open(path);
      const e = v2();
      store.add(e);
      const db = (store as unknown as { db: DatabaseSync }).db;
      db.prepare('DELETE FROM runs WHERE run_id = ?').run(e.runId);
      const row = db.prepare('SELECT COUNT(*) AS n FROM run_findings').get() as { n: number };
      expect(Number(row.n)).toBe(0);
      store.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('opening an already-migrated v2 database twice in a row works', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'clear-a11y-twice-'));
    try {
      const path = join(dir, 'analytics.db');
      const old = new DatabaseSync(path);
      old.exec(V1_SCHEMA);
      old.close();
      const [one, two] = [await RunStore.open(path), await RunStore.open(path)];
      one.close();
      two.close();
      (await RunStore.open(path)).close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('summary applies the same filter to every query and sums outcomes', async () => {
    const store = await RunStore.open(':memory:');
    const at = (timestamp: string, o: Partial<RunEvent>) => v2({ timestamp, ...o });
    store.add(at('2026-12-01T10:00:00.000Z', { repo: { name: 'a/one' }, source: 'cli' }));
    store.add(at('2026-12-02T10:00:00.000Z', { repo: { name: 'a/one' }, source: 'retest' }));
    store.add(
      at('2026-12-03T10:00:00.000Z', {
        repo: { name: 'a/two' },
        source: 'retest',
        retest: undefined,
        review: undefined,
        fix: undefined,
      }),
    );
    const all = store.summary();
    expect(all.runs).toBe(3);
    expect(all.bySource).toEqual([
      { source: 'retest', runs: 2 },
      { source: 'cli', runs: 1 },
    ]);
    expect(all.outcomes.review).toEqual({ confirmed: 2, rejected: 4, skipped: 6, manual: 8 });
    expect(all.outcomes.retest).toMatchObject({ resolved: 2, 'still-open': 2 });
    const one = store.summary({ repo: 'a/one', source: 'retest' });
    expect(one.runs).toBe(1);
    expect(one.topRecurringRules).toEqual([
      { ruleId: 'static/image-alt', runs: 1, repos: 1, findings: 1 },
      { ruleId: 'visual/contrast', runs: 1, repos: 1, findings: 1 },
    ]);
    expect(one.findingsByTier.total).toBe(2);
    const window = store.summary({
      since: '2026-12-02T00:00:00.000Z',
      until: '2026-12-02T23:59:59.999Z',
    });
    expect(window.runs).toBe(1);
    expect(window.runsByRepo).toHaveLength(1);
    const none = store.summary({ repo: 'a/two' });
    expect(none.outcomes).toEqual({ retest: null, review: null, fix: null });
    store.close();
  });
});

describe('RunStore retention and deletion', () => {
  const at = (timestamp: string, o: Partial<RunEvent> = {}) =>
    v2({ timestamp, runId: randomUUID(), ...o });

  async function seeded() {
    const store = await RunStore.open(':memory:');
    const old1 = at('2026-01-01T00:00:00.000Z');
    const old2 = at('2026-01-02T00:00:00.000Z', {
      repo: { name: 'acme/other', commit: 'abcdef1' },
    });
    const fresh = at('2026-12-01T00:00:00.000Z');
    for (const e of [old1, old2, fresh]) store.add(e);
    return { store, old1, old2, fresh };
  }
  const findingCount = (store: RunStore) =>
    (store as unknown as { db: DatabaseSync }).db
      .prepare('SELECT COUNT(*) AS n FROM run_findings')
      .get() as { n: number };

  it('prunes runs older than the cutoff, with their findings', async () => {
    const { store } = await seeded();
    expect(findingCount(store).n).toBe(6);
    expect(store.prune(new Date('2026-06-01T00:00:00.000Z'))).toBe(2);
    expect(store.summary().runs).toBe(1);
    expect(findingCount(store).n).toBe(2);
    expect(store.prune(new Date('2026-06-01T00:00:00.000Z'))).toBe(0);
    store.close();
  });

  it('keeps a run exactly at the cutoff', async () => {
    const { store } = await seeded();
    expect(store.prune(new Date('2026-01-01T00:00:00.000Z'))).toBe(0);
    store.close();
  });

  it('deletes by run id', async () => {
    const { store, old1 } = await seeded();
    expect(store.delete({ runId: old1.runId })).toBe(1);
    expect(store.delete({ runId: old1.runId })).toBe(0);
    expect(store.summary().runs).toBe(2);
    expect(findingCount(store).n).toBe(4);
    store.close();
  });

  it('deletes by repo, by before, and by both', async () => {
    const a = await seeded();
    expect(a.store.delete({ repo: 'acme/web' })).toBe(2);
    expect(a.store.summary().runs).toBe(1);
    a.store.close();

    const b = await seeded();
    expect(b.store.delete({ before: '2026-06-01T00:00:00.000Z' })).toBe(2);
    expect(b.store.summary().runs).toBe(1);
    b.store.close();

    const c = await seeded();
    expect(c.store.delete({ repo: 'acme/web', before: '2026-06-01T00:00:00.000Z' })).toBe(1);
    expect(c.store.summary().runs).toBe(2);
    c.store.close();
  });

  it('deletes nothing without a filter', async () => {
    const { store } = await seeded();
    expect(store.delete({})).toBe(0);
    expect(store.summary().runs).toBe(3);
    store.close();
  });
});
