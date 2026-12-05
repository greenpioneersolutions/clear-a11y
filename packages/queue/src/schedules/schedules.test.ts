import { createMemoryQueue } from '../memory/memory-queue.js';
import { CronError, nextRun, parseCron, shortestInterval } from './cron.js';
import { tickSchedules } from './scheduler.js';
import { createScheduleStore } from './store.js';

const at = (s: string) => new Date(s);
const next = (expr: string, from: string) => nextRun(parseCron(expr), at(from)).toISOString();

describe('cron', () => {
  it.each([
    ['*/15 * * * *', '2026-12-04T10:07:30Z', '2026-12-04T10:15:00.000Z'],
    ['0 3 * * *', '2026-12-04T03:00:00Z', '2026-12-05T03:00:00.000Z'],
    ['0 3 * * *', '2026-12-04T02:59:59Z', '2026-12-04T03:00:00.000Z'],
    ['30 9 * * MON-FRI', '2026-12-04T10:00:00Z', '2026-12-07T09:30:00.000Z'], // Fri -> Mon
    ['0 0 1 * *', '2026-12-04T00:00:00Z', '2027-01-01T00:00:00.000Z'],
    ['0 0 29 2 *', '2026-03-01T00:00:00Z', '2028-02-29T00:00:00.000Z'],
    ['@daily', '2026-12-04T10:00:00Z', '2026-12-05T00:00:00.000Z'],
    ['@weekly', '2026-12-04T10:00:00Z', '2026-12-06T00:00:00.000Z'], // Sunday
    ['0 12 * * 7', '2026-12-04T10:00:00Z', '2026-12-06T12:00:00.000Z'], // 7 = Sunday
    ['0 8 1,15 * *', '2026-12-04T10:00:00Z', '2026-12-15T08:00:00.000Z'],
    ['5-10/5 4 * JAN *', '2026-12-04T10:00:00Z', '2027-01-01T04:05:00.000Z'],
  ])('%s after %s -> %s', (expr, from, expected) => {
    expect(next(expr, from)).toBe(expected);
  });

  it('runs on either day when day of month and day of week are both restricted', () => {
    // 13th of the month OR a Friday: Dec 4 2026 is a Friday.
    expect(next('0 0 13 * FRI', '2026-12-03T12:00:00Z')).toBe('2026-12-04T00:00:00.000Z');
    expect(next('0 0 13 * FRI', '2026-12-12T12:00:00Z')).toBe('2026-12-13T00:00:00.000Z');
  });

  it.each([
    ['* * *', /5 fields/],
    ['60 * * * *', /minute: 60 is outside/],
    ['* 24 * * *', /hour/],
    ['* * 0 * *', /day of month/],
    ['* * * 13 *', /month/],
    ['* * * * 8', /day of week/],
    ['5-1 * * * *', /backwards/],
    ['*/0 * * * *', /step/],
    ['x * * * *', /not a number/],
  ])('rejects %s', (expr, message) => {
    expect(() => parseCron(expr)).toThrow(message);
    expect(() => parseCron(expr)).toThrow(CronError);
  });

  it('refuses a schedule that never runs and measures the shortest interval', () => {
    expect(() => next('0 0 31 2 *', '2026-01-01T00:00:00Z')).toThrow(/never runs/);
    expect(shortestInterval(parseCron('*/5 * * * *'), at('2026-12-04T00:00:00Z'))).toBe(300_000);
    expect(shortestInterval(parseCron('0 3,4 * * *'), at('2026-12-04T00:00:00Z'))).toBe(3_600_000);
  });
});

describe('schedule store and scheduler', () => {
  let clock = Date.parse('2026-12-04T10:00:00Z');
  const now = () => clock;

  it('stores schedules, computes the next run and updates it', async () => {
    const store = await createScheduleStore<{ crawl?: unknown }>({ path: ':memory:', now });
    const s = store.create({
      name: 'staging nightly',
      targets: ['https://staging.example.com/'],
      cron: '0 3 * * *',
      config: { crawl: { enabled: true } },
      webhookUrl: 'https://hooks.example.com/a11y',
    });
    expect(s).toMatchObject({
      name: 'staging nightly',
      enabled: true,
      nextRunAt: '2026-12-05T03:00:00.000Z',
      config: { crawl: { enabled: true } },
    });
    expect(store.get(s.id)).toEqual(s);
    expect(store.count()).toBe(1);

    const off = store.update(s.id, { enabled: false, webhookUrl: null });
    expect(off?.enabled).toBe(false);
    expect(off?.nextRunAt).toBeUndefined();
    expect(off?.webhookUrl).toBeUndefined();
    clock = Date.parse('2026-12-06T12:00:00Z');
    const on = store.update(s.id, { enabled: true, cron: '@hourly' });
    expect(on?.nextRunAt).toBe('2026-12-06T13:00:00.000Z');
    expect(store.update('missing', { enabled: true })).toBeUndefined();

    expect(store.delete(s.id)).toBe(true);
    expect(store.get(s.id)).toBeUndefined();
    expect(store.delete(s.id)).toBe(false);
    store.close();
  });

  it('claims due schedules once, runs a missed schedule once, and skips overlapping runs', async () => {
    clock = Date.parse('2026-12-04T10:00:00Z');
    const store = await createScheduleStore({ path: ':memory:', now });
    const queue = createMemoryQueue<{ targets: string[] }, unknown>();
    const s = store.create({ targets: ['https://a.example/'], cron: '*/30 * * * *' });
    const deps = {
      store,
      queue,
      toPayload: (d: { targets: string[] }) => ({ targets: d.targets }),
      now: () => new Date(clock),
    };

    expect((await tickSchedules(deps)).enqueued).toEqual([]); // not due yet
    clock = Date.parse('2026-12-04T12:10:00Z'); // missed 10:30, 11:00, 11:30, 12:00
    const first = await tickSchedules(deps);
    expect(first.enqueued).toHaveLength(1);
    expect(first.enqueued[0]).toMatchObject({
      scheduleId: s.id,
      scheduledFor: '2026-12-04T10:30:00.000Z',
      status: 'queued',
      trigger: 'schedule',
    });
    expect(store.get(s.id)?.nextRunAt).toBe('2026-12-04T12:30:00.000Z');
    expect((await tickSchedules(deps)).enqueued).toEqual([]); // claimed: not again

    clock = Date.parse('2026-12-04T12:31:00Z'); // due again, but the first job never ran
    const overlap = await tickSchedules(deps);
    expect(overlap.enqueued).toEqual([]);
    expect(overlap.skipped).toEqual([
      { scheduleId: s.id, reason: 'the previous run is still in progress' },
    ]);

    // The worker finishes the first job; the next slot runs.
    const job = await queue.claim('w');
    await queue.complete(job?.id as string, {});
    store.finishRun(job?.id as string, { status: 'succeeded', diff: { new: 0 } });
    clock = Date.parse('2026-12-04T13:01:00Z');
    const second = await tickSchedules(deps);
    expect(second.enqueued).toHaveLength(1);

    const runs = store.listRuns(s.id);
    expect(runs.map((r) => r.status)).toEqual(['queued', 'succeeded']);
    expect(store.lastSucceeded(s.id)?.jobId).toBe(job?.id);
    expect(store.lastSucceeded(s.id, runs[0]?.jobId)?.jobId).toBe(job?.id);
    expect(store.lastSucceeded(s.id, job?.id)).toBeUndefined();
    expect(store.runForJob(job?.id as string)?.diff).toEqual({ new: 0 });
    expect(store.setWebhookResult(job?.id as string, { status: 'sent' })?.webhook).toEqual({
      status: 'sent',
    });
    store.close();
    await queue.close();
  });

  it('two stores on one database file never claim the same run', async () => {
    const { mkdtemp } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const path = join(await mkdtemp(join(tmpdir(), 'clear-a11y-sched-')), 'db.sqlite');
    clock = Date.parse('2026-12-04T10:00:00Z');
    const a = await createScheduleStore({ path, now });
    const b = await createScheduleStore({ path, now });
    a.create({ targets: ['https://a.example/'], cron: '*/5 * * * *' });
    clock = Date.parse('2026-12-04T10:06:00Z');
    const claims = [...a.claimDue(new Date(clock)), ...b.claimDue(new Date(clock))];
    expect(claims).toHaveLength(1);
    a.close();
    b.close();
  });
});
