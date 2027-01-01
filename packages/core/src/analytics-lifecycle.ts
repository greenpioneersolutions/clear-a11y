import {
  LIFECYCLE_SOURCES,
  optInFamilyOf,
  type CoverageScope,
  type OptInFamily,
  type RunEventSource,
  type RunEventTargetType,
} from './analytics.js';
import { TIERS, type Tier } from './finding.js';
import { TIER_RANK } from './tiers.js';

const DAY = 86_400_000;
export const LIFECYCLE_MAX_TREND_WEEKS = 104;

export interface LifecycleRun {
  runId: string;
  repo: string | null;
  /** URL scans and repo scans are separate streams: one never fixes the other's findings. */
  target: RunEventTargetType;
  timestamp: string;
  source: RunEventSource;
  scope: CoverageScope;
  truncated: boolean;
  /**
   * Opt-in rule families the run had on (`ai`, `pdf`, `persona`, `ocr`, `flash`), so findings of those families
   * could be found again. Missing means none.
   */
  optIn?: readonly OptInFamily[];
  /** Covered page hashes. */
  pages?: readonly string[];
  /**
   * Rules that couldn't judge a page (`coverage.unchecked`, ADR 0026 Amendment 2), with `page` as
   * a page hash. Without `page`, the rule couldn't judge some page of the run. Missing means none.
   */
  unchecked?: readonly { ruleId: string; page?: string }[];
  /** `page` is a page hash. */
  findings: readonly { id: string; ruleId: string; tier: Tier; page?: string }[];
  /** Only filled by the event builder for retest events. */
  retestFixed?: readonly string[];
}

export interface LifecycleWindow {
  since?: string;
  until?: string;
}

export interface FindingLifecycle {
  repo: string | null;
  target: RunEventTargetType;
  id: string;
  ruleId: string;
  tier: Tier;
  firstSeen: string;
  lastSeen: string;
  status: 'open' | 'fixed';
  fixedAt?: string;
  reopened: number;
  timeToFixMs?: number;
}

export type TierTotals = Record<Tier, number> & { total: number };

export interface LifecycleTrendPoint {
  weekStart: string;
  runs: number;
  open: TierTotals;
  new: number;
  fixed: number;
  reopened: number;
}

export interface LifecycleReport {
  window: LifecycleWindow;
  summary: {
    open: TierTotals;
    newInWindow: number;
    fixedInWindow: number;
    reopenedInWindow: number;
    timeToFix: {
      count: number;
      medianMs: number | null;
      byTier: Record<Tier, { count: number; medianMs: number | null }>;
    };
  };
  trend: LifecycleTrendPoint[];
  findings: FindingLifecycle[];
}

/** Start (00:00 UTC) of the Monday of the week containing `ms`. */
export function weekStartUtc(ms: number): number {
  const d = new Date(ms);
  const back = (d.getUTCDay() + 6) % 7; // days since Monday
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back);
}

export function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
}

const zero = (): TierTotals => ({ violation: 0, likely: 0, 'needs-review': 0, total: 0 });

type Transition = {
  at: number;
  kind: 'new' | 'fixed' | 'reopened' | 'retier';
  from?: Tier;
  to?: Tier;
};

function apply(open: TierTotals, t: Transition): void {
  if (t.kind === 'new' || t.kind === 'reopened') {
    open[t.to as Tier]++;
    open.total++;
  } else if (t.kind === 'fixed') {
    open[t.from as Tier]--;
    open.total--;
  } else {
    open[t.from as Tier]--;
    open[t.to as Tier]++;
  }
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Repo order: ascending by code point, null last. */
function compareRepo(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return cmp(a, b);
}

function parseBound(name: 'since' | 'until', value: string | undefined): number | undefined {
  if (!value) return undefined;
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) throw new RangeError(`invalid ${name}: ${value}`);
  return ms;
}

/** A finding of an opt-in family (AI judges, PDF, personas): only a run with that family on can show it is gone. */
const familyOn = (run: LifecycleRun, ruleId: string): boolean => {
  const family = optInFamilyOf(ruleId);
  return family === undefined || run.optIn?.includes(family) === true;
};

/**
 * Whether the run says the finding's rule couldn't judge the finding's page (ADR 0026 Amendment 2).
 * An entry without a page, or a finding without a page hash, matches: the finding could be on that
 * page, so claim less.
 */
const uncheckedOn = (
  run: LifecycleRun,
  finding: { ruleId: string; page?: string | undefined },
): boolean =>
  run.unchecked?.some(
    (u) =>
      u.ruleId === finding.ruleId &&
      (u.page === undefined || finding.page === undefined || u.page === finding.page),
  ) === true;

/**
 * Replays runs per stream (repo and target type) to derive each finding's lifecycle, summary and weekly trend.
 * Runs with an unparseable timestamp are ignored. Time to fix is measured from the finding's
 * most recent opening (first seen, or the latest reopen). The first trend point covers its whole
 * UTC week, so it can include transitions just before `since`. A finding missing from a run counts
 * as fixed only when the run covered it: `full` scope and not truncated, its page hash in the run's
 * pages, or listed in `retestFixed`. A finding of an opt-in family (`ai/`, `pdf/`, `persona/`)
 * needs a run whose `optIn` lists that family for the first two, and neither of the first two
 * counts when the run lists the finding's rule as unable to judge its page (`unchecked`).
 */
export function computeLifecycle(
  runs: readonly LifecycleRun[],
  window: LifecycleWindow = {},
): LifecycleReport {
  const sinceMs = parseBound('since', window.since);
  const untilMs = parseBound('until', window.until);
  const since = sinceMs ?? -Infinity;
  const until = untilMs ?? Infinity;
  const usable = runs
    .filter(
      (r) =>
        LIFECYCLE_SOURCES.includes(r.source) &&
        !Number.isNaN(Date.parse(r.timestamp)) &&
        Date.parse(r.timestamp) <= until,
    )
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp) || cmp(a.runId, b.runId));
  type State = FindingLifecycle & { page?: string; openedAt: number };
  const streams = new Map<string, Map<string, State>>();
  const transitions: Transition[] = [];
  const runTimes: number[] = [];
  for (const r of usable) {
    const at = Date.parse(r.timestamp);
    runTimes.push(at);
    const key = JSON.stringify([r.repo, r.target]);
    let state = streams.get(key);
    if (!state) streams.set(key, (state = new Map()));
    const seen = new Set<string>();
    for (const x of r.findings) {
      seen.add(x.id);
      const cur = state.get(x.id);
      if (!cur) {
        state.set(x.id, {
          repo: r.repo,
          target: r.target,
          id: x.id,
          ruleId: x.ruleId,
          tier: x.tier,
          firstSeen: r.timestamp,
          lastSeen: r.timestamp,
          status: 'open',
          reopened: 0,
          openedAt: at,
          ...(x.page ? { page: x.page } : {}),
        });
        transitions.push({ at, kind: 'new', to: x.tier });
        continue;
      }
      if (cur.status === 'fixed') {
        cur.status = 'open';
        cur.reopened++;
        cur.openedAt = at;
        delete cur.fixedAt;
        delete cur.timeToFixMs;
        transitions.push({ at, kind: 'reopened', to: x.tier });
      } else if (cur.tier !== x.tier) {
        transitions.push({ at, kind: 'retier', from: cur.tier, to: x.tier });
      }
      cur.tier = x.tier;
      cur.ruleId = x.ruleId;
      cur.lastSeen = r.timestamp;
      if (x.page) cur.page = x.page;
    }
    if (!r.truncated && r.scope !== 'full' && !r.pages?.length && !r.retestFixed?.length) continue;
    const pages = r.pages ? new Set(r.pages) : undefined;
    const retestFixed = new Set(r.retestFixed ?? []);
    const fullCover = r.scope === 'full' && !r.truncated;
    for (const cur of state.values()) {
      if (cur.status !== 'open' || seen.has(cur.id)) continue;
      const covered =
        retestFixed.has(cur.id) ||
        (!r.truncated &&
          familyOn(r, cur.ruleId) &&
          !uncheckedOn(r, cur) &&
          (fullCover || (cur.page !== undefined && pages?.has(cur.page) === true)));
      if (!covered) continue;
      cur.status = 'fixed';
      cur.fixedAt = r.timestamp;
      cur.timeToFixMs = at - cur.openedAt;
      transitions.push({ at, kind: 'fixed', from: cur.tier });
    }
  }

  const inWindow = (at: number): boolean => at >= since && at <= until;
  const count = (kind: Transition['kind']): number =>
    transitions.filter((t) => t.kind === kind && inWindow(t.at)).length;

  const open = zero();
  for (const t of transitions) apply(open, t);

  const all = [...streams.values()].flatMap((m) => [...m.values()]);
  const fixedInRange = all.filter(
    (x) => x.status === 'fixed' && x.fixedAt !== undefined && inWindow(Date.parse(x.fixedAt)),
  );
  const ttf = (list: typeof fixedInRange) =>
    list.map((x) => x.timeToFixMs).filter((v): v is number => v !== undefined);
  const byTier = {} as Record<Tier, { count: number; medianMs: number | null }>;
  for (const tier of TIERS) {
    const vals = ttf(fixedInRange.filter((x) => x.tier === tier));
    byTier[tier] = { count: vals.length, medianMs: median(vals) };
  }
  const allVals = ttf(fixedInRange);

  const trend: LifecycleTrendPoint[] = [];
  if (runTimes.length) {
    const first = weekStartUtc(Math.max(since, runTimes[0] as number));
    const last = weekStartUtc(Math.min(until, runTimes[runTimes.length - 1] as number));
    let i = 0;
    const carried = zero();
    for (let w = first; w <= last; w += 7 * DAY) {
      const end = w + 7 * DAY;
      while (i < transitions.length && (transitions[i] as Transition).at < w) {
        apply(carried, transitions[i] as Transition);
        i++;
      }
      let n = 0;
      let fx = 0;
      let ro = 0;
      const point = { ...carried };
      let j = i;
      while (j < transitions.length && (transitions[j] as Transition).at < end) {
        const t = transitions[j] as Transition;
        apply(point, t);
        if (t.kind === 'new') n++;
        else if (t.kind === 'fixed') fx++;
        else if (t.kind === 'reopened') ro++;
        j++;
      }
      trend.push({
        weekStart: new Date(w).toISOString(),
        runs: runTimes.filter((t) => t >= w && t < end).length,
        open: point,
        new: n,
        fixed: fx,
        reopened: ro,
      });
    }
  }

  const findings: FindingLifecycle[] = all
    .map(({ page: _page, openedAt: _openedAt, ...rest }) => rest as FindingLifecycle)
    .sort(
      (a, b) =>
        Number(a.status === 'fixed') - Number(b.status === 'fixed') ||
        compareRepo(a.repo, b.repo) ||
        cmp(a.target, b.target) ||
        TIER_RANK[a.tier] - TIER_RANK[b.tier] ||
        cmp(a.ruleId, b.ruleId) ||
        cmp(a.id, b.id),
    );

  return {
    window: {
      ...(sinceMs !== undefined ? { since: window.since as string } : {}),
      ...(untilMs !== undefined ? { until: window.until as string } : {}),
    },
    summary: {
      open,
      newInWindow: count('new'),
      fixedInWindow: count('fixed'),
      reopenedInWindow: count('reopened'),
      timeToFix: { count: allVals.length, medianMs: median(allVals), byTier },
    },
    trend: trend.slice(-LIFECYCLE_MAX_TREND_WEEKS),
    findings,
  };
}
