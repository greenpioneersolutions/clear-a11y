import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ALLOWED_NUMBERS,
  checkMarketingSources,
  findTypedBenchNumbers,
  numberTokens,
  readMarketingSources,
  unusedAllowances,
  visibleSource,
} from './bench-guard.ts';

const appRoot = join(import.meta.dirname, '..', '..');
const find = (src: string, allowed = ALLOWED_NUMBERS) =>
  findTypedBenchNumbers('src/pages/example.astro', src, allowed);
const numbers = (src: string) => find(src).map((p) => /"([^"]+)" looks like/.exec(p)?.[1] ?? p);

describe('the real marketing pages (#218)', () => {
  it('quote no benchmark number except through <BenchNumber>', async () => {
    expect(await checkMarketingSources(appRoot)).toEqual([]);
  });

  it('scans the home page and the marketing pages, but not BenchNumber or contributor pages', async () => {
    const files = [...(await readMarketingSources(appRoot)).keys()];
    expect(files).toContain('src/pages/index.astro');
    expect(files).toContain('src/pages/vision.astro');
    expect(files).toContain('src/site/pages.ts');
    expect(files).toContain('src/components/brand/Stat.astro');
    expect(files).not.toContain('src/components/brand/BenchNumber.astro');
    expect(files).not.toContain('src/site/bench.ts');
    expect(files.some((f) => f.startsWith('src/pages/contributing/'))).toBe(false);
    expect(files.some((f) => f.endsWith('.test.ts'))).toBe(false);
  });

  it('shows the home page numbers through BenchNumber', async () => {
    const home = (await readMarketingSources(appRoot)).get('src/pages/index.astro') ?? '';
    expect(home).toContain('<BenchNumber');
    expect(home).toContain('metric="seeded.recall"');
    expect(home).toContain('metric="external.recall"');
  });
});

describe('findTypedBenchNumbers', () => {
  it('flags every percentage, in text, attributes and strings', () => {
    expect(numbers('<p>We found 85.8% of the issues.</p>')).toEqual(['85.8%']);
    expect(numbers('<Hero lead="Finds 92 per cent of barriers" />')).toEqual(['92 per cent']);
    expect(numbers("const lead = 'recall of 88 percent';")).toEqual(['88 percent']);
    expect(numbers('<p>Nearly 100% of the time.</p>')).toEqual(['100%']);
  });

  it('flags ratios of whole numbers', () => {
    expect(numbers('<p>We matched 708/718.</p>')).toEqual(['708/718']);
  });

  it('flags a whole number in the same sentence as a benchmark word', () => {
    expect(numbers('<p>It caught 708 issues on 981 pages.</p>')).toEqual(['708', '981']);
    expect(numbers('<p>Recall on 1,234 pages.</p>')).toEqual(['1,234']);
    expect(numbers("label: 'Scored on 113 seeded pages',")).toEqual(['113']);
  });

  it('leaves whole numbers with no benchmark word in their sentence', () => {
    expect(numbers('<p>Top 25 WCAG failures. Audits find these barriers often.</p>')).toEqual([]);
    expect(numbers("{ label: 'Top 25 WCAG failures', text: 'lists the barriers' }")).toEqual([]);
    expect(numbers('<p>Step 3 of the guide.</p>')).toEqual([]);
  });

  it('skips version numbers, success criterion numbers, units, names and paths', () => {
    expect(
      numbers(
        '<p>WCAG 2.2 success criterion 1.4.3 under Apache 2.0.</p><h2 class="ca-space-5">x</h2>',
      ),
    ).toEqual([]);
    expect(numbers('<a href="/blog/2026/12/01/">found issues</a>')).toEqual([]);
    expect(numbers('<div style="margin: 16rem">barriers found</div>')).toEqual([]);
  });

  it('ignores comments, <style> and <script>', () => {
    const src = [
      '---',
      '/** The vision quotes 85.8% recall on 113 seeded pages. */',
      '// 88.2% (179/203) recall',
      '---',
      '<!-- 90% of issues found -->',
      '<style>.grid { width: 100%; }</style>',
      '<script>const recall = 0.9; const label = "50% found";</script>',
      '<p>No numbers here.</p>',
    ].join('\n');
    expect(find(src)).toEqual([]);
    expect(visibleSource(src).split('\n')).toHaveLength(src.split('\n').length);
  });

  it('keeps a URL inside a string (only whole-line // comments are blanked)', () => {
    expect(numbers("const u = 'https://example.org'; const s = '75% recall';")).toEqual(['75%']);
  });

  it('flags a <Stat> with a number and a benchmark label', () => {
    expect(find('<Stat value="708" label="issues found" source="bench" />')).toHaveLength(1);
    expect(find('<Stat value="55" label="success criteria at levels A and AA" />')).toHaveLength(1);
    expect(find('<Stat value="3" label="trust tiers on every finding" />')).toEqual([]);
  });

  it('gives the file, line and the way to fix it', () => {
    const [problem] = find('<p>One</p>\n<p>We found 85.8% of them.</p>');
    expect(problem).toMatch(
      /^src\/pages\/example\.astro:2: "85\.8%" looks like a benchmark number/,
    );
    expect(problem).toContain('<BenchNumber metric="...">');
    expect(problem).toContain('ALLOWED_NUMBERS');
  });

  it('allows a listed phrase in its own file only', () => {
    const allowed = [{ file: 'src/pages/example.astro', text: 'a goal of 80%', why: 'a goal' }];
    expect(find('<p>We have a goal of 80% recall.</p>', allowed)).toEqual([]);
    expect(find('<p>We found 80% of them.</p>', allowed)).toHaveLength(1);
    expect(
      findTypedBenchNumbers('src/pages/other.astro', '<p>a goal of 80%</p>', allowed),
    ).toHaveLength(1);
  });

  it('stays fast on a long adversarial input', () => {
    const long = `<p>${'9.'.repeat(20_000)}${'1,'.repeat(20_000)}${'found '.repeat(5_000)}</p>`;
    expect(Array.isArray(find(long))).toBe(true);
    expect(numberTokens('1'.repeat(50_000))).toHaveLength(1);
  });
});

describe('unusedAllowances', () => {
  it('reports an allowance whose phrase is gone, so the list cannot go stale', () => {
    const allowed = [{ file: 'src/site/pages.ts', text: 'a goal of 80%', why: 'a goal' }];
    expect(unusedAllowances(new Map([['src/site/pages.ts', 'a goal of 80%']]), allowed)).toEqual(
      [],
    );
    expect(unusedAllowances(new Map([['src/site/pages.ts', 'no goal']]), allowed)).toEqual([
      'apps/docs/scripts/lib/bench-guard.ts: ALLOWED_NUMBERS has "a goal of 80%" for src/site/pages.ts, which no longer holds it. Remove the entry.',
    ]);
  });

  it('gives every allowance a reason', () => {
    for (const a of ALLOWED_NUMBERS) expect(a.why.length).toBeGreaterThan(10);
  });
});
