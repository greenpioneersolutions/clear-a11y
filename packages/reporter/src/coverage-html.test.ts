import type { CoverageReport, CoverageView } from '@clear-a11y/core';
import { toCoverageHtml } from './coverage-html.js';

const HOSTILE = '<script>alert(1)</script>';
const HOSTILE_URL = `https://a.test/"><img src=x onerror=alert(1)>?q=${HOSTILE}`;

const view = (url: string, patch: Partial<CoverageView> = {}): CoverageView => ({
  url,
  state: 'default',
  viewport: 'desktop',
  status: 'not-scanned',
  sources: [],
  optIn: [],
  ...patch,
});

function sample(): CoverageReport {
  return {
    v: 1,
    generatedAt: '2026-12-10T12:00:00.000Z',
    site: 'https://a.test/',
    index: '.clear-a11y/index.jsonl',
    maxAgeDays: 30,
    viewports: ['desktop'],
    discovery: { method: 'crawl', capped: true },
    summary: { pages: 3, views: 4, covered: 1, partial: 1, stale: 0, 'not-scanned': 2 },
    pages: [
      {
        url: 'https://a.test/',
        views: [
          view('https://a.test/', {
            status: 'covered',
            sources: ['cli', 'extension'],
            optIn: ['ai'],
            lastScannedAt: '2026-12-09T10:05:00.000Z',
            report: 'reports/one/report.json',
          }),
          view('https://a.test/', {
            state: 'menu-open',
            status: 'partial',
            sources: ['mcp'],
            lastScannedAt: '2026-12-08T10:05:00.000Z',
            report: 'mcp/s-1/report.json',
          }),
        ],
      },
      { url: HOSTILE_URL, views: [view(HOSTILE_URL, { state: HOSTILE })] },
      { url: 'javascript:alert(1)', views: [view('javascript:alert(1)')] },
    ],
  };
}

describe('toCoverageHtml', () => {
  it('is a self-contained page with landmarks and no scripts', () => {
    const html = toCoverageHtml(sample());
    expect(html).toMatch(/^<!doctype html>\n<html lang="en">/);
    expect(html).toContain("default-src 'none'");
    expect(html).toContain('<main id="main"');
    expect(html).toContain('<header class="site">');
    expect(html).toContain('<footer class="site">');
    expect(html).toContain('<nav class="toc" aria-label="Coverage map sections">');
    expect(html).not.toMatch(/<link |<img /i);
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/<form|<input|<select/i);
  });

  it('shows the summary by status in a real table with row and column headers', () => {
    const html = toCoverageHtml(sample());
    expect(html).toContain('<caption id="summary-caption">Page views by status</caption>');
    expect(html).toContain(
      '<tr><th scope="row">Not scanned</th><td class="num">2</td><td>No saved scan lists this page view yet.</td></tr>',
    );
    expect(html).toContain('<tr><th scope="row">Covered</th><td class="num">1</td>');
    expect(html).toContain('<th scope="col">Status</th>');
    expect(html).toContain('3 pages, 4 page views at viewport <code>desktop</code>.');
    expect(html).toContain('Discovery stopped at <code>crawl.maxPages</code>');
    expect(html).toContain('Covered is not the same as accessible.');
  });

  it('gives every page a heading and a table, with each status as text', () => {
    const html = toCoverageHtml(sample());
    expect(html).toContain(
      '<h3 id="page-1-h"><a href="https://a.test/">https://a.test/</a></h3><table><caption>Page views of this page: 1 covered, 1 partial</caption>',
    );
    expect(html).toContain(
      '<tr><th scope="row"><code>default</code> state, <code>desktop</code></th><td><strong>Covered</strong></td><td>2026-12-09 10:05 UTC<br>Report <code>reports/one/report.json</code></td><td>CLI, Chrome extension<br>With AI checks</td></tr>',
    );
    expect(html).toContain('<td><strong>Partial</strong></td>');
    expect(html).toContain(
      '<td><strong>Not scanned</strong></td><td>Never</td><td>Nobody yet</td>',
    );
    expect(html.match(/<table>/g)).toHaveLength(4);
    expect(html.match(/<th scope="row">/g)).toHaveLength(5 + 4);
  });

  it('escapes hostile URLs and states and links only http(s) URLs', () => {
    const html = toCoverageHtml(sample());
    expect(html).not.toContain(HOSTILE);
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('href="javascript:');
    expect(html).toContain('<h3 id="page-3-h">javascript:alert(1)</h3>');
    // The hostile http URL is a link, with its quote escaped in the attribute (as the URL parser
    // percent-encodes it) and in the text.
    expect(html).not.toMatch(/href="[^"]*"><img/);
    expect(html).toContain('&quot;&gt;&lt;img src=x onerror=alert(1)&gt;');
  });

  it('handles a map with no pages', () => {
    const empty = {
      ...sample(),
      discovery: { method: 'urls' as const, capped: false },
      summary: { pages: 0, views: 0, covered: 0, partial: 0, stale: 0, 'not-scanned': 0 },
      pages: [],
    };
    const html = toCoverageHtml(empty);
    expect(html).toContain('No pages found.');
    expect(html).toContain('The pages come from a list of URLs.');
    expect(html).not.toContain('Discovery stopped');
  });

  it('is deterministic', () => {
    expect(toCoverageHtml(sample())).toBe(toCoverageHtml(sample()));
  });

  it('shows represented page views as their own state, never as scanned', () => {
    const rep = 'https://a.test/products/1';
    const report: CoverageReport = {
      ...sample(),
      sample: { file: '.clear-a11y/sample/sample.json', seed: 'abc123' },
      summary: {
        pages: 3,
        views: 3,
        covered: 1,
        partial: 0,
        stale: 0,
        'not-scanned': 2,
        represented: 1,
      },
      pages: [
        {
          url: rep,
          views: [
            view(rep, {
              status: 'covered',
              sources: ['cli'],
              lastScannedAt: '2026-12-09T10:05:00.000Z',
              report: 'reports/one/report.json',
            }),
          ],
        },
        {
          url: 'https://a.test/products/2',
          views: [view('https://a.test/products/2', { representedBy: rep })],
        },
        { url: 'https://a.test/contact', views: [view('https://a.test/contact')] },
      ],
    };
    const html = toCoverageHtml(report);
    // The summary splits not scanned into the rest and the represented ones; rows add up.
    expect(html).toContain(
      '<tr><th scope="row">Not scanned</th><td class="num">1</td><td>No saved scan lists this page view, and no scanned sampled page stands for it.</td></tr>',
    );
    expect(html).toMatch(
      /<tr><th scope="row">Represented, not scanned<\/th><td class="num">1<\/td><td>Not scanned itself\./,
    );
    expect(html).toContain('A represented page was not scanned at all');
    expect(html).toContain(
      'Represented pages come from the page sample <code>.clear-a11y/sample/sample.json</code> (seed <code>abc123</code>).',
    );
    // The represented row names its sampled page, says never scanned and checked by nobody.
    expect(html).toContain(
      `<td><strong>Repre&shy;sented, not scanned</strong><br>By the sampled page <span class="rep"><a href="${rep}">${rep}</a></span></td><td>Never</td><td>Nobody yet</td>`,
    );
    expect(html).toContain(
      '<caption>Page views of this page: 1 represented, not scanned</caption>',
    );
    expect(html).not.toContain('<td><strong>Covered</strong><br>By');
    // A not-scanned view nobody stands for stays plain "Not scanned".
    expect(html).toContain('<td><strong>Not scanned</strong></td><td>Never</td>');
  });

  it('leaves the represented state out of a map drawn without a sample', () => {
    const html = toCoverageHtml(sample());
    expect(html).not.toContain('Represented');
  });
});
