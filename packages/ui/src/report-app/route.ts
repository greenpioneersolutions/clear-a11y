import { filterByTier, groupKey } from '../findings/group.js';
import type { AppFinding, GroupBy, Tier } from '../types.js';

export type ViewId =
  | 'summary'
  | 'findings'
  | 'pages'
  | 'review'
  | 'focus-paths'
  | 'reading-order'
  | 'since-last'
  /** Recorded flows (ADR 0035). */
  | 'flows'
  /** A fragment naming an element; the app works out which view shows it. */
  | 'anchor';

export interface Route {
  view: ViewId;
  group?: GroupBy;
  key?: string;
  n?: number;
  tier?: Tier;
  anchor?: string;
}

const GROUPS: readonly string[] = ['problem', 'page', 'wcag'];
const TIER_IDS: readonly string[] = ['violation', 'likely', 'needs-review'];
const SIMPLE = new Map<string, ViewId>([
  ['', 'summary'],
  ['main', 'summary'],
  ['summary', 'summary'],
  ['pages', 'pages'],
  ['review-queue', 'review'],
  ['focus-paths', 'focus-paths'],
  ['reading-order', 'reading-order'],
  ['since-last', 'since-last'],
  ['flows', 'flows'],
]);

const decode = (s: string): string | undefined => {
  try {
    return decodeURIComponent(s);
  } catch {
    return undefined;
  }
};

/**
 * Reads a location hash. Besides the app's own routes it accepts every anchor the plain report
 * links to (`#finding-N`, `#question-N`, `#tier-*`, `#summary`, `#review-queue`, `#pages`,
 * `#since-last`, `#flows`), so old links and the server-rendered links keep working.
 */
export function parseRoute(hash: string): Route {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  if (raw === 'findings' || raw.startsWith('findings/')) {
    const [, group, key, n] = raw.split('/');
    const route: Route = { view: 'findings' };
    if (group && GROUPS.includes(group)) {
      route.group = group as GroupBy;
      const decoded = key ? decode(key) : undefined;
      if (decoded !== undefined) {
        route.key = decoded;
        const num = Number(n);
        if (n && Number.isInteger(num) && num > 0) route.n = num;
      }
    }
    return route;
  }
  if (raw === 'wcag') return { view: 'findings', group: 'wcag' };
  const id = decode(raw) ?? raw;
  const simple = SIMPLE.get(id);
  if (simple) return { view: simple };
  const finding = /^finding-(\d+)$/.exec(id);
  if (finding) return { view: 'findings', n: Number(finding[1]) };
  if (/^question-\d+$/.test(id)) return { view: 'review', anchor: id };
  const tier = /^tier-(.+)$/.exec(id);
  if (tier && TIER_IDS.includes(tier[1] as string))
    return { view: 'findings', tier: tier[1] as Tier };
  return { view: 'anchor', anchor: id };
}

export function formatRoute(route: Route): string {
  switch (route.view) {
    case 'findings': {
      let out = '#findings';
      if (route.group) {
        out += `/${route.group}`;
        if (route.key !== undefined) {
          out += `/${encodeURIComponent(route.key)}`;
          if (route.n !== undefined) out += `/${route.n}`;
        }
      }
      return out;
    }
    case 'review':
      return '#review-queue';
    case 'anchor':
      return `#${route.anchor ?? ''}`;
    default:
      return `#${route.view}`;
  }
}

/**
 * Where the Group switch goes. With a finding open (`n`, or the first finding of the open group
 * in the current tier), it stays open, in its group under the new grouping: the list changes,
 * not what the user is reading (WCAG 3.2.2). Otherwise it opens the new grouping's list. Pure.
 */
export function regroupRoute(
  route: Route,
  findings: readonly AppFinding[],
  from: GroupBy,
  to: GroupBy,
  tier: Tier | 'all',
): Route {
  const list = { view: 'findings', group: to } as const;
  if (route.view !== 'findings') return list;
  const open =
    route.n !== undefined
      ? findings[route.n - 1]
      : route.key !== undefined
        ? filterByTier(findings, tier).find((f) => groupKey(f, from) === route.key)
        : undefined;
  return open ? { ...list, key: groupKey(open, to), n: open.n } : list;
}
