import {
  createFinding,
  summarize,
  type Evidence,
  type Finding,
  type ScanResult,
} from '@clear-a11y/core';
import { searchIndex } from '@clear-a11y/ui';
import { reportData } from '../../test/report-data.js';
import { XSS } from '../../test/sample.js';
import { renderFinding } from './finding.js';
import {
  comparisonSummary,
  MAX_ITEMS,
  MAX_TEXT,
  orderComparisonOf,
  ordinal,
  positionsIn,
  renderOrderComparison,
} from './reading-order.js';
import { toHtml } from './to-html.js';

function finding(ruleId: string, evidence: Evidence): Finding {
  return createFinding({
    ruleId,
    wcag: ['1.3.2'],
    tier: 'needs-review',
    confidence: 0.6,
    engine: 'engine-at',
    page: { url: 'http://127.0.0.1:4173/at/reading-order.html' },
    target: { selector: '#return-steps' },
    message: 'A screen reader reads these items in a different order than the page shows them.',
    question: 'Does reading these items in this order change their meaning?',
    evidence,
  });
}

const STEPS = ['Step 1: Choose the item', 'Step 2: Print the label', 'Step 3: Drop the parcel'];
const READ = [...STEPS].reverse();

const readingOrder = (more: Record<string, unknown> = {}) =>
  finding('at/reading-order', {
    announcement: READ.join(' / '),
    data: {
      source: 'virtual-screen-reader',
      reorderedBy: 'flex-direction: column-reverse',
      direction: 'ltr',
      spokenOrder: READ,
      visualOrder: STEPS,
      ...more,
    },
  });

describe('orderComparisonOf', () => {
  it('reads the spoken and visual orders of an at/reading-order finding', () => {
    expect(orderComparisonOf(readingOrder())).toEqual({
      kind: 'reading',
      read: READ,
      shown: STEPS,
      cause: 'flex-direction: column-reverse',
      direction: 'ltr',
    });
  });

  it('falls back to the announcement when the spoken order is missing', () => {
    const f = finding('at/reading-order', {
      announcement: 'B / A',
      data: { visualOrder: ['A', 'B'] },
    });
    expect(orderComparisonOf(f)).toEqual({ kind: 'reading', read: ['B', 'A'], shown: ['A', 'B'] });
  });

  it('reads the name pieces of an at/announcement-order finding', () => {
    const f = finding('at/announcement-order', {
      announcement: 'Buy now £20',
      data: { spokenParts: ['Buy now', '£20'], visualParts: ['£20', 'Buy now'] },
    });
    expect(orderComparisonOf(f)).toEqual({
      kind: 'name',
      read: ['Buy now', '£20'],
      shown: ['£20', 'Buy now'],
    });
  });

  it('reads a layout table row by row, with or without the column order', () => {
    const steps = finding('at/layout-table-reading-order', {
      data: {
        kind: 'steps',
        linearReading: ['1', '3', '2', '4'],
        columnOrder: ['1', '2', '3', '4'],
      },
    });
    expect(orderComparisonOf(steps)).toEqual({
      kind: 'table',
      read: ['1', '3', '2', '4'],
      shown: ['1', '2', '3', '4'],
    });
    const sentence = finding('at/layout-table-reading-order', {
      data: { kind: 'sentence', linearReading: ['Our shop opens', 'Prices', 'at nine'] },
    });
    expect(orderComparisonOf(sentence)).toEqual({
      kind: 'table',
      read: ['Our shop opens', 'Prices', 'at nine'],
      shown: [],
    });
  });

  it('gives nothing for other findings or data of the wrong shape', () => {
    expect(orderComparisonOf(finding('at/heading-empty', { data: { level: 2 } }))).toBeUndefined();
    expect(orderComparisonOf(finding('x', {}))).toBeUndefined();
    expect(orderComparisonOf(readingOrder({ visualOrder: 'A, B' }))).toBeUndefined();
    expect(orderComparisonOf(readingOrder({ visualOrder: [] }))).toBeUndefined();
    expect(orderComparisonOf(readingOrder({ visualOrder: ['A', 2] }))).toBeUndefined();
    expect(
      orderComparisonOf(
        finding('at/reading-order', { data: { spokenOrder: 'nope', visualOrder: ['A'] } }),
      ),
    ).toBeUndefined();
    expect(orderComparisonOf(readingOrder({ direction: 'sideways' }))?.direction).toBeUndefined();
  });

  it('caps the lists', () => {
    const many = Array.from({ length: 50 }, (_, i) => `Item ${i}`);
    const c = orderComparisonOf(readingOrder({ spokenOrder: many, visualOrder: many }));
    expect(c?.read).toHaveLength(MAX_ITEMS);
    expect(c?.shown).toHaveLength(MAX_ITEMS);
  });
});

describe('positionsIn', () => {
  it('gives each item its 1-based place in the other list', () => {
    expect(positionsIn(['C', 'B', 'A'], ['A', 'B', 'C'])).toEqual([3, 2, 1]);
  });

  it('matches repeated text in order and leaves missing items out', () => {
    expect(positionsIn(['More', 'X', 'More'], ['More', 'More'])).toEqual([1, undefined, 2]);
  });

  it('is linear on long lists', () => {
    const many = Array.from({ length: 20_000 }, () => 'same');
    const start = Date.now();
    expect(positionsIn(many, many).at(-1)).toBe(20_000);
    expect(Date.now() - start).toBeLessThan(2_000);
  });
});

describe('ordinal', () => {
  it.each([
    [1, '1st'],
    [2, '2nd'],
    [3, '3rd'],
    [4, '4th'],
    [11, '11th'],
    [12, '12th'],
    [13, '13th'],
    [21, '21st'],
    [22, '22nd'],
    [30, '30th'],
    [111, '111th'],
  ])('%i -> %s', (n, s) => expect(ordinal(n)).toBe(s));
});

describe('comparisonSummary', () => {
  it('counts the items that moved and names the cause', () => {
    expect(comparisonSummary(orderComparisonOf(readingOrder())!)).toBe(
      'Reading order and on-screen order: 2 of 3 items in a different place. Moved by flex-direction: column-reverse.',
    );
  });

  it('says when the container reads right to left', () => {
    expect(comparisonSummary(orderComparisonOf(readingOrder({ direction: 'rtl' }))!)).toContain(
      'The container reads right to left.',
    );
  });

  it('describes a table read row by row with no column order', () => {
    expect(comparisonSummary({ kind: 'table', read: ['a', 'b'], shown: [] })).toBe(
      'How a screen reader reads this table: 2 cells, row by row.',
    );
  });
});

describe('renderOrderComparison', () => {
  const html = renderOrderComparison(readingOrder(), 'finding-1');

  it('shows both orders as labelled ordered lists, side by side', () => {
    expect(html).toContain('<figure class="order-compare">');
    expect(html).toContain(
      '<h5 class="oc-label" id="oc-finding-1-read">Screen reader order</h5><ol class="oc-list" aria-labelledby="oc-finding-1-read">',
    );
    expect(html).toContain(
      '<h5 class="oc-label" id="oc-finding-1-shown">On-screen order</h5><ol class="oc-list" aria-labelledby="oc-finding-1-shown">',
    );
    // Read order: step 3 first, and the page shows it 3rd.
    expect(html).toContain(
      '<li><span class="oc-text">Step 3: Drop the parcel</span> <span class="oc-tag oc-moved">shown 3rd</span></li>',
    );
    // Step 2 is in the same place in both: said in words, not colour.
    expect(html).toContain(
      '<li><span class="oc-text">Step 2: Print the label</span> <span class="oc-tag">same place</span></li>',
    );
    expect(html).toContain(
      '<li><span class="oc-text">Step 1: Choose the item</span> <span class="oc-tag oc-moved">read 3rd</span></li>',
    );
  });

  it('uses the table labels for a layout table', () => {
    const t = renderOrderComparison(
      finding('at/layout-table-reading-order', {
        data: { linearReading: ['1', '3', '2', '4'], columnOrder: ['1', '2', '3', '4'] },
      }),
      'finding-2',
    );
    expect(t).toContain('Row by row (how a screen reader reads it)');
    expect(t).toContain('Down the columns');
    expect(t).toContain('<span class="oc-tag oc-moved">3rd down the columns</span>');
  });

  it('shows one list when only the reading order is known', () => {
    const t = renderOrderComparison(
      finding('at/layout-table-reading-order', { data: { linearReading: ['a', 'b'] } }),
      'finding-3',
    );
    expect(t.match(/<ol /g)).toHaveLength(1);
    expect(t).not.toContain('oc-tag');
  });

  it('renders nothing for findings without orders', () => {
    expect(renderOrderComparison(finding('x', {}), 'finding-4')).toBe('');
  });

  it('keeps hostile page text as text and cuts long items', () => {
    const long = 'x'.repeat(5_000);
    const t = renderOrderComparison(
      readingOrder({ spokenOrder: [XSS.script, XSS.attr, long], visualOrder: [long, XSS.attr] }),
      `finding-${XSS.attr}`,
    );
    expect(t).not.toContain('<script>');
    expect(t).not.toContain('<img');
    expect(t).toContain('&lt;script&gt;');
    expect(t).not.toContain('x'.repeat(MAX_TEXT));
    expect(t).toContain(`${'x'.repeat(MAX_TEXT - 1)}…`);
  });
});

describe('in the report', () => {
  it('appears inside the finding article', () => {
    const html = renderFinding({ finding: readingOrder(), n: 7, rule: undefined });
    expect(html).toContain('<figure class="order-compare">');
    expect(html.indexOf('order-compare')).toBeLessThan(html.indexOf('details class="evidence"'));
  });

  it('marks the finding for the app’s Reading order view', () => {
    const findings = [readingOrder(), createFinding(plain())];
    const result: ScanResult = {
      schemaVersion: 1,
      tool: { name: 'clear-a11y', version: '0.0.0-test' },
      startedAt: '2026-01-01T00:00:00.000Z',
      finishedAt: '2026-01-01T00:00:01.000Z',
      targets: ['http://127.0.0.1:4173/at/reading-order.html'],
      pages: [
        {
          url: 'http://127.0.0.1:4173/at/reading-order.html',
          viewport: 'desktop',
          states: ['default'],
        },
      ],
      findings,
      errors: [],
      summary: summarize(findings),
    };
    const data = reportData(toHtml(result));
    expect(data.findings.map((f) => [f.ruleId, f.readingOrder])).toEqual(
      expect.arrayContaining([
        ['at/reading-order', true],
        ['static/image-alt', false],
      ]),
    );
    expect(
      searchIndex(data.search, 'reading order').some(
        (h) => h.kind === 'view' && h.href === '#reading-order',
      ),
    ).toBe(true);
  });
});

function plain(): Parameters<typeof createFinding>[0] {
  return {
    ruleId: 'static/image-alt',
    wcag: ['1.1.1'],
    tier: 'violation',
    confidence: 0.95,
    engine: 'engine-static',
    page: { url: 'http://127.0.0.1:4173/at/reading-order.html' },
    target: { selector: '#hero' },
    message: 'Image has no text alternative.',
    evidence: {},
  };
}
