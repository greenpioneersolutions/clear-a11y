import { createHmac } from 'node:crypto';
import {
  DEFAULT_STATE_ONLY_ENGINES,
  familyOfEngine,
  isGapReason,
  type IncompletePage,
  type PageViewKey,
  type ScanResult,
} from '@clear-a11y/core';

/**
 * Identity of one scanned page: viewport, state and origin plus path. Query and fragment are
 * dropped so session ids and tokens in them never reach a hash input, and a page that only differs
 * by query string counts once.
 */
export function pageKey(url: string, state: string, viewport: string): string {
  let location: string;
  let query = '';
  try {
    const u = new URL(url);
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      location = `${u.origin}${u.pathname}`;
      query = u.search;
    } else throw new Error('not an http url');
  } catch {
    const noFragment = url.split('#')[0] ?? url;
    const at = noFragment.indexOf('?');
    location = at === -1 ? noFragment : noFragment.slice(0, at);
    query = at === -1 ? '' : noFragment.slice(at);
  }
  // Storybook renders every story on iframe.html, so the story id is what tells pages apart.
  if (location.endsWith('iframe.html')) {
    const id = new URLSearchParams(query).get('id');
    if (id) location += `?id=${id}`;
  }
  return `${viewport} ${state} ${location}`;
}

/** HMAC-SHA256 of the page key with the organization's salt, as the first 32 hex characters. */
export function hashPage(salt: string, key: string): string {
  return createHmac('sha256', salt).update(key).digest('hex').slice(0, 32);
}

/** Options for which `incompletePages` entries cost run analytics coverage. */
export interface AnalyticsGapOptions {
  /**
   * Count the entries `analyticsUnchecked` returns as gaps too: the run event's fallback when its
   * `coverage.unchecked` list would go over `RUN_EVENT_MAX_UNCHECKED` (ADR 0026 Amendment 2).
   */
  uncheckedAsGaps?: boolean;
}

/**
 * An entry whose reason is not a gap (`too-little-text`: the rule finished but had too little text
 * to judge, `isGapReason`) and that names its rule. Without a rule id it would cover every finding
 * of its engine, which `coverage.unchecked` can't say, so it stays a gap.
 */
const isUncheckedEntry = (entry: IncompletePage): entry is IncompletePage & { ruleId: string } =>
  !isGapReason(entry.reason) && !!entry.ruleId;

/**
 * The `incompletePages` entries that cost run analytics coverage: those of engines outside the
 * opt-in families. An opt-in engine's entry (ai, pdf, persona, ocr, flash) always flags its family in
 * `incompleteFamilies` too, and the run event drops that family from `coverage.optIn`, so the
 * server already ignores its missing findings; the entry stays for diffs and retests
 * (decision 46). An entry whose reason is not a gap and that names its rule (`analyticsUnchecked`)
 * costs nothing either (ADR 0026 Amendment 1): the run event lists it in `coverage.unchecked`
 * instead, so the server doesn't count that rule's findings on that page view as fixed
 * (Amendment 2). With `uncheckedAsGaps`, those entries are gaps too.
 */
export function analyticsGaps(
  incompletePages: readonly IncompletePage[] | undefined,
  options: AnalyticsGapOptions = {},
): IncompletePage[] {
  return (incompletePages ?? []).filter(
    (entry) =>
      !familyOfEngine(entry.engine) &&
      (options.uncheckedAsGaps === true || !isUncheckedEntry(entry)),
  );
}

/**
 * The `incompletePages` entries of engines outside the opt-in families whose rule finished but
 * couldn't judge the page view (a reason that is not a gap, with a rule id). The run event sends
 * them as `coverage.unchecked` (ADR 0026 Amendment 2).
 */
export function analyticsUnchecked(
  incompletePages: readonly IncompletePage[] | undefined,
): (IncompletePage & { ruleId: string })[] {
  return (incompletePages ?? []).filter(
    (entry): entry is IncompletePage & { ruleId: string } =>
      !familyOfEngine(entry.engine) && isUncheckedEntry(entry),
  );
}

/** Every page view of a result, split into the ones scanned cleanly and the rest. */
export interface PageViewCoverage {
  /** Page views every engine finished cleanly. */
  covered: PageViewKey[];
  /** Page views that failed to load, or that an engine failed on or did not finish. */
  incomplete: PageViewKey[];
}

const byKey = (views: Map<string, PageViewKey>): PageViewKey[] =>
  [...views.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, view]) => view);

/**
 * Every url x state x viewport of the result, split into those scanned cleanly and the rest:
 * pages that failed to load are out, and so is any page view an engine reported an error on, or
 * that an engine outside the opt-in families did not finish (`incompletePages`, any gap reason or
 * rule id, ADR 0026; see `analyticsGaps`). An error or entry of a `DEFAULT_STATE_ONLY_ENGINES` engine
 * (engine-states) on `default` leaves out every state of that page view, since its findings are
 * tagged with the states it opened there.
 *
 * Page views are deduplicated by `pageKey` (the first URL as scanned is kept) and sorted by it. A
 * key that is covered anywhere is not also listed as incomplete. A page that failed to load with no
 * states listed counts as its `default` state.
 */
export function pageViewCoverage(
  result: Pick<ScanResult, 'pages' | 'errors' | 'incompletePages'>,
  options: AnalyticsGapOptions = {},
): PageViewCoverage {
  const stops = [...result.errors, ...analyticsGaps(result.incompletePages, options)];
  const failed = new Set(stops.map((e) => pageKey(e.url, e.state, e.viewport)));
  // Page views (keyed by their default state) where every state is out.
  const wholeView = new Set(
    stops
      .filter((e) => e.state === 'default' && DEFAULT_STATE_ONLY_ENGINES.includes(e.engine))
      .map((e) => pageKey(e.url, 'default', e.viewport)),
  );
  const covered = new Map<string, PageViewKey>();
  const incomplete = new Map<string, PageViewKey>();
  for (const page of result.pages) {
    const out = !!page.error || wholeView.has(pageKey(page.url, 'default', page.viewport));
    const states = page.error && page.states.length === 0 ? ['default'] : page.states;
    for (const state of states) {
      const key = pageKey(page.url, state, page.viewport);
      const into = out || failed.has(key) ? incomplete : covered;
      if (!into.has(key)) into.set(key, { url: page.url, state, viewport: page.viewport });
    }
  }
  for (const key of covered.keys()) incomplete.delete(key);
  return { covered: byKey(covered), incomplete: byKey(incomplete) };
}

/** The page views of `pageViewCoverage` that were scanned cleanly. */
export function coveredPageViews(
  result: Pick<ScanResult, 'pages' | 'errors' | 'incompletePages'>,
  options: AnalyticsGapOptions = {},
): PageViewKey[] {
  return pageViewCoverage(result, options).covered;
}

/**
 * Keys of every url x state x viewport that was scanned cleanly (`coveredPageViews`, by
 * `pageKey`). Deduplicated and sorted.
 */
export function coveredPageKeys(
  result: Pick<ScanResult, 'pages' | 'errors' | 'incompletePages'>,
  options: AnalyticsGapOptions = {},
): string[] {
  return coveredPageViews(result, options).map((v) => pageKey(v.url, v.state, v.viewport));
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** One rule that couldn't judge one covered page view, by `pageKey`. */
export interface UncheckedPageKey {
  ruleId: string;
  key: string;
}

/**
 * The covered page views (`covered`, by `pageKey`) each `analyticsUnchecked` entry names, as rule
 * and page key pairs: each pair once, sorted by rule id, then key. An entry of a
 * `DEFAULT_STATE_ONLY_ENGINES` engine on `default` names every covered state of its page view, as
 * in `pageViewCoverage`. A page view that is not covered is left out: it failed or had a gap, so the
 * run is `partial` and the page view has no hash, and nothing there can count as fixed anyway.
 */
export function uncheckedPageKeys(
  entries: readonly (IncompletePage & { ruleId: string })[],
  covered: readonly PageViewKey[],
): UncheckedPageKey[] {
  const coveredKeys = new Set(covered.map((v) => pageKey(v.url, v.state, v.viewport)));
  const pairs = new Map<string, UncheckedPageKey>();
  const add = (ruleId: string, key: string): void => {
    if (coveredKeys.has(key)) pairs.set(JSON.stringify([ruleId, key]), { ruleId, key });
  };
  for (const entry of entries) {
    if (entry.state === 'default' && DEFAULT_STATE_ONLY_ENGINES.includes(entry.engine)) {
      const view = pageKey(entry.url, 'default', entry.viewport);
      for (const v of covered) {
        if (pageKey(v.url, 'default', v.viewport) === view) {
          add(entry.ruleId, pageKey(v.url, v.state, v.viewport));
        }
      }
    } else {
      add(entry.ruleId, pageKey(entry.url, entry.state, entry.viewport));
    }
  }
  return [...pairs.values()].sort((a, b) => cmp(a.ruleId, b.ruleId) || cmp(a.key, b.key));
}
