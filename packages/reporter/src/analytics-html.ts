import {
  RETEST_STATUSES,
  TIERS,
  type LifecycleReport,
  type RunEventSource,
  type Tier,
} from '@clear-a11y/core';
import { escapeHtml } from './html/escape.js';
import { TIER_PLURAL } from './html/finding.js';
import { STYLES } from './html/styles.js';
import { RETEST_LABEL } from './retest/index.js';
import { PROJECT_URL } from './rules.js';

/** Filters the dashboard was fetched with. */
export interface AnalyticsQuery {
  repo?: string | undefined;
  since?: string | undefined;
  until?: string | undefined;
}

type TierCounts = Record<Tier, number> & { total: number };
type OutcomeCounts = Record<string, number> | null;

/**
 * The run totals from the server's `GET /runs/summary`, described structurally here so the
 * reporter never depends on the server app.
 */
export interface AnalyticsRunsSummary {
  runs: number;
  runsByRepo: { repo: string | null; runs: number; lastRunAt: string }[];
  topRecurringRules: { ruleId: string; runs: number; repos: number; findings: number }[];
  findingsByTier: TierCounts;
  bySource: { source: string; runs: number }[];
  outcomes: { retest: OutcomeCounts; review: OutcomeCounts; fix: OutcomeCounts };
}

/** Everything `renderAnalyticsHtml` shows; `clear-a11y analytics` writes it as analytics.json. */
export interface AnalyticsDashboardData {
  /** When the data was fetched (ISO date-time). */
  generatedAt: string;
  /** Base URL of the server the data came from. */
  server: string;
  query: AnalyticsQuery;
  summary: AnalyticsRunsSummary;
  /** `GET /runs/lifecycle` (the findings list is not needed). */
  lifecycle: Pick<LifecycleReport, 'window' | 'summary' | 'trend'>;
}

const num = (n: number) => escapeHtml(n.toLocaleString('en-US'));
const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

/** "2026-11-30" from an ISO date-time; other strings are returned as they are. */
const day = (iso: string) => (/^\d{4}-\d{2}-\d{2}T/.test(iso) ? iso.slice(0, 10) : iso);
/** "2026-11-30 14:05 UTC" from an ISO date-time in UTC; other strings as they are. */
const minute = (iso: string) => {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  const s = new Date(ms).toISOString();
  return `${s.slice(0, 10)} ${s.slice(11, 16)} UTC`;
};

/** A duration in words: "under a minute", "45 minutes", "6.5 hours", "3.2 days". */
export function formatDuration(ms: number | null): string {
  if (ms === null) return 'No fixes yet';
  const minutes = ms / 60_000;
  if (minutes < 1) return 'under a minute';
  const one = (v: number) => Number(v.toFixed(1)).toString();
  if (minutes < 90) return `${Math.round(minutes)} minute${Math.round(minutes) === 1 ? '' : 's'}`;
  const hours = minutes / 60;
  if (hours < 48) return `${one(hours)} hours`;
  return `${one(hours / 24)} days`;
}

function windowText(q: AnalyticsQuery): string {
  if (q.since && q.until) return `${day(q.since)} to ${day(q.until)}`;
  if (q.since) return `since ${day(q.since)}`;
  if (q.until) return `until ${day(q.until)}`;
  return 'all time';
}

/** A table with a caption; header cells and row cells are already-escaped HTML. */
function table(
  id: string,
  caption: string,
  headers: readonly { label: string; num?: boolean }[],
  rows: readonly (readonly string[])[],
  empty: string,
): string {
  const head = headers
    .map((h) => `<th scope="col"${h.num ? ' class="num"' : ''}>${h.label}</th>`)
    .join('');
  const body = rows.length
    ? rows
        .map(
          (cells) =>
            `<tr>${cells
              .map((c, i) =>
                i === 0
                  ? `<th scope="row">${c}</th>`
                  : `<td${headers[i]?.num ? ' class="num"' : ''}>${c}</td>`,
              )
              .join('')}</tr>`,
        )
        .join('')
    : `<tr><td colspan="${headers.length}">${empty}</td></tr>`;
  // No table is wider than five columns, so every table fits a 320 px screen without scrolling.
  return `<table><caption id="${id}">${caption}</caption><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function headlineSection(data: AnalyticsDashboardData): string {
  const { summary, lifecycle } = data;
  const s = lifecycle.summary;
  const empty =
    summary.runs === 0
      ? `<p class="empty"><strong>No runs in this window.</strong> No Clear A11Y run matching these filters reached the server. Open findings below are carried over from earlier runs.</p>`
      : '';
  const stat = (label: string, value: string, note: string) =>
    `<div><dt>${label}</dt><dd><span class="stat">${value}</span> <span class="stat-note">${note}</span></dd></div>`;
  const stats =
    `<dl class="stats">` +
    stat(
      'Open findings',
      num(s.open.total),
      `${num(s.open.violation)} violation, ${num(s.open.likely)} likely, ${num(s.open['needs-review'])} needs review`,
    ) +
    stat('New in window', num(s.newInWindow), 'first seen in this window') +
    stat(
      'Fixed in window',
      num(s.fixedInWindow),
      `${plural(s.reopenedInWindow, 'finding')} reopened`,
    ) +
    stat(
      'Median time to fix',
      escapeHtml(formatDuration(s.timeToFix.medianMs)),
      `over ${plural(s.timeToFix.count, 'fixed finding')}`,
    ) +
    stat(
      'Runs in window',
      num(summary.runs),
      `from ${plural(summary.runsByRepo.filter((r) => r.repo !== null).length, 'repo')}`,
    ) +
    `</dl>`;
  const tierRows = TIERS.map((t) => [
    TIER_PLURAL[t],
    num(s.open[t]),
    num(s.timeToFix.byTier[t].count),
    escapeHtml(formatDuration(s.timeToFix.byTier[t].medianMs)),
    num(summary.findingsByTier[t]),
  ]);
  tierRows.push([
    'All tiers',
    num(s.open.total),
    num(s.timeToFix.count),
    escapeHtml(formatDuration(s.timeToFix.medianMs)),
    num(summary.findingsByTier.total),
  ]);
  return (
    `<section id="headline" aria-labelledby="headline-h">` +
    `<h2 id="headline-h">Headline numbers</h2>` +
    empty +
    stats +
    table(
      'tiers-caption',
      'Open findings, fixes and time to fix by tier',
      [
        { label: 'Tier' },
        { label: 'Open at end of window', num: true },
        { label: 'Fixes timed', num: true },
        { label: 'Median time to fix', num: true },
        { label: 'Reported by runs', num: true },
      ],
      tierRows,
      'None',
    ) +
    `<p class="note">"Open at end of window" and "Fixes timed" follow each finding across runs of the same repo. "Reported by runs" adds up every run's findings, so a finding seen in five runs counts five times.</p>` +
    `</section>`
  );
}

function trendSection(data: AnalyticsDashboardData): string {
  const trend = data.lifecycle.trend;
  const activity = trend.map((p) => [
    escapeHtml(day(p.weekStart)),
    num(p.runs),
    num(p.new),
    num(p.fixed),
    num(p.reopened),
  ]);
  const open = trend.map((p) => [
    escapeHtml(day(p.weekStart)),
    num(p.open.violation),
    num(p.open.likely),
    num(p.open['needs-review']),
    num(p.open.total),
  ]);
  return (
    `<section id="trend" aria-labelledby="trend-h">` +
    `<h2 id="trend-h">Weekly trend</h2>` +
    `<p>One row per week, starting on Monday (UTC). Open counts are at the end of each week.</p>` +
    table(
      'trend-caption',
      'Runs, new, fixed and reopened findings per week',
      [
        { label: 'Week starting' },
        { label: 'Runs', num: true },
        { label: 'New', num: true },
        { label: 'Fixed', num: true },
        { label: 'Reopened', num: true },
      ],
      activity,
      'No runs in this window.',
    ) +
    table(
      'trend-open-caption',
      'Open findings at the end of each week, by tier',
      [
        { label: 'Week starting' },
        { label: 'Violation', num: true },
        { label: 'Likely', num: true },
        { label: 'Needs review', num: true },
        { label: 'Total', num: true },
      ],
      open,
      'No runs in this window.',
    ) +
    `</section>`
  );
}

function reposSection(data: AnalyticsDashboardData): string {
  const rows = data.summary.runsByRepo.map((r) => [
    r.repo === null
      ? '<span class="note">No repo name</span>'
      : `<code>${escapeHtml(r.repo)}</code>`,
    num(r.runs),
    escapeHtml(minute(r.lastRunAt)),
  ]);
  return (
    `<section id="repos" aria-labelledby="repos-h">` +
    `<h2 id="repos-h">Runs by repo</h2>` +
    table(
      'repos-caption',
      'Runs per repo, most runs first',
      [{ label: 'Repo' }, { label: 'Runs', num: true }, { label: 'Last run' }],
      rows,
      'No runs in this window.',
    ) +
    `</section>`
  );
}

/** A label from a map, or the raw key when the map has no own entry (so `constructor` stays itself). */
const labelOf = (labels: Record<string, string>, key: string): string =>
  Object.hasOwn(labels, key) ? (labels[key] as string) : key;

/** Entry point names as shown. Typed by `RunEventSource`, so a new source without a label fails typecheck. */
export const SOURCE_LABEL: Record<RunEventSource, string> = {
  cli: 'CLI',
  action: 'GitHub Action',
  playwright: 'Playwright',
  retest: 'Retest',
  fix: 'Fix drafts',
  watch: 'Watch mode',
  schedule: 'Scheduled scan',
  desktop: 'Desktop app',
  extension: 'Chrome extension',
  mcp: 'MCP server',
};

function sourcesSection(data: AnalyticsDashboardData): string {
  const rows = data.summary.bySource.map((s) => [
    escapeHtml(labelOf(SOURCE_LABEL, s.source)),
    num(s.runs),
  ]);
  return (
    `<section id="sources" aria-labelledby="sources-h">` +
    `<h2 id="sources-h">Runs by source</h2>` +
    table(
      'sources-caption',
      'Runs per entry point, most runs first',
      [{ label: 'Source' }, { label: 'Runs', num: true }],
      rows,
      'No runs in this window.',
    ) +
    `</section>`
  );
}

function rulesSection(data: AnalyticsDashboardData): string {
  const rows = data.summary.topRecurringRules.map((r) => [
    `<code>${escapeHtml(r.ruleId)}</code>`,
    num(r.runs),
    num(r.repos),
    num(r.findings),
  ]);
  return (
    `<section id="rules" aria-labelledby="rules-h">` +
    `<h2 id="rules-h">Top recurring rules</h2>` +
    `<p>The rules found in the most runs. Fixing the pattern behind one of these, for example in a shared component, removes it everywhere.</p>` +
    table(
      'rules-caption',
      'Rules found in the most runs',
      [
        { label: 'Rule' },
        { label: 'Runs', num: true },
        { label: 'Repos', num: true },
        { label: 'Findings', num: true },
      ],
      rows,
      'No findings in this window.',
    ) +
    `</section>`
  );
}

const OUTCOME_LABEL: Record<'retest' | 'review' | 'fix', Record<string, string>> = {
  retest: Object.fromEntries(RETEST_STATUSES.map((s) => [s, RETEST_LABEL[s]])),
  review: {
    confirmed: 'Confirmed',
    rejected: 'Rejected',
    skipped: 'Skipped',
    manual: 'Added by hand',
  },
  fix: {
    drafted: 'Drafted',
    kept: 'Kept (proven by a retest)',
    dropped: 'Dropped',
    skipped: 'Skipped',
    error: 'Error',
  },
};

const OUTCOME_ORDER: Record<'retest' | 'review' | 'fix', readonly string[]> = {
  retest: RETEST_STATUSES,
  review: ['confirmed', 'rejected', 'skipped', 'manual'],
  fix: ['drafted', 'kept', 'dropped', 'skipped', 'error'],
};

/** Known outcomes in a fixed order, then any unknown keys sorted. */
function orderedOutcomes(
  kind: 'retest' | 'review' | 'fix',
  counts: Record<string, number>,
): [string, number][] {
  const known = OUTCOME_ORDER[kind];
  const keys = Object.keys(counts);
  const first = known.filter((k) => Object.hasOwn(counts, k));
  const rest = keys.filter((k) => !known.includes(k)).sort();
  return [...first, ...rest].map((k) => [k, counts[k] as number]);
}

function outcomesSection(data: AnalyticsDashboardData): string {
  const block = (kind: 'retest' | 'review' | 'fix', title: string, what: string) => {
    const counts = data.summary.outcomes[kind];
    const rows = counts
      ? orderedOutcomes(kind, counts).map(([k, v]) => [
          escapeHtml(labelOf(OUTCOME_LABEL[kind], k)),
          num(v),
        ])
      : [];
    return (
      `<h3 id="${kind}-h">${title}</h3>` +
      (counts
        ? table(
            `${kind}-caption`,
            `${title}, summed over the window`,
            [{ label: 'Outcome' }, { label: 'Count', num: true }],
            rows,
            'None',
          )
        : `<p>No run in this window reported ${what}.</p>`)
    );
  };
  return (
    `<section id="outcomes" aria-labelledby="outcomes-h">` +
    `<h2 id="outcomes-h">Retest, review and fix outcomes</h2>` +
    block('retest', 'Retest outcomes', 'retest outcomes') +
    block('review', 'Guided review answers', 'guided review answers') +
    block('fix', 'Fix drafts', 'fix drafts') +
    `</section>`
  );
}

const ANALYTICS_STYLES = `
.stats { margin: 0 0 1.5rem; padding: 0; display: grid; gap: 0.75rem; grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr)); }
.stats > div { border: 1px solid var(--border); border-radius: 6px; padding: 0.75rem; min-width: 0; }
.stats dt { font-weight: 700; }
.stats dd { margin: 0.25rem 0 0; }
.stat { display: block; font-size: 1.75rem; font-weight: 700; line-height: 1.2; }
.stat-note { display: block; color: var(--muted); }
.empty { border: 1px solid var(--border); border-left: 6px solid var(--review-bg); border-radius: 6px; padding: 0.75rem; }
@media (max-width: 34rem) {
  main th, main td { padding: 0.35rem 0.25rem; }
  main thead th { overflow-wrap: anywhere; }
  main td.num, main th.num { white-space: normal; }
}
`;

/**
 * The run analytics dashboard: one self-contained, accessible HTML file (inline CSS, no scripts,
 * no network requests) with every number in text and tables. Deterministic for given data.
 */
export function renderAnalyticsHtml(data: AnalyticsDashboardData): string {
  const repo = data.query.repo;
  const scope = repo ? repo : 'all repos';
  const when = windowText(data.query);
  const title = `Accessibility analytics: ${scope}, ${when} – Clear A11Y`;
  const csp = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
  const nav = [
    ['headline', 'Headline numbers'],
    ['trend', 'Weekly trend'],
    ['repos', 'Runs by repo'],
    ['sources', 'Runs by source'],
    ['rules', 'Top recurring rules'],
    ['outcomes', 'Outcomes'],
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
<style>${STYLES}${ANALYTICS_STYLES}</style>
</head>
<body>
<a class="skip-link" href="#main">Skip to the dashboard</a>
<header class="site"><div class="wrap">
<p class="brand">Clear A11Y</p>
<h1>Accessibility analytics</h1>
<p class="lead">${repo ? `Repo <code>${escapeHtml(repo)}</code>` : 'All repos'}, ${escapeHtml(when)}.</p>
<p class="lead">From the server at <code>${escapeHtml(data.server)}</code>, fetched ${escapeHtml(minute(data.generatedAt))}.</p>
</div></header>
<nav class="toc" aria-label="Dashboard sections"><div class="wrap"><ul>
${nav}
</ul></div></nav>
<main id="main" tabindex="-1"><div class="wrap">
${headlineSection(data)}
${trendSection(data)}
${reposSection(data)}
${sourcesSection(data)}
${rulesSection(data)}
${outcomesSection(data)}
</div></main>
<footer class="site"><div class="wrap">
<p>Generated by <a href="${PROJECT_URL}">Clear A11Y</a> from opt-in run analytics: counts, rule ids and repo names only, never URLs, page text or people's names.</p>
<p>This file is self-contained: it makes no network requests and runs no scripts.</p>
</div></footer>
</body>
</html>
`;
}
