import type { AppFinding, GroupBy, Tier } from '../types.js';

export interface FindingGroup {
  key: string;
  label: string;
  /** The worst tier in the group. */
  tier: Tier;
  /** Finding numbers (`n`), in report order. */
  items: number[];
  /** Distinct page URLs in the group. */
  pages: number;
}

export const NO_WCAG = 'none';
const NO_WCAG_LABEL = 'Best practice (no WCAG criterion)';

export const GROUP_LABEL: Readonly<Record<GroupBy, string>> = {
  problem: 'Problem',
  page: 'Page',
  wcag: 'WCAG',
};
export const GROUP_PLURAL: Readonly<Record<GroupBy, string>> = {
  problem: 'Problems',
  page: 'Pages',
  wcag: 'WCAG criteria',
};
export const GROUP_NOUN: Readonly<Record<GroupBy, string>> = {
  problem: 'problems',
  page: 'pages',
  wcag: 'WCAG criteria',
};
export const GROUP_CHOOSE: Readonly<Record<GroupBy, string>> = {
  problem: 'Choose a problem',
  page: 'Choose a page',
  wcag: 'Choose a criterion',
};

const RANK: Readonly<Record<Tier, number>> = { violation: 0, likely: 1, 'needs-review': 2 };
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function groupKey(f: AppFinding, by: GroupBy): string {
  if (by === 'problem') return f.ruleId;
  if (by === 'page') return f.url;
  return f.wcag[0] ?? NO_WCAG;
}

function groupLabel(f: AppFinding, by: GroupBy, sc: Readonly<Record<string, string>>): string {
  if (by === 'problem') return f.title;
  if (by === 'page') return f.pageLabel;
  const key = f.wcag[0];
  return key ? (sc[key] ?? key) : NO_WCAG_LABEL;
}

export function filterByTier(list: readonly AppFinding[], tier: Tier | 'all'): AppFinding[] {
  return tier === 'all' ? [...list] : list.filter((f) => f.tier === tier);
}

/** Groups sorted by worst tier, then size (largest first), then label, then key. */
export function groupFindings(
  list: readonly AppFinding[],
  by: GroupBy,
  sc: Readonly<Record<string, string>> = {},
): FindingGroup[] {
  const map = new Map<string, FindingGroup & { urls: Set<string> }>();
  for (const f of list) {
    const key = groupKey(f, by);
    let group = map.get(key);
    if (!group) {
      group = {
        key,
        label: groupLabel(f, by, sc),
        tier: f.tier,
        items: [],
        pages: 0,
        urls: new Set(),
      };
      map.set(key, group);
    }
    group.items.push(f.n);
    group.urls.add(f.url);
    if (RANK[f.tier] < RANK[group.tier]) group.tier = f.tier;
  }
  return [...map.values()]
    .map(({ urls, ...group }) => ({ ...group, pages: urls.size }))
    .sort(
      (a, b) =>
        RANK[a.tier] - RANK[b.tier] ||
        b.items.length - a.items.length ||
        cmp(a.label, b.label) ||
        cmp(a.key, b.key),
    );
}
