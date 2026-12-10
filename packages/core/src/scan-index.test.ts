import { resolveConfig } from './config.js';
import {
  SCAN_INDEX_MAX_PAGE_VIEWS,
  ScanIndexEntrySchema,
  type ScanIndexEntry,
} from './scan-index.js';

const full: ScanIndexEntry = {
  v: 1,
  scanId: 's-123',
  finishedAt: '2026-12-01T10:00:00.000Z',
  source: 'mcp',
  target: 'url',
  report: 'mcp/s-123/report.json',
  narrowed: 'pages',
  pages: [{ url: 'https://a.test/', state: 'default', viewport: 'desktop' }],
  incomplete: [{ url: 'https://a.test/b', state: 'menu', viewport: 'desktop' }],
  pagesTruncated: true,
  optIn: ['ai', 'pdf'],
  counts: { violation: 1, likely: 2, needsReview: 0 },
};

const minimal = {
  v: 1,
  scanId: 'abc',
  finishedAt: '2026-12-01T10:00:00+01:00',
  source: 'cli',
  target: 'repo',
  report: 'report.json',
  pages: [],
  optIn: [],
  counts: { violation: 0, likely: 0, needsReview: 0 },
};

describe('ScanIndexEntrySchema', () => {
  it('accepts a full entry and a minimal one', () => {
    expect(ScanIndexEntrySchema.parse(full)).toEqual(full);
    expect(ScanIndexEntrySchema.safeParse(minimal).success).toBe(true);
  });

  it('refuses unknown fields, at the top and inside page views and counts', () => {
    expect(ScanIndexEntrySchema.safeParse({ ...full, extra: 1 }).success).toBe(false);
    expect(
      ScanIndexEntrySchema.safeParse({
        ...full,
        pages: [{ url: 'https://a.test/', state: 'default', viewport: 'desktop', title: 'x' }],
      }).success,
    ).toBe(false);
    expect(
      ScanIndexEntrySchema.safeParse({ ...full, counts: { ...full.counts, total: 3 } }).success,
    ).toBe(false);
  });

  it('refuses an unknown source, target or narrowing', () => {
    expect(ScanIndexEntrySchema.safeParse({ ...full, source: 'browser' }).success).toBe(false);
    expect(ScanIndexEntrySchema.safeParse({ ...full, target: 'pdf' }).success).toBe(false);
    expect(ScanIndexEntrySchema.safeParse({ ...full, narrowed: 'states' }).success).toBe(false);
  });

  it('refuses other versions', () => {
    expect(ScanIndexEntrySchema.safeParse({ ...full, v: 2 }).success).toBe(false);
    const { v: _v, ...noVersion } = full;
    expect(ScanIndexEntrySchema.safeParse(noVersion).success).toBe(false);
  });

  it('refuses duplicate or unknown opt-in families', () => {
    expect(ScanIndexEntrySchema.safeParse({ ...full, optIn: ['ai', 'ai'] }).success).toBe(false);
    expect(ScanIndexEntrySchema.safeParse({ ...full, optIn: ['axe'] }).success).toBe(false);
  });

  it('refuses a bad date, negative or fractional counts and pagesTruncated: false', () => {
    expect(ScanIndexEntrySchema.safeParse({ ...full, finishedAt: 'yesterday' }).success).toBe(
      false,
    );
    expect(
      ScanIndexEntrySchema.safeParse({ ...full, counts: { ...full.counts, likely: -1 } }).success,
    ).toBe(false);
    expect(
      ScanIndexEntrySchema.safeParse({ ...full, counts: { ...full.counts, likely: 1.5 } }).success,
    ).toBe(false);
    expect(ScanIndexEntrySchema.safeParse({ ...full, pagesTruncated: false }).success).toBe(false);
  });

  it('caps page views across pages and incomplete', () => {
    const view = (i: number) => ({ url: `https://a.test/${i}`, state: 'default', viewport: 'd' });
    const half = SCAN_INDEX_MAX_PAGE_VIEWS / 2;
    const pages = Array.from({ length: half }, (_, i) => view(i));
    const incomplete = Array.from({ length: half }, (_, i) => view(half + i));
    expect(ScanIndexEntrySchema.safeParse({ ...full, pages, incomplete }).success).toBe(true);
    expect(
      ScanIndexEntrySchema.safeParse({ ...full, pages, incomplete: [...incomplete, view(-1)] })
        .success,
    ).toBe(false);
  });
});

describe('index config', () => {
  it('is on by default and writes to .clear-a11y/index.jsonl', () => {
    expect(resolveConfig().index).toEqual({ enabled: true, path: '.clear-a11y/index.jsonl' });
  });

  it('takes overrides', () => {
    expect(resolveConfig({ index: { enabled: false } }).index).toEqual({
      enabled: false,
      path: '.clear-a11y/index.jsonl',
    });
    expect(resolveConfig({ index: { path: 'audit/index.jsonl' } }).index.path).toBe(
      'audit/index.jsonl',
    );
    expect(() => resolveConfig({ index: { enabled: 'yes' as never } })).toThrow();
  });
});
