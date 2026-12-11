import { ScanResultSchema } from '@clear-a11y/core';
import { sampleResult, sampleRetestResult, XSS } from '../test/sample.js';
import { toHtml } from './html/to-html.js';
import { toMarkdownSummary } from './markdown/summary.js';
import { toSarif } from './sarif/to-sarif.js';
import { toText } from './text.js';

/** Removes every script element, repeating until none is left, so nested or odd casing can't survive. */
function stripScripts(html: string): string {
  let out = html;
  let prev: string;
  do {
    prev = out;
    out = out.replace(/<script\b[^>]*>[\s\S]*?<\/script\b[^>]*>/gi, '');
  } while (out !== prev);
  return out;
}

describe('retest in reports', () => {
  const result = sampleRetestResult();

  it('is a valid ScanResult', () => {
    expect(ScanResultSchema.safeParse(result).success).toBe(true);
  });

  it('HTML: puts "Since your last report" first, with counts, items and new findings', () => {
    const html = toHtml(result);
    const since = html.indexOf('id="since-last"');
    expect(since).toBeGreaterThan(0);
    expect(since).toBeLessThan(html.indexOf('id="summary"'));
    expect(html).toContain('<a href="#since-last">Since your last report</a>');
    expect(html).toContain('1 of 4 previous findings is fixed.');
    expect(html).toContain('report.json (scanned 2026-11-01T10:00:00.000Z by Clear A11Y 0.1.0)');
    expect(html).toContain(
      '<span class="rt-mark" aria-hidden="true" data-mark="✓"></span>Resolved: 1',
    );
    expect(html).toMatch(/<strong>Pass:<\/strong> Reachable with the Tab key/);
    expect(html).toContain('Question for you');
    expect(html).toContain('(logged by a tester)');
    // Still-open item links to the finding in this report; new findings are listed with links.
    expect(html).toMatch(/In this report<\/dt><dd><a href="#finding-\d+">finding \d+<\/a>/);
    expect(html).toMatch(
      /New since your last report \(\d+\)<\/h3><ul class="rt-new"><li><a href="#finding-/,
    );
  });

  it('HTML: escapes page-derived text in retest items', () => {
    const html = toHtml(result);
    expect(html).not.toContain(XSS.script);
    expect(html).not.toContain(XSS.attr);
    expect(html).toContain('&lt;script&gt;');
  });

  it('HTML: no section without a retest', () => {
    // The report app's code names every view, so check the markup only.
    const html = toHtml(sampleResult());
    const markup = stripScripts(html);
    expect(markup).not.toContain('since-last');
    // Nor does the app's data offer it (no sidebar entry, no search result).
    const data = /<script type="application\/json" id="ca-report-data">([\s\S]*?)<\/script>/.exec(
      html,
    )?.[1];
    expect(data).toBeDefined();
    expect(data).not.toContain('#since-last');
  });

  it('text: starts with the retest block', () => {
    const text = toText(result);
    expect(text.startsWith('SINCE YOUR LAST REPORT')).toBe(true);
    expect(text).toContain('✓ Resolved: 1');
    expect(text).toContain('✗ Still open: 1');
    expect(text).toContain('Question: The element is gone.');
  });

  it('markdown: counts and the items that still need work, escaped', () => {
    const md = toMarkdownSummary(result);
    expect(md).toContain('### Since your last report');
    expect(md).toContain('| ✓ Resolved | 1 |');
    expect(md).toContain('| ? Element removed | 1 |');
    expect(md).not.toContain(XSS.script);
    expect(md).not.toMatch(/\| ✓ Resolved \| `keyboard\/click-not-focusable`/);
  });

  it('SARIF: baselineState per result and the retest summary in run properties', () => {
    const run = toSarif(result).runs[0]!;
    const states = run.results.map((r) => r.baselineState);
    expect(states[0]).toBe('unchanged');
    expect(states.slice(1).every((s) => s === 'new')).toBe(true);
    const retest = run.properties?.['retest'] as { counts: Record<string, number> };
    expect(retest.counts['element-removed']).toBe(1);
    expect(toSarif(sampleResult()).runs[0]!.results[0]!.baselineState).toBeUndefined();
  });
});
