import { COVERAGE_STATUSES, CoverageReportSchema, type CoverageReport } from './coverage.js';

const report: CoverageReport = {
  v: 1,
  generatedAt: '2026-12-10T12:00:00.000Z',
  site: 'https://a.test/',
  index: '.clear-a11y/index.jsonl',
  maxAgeDays: 30,
  viewports: ['desktop'],
  discovery: { method: 'crawl', capped: false },
  summary: { pages: 2, views: 2, covered: 1, partial: 0, stale: 0, 'not-scanned': 1 },
  pages: [
    {
      url: 'https://a.test/',
      views: [
        {
          url: 'https://a.test/',
          state: 'default',
          viewport: 'desktop',
          status: 'covered',
          sources: ['cli', 'extension'],
          optIn: ['ai'],
          lastScannedAt: '2026-12-09T10:00:00.000Z',
          report: 'reports/1/report.json',
        },
      ],
    },
    {
      url: 'https://a.test/b',
      views: [
        {
          url: 'https://a.test/b',
          state: 'default',
          viewport: 'desktop',
          status: 'not-scanned',
          sources: [],
          optIn: [],
        },
      ],
    },
  ],
};

describe('CoverageReportSchema', () => {
  it('lists the four statuses in order', () => {
    expect(COVERAGE_STATUSES).toEqual(['covered', 'partial', 'stale', 'not-scanned']);
  });

  it('accepts a full report', () => {
    expect(CoverageReportSchema.parse(report)).toEqual(report);
  });

  it('is strict and versioned', () => {
    expect(CoverageReportSchema.safeParse({ ...report, v: 2 }).success).toBe(false);
    expect(CoverageReportSchema.safeParse({ ...report, extra: 1 }).success).toBe(false);
    const view = { ...report.pages[0]!.views[0]!, extra: true };
    expect(
      CoverageReportSchema.safeParse({ ...report, pages: [{ url: 'x', views: [view] }] }).success,
    ).toBe(false);
  });

  it('rejects unknown statuses, duplicate sources and pages with no views', () => {
    const page = report.pages[0]!;
    const withView = (patch: object) => ({
      ...report,
      pages: [{ ...page, views: [{ ...page.views[0]!, ...patch }] }],
    });
    expect(CoverageReportSchema.safeParse(withView({ status: 'done' })).success).toBe(false);
    expect(CoverageReportSchema.safeParse(withView({ sources: ['cli', 'cli'] })).success).toBe(
      false,
    );
    expect(CoverageReportSchema.safeParse(withView({ optIn: ['nope'] })).success).toBe(false);
    expect(
      CoverageReportSchema.safeParse({ ...report, pages: [{ url: 'x', views: [] }] }).success,
    ).toBe(false);
  });

  it('accepts a page sample and a represented not-scanned page view', () => {
    const page = report.pages[1]!;
    const represented = {
      ...report,
      sample: { file: '.clear-a11y/sample/sample.json', seed: 'abc123' },
      summary: { ...report.summary, represented: 1 },
      pages: [
        report.pages[0]!,
        { ...page, views: [{ ...page.views[0]!, representedBy: 'https://a.test/' }] },
      ],
    };
    expect(CoverageReportSchema.parse(represented)).toEqual(represented);
  });

  it('rejects representedBy on a page view that was scanned', () => {
    const page = report.pages[0]!;
    const result = CoverageReportSchema.safeParse({
      ...report,
      pages: [{ ...page, views: [{ ...page.views[0]!, representedBy: 'https://a.test/b' }] }],
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['pages', 0, 'views', 0, 'representedBy']);
  });
});
