import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { CalibrationAnswer } from '../shared/api-types.js';
import {
  createJsonCalibrationStore,
  createSqliteCalibrationStore,
  toCalibrationExport,
  type CalibrationStore,
} from './calibration.js';

const answer = (over: Partial<CalibrationAnswer> = {}): CalibrationAnswer => ({
  findingId: 'f1',
  scanId: '00000000-0000-4000-8000-000000000000',
  ruleId: 'keyboard/skip-link-missing',
  engine: 'engine-keyboard',
  wcag: ['2.4.1'],
  tierAtTime: 'needs-review',
  confidence: 0.5,
  answer: 'yes',
  answeredAt: '2026-10-31T10:00:00.000Z',
  appVersion: '0.0.0',
  ...over,
});

const stores: Record<string, (dir: string) => Promise<CalibrationStore>> = {
  sqlite: (dir) => createSqliteCalibrationStore(join(dir, 'clear-a11y.db')),
  json: async (dir) => createJsonCalibrationStore(join(dir, 'calibration.json')),
};

describe.each(Object.keys(stores))('%s calibration store', (kind) => {
  it('saves, replaces by finding id, lists in answer order and persists', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-cal-'));
    const open = stores[kind] as (dir: string) => Promise<CalibrationStore>;
    const store = await open(dir);
    await store.save(answer());
    await store.save(
      answer({ findingId: 'f2', answer: 'skip', answeredAt: '2026-10-31T10:01:00.000Z' }),
    );
    await store.save(
      answer({ answer: 'no', note: 'Footer has one.', answeredAt: '2026-10-31T10:02:00.000Z' }),
    );
    expect((await store.get('f1'))?.answer).toBe('no');
    expect((await store.list()).map((a) => a.findingId)).toEqual(['f2', 'f1']);
    await store.close();

    const reopened = await open(dir);
    expect(await reopened.list()).toEqual([
      answer({ findingId: 'f2', answer: 'skip', answeredAt: '2026-10-31T10:01:00.000Z' }),
      answer({ answer: 'no', note: 'Footer has one.', answeredAt: '2026-10-31T10:02:00.000Z' }),
    ]);
    await expect(reopened.save(answer({ answer: 'maybe' as 'yes' }))).rejects.toThrow();
    // Live review rows carry the verdict too.
    await reopened.save(answer({ findingId: 'f3', answer: 'no', verdict: 'confirmed' }));
    expect(await reopened.get('f3')).toEqual(
      answer({ findingId: 'f3', answer: 'no', verdict: 'confirmed' }),
    );
    await reopened.close();
  });

  it('keeps the group marker and drops exactly the answer a live review withdrew', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-cal-'));
    const open = stores[kind] as (dir: string) => Promise<CalibrationStore>;
    const store = await open(dir);
    const applied = answer({
      answer: 'no',
      verdict: 'confirmed',
      appliedFromGroup: 'static/button-name|button.icon-btn',
    });
    await store.save(applied);
    expect(await store.get('f1')).toEqual(applied);
    // Another scan's answer, or a newer answer for the same finding, is never dropped.
    expect(
      await store.withdraw({ ...applied, scanId: '11111111-1111-4111-8111-111111111111' }),
    ).toBe(false);
    expect(await store.withdraw({ ...applied, answeredAt: '2026-10-31T09:00:00.000Z' })).toBe(
      false,
    );
    expect(await store.get('f1')).toEqual(applied);
    expect(await store.withdraw(applied)).toBe(true);
    expect(await store.get('f1')).toBeUndefined();
    expect(await store.withdraw(applied)).toBe(false);
    await store.close();
    const reopened = await open(dir);
    expect(await reopened.list()).toEqual([]);
    await reopened.close();
  });
});

describe('calibration_answers table', () => {
  it('has the documented columns', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-cal-'));
    const path = join(dir, 'clear-a11y.db');
    const store = await createSqliteCalibrationStore(path);
    await store.save(answer());
    await store.close();
    const db = new DatabaseSync(path);
    const cols = (
      db.prepare('PRAGMA table_info(calibration_answers)').all() as { name: string }[]
    ).map((c) => c.name);
    db.close();
    expect(cols).toEqual([
      'finding_id',
      'scan_id',
      'rule_id',
      'engine',
      'wcag',
      'tier_at_time',
      'confidence',
      'answer',
      'verdict',
      'note',
      'answered_at',
      'app_version',
      'applied_from_group',
    ]);
  });

  it('adds the verdict and group columns to a database made before live review, keeping its rows', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-cal-'));
    const path = join(dir, 'clear-a11y.db');
    const old = new DatabaseSync(path);
    old.exec(`CREATE TABLE calibration_answers (
      finding_id TEXT PRIMARY KEY, scan_id TEXT NOT NULL, rule_id TEXT NOT NULL, engine TEXT NOT NULL,
      wcag TEXT NOT NULL, tier_at_time TEXT NOT NULL, confidence REAL NOT NULL, answer TEXT NOT NULL,
      note TEXT, answered_at TEXT NOT NULL, app_version TEXT NOT NULL)`);
    old
      .prepare('INSERT INTO calibration_answers VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(
        'f1',
        '00000000-0000-4000-8000-000000000000',
        'keyboard/skip-link-missing',
        'engine-keyboard',
        '["2.4.1"]',
        'needs-review',
        0.5,
        'yes',
        null,
        '2026-10-31T10:00:00.000Z',
        '0.0.0',
      );
    old.close();

    const store = await createSqliteCalibrationStore(path);
    expect(await store.list()).toEqual([answer()]);
    await store.save(answer({ findingId: 'f2', answer: 'no', verdict: 'confirmed' }));
    expect((await store.get('f2'))?.verdict).toBe('confirmed');
    await store.save(answer({ findingId: 'f3', answer: 'no', appliedFromGroup: 'k1' }));
    expect((await store.get('f3'))?.appliedFromGroup).toBe('k1');
    await store.close();
    // Opening again doesn't try to add the column twice.
    const again = await createSqliteCalibrationStore(path);
    expect(await again.list()).toHaveLength(3);
    await again.close();
  });
});

describe('toCalibrationExport', () => {
  it('wraps answers in the versioned export format', () => {
    expect(toCalibrationExport([answer()], '1.2.3', new Date('2026-10-31T12:00:00Z'))).toEqual({
      format: 'clear-a11y-calibration',
      version: 1,
      exportedAt: '2026-10-31T12:00:00.000Z',
      appVersion: '1.2.3',
      answers: [answer()],
    });
  });
});
