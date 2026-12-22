import { randomUUID } from 'node:crypto';
import {
  FIXED_STATUSES,
  isValidRepoName,
  OPT_IN_FAMILIES,
  RETEST_STATUSES,
  RUN_EVENT_MAX_BYTES,
  RUN_EVENT_MAX_FINDINGS,
  RUN_EVENT_MAX_FIXED_IDS,
  RUN_EVENT_MAX_PAGES,
  RUN_EVENT_MAX_UNCHECKED,
  RUN_EVENT_SCHEMA_VERSION,
  RunEventV2Schema,
  stableHash,
  type CoverageScope,
  type OptInFamily,
  type RunEvent,
  type RunEventSource,
  type RunEventTargetType,
  type RunEventUnchecked,
  type ScanResult,
} from '@clear-a11y/core';
import { incompleteFamiliesOf } from '../incomplete-families.js';
import {
  analyticsGaps,
  analyticsUnchecked,
  coveredPageKeys,
  coveredPageViews,
  hashPage,
  pageKey,
  uncheckedPageKeys,
} from './page-hash.js';

/** The parts of a scan the event builder reads. */
export type RunEventInput = Pick<
  ScanResult,
  'tool' | 'finishedAt' | 'pages' | 'errors' | 'findings' | 'incompleteFamilies' | 'incompletePages'
> & { retest?: ScanResult['retest'] };

/**
 * How a run was narrowed below its target. `pages`: only some files, routes, stories or pages
 * (every engine ran on them). `engines`: only some engines ran, so even a scanned page is not
 * fully checked.
 */
export type RunNarrowing = 'pages' | 'engines';

export interface RunEventContext {
  target: RunEventTargetType;
  /** Which entry point produced the run. */
  source: RunEventSource;
  /**
   * How much of the target the run covered. Any engine or page load error, or a page view an
   * engine outside the opt-in families did not finish (`result.incompletePages`), downgrades
   * `full` to `partial`. An opt-in engine's unfinished page view drops its family from `optIn`
   * instead (decision 46). A `too-little-text` entry with a rule id is not a gap and changes
   * neither (ADR 0026 Amendment 1); it is sent in `coverage.unchecked` instead (Amendment 2).
   */
  scope: CoverageScope;
  /**
   * Set when the run checked less than its target. Any narrowing forces `partial`; `engines` also
   * sends no page hashes (a page scanned by some engines is not covered for the others).
   */
  narrowed?: RunNarrowing;
  /**
   * Opt-in rule families the run had on (`optInFromConfig`). Sent as `coverage.optIn`, deduped,
   * without the families that did not finish (`result.incompleteFamilies` and the families of
   * engines in `result.errors` or `result.incompletePages`, ADR 0026); omitted when unknown.
   */
  optIn?: readonly OptInFamily[];
  /** Salt for page hashes; when absent, no hashes are sent. */
  pageHashSalt?: string;
  review?: { confirmed: number; rejected: number; skipped: number; manual: number };
  fix?: { drafted: number; kept: number; dropped: number; skipped: number; error: number };
  /** Repo name (`acme/checkout-web`). Dropped when it isn't a plain name. */
  repo?: string;
  /** Git commit hash. Dropped when it isn't a hex hash. */
  commit?: string;
  /** For tests. Default: a random UUID. */
  runId?: string;
  /** For tests. Default: the scan's `finishedAt`. */
  timestamp?: string;
}

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const SC = /^\d\.\d{1,2}\.\d{1,2}$/;
const RULE_ID = /^[a-z0-9][a-z0-9._/-]{0,119}$/i;

/** Ids are stable hashes already; anything else is hashed so it can't carry text. */
const safeId = (id: string): string => (SAFE_ID.test(id) ? id : stableHash(id));

/** Distinct page URLs (each page counts once across viewports and states). */
function pageCount(result: RunEventInput): number {
  return new Set(result.pages.map((p) => p.url)).size;
}

/**
 * Builds the run event for a finished scan (ADR 0004). Copies only counts, finding ids, rule ids
 * and tiers: nothing from the page (URLs, titles, selectors, names, messages, evidence, source
 * paths) ever goes into the event. The result is validated against the strict `RunEventSchema`.
 */
export function buildRunEvent(result: RunEventInput, context: RunEventContext): RunEvent {
  const byTier = { violation: 0, likely: 0, 'needs-review': 0 };
  const bySc: Record<string, number> = {};
  for (const f of result.findings) {
    byTier[f.tier]++;
    for (const sc of f.wcag) if (SC.test(sc)) bySc[sc] = (bySc[sc] ?? 0) + 1;
  }
  const repo = {
    ...(context.repo && isValidRepoName(context.repo) ? { name: context.repo } : {}),
    ...(context.commit && /^[0-9a-f]{7,64}$/.test(context.commit)
      ? { commit: context.commit }
      : {}),
  };
  const finishedAt = new Date(result.finishedAt);
  const timestamp =
    context.timestamp ??
    (Number.isNaN(finishedAt.getTime()) ? new Date() : finishedAt).toISOString();
  // Rules that finished but couldn't judge a page view (`too-little-text`): sent as
  // `coverage.unchecked` so the server doesn't count their findings there as fixed (ADR 0026
  // Amendment 2). Findings with an unusable rule id are not sent, so neither are their entries.
  const uncheckedEntries = analyticsUnchecked(result.incompletePages).filter((e) =>
    RULE_ID.test(e.ruleId),
  );
  const salt = context.pageHashSalt;
  const cleanViews = coveredPageViews(result);
  const mayHash =
    !!salt &&
    context.narrowed !== 'engines' &&
    cleanViews.length > 0 &&
    cleanViews.length <= RUN_EVENT_MAX_PAGES;
  const uncheckedPairs = mayHash ? uncheckedPageKeys(uncheckedEntries, cleanViews) : [];
  const uncheckedSize = mayHash
    ? uncheckedPairs.length
    : new Set(uncheckedEntries.map((e) => e.ruleId)).size;
  // Over the cap: count those entries as gaps, as before Amendment 1 (partial, no hash for those
  // page views), and send no list.
  const gapOptions = { uncheckedAsGaps: uncheckedSize > RUN_EVENT_MAX_UNCHECKED };
  const scope: CoverageScope =
    context.scope === 'full' &&
    !context.narrowed &&
    result.errors.length === 0 &&
    // An engine that ran out of time or hit a cap on a page didn't check all of it (ADR 0026).
    // An opt-in engine's gap is covered by its family leaving `optIn` instead (decision 46).
    analyticsGaps(result.incompletePages, gapOptions).length === 0 &&
    result.pages.every((p) => !p.error)
      ? 'full'
      : 'partial';
  // A family only counts when it ran in full: a missing finding of a family that failed, was
  // capped or skipped on some page proves nothing (ADR 0026, decision 22).
  const incomplete = incompleteFamiliesOf([], result, result.incompleteFamilies);
  const optIn = context.optIn
    ? OPT_IN_FAMILIES.filter(
        (family) => context.optIn?.includes(family) && !incomplete.includes(family),
      )
    : undefined;
  // One id per build: the size fallback re-assembles the event and must keep it.
  const runId = context.runId ?? randomUUID();

  const assemble = (withHashes: boolean, maxFindings = RUN_EVENT_MAX_FINDINGS): unknown => {
    let hashes: string[] | undefined;
    const indexByKey = new Map<string, number>();
    if (withHashes && salt && context.narrowed !== 'engines') {
      const keys = coveredPageKeys(result, gapOptions);
      if (keys.length > 0 && keys.length <= RUN_EVENT_MAX_PAGES) {
        const byHash = new Map(keys.map((k) => [hashPage(salt, k), k] as const));
        hashes = [...byHash.keys()].sort();
        hashes.forEach((h, i) => indexByKey.set(byHash.get(h) ?? '', i));
      }
    }
    const findings = result.findings
      .filter((f) => RULE_ID.test(f.ruleId))
      .map((f) => {
        const page = indexByKey.get(pageKey(f.page.url, f.page.state, f.page.viewport));
        return {
          // Finding ids are stable hashes already; anything else is hashed so it can't carry text.
          id: safeId(f.id),
          ruleId: f.ruleId,
          tier: f.tier,
          ...(page !== undefined ? { page } : {}),
        };
      });
    const unchecked: RunEventUnchecked[] = gapOptions.uncheckedAsGaps
      ? []
      : hashes
        ? uncheckedPairs
            .flatMap(({ ruleId, key }) => {
              const page = indexByKey.get(key);
              return page === undefined ? [] : [{ ruleId, page }];
            })
            .sort((a, b) => (a.ruleId < b.ruleId ? -1 : a.ruleId > b.ruleId ? 1 : a.page - b.page))
        : // No page hashes: the rule couldn't judge some page of the run.
          [...new Set(uncheckedEntries.map((e) => e.ruleId))].sort().map((ruleId) => ({ ruleId }));
    const retest = result.retest
      ? {
          counts: Object.fromEntries(
            RETEST_STATUSES.map((s) => [s, result.retest?.counts[s] ?? 0]),
          ),
          fixed: result.retest.items
            .filter((i) => FIXED_STATUSES.includes(i.status))
            .map((i) => safeId(i.previous.id))
            .slice(0, RUN_EVENT_MAX_FIXED_IDS),
        }
      : undefined;
    return {
      schemaVersion: RUN_EVENT_SCHEMA_VERSION,
      runId,
      timestamp,
      tool: {
        name: 'clear-a11y',
        version: /^[0-9A-Za-z.+-]{1,40}$/.test(result.tool.version)
          ? result.tool.version
          : 'unknown',
      },
      ...(Object.keys(repo).length ? { repo } : {}),
      source: context.source,
      target: { type: context.target, pages: pageCount(result) },
      coverage: {
        scope,
        ...(hashes ? { pages: hashes } : {}),
        ...(optIn ? { optIn } : {}),
        // Omitted when empty, so most runs still reach servers that predate the field.
        ...(unchecked.length ? { unchecked } : {}),
      },
      counts: { total: result.findings.length, byTier, bySc },
      findings: findings.slice(0, maxFindings),
      ...(findings.length > maxFindings ? { truncated: true } : {}),
      ...(retest ? { retest } : {}),
      ...(context.review ? { review: context.review } : {}),
      ...(context.fix ? { fix: context.fix } : {}),
    };
  };

  const tooBig = (c: unknown): boolean => JSON.stringify(c).length > RUN_EVENT_MAX_BYTES;
  let candidate = assemble(true);
  // Page hashes are the first thing to go when the event would not fit the server's body limit.
  if (tooBig(candidate)) candidate = assemble(false);
  if (tooBig(candidate)) {
    // Then findings: keep the longest prefix that fits. Counts stay exact.
    let lo = 0;
    let hi = Math.min(result.findings.length, RUN_EVENT_MAX_FINDINGS);
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (tooBig(assemble(false, mid))) hi = mid - 1;
      else lo = mid;
    }
    candidate = assemble(false, lo);
  }
  return RunEventV2Schema.parse(candidate);
}
