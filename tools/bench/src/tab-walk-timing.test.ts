import { scoreBenchmark, TAB_WALK_TIMING } from '@clear-a11y/runner';
import { seededFiles } from './seeded.js';
import { mergeTabWalkTiming, SHARD_KIND, SHARD_VERSION, type BenchShardFile } from './shards.js';
import {
  createTabWalkTimingLog,
  pageOfUrl,
  seconds,
  summarizeTabWalkTiming,
  tabWalkTimingLine,
  tabWalkTimingToMarkdown,
  type TabWalkTimingEntry,
} from './tab-walk-timing.js';

const BASE = 'http://127.0.0.1:4000/';

const entry = (
  page: string,
  part: TabWalkTimingEntry['part'],
  ms: number,
  over: Partial<TabWalkTimingEntry> = {},
): TabWalkTimingEntry => ({
  page,
  viewport: 'desktop',
  state: 'default',
  part,
  ms,
  ...(part === 'precheck' ? { ran: true } : { walkMs: ms, stops: 4, end: 'wrapped' }),
  ...over,
});

// Two page views walked (one capped at 320 px, one with the text layout skipped), one skipped.
const entries: TabWalkTimingEntry[] = [
  entry('keyboard/a.html', 'precheck', 5),
  entry('keyboard/a.html', 'scan', 800),
  entry('keyboard/a.html', 'reflow', 1_500, { walkMs: 1_000, end: 'max', stops: 60 }),
  entry('keyboard/a.html', 'text-size', 900, { walkMs: 700 }),
  entry('visual/b.html', 'precheck', 3),
  entry('visual/b.html', 'scan', 400),
  entry('visual/b.html', 'reflow', 700, { walkMs: 500 }),
  {
    page: 'visual/b.html',
    viewport: 'desktop',
    state: 'default',
    part: 'text-size',
    ms: 0,
    skipped: 'time-budget',
  },
  entry('static/c.html', 'precheck', 2, { ran: false }),
];

describe('createTabWalkTimingLog', () => {
  it('keeps the runner timing lines, with the fixture page instead of the URL', () => {
    const { log, entries: kept } = createTabWalkTimingLog();
    log.info(TAB_WALK_TIMING, {
      url: `${BASE}keyboard/menu%20page.html`,
      viewport: 'desktop',
      state: 'default',
      part: 'reflow',
      ms: 1234.6,
      walkMs: 900.2,
      stops: 7,
      end: 'wrapped',
      extra: 'dropped',
    });
    log.info('dark colour-scheme pass', { url: BASE, ms: 5 });
    log.info(TAB_WALK_TIMING, { url: BASE, part: 'reflow' });
    log.warn(TAB_WALK_TIMING, {
      url: BASE,
      viewport: 'desktop',
      state: 'default',
      part: 'scan',
      ms: 1,
    });
    expect(kept).toEqual([
      {
        page: 'keyboard/menu page.html',
        viewport: 'desktop',
        state: 'default',
        part: 'reflow',
        ms: 1235,
        walkMs: 900,
        stops: 7,
        end: 'wrapped',
      },
    ]);
  });

  it('reads the page path of a served URL', () => {
    expect(pageOfUrl(`${BASE}at/titles/a.html?x=1#top`)).toBe('at/titles/a.html');
    expect(pageOfUrl('not a url')).toBe('not a url');
    expect(pageOfUrl(`http://127.0.0.1:4000/${'/'.repeat(10_000)}x.html`)).toBe('x.html');
  });
});

describe('summarizeTabWalkTiming', () => {
  it('sums each layout next to the walk at the scan viewport', () => {
    const s = summarizeTabWalkTiming(entries, { concurrency: 4, siteScanMs: 60_000 });
    expect(s).toMatchObject({
      maxStops: 60,
      concurrency: 4,
      pageViews: 3,
      walkedPageViews: 2,
      precheckMs: 10,
      stepMs: 10 + 800 + 1_500 + 900 + 400 + 700,
      siteScanMs: 60_000,
    });
    expect(s.rows.map((r) => [r.part, r.walks, r.skipped, r.capped, r.walkMs, r.totalMs])).toEqual([
      ['scan', 2, 0, 0, 1_200, 1_200],
      ['reflow', 2, 0, 1, 1_500, 2_200],
      ['text-size', 1, 1, 0, 700, 900],
    ]);
    expect(s.rows[1]).toMatchObject({
      meanWalkMs: 750,
      maxWalkMs: 1_000,
      slowest: { page: 'keyboard/a.html', state: 'default', ms: 1_000 },
    });
    expect(s.shards).toBeUndefined();
  });

  it('has no rows when no walk ran', () => {
    const s = summarizeTabWalkTiming([entry('a.html', 'precheck', 1, { ran: false })], {
      concurrency: 2,
    });
    expect(s.rows).toEqual([]);
    expect(s.walkedPageViews).toBe(0);
    expect(tabWalkTimingToMarkdown(s)).toContain('No Tab walk ran in this run.');
  });
});

describe('tabWalkTimingToMarkdown', () => {
  it('renders a table by layout, the totals and a line per shard', () => {
    const s = summarizeTabWalkTiming(entries, {
      concurrency: 4,
      shards: [
        { index: 2, siteScanMs: 30_000, entries: entries.slice(4) },
        { index: 1, siteScanMs: 40_000, entries: entries.slice(0, 4) },
      ],
    });
    expect(s.siteScanMs).toBe(70_000);
    const md = tabWalkTimingToMarkdown(s);
    expect(md).toContain('## Tab walk time at 320 CSS px (#507)');
    expect(md).toContain('walk 2 of 3 page views');
    expect(md).toContain(
      '| desktop | 320 × 256 CSS px | 2 | 0 | 1 | 1.5 s | 2.2 s | 0.75 s | 1.0 s (keyboard/a.html) |',
    );
    expect(md).toContain('| desktop | Scan viewport | 2 | 0 | 0 | 1.2 s | 1.2 s | 0.60 s |');
    expect(md).toContain(
      '320 px layouts: 2.2 s summed, against 1.2 s for the walks at the scan viewport.',
    );
    // Shards in order; the last column divides by the concurrency.
    expect(md.indexOf('| 1 | 40.0 s |')).toBeLessThan(md.indexOf('| 2 | 30.0 s |'));
    expect(md).toContain('| 1 | 40.0 s | 3.2 s | 1.5 s | 0.38 s |');
  });

  it('keeps pipes and line breaks in page names out of the table', () => {
    const s = summarizeTabWalkTiming([entry('a|b\nc.html', 'scan', 100)], { concurrency: 1 });
    expect(tabWalkTimingToMarkdown(s)).toContain('(a b c.html)');
  });

  it('formats seconds and a console line', () => {
    expect(seconds(420)).toBe('0.42 s');
    expect(seconds(1_234)).toBe('1.2 s');
    const line = tabWalkTimingLine(summarizeTabWalkTiming(entries, { concurrency: 4 }));
    expect(line).toBe(
      'Tab walk: 2/3 page views walked · scan viewport 1.2 s · 320 px 2.2 s · whole step 4.3 s (summed, 4 pages at a time)',
    );
  });
});

describe('the seeded report', () => {
  it('adds the section to latest.md and timing.tabWalk to latest.json', () => {
    const tabWalk = summarizeTabWalkTiming(entries, { concurrency: 4 });
    const result = scoreBenchmark(
      [{ page: 'at/label-ok.html', title: 'label ok', correctPattern: true, issues: [] }],
      new Map([['at/label-ok.html', []]]),
      { now: new Date(0) },
    );
    const withTiming = seededFiles({ result, tabWalk });
    expect(JSON.parse(withTiming.json).timing.tabWalk).toEqual(tabWalk);
    expect(withTiming.md).toContain('## Tab walk time at 320 CSS px (#507)');
    const without = seededFiles({ result });
    expect(JSON.parse(without.json).timing).toBeUndefined();
    expect(without.md).not.toContain('Tab walk time');
  });
});

describe('mergeTabWalkTiming', () => {
  const shard = (index: number, timing?: BenchShardFile['timing']): BenchShardFile => ({
    kind: SHARD_KIND,
    version: SHARD_VERSION,
    shard: { index, total: 2 },
    options: {},
    pages: [],
    findingsByPage: {},
    gaps: {} as BenchShardFile['gaps'],
    ...(timing ? { timing } : {}),
  });

  it('joins every shard into one summary with a row per shard', () => {
    const merged = mergeTabWalkTiming([
      shard(1, { siteScanMs: 40_000, concurrency: 4, tabWalk: entries.slice(0, 4) }),
      shard(2, { siteScanMs: 30_000, concurrency: 4, tabWalk: entries.slice(4) }),
    ]);
    expect(merged?.pageViews).toBe(3);
    expect(merged?.shards?.map((s) => [s.index, s.siteScanMs, s.reflowMs])).toEqual([
      [1, 40_000, 1_500],
      [2, 30_000, 700],
    ]);
  });

  it('reports nothing unless every shard recorded timing', () => {
    expect(
      mergeTabWalkTiming([shard(1, { siteScanMs: 1, concurrency: 4, tabWalk: entries }), shard(2)]),
    ).toBeUndefined();
    expect(mergeTabWalkTiming([shard(1), shard(2)])).toBeUndefined();
  });
});
