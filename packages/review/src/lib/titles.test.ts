import type { ScanResult } from '@clear-a11y/core';
import { buildAuditReport } from './audit.js';
import { renderAuditHtml } from './audit-html.js';
import { overlayTitles, toOverlayItem } from './live.js';
import { buildQueue } from './queue.js';
import { ReviewSessionSchema } from './schema.js';
import { createSession } from './session.js';
import {
  isTitleQuestion,
  MAX_TITLE_ROWS,
  mergeTitleRows,
  recordTitleRow,
  SITE_TITLE_QUESTION,
  titleRowsFromScan,
  titleRowsFromViews,
  titleTable,
  type PageTitleRow,
} from './titles.js';
import { finding, scanResult } from '../../test/data.js';

const NOW = new Date('2026-12-20T10:00:00.000Z');
const url = (path: string) => `http://127.0.0.1:4173${path}`;

const row = (path: string, title: string, over: Partial<PageTitleRow> = {}): PageTitleRow => ({
  url: url(path),
  state: 'default',
  viewport: 'desktop',
  title,
  source: 'scan',
  ...over,
});

/** A shared-title question from the runner's site pass, with the main headings it read. */
const duplicateTitle = () =>
  finding({
    ruleId: 'at/page-title-duplicate',
    engine: 'runner',
    wcag: ['2.4.2'],
    tier: 'needs-review',
    url: url('/help/delivery'),
    selector: 'title',
    message: '2 different pages have the same title, "Help".',
    question: '2 pages are all titled "Help". Does that title say what each of them is?',
    evidence: {
      html: '<title>Help</title>',
      data: {
        title: 'Help',
        pageCount: 2,
        pages: [
          { url: url('/help/delivery'), heading: 'Delivery' },
          { url: url('/help/returns'), heading: '  Returns   and refunds ' },
          { url: 42 },
          'not a page',
        ],
      },
    },
  });

const resultWithPages = (): ScanResult => ({
  ...scanResult([duplicateTitle()]),
  pages: [
    { url: url('/'), viewport: 'desktop', states: ['default'], title: 'Northwind Gardens' },
    { url: url('/'), viewport: 'mobile', states: ['default'], title: 'Northwind Gardens' },
    { url: url('/help/delivery'), viewport: 'desktop', states: ['default'], title: 'Help' },
    { url: url('/help/returns'), viewport: 'desktop', states: ['default'], title: ' Help ' },
    { url: url('/broken'), viewport: 'desktop', states: [], title: '', error: 'net::ERR' },
    { url: url('/untitled'), viewport: 'desktop', states: ['default'], title: '' },
    { url: url('/unread'), viewport: 'desktop', states: ['default'] },
  ],
});

describe('page-title table (2.4.2, #203 item 5)', () => {
  it('treats only 2.4.2 findings as title questions', () => {
    expect(isTitleQuestion(duplicateTitle())).toBe(true);
    expect(isTitleQuestion(finding({ wcag: ['2.4.6', '2.4.2'] }))).toBe(true);
    expect(isTitleQuestion(finding({ wcag: ['2.4.7'] }))).toBe(false);
  });

  it("builds one row per scanned page from the report's pages, with headings from the evidence", () => {
    const rows = titleRowsFromScan(resultWithPages());
    expect(rows).toEqual([
      row('/', 'Northwind Gardens'),
      row('/help/delivery', 'Help', { heading: 'Delivery' }),
      row('/help/returns', 'Help', { heading: 'Returns and refunds' }),
      row('/untitled', ''),
    ]);
  });

  it('takes main headings from runner or crawler title views when the caller has them', () => {
    const rows = titleRowsFromScan(resultWithPages(), [
      { url: url('/'), viewport: 'desktop', title: 'Northwind Gardens', heading: 'Welcome' },
      {
        url: url('/account'),
        viewport: 'desktop',
        title: 'Account',
        heading: 'Your orders',
        state: 'default',
      },
    ]);
    expect(rows[0]).toEqual(row('/', 'Northwind Gardens', { heading: 'Welcome' }));
    expect(rows.at(-1)).toEqual(row('/account', 'Account', { heading: 'Your orders' }));
  });

  it('turns views into rows, defaulting the state and cleaning the text', () => {
    expect(
      titleRowsFromViews(
        [{ url: url('/a'), viewport: 'mobile', title: '  A \n page ', heading: ' ' }],
        'review',
      ),
    ).toEqual([row('/a', 'A page', { viewport: 'mobile', source: 'review' })]);
  });

  it('replaces a scan row with the live read and puts a new state after its page', () => {
    const rows = [row('/a', 'A'), row('/b', 'B')];
    const merged = mergeTitleRows(rows, [
      row('/a', 'A', { heading: 'Alpha', source: 'review' }),
      row('/a', 'A', { state: 'dialog:open#help', source: 'review' }),
      row('/a', 'A (mobile)', { viewport: 'mobile' }),
      row('/c', 'C', { source: 'review' }),
    ]);
    expect(merged).toEqual([
      row('/a', 'A', { heading: 'Alpha', source: 'review' }),
      row('/a', 'A', { state: 'dialog:open#help', source: 'review' }),
      row('/b', 'B'),
      row('/c', 'C', { source: 'review' }),
    ]);
  });

  it('keeps at most MAX_TITLE_ROWS rows', () => {
    const many = Array.from({ length: MAX_TITLE_ROWS + 20 }, (_, i) => row(`/p${i}`, `P${i}`));
    expect(mergeTitleRows([], many)).toHaveLength(MAX_TITLE_ROWS);
  });

  it('counts the other pages that share a title, ignoring case, spaces and query strings', () => {
    const table = titleTable(
      [
        row('/a', 'Help'),
        row('/a', 'Help', { state: 'menu:open' }),
        row('/a?page=2', 'help'),
        row('/b', ' HELP '),
        row('/c', 'Contact'),
        row('/d', ''),
        row('/e', ''),
      ],
      { current: { url: url('/b'), state: 'default' } },
    );
    expect(table.question).toBe(SITE_TITLE_QUESTION);
    expect(table.rows.map((r) => [r.page, r.sharedWith, r.current])).toEqual([
      ['/a', 1, false],
      ['/a', 1, false],
      ['/a?page=2', 1, false],
      ['/b', 1, true],
      ['/c', 0, false],
      ['/d', 0, false],
      ['/e', 0, false],
    ]);
    expect(table.more).toBe(0);
  });

  it('keeps the row on screen when the list is cut', () => {
    const rows = Array.from({ length: 10 }, (_, i) => row(`/p${i}`, `P${i}`));
    const table = titleTable(rows, { current: { url: url('/p8'), state: 'default' }, limit: 3 });
    expect(table.rows.map((r) => r.page)).toEqual(['/p0', '/p1', '/p8']);
    expect(table.more).toBe(7);
  });

  it('handles long adversarial titles quickly', () => {
    const long = `${' \t'.repeat(50_000)}x${'\n '.repeat(50_000)}`;
    const start = Date.now();
    const rows = titleRowsFromViews([{ url: url('/a'), viewport: 'desktop', title: long }]);
    titleTable([...rows, row('/b', long)]);
    expect(Date.now() - start).toBeLessThan(1000);
    expect(rows[0]?.title).toBe('x');
  });

  it('fills the session from the scan, and older sessions without titles still load', () => {
    const session = createSession({
      result: resultWithPages(),
      reportPath: 'report.json',
      tester: 'Sam',
      now: NOW,
      id: 'titles',
    });
    expect(session.titles).toHaveLength(4);
    const { titles: _t, ...older } = session;
    expect(ReviewSessionSchema.parse(older).titles).toBeUndefined();
    const plain = createSession({
      result: scanResult([finding()]),
      reportPath: 'report.json',
      tester: 'Sam',
      now: NOW,
    });
    expect(plain.titles).toBeUndefined();
  });

  it('records what the live page showed', () => {
    const session = createSession({
      result: resultWithPages(),
      reportPath: 'report.json',
      tester: 'Sam',
      now: NOW,
      id: 'titles',
    });
    const next = recordTitleRow(
      session,
      row('/untitled', 'Untitled', { heading: 'Price list', source: 'review' }),
    );
    expect(next.titles?.at(-1)).toEqual(
      row('/untitled', 'Untitled', { heading: 'Price list', source: 'review' }),
    );
    expect(ReviewSessionSchema.parse(next).titles).toEqual(next.titles);
  });

  it('shows the table on 2.4.2 items in the overlay, and only there', () => {
    const other = finding({ url: url('/help/delivery') });
    const result = { ...resultWithPages(), findings: [duplicateTitle(), other] };
    const session = createSession({
      result,
      reportPath: 'report.json',
      tester: 'Sam',
      now: NOW,
      id: 'titles',
    });
    const queue = buildQueue(session);
    const titleItem = queue.find((q) => q.finding.ruleId === 'at/page-title-duplicate');
    const otherItem = queue.find((q) => q.finding.id === other.id);
    if (!titleItem || !otherItem) throw new Error('queue items missing');

    const table = overlayTitles(session, titleItem.finding);
    expect(table?.rows.find((r) => r.current)?.page).toBe('/help/delivery');
    const shown = toOverlayItem(titleItem, 1, 2, 2, undefined, table ? { titles: table } : {});
    expect(shown.titles?.rows).toHaveLength(4);

    expect(overlayTitles(session, otherItem.finding)).toBeUndefined();
    // Passed by mistake for another item: not shown.
    expect(
      toOverlayItem(otherItem, 2, 2, 2, undefined, table ? { titles: table } : {}).titles,
    ).toBeUndefined();
  });

  it('lists the titles in the audit report, with text escaped', () => {
    let session = createSession({
      result: resultWithPages(),
      reportPath: 'report.json',
      tester: 'Sam',
      now: NOW,
      id: 'titles',
    });
    session = recordTitleRow(
      session,
      row('/untitled', '<script>alert(1)</script>', { source: 'review' }),
    );
    const report = buildAuditReport(session, { name: 'clear-a11y', version: '0.1.0' }, NOW);
    expect(report.titles).toHaveLength(4);
    const html = renderAuditHtml(report);
    expect(html).toContain('<h2 id="titles-h">Page titles</h2>');
    expect(html).toContain('<a href="#titles">Page titles</a>');
    expect(html).toContain('Returns and refunds');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>alert(1)');
    expect(html).toContain('No main heading');

    const plain = createSession({
      result: scanResult([finding()]),
      reportPath: 'report.json',
      tester: 'Sam',
      now: NOW,
    });
    const without = renderAuditHtml(buildAuditReport(plain, { name: 'x', version: '1' }, NOW));
    expect(without).not.toContain('id="titles"');
  });
});
