import {
  createFinding,
  SCAN_INDEX_MAX_PAGE_VIEWS,
  ScanIndexEntrySchema,
  type Tier,
} from '@clear-a11y/core';
import { coveredPageKeys, pageKey } from './analytics/page-hash.js';
import { buildIndexEntry, type IndexEntryResult } from './scan-index.js';

const finding = (tier: Tier, n: number) =>
  createFinding({
    ruleId: `static/rule-${n}`,
    wcag: ['1.1.1'],
    tier,
    confidence: tier === 'violation' ? 0.95 : 0.5,
    engine: 'engine-static',
    page: { url: 'https://a.test/a' },
    target: { selector: `#e${n}` },
    message: 'x',
    ...(tier === 'needs-review' ? { question: 'ok?' } : {}),
  });

const base: IndexEntryResult = {
  finishedAt: '2026-12-01T10:00:00.000Z',
  pages: [],
  errors: [],
  findings: [],
};
const context = { source: 'cli', target: 'url', optIn: [] } as const;
const view = (url: string, state = 'default', viewport = 'desktop') => ({ url, state, viewport });

describe('buildIndexEntry: covered and incomplete page views', () => {
  const result: IndexEntryResult = {
    ...base,
    pages: [
      { url: 'https://a.test/a?x=1', viewport: 'desktop', states: ['default', 'menu'] },
      { url: 'https://a.test/a?x=2', viewport: 'desktop', states: ['default'] },
      { url: 'https://a.test/down', viewport: 'desktop', states: [], error: 'net::ERR' },
      { url: 'https://a.test/e', viewport: 'desktop', states: ['default'] },
      { url: 'https://a.test/gap', viewport: 'mobile', states: ['default', 'dialog'] },
      { url: 'https://a.test/opt', viewport: 'desktop', states: ['default'] },
      { url: 'https://a.test/s', viewport: 'desktop', states: ['default', 'menu', 'form-empty#f'] },
    ],
    errors: [
      {
        url: 'https://a.test/e',
        state: 'default',
        viewport: 'desktop',
        engine: 'engine-visual',
        message: 'x',
      },
      {
        url: 'https://a.test/s',
        state: 'default',
        viewport: 'desktop',
        engine: 'engine-states',
        message: 'x',
      },
    ],
    incompletePages: [
      {
        url: 'https://a.test/gap',
        state: 'dialog',
        viewport: 'mobile',
        engine: 'engine-at',
        reason: 'time-budget',
      },
      {
        url: 'https://a.test/opt',
        state: 'default',
        viewport: 'desktop',
        engine: 'ai-judges',
        reason: 'cap',
        ruleId: 'ai/alt-text',
      },
    ],
  };
  const entry = buildIndexEntry(result, context);

  it('lists the cleanly scanned page views, with URLs as scanned, deduped by page key', () => {
    expect(entry.pages).toEqual([
      view('https://a.test/a?x=1'),
      // An opt-in engine's gap doesn't cost coverage: its family leaves optIn instead.
      view('https://a.test/opt'),
      view('https://a.test/a?x=1', 'menu'),
      view('https://a.test/gap', 'default', 'mobile'),
    ]);
  });

  it('lists load errors, engine errors, gaps and the engine-states whole view as incomplete', () => {
    expect(entry.incomplete).toEqual([
      view('https://a.test/down'),
      view('https://a.test/e'),
      view('https://a.test/s'),
      view('https://a.test/s', 'form-empty#f'),
      view('https://a.test/s', 'menu'),
      view('https://a.test/gap', 'dialog', 'mobile'),
    ]);
  });

  it('covers exactly what coveredPageKeys covers', () => {
    expect(entry.pages.map((v) => pageKey(v.url, v.state, v.viewport))).toEqual(
      coveredPageKeys(result),
    );
  });

  it('builds a valid entry once a report path is added', () => {
    expect(entry.pagesTruncated).toBeUndefined();
    expect(ScanIndexEntrySchema.safeParse({ ...entry, report: 'report.json' }).success).toBe(true);
  });
});

describe('buildIndexEntry: fields', () => {
  it('omits incomplete, narrowed and pagesTruncated when there is nothing to say', () => {
    const entry = buildIndexEntry(
      { ...base, pages: [{ url: 'https://a.test/', viewport: 'desktop', states: ['default'] }] },
      { ...context, scanId: 's-1' },
    );
    expect(entry).toEqual({
      v: 1,
      scanId: 's-1',
      finishedAt: '2026-12-01T10:00:00.000Z',
      source: 'cli',
      target: 'url',
      pages: [view('https://a.test/')],
      optIn: [],
      counts: { violation: 0, likely: 0, needsReview: 0 },
    });
  });

  it('passes narrowing through and still lists pages for an engines-narrowed scan', () => {
    const entry = buildIndexEntry(
      { ...base, pages: [{ url: 'https://a.test/', viewport: 'desktop', states: ['default'] }] },
      { ...context, source: 'playwright', narrowed: 'engines' },
    );
    expect(entry.narrowed).toBe('engines');
    expect(entry.pages).toEqual([view('https://a.test/')]);
  });

  it('makes a new UUID when no scan id is given', () => {
    const a = buildIndexEntry(base, context);
    const b = buildIndexEntry(base, context);
    expect(a.scanId).toMatch(/^[0-9a-f-]{36}$/);
    expect(a.scanId).not.toBe(b.scanId);
  });

  it('normalizes finishedAt to ISO 8601', () => {
    const entry = buildIndexEntry({ ...base, finishedAt: '2026-12-01T11:00:00+01:00' }, context);
    expect(entry.finishedAt).toBe('2026-12-01T10:00:00.000Z');
  });

  it('counts findings by tier', () => {
    const findings = [
      finding('violation', 1),
      finding('likely', 2),
      finding('likely', 3),
      finding('needs-review', 4),
    ];
    expect(buildIndexEntry({ ...base, findings }, context).counts).toEqual({
      violation: 1,
      likely: 2,
      needsReview: 1,
    });
  });

  it('keeps only opt-in families that finished, in OPT_IN_FAMILIES order, once each', () => {
    const optIn = ['persona', 'ai', 'pdf', 'ai'] as const;
    expect(buildIndexEntry(base, { ...context, optIn }).optIn).toEqual(['ai', 'pdf', 'persona']);
    expect(
      buildIndexEntry({ ...base, incompleteFamilies: ['pdf'] }, { ...context, optIn }).optIn,
    ).toEqual(['ai', 'persona']);
    // An opt-in engine's error or gap flags its family too, as for run events.
    const gap = { ...view('https://a.test/'), engine: 'persona', reason: 'incomplete' as const };
    expect(
      buildIndexEntry({ ...base, incompletePages: [gap] }, { ...context, optIn }).optIn,
    ).toEqual(['ai', 'pdf']);
  });
});

describe('buildIndexEntry: the page view cap', () => {
  const many = (n: number, prefix: string) =>
    Array.from({ length: n }, (_, i) => ({
      url: `https://a.test/${prefix}/${String(i).padStart(5, '0')}`,
      viewport: 'desktop',
      states: ['default'],
    }));

  it('keeps covered page views first and marks the entry truncated', () => {
    const covered = many(SCAN_INDEX_MAX_PAGE_VIEWS - 10, 'ok');
    const broken = many(20, 'down').map((p) => ({ ...p, error: 'x' }));
    const entry = buildIndexEntry({ ...base, pages: [...covered, ...broken] }, context);
    expect(entry.pages).toHaveLength(SCAN_INDEX_MAX_PAGE_VIEWS - 10);
    expect(entry.incomplete).toHaveLength(10);
    expect(entry.pagesTruncated).toBe(true);
    expect(ScanIndexEntrySchema.safeParse({ ...entry, report: 'report.json' }).success).toBe(true);
  });

  it('caps covered page views on their own and drops incomplete ones', () => {
    const pages = [
      ...many(SCAN_INDEX_MAX_PAGE_VIEWS + 1, 'ok'),
      { url: 'https://a.test/down', viewport: 'desktop', states: ['default'], error: 'x' },
    ];
    const entry = buildIndexEntry({ ...base, pages }, context);
    expect(entry.pages).toHaveLength(SCAN_INDEX_MAX_PAGE_VIEWS);
    expect(entry.incomplete).toBeUndefined();
    expect(entry.pagesTruncated).toBe(true);
  });

  it('is not truncated at exactly the cap', () => {
    const entry = buildIndexEntry(
      { ...base, pages: many(SCAN_INDEX_MAX_PAGE_VIEWS, 'ok') },
      context,
    );
    expect(entry.pagesTruncated).toBeUndefined();
  });
});
