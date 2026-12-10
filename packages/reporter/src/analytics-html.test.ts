import {
  formatDuration,
  renderAnalyticsHtml,
  type AnalyticsDashboardData,
} from './analytics-html.js';

const HOSTILE = '<script>alert(1)</script>';
const HOSTILE_ATTR = '"><img src=x onerror=alert(1)>';
const DAY = 86_400_000;

const tiers = (violation: number, likely: number, review: number) => ({
  violation,
  likely,
  'needs-review': review,
  total: violation + likely + review,
});

function sample(): AnalyticsDashboardData {
  return {
    generatedAt: '2026-12-06T09:30:00.000Z',
    server: 'https://a11y.internal.example.com',
    query: {
      repo: 'acme/shop',
      since: '2026-11-01T00:00:00.000Z',
      until: '2026-11-30T23:59:59.999Z',
    },
    summary: {
      runs: 12,
      runsByRepo: [
        { repo: 'acme/shop', runs: 9, lastRunAt: '2026-11-29T14:05:00.000Z' },
        { repo: null, runs: 3, lastRunAt: '2026-11-20T08:00:00.000Z' },
      ],
      topRecurringRules: [
        { ruleId: 'keyboard/focus-not-visible', runs: 8, repos: 1, findings: 40 },
        { ruleId: 'static/image-alt', runs: 5, repos: 2, findings: 7 },
      ],
      findingsByTier: tiers(20, 25, 2),
      bySource: [
        { source: 'action', runs: 7 },
        { source: 'cli', runs: 5 },
      ],
      outcomes: {
        retest: { resolved: 4, 'still-open': 2 },
        review: null,
        fix: { drafted: 3, kept: 2, dropped: 1, skipped: 0, error: 0 },
      },
    },
    lifecycle: {
      window: { since: '2026-11-01T00:00:00.000Z', until: '2026-11-30T23:59:59.999Z' },
      summary: {
        open: tiers(2, 5, 1),
        newInWindow: 9,
        fixedInWindow: 6,
        reopenedInWindow: 1,
        timeToFix: {
          count: 6,
          medianMs: 3.5 * DAY,
          byTier: {
            violation: { count: 2, medianMs: DAY },
            likely: { count: 4, medianMs: 5 * DAY },
            'needs-review': { count: 0, medianMs: null },
          },
        },
      },
      trend: [
        {
          weekStart: '2026-10-26T00:00:00.000Z',
          runs: 3,
          open: tiers(3, 6, 1),
          new: 4,
          fixed: 1,
          reopened: 0,
        },
        {
          weekStart: '2026-11-02T00:00:00.000Z',
          runs: 9,
          open: tiers(2, 5, 1),
          new: 5,
          fixed: 5,
          reopened: 1,
        },
      ],
    },
  };
}

function empty(): AnalyticsDashboardData {
  const zero = tiers(0, 0, 0);
  return {
    generatedAt: '2026-12-06T09:30:00.000Z',
    server: 'https://a11y.internal.example.com',
    query: {},
    summary: {
      runs: 0,
      runsByRepo: [],
      topRecurringRules: [],
      findingsByTier: zero,
      bySource: [],
      outcomes: { retest: null, review: null, fix: null },
    },
    lifecycle: {
      window: {},
      summary: {
        open: zero,
        newInWindow: 0,
        fixedInWindow: 0,
        reopenedInWindow: 0,
        timeToFix: {
          count: 0,
          medianMs: null,
          byTier: {
            violation: { count: 0, medianMs: null },
            likely: { count: 0, medianMs: null },
            'needs-review': { count: 0, medianMs: null },
          },
        },
      },
      trend: [],
    },
  };
}

describe('renderAnalyticsHtml', () => {
  const html = renderAnalyticsHtml(sample());

  it('is a complete, landmarked, self-contained document without scripts', () => {
    expect(html).toMatch(/^<!doctype html>\n<html lang="en">/);
    expect(html).toContain(
      '<title>Accessibility analytics: acme/shop, 2026-11-01 to 2026-11-30 – Clear A11Y</title>',
    );
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
    expect(html).toContain('<a class="skip-link" href="#main">');
    expect(html).toContain('<header class="site">');
    expect(html).toContain('<nav class="toc" aria-label="Dashboard sections">');
    expect(html).toContain('<main id="main" tabindex="-1">');
    expect(html).toContain('<footer class="site">');
    expect(html).not.toContain('<script');
    expect(html).not.toMatch(/\b(src|srcset)=/);
    expect(html).toContain("default-src 'none'");
  });

  it('shows the headline numbers as text', () => {
    expect(html).toContain('<dt>Open findings</dt><dd><span class="stat">8</span>');
    expect(html).toContain('2 violation, 5 likely, 1 needs review');
    expect(html).toContain('<dt>New in window</dt><dd><span class="stat">9</span>');
    expect(html).toContain('<dt>Fixed in window</dt><dd><span class="stat">6</span>');
    expect(html).toContain('<dt>Median time to fix</dt><dd><span class="stat">3.5 days</span>');
    expect(html).toContain('1 finding reopened');
  });

  it('uses real table semantics: captions, column and row headers', () => {
    const tables = html.match(/<table>/g) ?? [];
    expect(tables.length).toBeGreaterThanOrEqual(6);
    expect(html.match(/<caption id="[a-z-]+">/g)).toHaveLength(tables.length);
    expect(html).toContain(
      '<caption id="trend-caption">Runs, new, fixed and reopened findings per week</caption>',
    );
    expect(html).toContain('<th scope="col">Week starting</th>');
    expect(html).toContain(
      '<caption id="trend-open-caption">Open findings at the end of each week, by tier</caption>',
    );
    expect(html).toContain('<th scope="col" class="num">Total</th>');
    expect(html).toContain(
      '<tr><th scope="row">2026-11-02</th><td class="num">9</td><td class="num">5</td><td class="num">5</td><td class="num">1</td></tr>',
    );
    // Every body row starts with a row header.
    for (const row of html.match(/<tbody>.*?<\/tbody>/gs) ?? [])
      for (const tr of row.match(/<tr>.*?<\/tr>/g) ?? [])
        expect(tr).toMatch(/^<tr><(th scope="row"|td colspan)/);
    // No table needs a scrolling region: none is wider than five columns.
    expect(html).not.toContain('table-scroll');
    for (const head of html.match(/<thead>.*?<\/thead>/g) ?? [])
      expect((head.match(/<th /g) ?? []).length).toBeLessThanOrEqual(5);
  });

  it('lists repos, sources, recurring rules and outcomes', () => {
    expect(html).toContain(
      '<code>acme/shop</code></th><td class="num">9</td><td>2026-11-29 14:05 UTC</td>',
    );
    expect(html).toContain('<span class="note">No repo name</span>');
    expect(html).toContain('<th scope="row">GitHub Action</th><td class="num">7</td>');
    expect(html).toContain('<code>keyboard/focus-not-visible</code></th><td class="num">8</td>');
    expect(html).toContain('<th scope="row">Resolved</th><td class="num">4</td>');
    expect(html).toContain('<th scope="row">Still open</th><td class="num">2</td>');
    expect(html).toContain('No run in this window reported guided review answers.');
    expect(html).toContain('<th scope="row">Kept (proven by a retest)</th><td class="num">2</td>');
  });

  it('labels the extension and MCP sources', () => {
    const data = sample();
    data.summary.bySource = [
      { source: 'mcp', runs: 4 },
      { source: 'extension', runs: 2 },
    ];
    const out = renderAnalyticsHtml(data);
    expect(out).toContain('<th scope="row">MCP server</th><td class="num">4</td>');
    expect(out).toContain('<th scope="row">Chrome extension</th><td class="num">2</td>');
  });

  it('labels the tier columns honestly and counts only named repos', () => {
    expect(html).toContain('<th scope="col" class="num">Open at end of window</th>');
    expect(html).toContain('<th scope="col" class="num">Fixes timed</th>');
    expect(html).not.toContain('Open now');
    expect(html).toContain('from 1 repo</span>');
  });

  it('falls back to the raw key for names that are only inherited, and orders outcomes', () => {
    const data = sample();
    data.summary.bySource = [{ source: 'constructor', runs: 1 }];
    data.summary.outcomes = {
      retest: { zzz: 1, 'still-open': 2, resolved: 3, aaa: 4 },
      review: { manual: 1, confirmed: 2, constructor: 3 },
      fix: { error: 1, drafted: 2 },
    };
    const out = renderAnalyticsHtml(data);
    expect(out).toContain('<th scope="row">constructor</th><td class="num">1</td>');
    expect(out).not.toContain('function Object()');
    // Search each outcome table from its own heading: `constructor` is also a source row above.
    const order = (kind: string, labels: string[]) => {
      const start = out.indexOf(`id="${kind}-h"`);
      return labels.map((l) => out.indexOf(`<th scope="row">${l}</th>`, start));
    };
    const sorted = (xs: number[]) =>
      xs.every((x, i) => x >= 0 && (i === 0 || x > (xs[i - 1] as number)));
    expect(sorted(order('retest', ['Resolved', 'Still open', 'aaa', 'zzz']))).toBe(true);
    expect(sorted(order('review', ['Confirmed', 'Added by hand', 'constructor']))).toBe(true);
    expect(sorted(order('fix', ['Drafted', 'Error']))).toBe(true);
  });

  it('escapes planted strings in repo names, rule ids, sources, outcomes and the server', () => {
    const data = sample();
    data.query.repo = HOSTILE;
    data.server = HOSTILE_ATTR;
    data.summary.runsByRepo[0] = { repo: HOSTILE, runs: 1, lastRunAt: HOSTILE_ATTR };
    data.summary.topRecurringRules[0] = { ruleId: HOSTILE_ATTR, runs: 1, repos: 1, findings: 1 };
    data.summary.bySource[0] = { source: HOSTILE, runs: 1 };
    data.summary.outcomes.retest = { [HOSTILE]: 1 };
    const [week] = data.lifecycle.trend;
    if (week) week.weekStart = HOSTILE;
    const out = renderAnalyticsHtml(data);
    expect(out).not.toContain('<script>');
    expect(out).not.toContain('<img');
    expect(out).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(out).toContain('&quot;&gt;&lt;img src=x onerror=alert(1)&gt;');
  });

  it('says so when there are no runs in the window', () => {
    const out = renderAnalyticsHtml(empty());
    expect(out).toContain('<strong>No runs in this window.</strong>');
    expect(out).toContain(
      '<title>Accessibility analytics: all repos, all time – Clear A11Y</title>',
    );
    expect(out.match(/<td colspan="5">No runs in this window.<\/td>/g)).toHaveLength(2);
    expect(out).toContain('<td colspan="3">No runs in this window.</td>');
    expect(out).toContain('<td colspan="4">No findings in this window.</td>');
    expect(out).toContain('No run in this window reported retest outcomes.');
    expect(out).toContain('<span class="stat">No fixes yet</span>');
  });

  it('is deterministic', () => {
    expect(renderAnalyticsHtml(sample())).toBe(html);
  });
});

describe('formatDuration', () => {
  it.each([
    [null, 'No fixes yet'],
    [30_000, 'under a minute'],
    [60_000, '1 minute'],
    [45 * 60_000, '45 minutes'],
    [6.5 * 3_600_000, '6.5 hours'],
    [3 * DAY, '3 days'],
    [3.25 * DAY, '3.3 days'],
  ])('formats %s ms as %s', (ms, text) => {
    expect(formatDuration(ms)).toBe(text);
  });
});
