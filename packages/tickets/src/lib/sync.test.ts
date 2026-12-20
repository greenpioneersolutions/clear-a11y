import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TicketsConfigInput } from '@clear-a11y/core';
import { exportTickets, planToText, shareablePath } from './export.js';
import { parseTicketInput } from './input.js';
import { applyPlan, countActions, planTickets } from './sync.js';
import { buildTickets, ticketKey } from './ticket.js';
import { CsvTracker, parseCsv, safeCell } from './trackers/csv.js';
import type { ExistingTicket, TrackerAdapter } from './trackers/types.js';
import { MissingCredentialError } from './http.js';
import { config, diffOf, finding, PAGE, report } from '../test/samples.js';

/** An in-memory tracker that records what it was asked to do. */
function memoryTracker(existing: ExistingTicket[] = [], opts: { noCredentials?: boolean } = {}) {
  const done: string[] = [];
  const adapter: TrackerAdapter = {
    tracker: 'github',
    name: 'Memory',
    attaches: false,
    defaultProject: 'acme/web',
    async list(project) {
      if (opts.noCredentials) throw new MissingCredentialError('GITHUB_TOKEN', 'a token');
      return existing.filter((e) => e.project === project);
    },
    async create(t, project) {
      done.push(`create ${t.key} in ${project}`);
      return { key: t.key, id: `#${100 + done.length}`, open: true, project };
    },
    async update(e) {
      done.push(`update ${e.id}`);
    },
    async close(e) {
      done.push(`close ${e.id}`);
    },
    render: () => '',
  };
  return { adapter, done };
}

const a = finding();
const b = finding({ target: { selector: '#q' } });
const c = finding({ target: { selector: '#r' } });

async function plan(
  findings = [a, b],
  existing: ExistingTicket[] = [],
  cfg: TicketsConfigInput = {},
  extra: { closeResolved?: boolean; json?: string; write?: boolean; noCredentials?: boolean } = {},
) {
  const input = parseTicketInput(extra.json ?? JSON.stringify(report(findings)));
  const resolved = config(cfg);
  const tickets = buildTickets(input, { config: resolved, attachScreenshots: false });
  const mem = memoryTracker(existing, extra);
  const p = await planTickets({
    input,
    tickets,
    adapter: mem.adapter,
    config: resolved,
    ...(extra.closeResolved ? { closeResolved: true } : {}),
    ...(extra.write ? { write: true } : {}),
  });
  return { p, ...mem };
}

describe('deduplication', () => {
  it('creates tickets that do not exist and skips ones that do (open or closed)', async () => {
    const { p } = await plan(
      [a, b, c],
      [
        { key: a.id, id: '#1', open: true, project: 'acme/web' },
        { key: b.id, id: '#2', open: false, project: 'acme/web' },
      ],
    );
    expect(p.actions.map((x) => [x.kind, x.key, x.reason])).toEqual([
      ['skip', a.id, 'already tracked as #1'],
      ['skip', b.id, 'matches closed ticket #2; reopen it by hand if the barrier is back'],
      ['create', c.id, 'new'],
    ]);
  });

  it('updates open tickets with existing: update', async () => {
    const { p } = await plan([a], [{ key: a.id, id: '#1', open: true, project: 'acme/web' }], {
      existing: 'update',
    });
    expect(p.actions.map((x) => x.kind)).toEqual(['update']);
  });

  it('only matches tickets in the same project', async () => {
    const { p } = await plan([a], [{ key: a.id, id: '#1', open: true, project: 'acme/other' }]);
    expect(p.actions.map((x) => x.kind)).toEqual(['create']);
  });

  it('caps new tickets per run', async () => {
    const { p } = await plan([a, b, c], [], { maxTickets: 2 });
    expect(countActions(p.actions)).toEqual({ create: 2, update: 0, skip: 1, close: 0 });
    expect(p.actions[2]!.reason).toMatch(/over the limit of 2/);
  });

  it('a dry run without credentials still plans, and says existing tickets were not checked', async () => {
    const { p } = await plan([a], [], {}, { noCredentials: true });
    expect(p.existingChecked).toBe(false);
    expect(p.existingNote).toMatch(/GITHUB_TOKEN/);
    expect(p.actions.map((x) => x.kind)).toEqual(['create']);
    await expect(plan([a], [], {}, { noCredentials: true, write: true })).rejects.toThrow(
      /GITHUB_TOKEN/,
    );
  });

  it('running the same report twice files nothing the second time', async () => {
    const first = await plan([a, b]);
    await applyPlan(first.p, first.adapter, {});
    const created = first.p.actions.map((x) => x.result!);
    const second = await plan([a, b], created);
    expect(second.p.actions.every((x) => x.kind === 'skip')).toBe(true);
  });
});

describe('--close-resolved', () => {
  it('closes open tickets of findings a diff marks fixed, but not ones still present', async () => {
    const diff = diffOf(report([a, b]), report([b, c]));
    const { p, adapter, done } = await plan(
      [],
      [
        { key: a.id, id: '#1', open: true, project: 'acme/web' },
        { key: b.id, id: '#2', open: true, project: 'acme/web' },
      ],
      {},
      { closeResolved: true, json: JSON.stringify(diff) },
    );
    expect(p.actions.map((x) => [x.kind, x.existing?.id ?? x.key])).toEqual([
      ['create', c.id],
      ['close', '#1'],
    ]);
    await applyPlan(p, adapter, {});
    expect(done).toEqual([`create ${c.id} in acme/web`, 'close #1']);
  });

  it('closes a rule-per-page ticket only when no finding of the group remains', async () => {
    const group = ticketKey(a, 'rule-page');
    const existing = [{ key: group, id: '#7', open: true, project: 'acme/web' }];
    const partly = diffOf(report([a, b]), report([b]));
    const stillOpen = await plan(
      [],
      existing,
      { group: 'rule-page' },
      { closeResolved: true, json: JSON.stringify(partly) },
    );
    expect(stillOpen.p.actions.filter((x) => x.kind === 'close')).toEqual([]);
    const all = diffOf(report([a, b]), report([]));
    const closed = await plan(
      [],
      existing,
      { group: 'rule-page' },
      { closeResolved: true, json: JSON.stringify(all) },
    );
    expect(closed.p.actions.filter((x) => x.kind === 'close').map((x) => x.existing!.id)).toEqual([
      '#7',
    ]);
  });

  it('closes an instance ticket only when every instance is fixed', async () => {
    const CART = 'https://shop.example.com/cart';
    const other = finding({ page: { url: CART } });
    const key = ticketKey(a, 'instance');
    expect(ticketKey(other, 'instance')).toBe(key);
    const bothPages = {
      targets: [PAGE, CART],
      pages: [PAGE, CART].map((url) => ({ url, viewport: 'desktop', states: ['default'] })),
    };
    const existing = [{ key, id: '#9', open: true, project: 'acme/web' }];
    const closes = async (after: ReturnType<typeof report>) =>
      (
        await plan(
          [],
          existing,
          { group: 'instance' },
          {
            closeResolved: true,
            json: JSON.stringify(diffOf(report([a, other], bothPages), after)),
          },
        )
      ).p.actions
        .filter((x) => x.kind === 'close')
        .map((x) => x.existing!.id);
    // One page fixed, the other still has the problem.
    expect(await closes(report([other], bothPages))).toEqual([]);
    // One page fixed, the other not scanned again: unverified keeps the ticket open.
    expect(await closes(report([]))).toEqual([]);
    // Both pages scanned again and fixed.
    expect(await closes(report([], bothPages))).toEqual(['#9']);
  });

  it('skips or updates an existing instance ticket instead of filing it again', async () => {
    const pages = [a, finding({ page: { url: 'https://shop.example.com/cart' } })];
    const key = ticketKey(a, 'instance');
    const existing = [{ key, id: '#11', open: true, project: 'acme/web' }];
    const skipped = await plan(pages, existing, { group: 'instance' });
    expect(skipped.p.actions.map((x) => [x.kind, x.key])).toEqual([['skip', key]]);
    const updated = await plan(pages, existing, { group: 'instance', existing: 'update' });
    expect(updated.p.actions.map((x) => [x.kind, x.key])).toEqual([['update', key]]);
    await applyPlan(updated.p, updated.adapter, {});
    expect(updated.done).toEqual(['update #11']);
  });

  it('never closes without the flag', async () => {
    const diff = diffOf(report([a]), report([]));
    const { p } = await plan(
      [],
      [{ key: a.id, id: '#1', open: true, project: 'acme/web' }],
      {},
      { json: JSON.stringify(diff) },
    );
    expect(p.actions).toEqual([]);
  });
});

describe('shareablePath', () => {
  it('keeps machine folders out of tickets', () => {
    expect(shareablePath('/home/me/work/audit/report.json', '/home/me/work')).toBe(
      'audit/report.json',
    );
    expect(shareablePath('/tmp/x/report.json', '/home/me/work')).toBe('report.json');
    expect(shareablePath('audit/report.json', '/anywhere')).toBe('audit/report.json');
  });
});

describe('CSV tracker', () => {
  it('writes a CSV, and a second run updates rows instead of duplicating them', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tickets-csv-'));
    const reportFile = join(dir, 'report.json');
    await writeFile(reportFile, JSON.stringify(report([a, b])));
    const run = async (json: string, extra: object = {}) =>
      exportTickets({
        json,
        inputPath: 'report.json',
        config: { tracker: 'csv', csv: { file: 'out/tickets.csv' } },
        create: true,
        cwd: dir,
        env: {},
        ...extra,
      });
    const first = await run(JSON.stringify(report([a, b])));
    expect(countActions(first.plan.actions).create).toBe(2);
    const second = await run(JSON.stringify(report([a, b])));
    expect(countActions(second.plan.actions)).toEqual({ create: 0, update: 0, skip: 2, close: 0 });
    const third = await run(JSON.stringify(diffOf(report([a, b]), report([b]))), {
      closeResolved: true,
    });
    expect(countActions(third.plan.actions)).toEqual({ create: 0, update: 0, skip: 0, close: 1 });
    const rows = parseCsv(await readFile(join(dir, 'out/tickets.csv'), 'utf-8'));
    expect(rows).toHaveLength(3);
    const header = rows[0]!;
    const status = (key: string) => rows.find((r) => r[0] === key)![header.indexOf('status')];
    expect(status(a.id)).toBe('resolved');
    expect(status(b.id)).toBe('open');
  });

  it('a dry run never writes the file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tickets-csv-'));
    const result = await exportTickets({
      json: JSON.stringify(report([a])),
      config: { tracker: 'csv' },
      cwd: dir,
      env: {},
    });
    expect(result.dryRun).toBe(true);
    await expect(readFile(join(dir, 'clear-a11y-tickets.csv'))).rejects.toThrow();
    expect(planToText(result, { inputName: 'report.json' })).toContain('Would create 1:');
  });

  it('guards cells against formula injection and parses quoted cells', () => {
    expect(safeCell('=HYPERLINK("x")')).toBe(`'=HYPERLINK("x")`);
    expect(safeCell('@SUM(1)')).toBe(`'@SUM(1)`);
    expect(safeCell('plain')).toBe('plain');
    expect(parseCsv('a,b\r\n"x, ""y""","line\nbreak"\r\n')).toEqual([
      ['a', 'b'],
      ['x, "y"', 'line\nbreak'],
    ]);
    expect(new CsvTracker({ file: 'x.csv' }, { env: {}, fetch: fetch, cwd: '/tmp' }).file).toBe(
      '/tmp/x.csv',
    );
  });
});
