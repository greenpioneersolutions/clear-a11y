import { compareSc, getSuccessCriterion, type ScanResult } from '@clear-a11y/core';
import {
  buildSearchIndex,
  formatRoute,
  groupFindings,
  type AppFinding,
  type GroupBy,
  type ReportAppData,
  type SearchDoc,
  type SearchKind,
} from '@clear-a11y/ui';
import { fixTextOf, shortUrl, TIER_LABEL, type RenderedFinding } from './finding.js';
import { orderComparisonOf } from './reading-order.js';

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The slice of a finding the report app needs to group, page and label it. */
export function toAppFinding(item: RenderedFinding): AppFinding {
  const { finding: f, n, rule } = item;
  const fix = fixTextOf(item);
  return {
    n,
    tier: f.tier,
    ruleId: f.ruleId,
    title: rule?.title ?? f.ruleId,
    ...(fix ? { fix } : {}),
    ...(f.source ? { source: `${f.source.file}:${f.source.line}` } : {}),
    url: f.page.url,
    pageLabel: shortUrl(f.page.url),
    state: f.page.state,
    viewport: f.page.viewport,
    selector: f.target.selector,
    wcag: [...f.wcag],
    focusPath: Boolean(f.evidence.focusPath?.length),
    readingOrder: orderComparisonOf(f) !== undefined,
    question: Boolean(f.question),
  };
}

function scLabels(findings: readonly AppFinding[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const sc of [...new Set(findings.flatMap((f) => f.wcag))].sort(compareSc)) {
    const info = getSuccessCriterion(sc);
    out[sc] = info ? `${sc} ${info.title}` : sc;
  }
  return out;
}

function searchDocs(
  items: readonly RenderedFinding[],
  findings: readonly AppFinding[],
  sc: Record<string, string>,
  result: ScanResult,
): SearchDoc[] {
  const questions = findings.filter((f) => f.question).length;
  const paths = findings.filter((f) => f.focusPath).length;
  const orders = findings.filter((f) => f.readingOrder).length;
  const views: SearchDoc[] = [
    {
      kind: 'view',
      title: 'Summary',
      subtitle: 'Totals by tier, WCAG criterion and engine',
      href: '#summary',
      text: 'overview totals',
    },
    {
      kind: 'view',
      title: 'Findings',
      subtitle: count(findings.length, 'finding'),
      href: '#findings',
      text: 'problems issues',
    },
    {
      kind: 'view',
      title: 'WCAG',
      subtitle: 'Findings grouped by success criterion',
      href: '#wcag',
      text: 'success criteria',
    },
    {
      kind: 'view',
      title: 'Pages scanned',
      subtitle: count(result.pages.length, 'page view'),
      href: '#pages',
      text: 'errors states viewports',
    },
    {
      kind: 'view',
      title: 'Review queue',
      subtitle: count(questions, 'question'),
      href: '#review-queue',
      text: 'needs review questions answers',
    },
  ];
  if (paths)
    views.push({
      kind: 'view',
      title: 'Focus paths',
      subtitle: count(paths, 'diagram'),
      href: '#focus-paths',
      text: 'keyboard tab order',
    });
  if (orders)
    views.push({
      kind: 'view',
      title: 'Reading order',
      subtitle: count(orders, 'comparison'),
      href: '#reading-order',
      text: 'meaningful sequence screen reader visual order side by side',
    });
  if (result.flows?.length)
    views.push({
      kind: 'view',
      title: 'Recorded flows',
      subtitle: count(result.flows.length, 'flow run'),
      href: '#flows',
      text: 'flow steps replay replays used limit stopped finished partly checked engines not run',
    });
  if (result.retest)
    views.push({
      kind: 'view',
      title: 'Since your last report',
      subtitle: 'Retest results',
      href: '#since-last',
      text: 'retest fixed resolved',
    });

  const groups = (by: GroupBy, kind: SearchKind): SearchDoc[] =>
    groupFindings(findings, by, sc).map((g) => ({
      kind,
      title: g.label,
      subtitle: `${count(g.items.length, 'finding')} · worst: ${TIER_LABEL[g.tier]}`,
      href: formatRoute({ view: 'findings', group: by, key: g.key }),
      text: g.key,
    }));

  const findingDocs = items.map(({ finding: f, n }, i): SearchDoc => {
    const app = findings[i] as AppFinding;
    return {
      kind: 'finding',
      title: app.title,
      subtitle: `${app.pageLabel} · ${f.target.selector}`,
      href: `#finding-${n}`,
      text: [
        f.message,
        f.ruleId,
        f.page.url,
        f.page.state,
        f.page.viewport,
        f.target.name ?? '',
        f.target.role ?? '',
        ...f.wcag,
        TIER_LABEL[f.tier],
      ].join(' '),
    };
  });

  return [
    ...views,
    ...groups('problem', 'problem'),
    ...groups('page', 'page'),
    ...groups('wcag', 'wcag'),
    ...findingDocs,
  ];
}

/** Everything the report app reads from `#ca-report-data`. Deterministic for a given result. */
export function buildReportAppData(
  items: readonly RenderedFinding[],
  result: ScanResult,
): ReportAppData {
  const findings = items.map(toAppFinding);
  const sc = scLabels(findings);
  return {
    v: 1,
    findings,
    sc,
    pageViews: result.pages.length,
    ...(result.flows?.length ? { flows: result.flows.length } : {}),
    search: buildSearchIndex(searchDocs(items, findings, sc, result)),
  };
}

/**
 * JSON safe inside `<script type="application/json">`: `<`, `>` and `&` can't start `</script>`
 * or an HTML comment, and U+2028/U+2029 can't end a JavaScript string if the data is ever read
 * as code. JSON.parse reads the escapes back as the original characters.
 */
export function jsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(
    /[<>&\u2028\u2029]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}
