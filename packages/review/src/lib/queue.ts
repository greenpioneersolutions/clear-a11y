import type { Finding, Tier } from '@clear-a11y/core';
import type { QueueItem, ReviewSession } from './schema.js';
import { inScope } from './session.js';

/** Review order inside a page state: the least certain findings first, violations last. */
export const TIER_ORDER: Record<Tier, number> = { 'needs-review': 0, likely: 1, violation: 2 };

/** Page, viewport and state a finding was seen in: the browser loads each group once. */
export interface PageGroup {
  key: string;
  url: string;
  viewport: string;
  state: string;
}

export function groupOf(f: Finding): PageGroup {
  return {
    key: `${f.page.url}|${f.page.viewport}|${f.page.state}`,
    url: f.page.url,
    viewport: f.page.viewport,
    state: f.page.state,
  };
}

/**
 * Orders findings for review (pure, stable):
 * 1. Pages: pages with `needs-review` findings first, then pages whose least certain finding is
 *    `likely`, then pages with only violations; ties keep the report's page order.
 * 2. Within a page: viewport, then the default state before other states (each state opened once).
 * 3. Within a page state: `needs-review`, then `likely`, then `violation` (a quick confirm).
 * So every page is navigated to once, and the questions only a person can answer come first.
 */
export function orderFindings(findings: readonly Finding[]): Finding[] {
  const pageOrder = new Map<string, number>();
  const pageRank = new Map<string, number>();
  const stateOrder = new Map<string, number>();
  const viewportOrder = new Map<string, number>();
  findings.forEach((f) => {
    if (!pageOrder.has(f.page.url)) pageOrder.set(f.page.url, pageOrder.size);
    const rank = TIER_ORDER[f.tier];
    pageRank.set(f.page.url, Math.min(pageRank.get(f.page.url) ?? rank, rank));
    const vKey = `${f.page.url}|${f.page.viewport}`;
    if (!viewportOrder.has(vKey)) viewportOrder.set(vKey, viewportOrder.size);
    const sKey = groupOf(f).key;
    if (!stateOrder.has(sKey)) stateOrder.set(sKey, stateOrder.size);
  });
  const indexed = findings.map((f, i) => ({ f, i }));
  const keyOf = (f: Finding): number[] => [
    pageRank.get(f.page.url) ?? 0,
    pageOrder.get(f.page.url) ?? 0,
    viewportOrder.get(`${f.page.url}|${f.page.viewport}`) ?? 0,
    f.page.state === 'default' ? 0 : 1,
    stateOrder.get(groupOf(f).key) ?? 0,
    TIER_ORDER[f.tier],
  ];
  return indexed
    .sort((a, b) => {
      const ka = keyOf(a.f);
      const kb = keyOf(b.f);
      for (let n = 0; n < ka.length; n++) {
        const d = (ka[n] as number) - (kb[n] as number);
        if (d) return d;
      }
      return a.i - b.i;
    })
    .map(({ f }) => f);
}

/** Every in-scope finding in review order, with its verdict so far. */
export function buildQueue(session: ReviewSession): QueueItem[] {
  return orderFindings(inScope(session)).map((finding) => {
    const verdict = session.verdicts[finding.id];
    return verdict ? { finding, verdict } : { finding };
  });
}

/** Index of the first item without a verdict at or after `from` (wrapping), or -1. */
export function nextPending(queue: readonly QueueItem[], from = 0): number {
  for (let n = 0; n < queue.length; n++) {
    const i = (from + n) % queue.length;
    if (!queue[i]?.verdict) return i;
  }
  return -1;
}

/** Where a session starts: its cursor if that item is still pending, otherwise the first pending. */
export function startIndex(session: ReviewSession, queue: readonly QueueItem[]): number {
  const at = session.cursor ? queue.findIndex((q) => q.finding.id === session.cursor) : -1;
  return nextPending(queue, Math.max(0, at));
}
