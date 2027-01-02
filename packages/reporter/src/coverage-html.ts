import {
  COVERAGE_STATUSES,
  type CoverageDiscoveryMethod,
  type CoveragePage,
  type CoverageReport,
  type CoverageStatus,
  type CoverageView,
  type OptInFamily,
} from '@clear-a11y/core';
import { SOURCE_LABEL } from './analytics-html.js';
import { escapeHtml, linkOrText } from './html/escape.js';
import { STYLES } from './html/styles.js';
import { WEBSITE_URL } from './rules.js';

/** Status names as shown: always text, never colour alone. */
export const COVERAGE_STATUS_LABEL: Record<CoverageStatus, string> = {
  covered: 'Covered',
  partial: 'Partial',
  stale: 'Stale',
  'not-scanned': 'Not scanned',
};

/**
 * A `not-scanned` page view with `representedBy` (#362) is shown as its own state, so nobody reads
 * a page its template's sampled page stands for as tested.
 */
export const REPRESENTED_LABEL = 'Represented, not scanned';

const REPRESENTED_MEANING =
  "Not scanned itself. The page sample left this page out, and the sampled page of its template was scanned at this viewport. This page's own content (its images, headings and link text) still needs checking.";

/** A page view's shown state: its status, or `represented` for a represented not-scanned view. */
type ShownState = CoverageStatus | 'represented';
const SHOWN_STATES: readonly ShownState[] = [...COVERAGE_STATUSES, 'represented'];
const shownState = (view: CoverageView): ShownState =>
  view.status === 'not-scanned' && view.representedBy ? 'represented' : view.status;
const shownLabel = (state: ShownState): string =>
  state === 'represented' ? REPRESENTED_LABEL : COVERAGE_STATUS_LABEL[state];

const meaning = (status: CoverageStatus, maxAgeDays: number): string => {
  const days = `${maxAgeDays} day${maxAgeDays === 1 ? '' : 's'}`;
  switch (status) {
    case 'covered':
      return `A scan with every engine finished this page view in the last ${days}.`;
    case 'partial':
      return 'Only some engines ran on it, or the newest scan could not finish it. Scan it again with every engine.';
    case 'stale':
      return `A scan with every engine finished it, but more than ${days} ago. Scan it again.`;
    case 'not-scanned':
      return 'No saved scan lists this page view yet.';
  }
};

const OPT_IN_LABEL: Record<OptInFamily, string> = {
  ai: 'AI checks',
  pdf: 'PDF checks',
  persona: 'persona walk-throughs',
  ocr: 'OCR checks',
  flash: 'flash checks',
};

const DISCOVERY_TEXT: Record<CoverageDiscoveryMethod, string> = {
  crawl: "The pages come from the site's sitemap and its links.",
  urls: 'The pages come from a list of URLs.',
  index: 'The pages are the ones already in the scan index.',
};

const num = (n: number) => escapeHtml(n.toLocaleString('en-US'));
const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

/** "2026-11-30 14:05 UTC" from an ISO date-time; other strings as they are. */
const minute = (iso: string) => {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  const s = new Date(ms).toISOString();
  return `${s.slice(0, 10)} ${s.slice(11, 16)} UTC`;
};

/** "1 covered, 2 not scanned", in status order, leaving out zeros. */
function countsText(views: readonly CoverageView[]): string {
  return SHOWN_STATES.map((state) => {
    const n = views.filter((v) => shownState(v) === state).length;
    return n ? `${num(n)} ${shownLabel(state).toLowerCase()}` : '';
  })
    .filter(Boolean)
    .join(', ');
}

function summarySection(report: CoverageReport): string {
  const { summary } = report;
  // Represented page views are not scanned: with a sample, the "Not scanned" row counts the rest
  // and a row of its own counts them, so the rows still add up to all page views.
  const represented = summary.represented;
  const row = (label: string, n: number, text: string) =>
    `<tr><th scope="row">${label}</th><td class="num">${num(n)}</td><td>${escapeHtml(text)}</td></tr>`;
  const rows =
    COVERAGE_STATUSES.map((status) =>
      status === 'not-scanned' && represented !== undefined
        ? row(
            COVERAGE_STATUS_LABEL[status],
            summary[status] - represented,
            'No saved scan lists this page view, and no scanned sampled page stands for it.',
          )
        : row(COVERAGE_STATUS_LABEL[status], summary[status], meaning(status, report.maxAgeDays)),
    ).join('') +
    (represented !== undefined ? row(REPRESENTED_LABEL, represented, REPRESENTED_MEANING) : '');
  const total = `<tr><th scope="row">All page views</th><td class="num">${num(summary.views)}</td><td>Each page at each viewport, in every state a scan found on it.</td></tr>`;
  const capped = report.discovery.capped
    ? ' Discovery stopped at <code>crawl.maxPages</code>, so the site may have more pages than this map lists. Raise it in your config to see more.'
    : '';
  return (
    `<section id="summary" aria-labelledby="summary-h">` +
    `<h2 id="summary-h">Summary</h2>` +
    `<p>${plural(summary.pages, 'page')}, ${plural(summary.views, 'page view')} at ${report.viewports.length === 1 ? 'viewport' : 'viewports'} ${report.viewports.map((v) => `<code>${escapeHtml(v)}</code>`).join(', ')}. ${DISCOVERY_TEXT[report.discovery.method]}${capped}</p>` +
    `<table><caption id="summary-caption">Page views by status</caption>` +
    `<thead><tr><th scope="col">Status</th><th scope="col" class="num">Page views</th><th scope="col">What it means</th></tr></thead>` +
    `<tbody>${rows}${total}</tbody></table>` +
    `<p class="caveat"><strong>Covered is not the same as accessible.</strong> It means someone checked this page view with Clear A11Y recently, not that it passes WCAG. Automated checks find only part of what a human audit finds, and the findings are in each scan's report.${represented !== undefined ? ' A represented page was not scanned at all: a page of the same template was.' : ''}</p>` +
    `</section>`
  );
}

function sampleLead(report: CoverageReport): string {
  if (!report.sample) return '';
  return `\n<p class="lead">Represented pages come from the page sample <code>${escapeHtml(report.sample.file)}</code> (seed <code>${escapeHtml(report.sample.seed)}</code>).</p>`;
}

function checkedBy(view: CoverageView): string {
  if (view.sources.length === 0) return 'Nobody yet';
  const sources = view.sources.map((s) => escapeHtml(SOURCE_LABEL[s])).join(', ');
  const optIn = view.optIn.length
    ? `<br>With ${view.optIn.map((f) => escapeHtml(OPT_IN_LABEL[f])).join(', ')}`
    : '';
  return sources + optIn;
}

function lastScan(view: CoverageView): string {
  if (!view.lastScannedAt) return 'Never';
  const report = view.report ? `<br>Report <code>${escapeHtml(view.report)}</code>` : '';
  return `${escapeHtml(minute(view.lastScannedAt))}${report}`;
}

/** The status cell: the shown state as text, and the sampled page for a represented view. */
function statusCell(view: CoverageView): string {
  const state = shownState(view);
  const by =
    state === 'represented' && view.representedBy
      ? `<br>By the sampled page <span class="rep">${linkOrText(view.representedBy)}</span>`
      : '';
  // A soft hyphen lets "Represented," break at 320 px, where the four columns are otherwise too
  // wide for the page (1.4.10). It shows only when the line breaks there.
  const label =
    state === 'represented'
      ? REPRESENTED_LABEL.replace('Represented', 'Repre&shy;sented')
      : shownLabel(state);
  return `<td><strong>${label}</strong>${by}</td>`;
}

function pageSection(page: CoveragePage, i: number): string {
  const id = `page-${i + 1}`;
  const rows = page.views
    .map(
      (view) =>
        `<tr><th scope="row"><code>${escapeHtml(view.state)}</code> state, <code>${escapeHtml(view.viewport)}</code></th>` +
        statusCell(view) +
        `<td>${lastScan(view)}</td>` +
        `<td>${checkedBy(view)}</td></tr>`,
    )
    .join('');
  return (
    `<section class="page" aria-labelledby="${id}-h">` +
    `<h3 id="${id}-h">${linkOrText(page.url)}</h3>` +
    `<table><caption>Page views of this page: ${countsText(page.views)}</caption>` +
    `<thead><tr><th scope="col">Page view</th><th scope="col">Status</th><th scope="col">Last scan</th><th scope="col">Checked by</th></tr></thead>` +
    `<tbody>${rows}</tbody></table>` +
    `</section>`
  );
}

function pagesSection(report: CoverageReport): string {
  const body = report.pages.length
    ? report.pages.map(pageSection).join('\n')
    : '<p class="empty"><strong>No pages found.</strong> Check the site address, or list the pages with <code>--urls</code>.</p>';
  return (
    `<section id="pages" aria-labelledby="pages-h">` +
    `<h2 id="pages-h">Pages</h2>` +
    `<p>Sorted by address. "Checked by" lists every entry point whose scan touched the page view, and the opt-in checks a finished scan ran on it.</p>` +
    body +
    `</section>`
  );
}

const COVERAGE_STYLES = `
.caveat { border: 1px solid var(--border); border-radius: 6px; padding: 0.75rem; }
.empty { border: 1px solid var(--border); border-left: 6px solid var(--review-bg); border-radius: 6px; padding: 0.75rem; }
section.page h3, .rep { overflow-wrap: anywhere; }
/* Break between words, not inside them: only URLs and paths (in <code>) break anywhere. */
main th, main td, main th code { overflow-wrap: break-word; }
@media (max-width: 34rem) {
  main th, main td { padding: 0.35rem 0.25rem; }
  main td.num, main th.num { white-space: normal; }
}
`;

/**
 * The coverage map (`clear-a11y coverage`) as one self-contained, accessible HTML file: inline
 * CSS, no scripts, no network requests. A summary by status, then one table per page with a row
 * per page view. Every status is text. URLs and states come from scanned sites and the local
 * index, so all of it is escaped, and only http(s) URLs become links. Deterministic for a given
 * report.
 */
export function toCoverageHtml(report: CoverageReport): string {
  const title = `Coverage map: ${report.site} – Clear A11Y`;
  const csp = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
  const nav = [
    ['summary', 'Summary'],
    ['pages', 'Pages'],
  ]
    .map(([id, label]) => `<li><a href="#${id}">${label}</a></li>`)
    .join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<title>${escapeHtml(title)}</title>
<style>${STYLES}${COVERAGE_STYLES}</style>
</head>
<body>
<a class="skip-link" href="#main">Skip to the coverage map</a>
<header class="site"><div class="wrap">
<p class="brand">Clear A11Y</p>
<h1>Coverage map</h1>
<p class="lead">Site <code>${escapeHtml(report.site)}</code>, computed ${escapeHtml(minute(report.generatedAt))} from the scan index <code>${escapeHtml(report.index)}</code>.</p>
<p class="lead">Scans older than ${plural(report.maxAgeDays, 'day')} count as stale.</p>${sampleLead(report)}
</div></header>
<nav class="toc" aria-label="Coverage map sections"><div class="wrap"><ul>
${nav}
</ul></div></nav>
<main id="main" tabindex="-1"><div class="wrap">
${summarySection(report)}
${pagesSection(report)}
</div></main>
<footer class="site"><div class="wrap">
<p>Generated by <a href="${WEBSITE_URL}">Clear A11Y</a> from the local scan index. Report paths are relative to the index's folder.</p>
<p>This file is self-contained: it makes no network requests and runs no scripts.</p>
</div></footer>
</body>
</html>
`;
}
