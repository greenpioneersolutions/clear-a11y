import { groupByInstance, type Finding, type InstanceGroup, type Tier } from '@clear-a11y/core';
import { galleryPending, isGalleryFinding, pageGalleries, type PageGallery } from './gallery.js';
import type { QueueGroup, QueueItem, ReviewSession } from './schema.js';
import { samplePageOrder } from './sample.js';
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
 *
 * With `walkOrder` (the pages of a WCAG-EM sample, #183 item 4), pages come in that order instead,
 * so the tester walks the sample as it was proposed; pages not in it come after.
 */
export function orderFindings(
  findings: readonly Finding[],
  walkOrder?: readonly string[],
): Finding[] {
  const walk = new Map((walkOrder ?? []).map((url, i) => [url, i] as const));
  const walkPos = (url: string) => (walkOrder ? (walk.get(url) ?? walk.size) : 0);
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
    walkPos(f.page.url),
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

/** Whether galleries are on: `galleries` when given, else `groups` (default true). */
export function galleriesOn(options: { groups?: boolean; galleries?: boolean } = {}): boolean {
  return options.galleries ?? options.groups !== false;
}

/**
 * In-scope findings that share an instance key with at least one other (the same problem repeated
 * across pages, states or component instances), in review order. Each group's findings are in
 * review order too, so the first one is on the page the tester reaches first. With galleries on
 * (the default), findings asked in a page's gallery (#210) are left out: the gallery answers them,
 * and copies its answer to the same image on other pages.
 */
export function reviewGroups(
  session: ReviewSession,
  options: { galleries?: boolean } = {},
): InstanceGroup[] {
  const galleries = options.galleries !== false;
  const findings = orderFindings(inScope(session), samplePageOrder(session)).filter(
    (f) => !galleries || !isGalleryFinding(f),
  );
  return groupByInstance(findings).filter((g) => g.findings.length > 1);
}

/** The in-scope page galleries (#210 item 5), in review order. */
export function reviewGalleries(session: ReviewSession): PageGallery[] {
  return pageGalleries(orderFindings(inScope(session), samplePageOrder(session)));
}

/** The finding judged for a group: the one recorded in its decision, else the first in order. */
export function representativeOf(group: InstanceGroup, session: ReviewSession): string {
  const chosen = session.groups?.[group.key]?.representative;
  if (chosen && group.findings.some((f) => f.id === chosen)) return chosen;
  return (group.findings[0] as Finding).id;
}

export interface QueueOptions {
  /**
   * Show the same problem repeated across pages once (default true): the queue holds each group's
   * representative, plus its spot-checks, or every instance when the group is judged one by one.
   * `false` queues every finding on its own, as before #177.
   */
  groups?: boolean;
  /**
   * Ask images that may show text as one gallery per page view (#210 item 5): the queue holds the
   * gallery's first image, with the gallery, and hides the others. Default: as `groups`.
   */
  galleries?: boolean;
}

/** In-scope findings in review order, with their verdicts so far and their group, if any. */
export function buildQueue(session: ReviewSession, options: QueueOptions = {}): QueueItem[] {
  const ordered = orderFindings(inScope(session), samplePageOrder(session));
  const groupOfFinding = new Map<string, QueueGroup>();
  /** Instances covered by their group's representative: not queued. */
  const hidden = new Set<string>();
  const galleries = galleriesOn(options);
  const galleryOf = new Map<string, PageGallery>();
  if (galleries) {
    for (const g of pageGalleries(ordered)) {
      const [first, ...rest] = g.findings;
      if (!first) continue;
      galleryOf.set(first.id, g);
      for (const f of rest) hidden.add(f.id);
    }
  }
  if (options.groups !== false) {
    const grouped = galleries ? ordered.filter((f) => !isGalleryFinding(f)) : ordered;
    for (const g of groupByInstance(grouped)) {
      if (g.findings.length < 2) continue;
      const decision = session.groups?.[g.key];
      const representative = representativeOf(g, session);
      // A representative decided without a group decision (an imported answer, a session from
      // before #177) speaks only for itself: queue the other instances on their own. A skipped
      // one doesn't: the tester chose not to judge this problem yet.
      const rv = session.verdicts[representative];
      const oneByOne =
        decision?.mode === 'one-by-one' || (!decision && !!rv && rv.verdict !== 'skipped');
      const base = {
        key: g.key,
        instances: g.findings.length,
        pages: g.pages.length,
        ...(decision ? { decision } : {}),
      };
      for (const f of g.findings) {
        const role: QueueGroup['role'] | undefined =
          f.id === representative
            ? 'representative'
            : oneByOne
              ? 'member'
              : decision?.mode === 'spot-check' && decision.spotChecks.includes(f.id)
                ? 'spot-check'
                : undefined;
        if (role) groupOfFinding.set(f.id, { ...base, role });
        else hidden.add(f.id);
      }
    }
  }
  return ordered
    .filter((f) => !hidden.has(f.id))
    .map((finding) => {
      const gallery = galleryOf.get(finding.id);
      // A gallery is decided when every image in it has a verdict.
      const verdict =
        gallery && galleryPending(gallery, session) ? undefined : session.verdicts[finding.id];
      const group = groupOfFinding.get(finding.id);
      const earlier = session.carry?.earlier[finding.id];
      return {
        finding,
        ...(verdict ? { verdict } : {}),
        ...(group ? { group } : {}),
        ...(earlier ? { earlier } : {}),
        ...(gallery ? { gallery } : {}),
      };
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

/**
 * Where to go after the item `decidedId` got a verdict. After a group decision with spot-checks,
 * the spot-checks open next; after the last one, the queue goes on after the representative.
 * Otherwise it is the next item without a verdict (wrapping). -1 when every item has one.
 */
export function nextIndex(queue: readonly QueueItem[], decidedId: string): number {
  const at = queue.findIndex((q) => q.finding.id === decidedId);
  const decision = queue[at]?.group?.decision;
  if (decision?.mode === 'spot-check') {
    const check = queue.findIndex((q) => decision.spotChecks.includes(q.finding.id) && !q.verdict);
    if (check !== -1) return check;
    const rep = queue.findIndex((q) => q.finding.id === decision.representative);
    return nextPending(queue, (rep === -1 ? at : rep) + 1);
  }
  return nextPending(queue, at + 1);
}
