import type { FindingHit, PageHit } from './search.js';

/**
 * CSV export of search results (RFC 0003): a header row, RFC 4180 quoting and CRLF line ends.
 *
 * Page and finding text is untrusted, and spreadsheets run a cell that starts with `=`, `+`, `-`,
 * `@`, a tab or a carriage return as a formula. Such a text cell gets a leading `'`, so it opens
 * as text. Numbers are written as they are.
 */

export type CsvCell = string | number | boolean | undefined;

const FORMULA_STARTS = new Set(['=', '+', '-', '@', '\t', '\r']);

function cell(value: CsvCell): string {
  if (value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  const text = FORMULA_STARTS.has(value.charAt(0)) ? `'${value}` : value;
  const quote =
    text.includes('"') || text.includes(',') || text.includes('\n') || text.includes('\r');
  return quote ? `"${text.replace(/"/g, '""')}"` : text;
}

/** A CSV document: the header row, then one row per entry, every line ending in CRLF. */
export function toCsv(header: readonly string[], rows: readonly (readonly CsvCell[])[]): string {
  return [header, ...rows].map((row) => `${row.map(cell).join(',')}\r\n`).join('');
}

/** Finding search results as CSV. */
export function findingHitsToCsv(items: readonly FindingHit[]): string {
  return toCsv(
    [
      'URL',
      'Site',
      'Viewport',
      'State',
      'Tier',
      'Status',
      'Rule',
      'WCAG',
      'Message',
      'Selector',
      'Finding id',
      'Last seen',
      'Fixed in scan',
    ],
    items.map((f) => [
      f.url,
      f.site,
      f.viewport,
      f.state,
      f.tier,
      f.status,
      f.ruleId,
      f.wcag.join(' '),
      f.message,
      f.selector,
      f.findingId,
      f.lastSeenAt,
      f.fixedInScan,
    ]),
  );
}

/** Page search results as CSV. */
export function pageHitsToCsv(items: readonly PageHit[]): string {
  return toCsv(
    [
      'URL',
      'Site',
      'Last scanned',
      'Never scanned',
      'Open violations',
      'Open likely',
      'Open needs review',
      'Not re-checked',
    ],
    items.map((p) => [
      p.url,
      p.site,
      p.lastScanned,
      p.neverScanned,
      p.open.violation,
      p.open.likely,
      p.open.needsReview,
      p.notRechecked,
    ]),
  );
}
