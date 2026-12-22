import type { Finding, ScanResult } from '@clear-a11y/core';
import { normalizeTitle, pageKey, shortPath } from '@clear-a11y/runner';
import { z } from 'zod';
import type { ReviewSession } from './schema.js';

/**
 * The site's page titles in one table (2.4.2 Page Titled, #203 item 5). A title question is about
 * the whole site: whether each title says what its page is, and whether pages can be told apart.
 * So a reviewer sees every page's title next to its main heading and address in one place, whatever
 * title question they are answering.
 *
 * The rows come from the scan (each page's title, read in its default state; main headings from
 * the runner's title views kept in `at/page-title-duplicate` evidence) and from the live page
 * during review (the crawler's title reader, `readTitleSnapshot`, once per page and state opened).
 * Display only: nothing here creates, changes or clears a finding.
 */

/** One page view's title, as the table shows it. */
export const PageTitleRowSchema = z.object({
  url: z.string(),
  /** "default" or the state the reviewer opened. */
  state: z.string(),
  viewport: z.string(),
  /** `document.title`; empty when the page has none. */
  title: z.string(),
  /** The main heading: the first visible `<h1>` in `<main>`, else the first visible `<h1>`. */
  heading: z.string().optional(),
  /** `scan`: read during the scan. `review`: read on the live page during this review. */
  source: z.enum(['scan', 'review']),
});
export type PageTitleRow = z.infer<typeof PageTitleRowSchema>;

/**
 * A title view as the runner (`PageTitleView`, #276) or the crawler (`TitleStep`, #289) records it.
 * Runner views have no state: they are read in the default state.
 */
export interface TitleViewLike {
  url: string;
  title: string;
  heading?: string;
  viewport: string;
  state?: string;
}

/** The question the table helps answer, once for the site. */
export const SITE_TITLE_QUESTION =
  'Does each title say what its page is about, and can you tell the pages apart?';

/** Rows kept per session. */
export const MAX_TITLE_ROWS = 500;
/** Characters kept of a title or heading. */
const MAX_TEXT = 300;

const clean = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
const rowKey = (r: Pick<PageTitleRow, 'url' | 'state'>) => `${r.url}\u0000${r.state}`;

/** Findings on 2.4.2 Page Titled: the items that show the title table. Pure. */
export function isTitleQuestion(f: Pick<Finding, 'wcag'>): boolean {
  return f.wcag.includes('2.4.2');
}

/** Rows from title views (runner or crawler). Pure. */
export function titleRowsFromViews(
  views: readonly TitleViewLike[],
  source: PageTitleRow['source'] = 'scan',
): PageTitleRow[] {
  return views.map((v) => {
    const heading = v.heading ? clean(v.heading) : '';
    return {
      url: v.url,
      state: v.state ?? 'default',
      viewport: v.viewport,
      title: clean(v.title),
      ...(heading ? { heading } : {}),
      source,
    };
  });
}

/** Main headings the runner's title views left in `at/page-title-duplicate` evidence, by page. */
function headingsFromEvidence(findings: readonly Finding[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const f of findings) {
    const pages = f.evidence.data?.['pages'];
    if (!Array.isArray(pages)) continue;
    for (const p of pages as unknown[]) {
      if (!p || typeof p !== 'object') continue;
      const { url, heading } = p as { url?: unknown; heading?: unknown };
      if (typeof url !== 'string' || typeof heading !== 'string' || !heading.trim()) continue;
      const key = pageKey(url);
      if (!out.has(key)) out.set(key, clean(heading));
    }
  }
  return out;
}

/**
 * Merges rows: a later row for the same page and state replaces the earlier one in its place (a
 * live read replaces the scan's); a new state goes after the page's last row; a new page goes at
 * the end. One row per page and state: the first viewport's. At most `MAX_TITLE_ROWS`. Pure.
 */
export function mergeTitleRows(
  rows: readonly PageTitleRow[],
  more: readonly PageTitleRow[],
): PageTitleRow[] {
  const out = [...rows];
  for (const row of more) {
    const i = out.findIndex((r) => rowKey(r) === rowKey(row));
    if (i >= 0) {
      const old = out[i] as PageTitleRow;
      // A second viewport of a scanned page adds nothing; a live read replaces the scan's.
      if (old.viewport === row.viewport || row.source === 'review') out[i] = row;
      continue;
    }
    if (out.length >= MAX_TITLE_ROWS) continue;
    const last = out.map((r) => r.url).lastIndexOf(row.url);
    if (last >= 0) out.splice(last + 1, 0, row);
    else out.push(row);
  }
  return out;
}

/**
 * The scan's rows: each scanned page's title (default state, first viewport), in the report's page
 * order, with the main heading where the runner's title views left one in the evidence, then any
 * title views the caller has (`views`, from the runner or the crawler). Pages that failed to load
 * have no row. Pure.
 */
export function titleRowsFromScan(
  result: Pick<ScanResult, 'pages' | 'findings'>,
  views: readonly TitleViewLike[] = [],
): PageTitleRow[] {
  const headings = headingsFromEvidence(result.findings);
  const fromPages: PageTitleRow[] = [];
  for (const p of result.pages) {
    if (p.error || p.title === undefined) continue;
    const heading = headings.get(pageKey(p.url));
    fromPages.push({
      url: p.url,
      state: 'default',
      viewport: p.viewport,
      title: clean(p.title),
      ...(heading ? { heading } : {}),
      source: 'scan',
    });
  }
  const merged = mergeTitleRows([], fromPages);
  // Views carry the heading read with the title: they replace the page's row, heading included.
  const viewRows = titleRowsFromViews(views).map((r) => ({
    ...r,
    ...(r.heading
      ? {}
      : headings.has(pageKey(r.url))
        ? { heading: headings.get(pageKey(r.url)) }
        : {}),
  }));
  const out = [...merged];
  for (const row of viewRows) {
    const i = out.findIndex((r) => rowKey(r) === rowKey(row));
    if (i >= 0) out[i] = row;
    else if (out.length < MAX_TITLE_ROWS) out.push(row);
  }
  return out;
}

/** The session with a title read on the live page recorded. Pure. */
export function recordTitleRow(session: ReviewSession, row: PageTitleRow): ReviewSession {
  return { ...session, titles: mergeTitleRows(session.titles ?? [], [row]) };
}

/** One row of the table as shown. */
export interface TitleTableRow {
  url: string;
  /** The address's path and query, for display. */
  page: string;
  state: string;
  title: string;
  heading?: string;
  /** Other pages (by address, ignoring query, fragment and index file) with the same title. */
  sharedWith: number;
  /** The page and state on screen. */
  current: boolean;
  /** Where the row was read: a `review` row without a heading means the page showed none. */
  source: PageTitleRow['source'];
}

export interface TitleTable {
  question: string;
  rows: TitleTableRow[];
  /** Rows left out after `limit`. */
  more: number;
}

/**
 * The table for display: every row, with how many other pages share its title (compared without
 * case or extra spaces; empty titles are never "shared") and which row is on screen. The row on
 * screen is always kept when `limit` cuts the list. Pure.
 */
export function titleTable(
  rows: readonly PageTitleRow[],
  options: { current?: { url: string; state: string }; limit?: number } = {},
): TitleTable {
  const pagesByTitle = new Map<string, Set<string>>();
  for (const r of rows) {
    const t = normalizeTitle(r.title);
    if (!t) continue;
    const set = pagesByTitle.get(t) ?? new Set<string>();
    set.add(pageKey(r.url));
    pagesByTitle.set(t, set);
  }
  const cur = options.current;
  const all: TitleTableRow[] = rows.map((r) => {
    const t = normalizeTitle(r.title);
    const pages = t ? pagesByTitle.get(t) : undefined;
    const sharedWith = pages ? Math.max(0, pages.size - (pages.has(pageKey(r.url)) ? 1 : 0)) : 0;
    return {
      url: r.url,
      page: shortPath(r.url),
      state: r.state,
      title: r.title,
      ...(r.heading ? { heading: r.heading } : {}),
      sharedWith,
      current: !!cur && r.url === cur.url && r.state === cur.state,
      source: r.source,
    };
  });
  const limit = options.limit ?? all.length;
  let shown = all.slice(0, limit);
  const here = all.findIndex((r) => r.current);
  if (here >= limit && limit > 0) shown = [...all.slice(0, limit - 1), all[here] as TitleTableRow];
  return { question: SITE_TITLE_QUESTION, rows: shown, more: all.length - shown.length };
}
