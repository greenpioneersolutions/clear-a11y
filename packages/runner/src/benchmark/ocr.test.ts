import { ocrBenchmarkToMarkdown, runOcrBenchmark, toOcrBenchmark } from './ocr.js';
import type { BenchmarkResult } from './types.js';

const scored = (over: Partial<BenchmarkResult> = {}): BenchmarkResult => ({
  generatedAt: '2027-01-01T00:00:00.000Z',
  pages: 2,
  correctPatternPages: 1,
  expectedIssues: 3,
  matchedIssues: 2,
  recall: 0.6666,
  violation: { total: 0, truePositive: 0, falsePositive: 0, precision: null },
  findings: { total: 3, byTier: { violation: 0, likely: 2, 'needs-review': 1 } },
  bySc: {},
  byLayer: {},
  foundBy: {},
  missed: [
    {
      page: 'ocr/image-text-not-in-alt.html',
      id: 'ocr/image-text-not-in-alt#join',
      wcag: ['1.1.1'],
      layer: 'ocr',
      description: 'An image button reading "Join our weekly newsletter" is named "Go".',
    },
  ],
  falsePositives: [],
  correctPatternNoise: [],
  ...over,
});

describe('the OCR benchmark section', () => {
  it('keeps the headline numbers of the scored run', () => {
    const r = toOcrBenchmark(scored());
    expect(r).toMatchObject({ pages: 2, expectedIssues: 3, matchedIssues: 2, recall: 0.667 });
    expect(r.unmatchedFindings).toEqual([]);
    expect(r.skipped).toBeUndefined();
  });

  it('writes a markdown section with recall, precision, noise and the misses', () => {
    const md = ocrBenchmarkToMarkdown(toOcrBenchmark(scored()));
    expect(md).toContain('## OCR layer (opt-in, engines.ocr)');
    expect(md).toContain('| Recall (any tier) | 66.7% (2/3) |');
    expect(md).toContain('| Precision of `violation` | n/a (0/0) |');
    expect(md).toContain('`ocr/image-text-not-in-alt#join`');
  });

  it('is skipped, with the reason, when engine-ocr is not installed', async () => {
    const missing = Object.assign(new Error("Cannot find package '@clear-a11y/engine-ocr'"), {
      code: 'ERR_MODULE_NOT_FOUND',
    });
    const r = await runOcrBenchmark({
      siteDir: '/nowhere',
      expectedDir: '/nowhere',
      load: () => Promise.reject(missing),
    });
    expect(r.skipped).toBe('@clear-a11y/engine-ocr is not installed');
    expect(r.expectedIssues).toBe(0);
    expect(ocrBenchmarkToMarkdown(r)).toContain(
      'Not measured: @clear-a11y/engine-ocr is not installed',
    );
  });
});
