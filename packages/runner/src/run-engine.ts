import type { Engine, Logger, PageContext } from '@clear-a11y/browser';
import {
  incompletePageKey,
  IncompletePageSchema,
  PassRecordSchema,
  type ClearA11yConfig,
  type Finding,
} from '@clear-a11y/core';
import type {
  IncompletePage,
  IncompletePageReason,
  ScanError,
  ScannedPage,
  PassRecord,
} from '@clear-a11y/core';
import { withTimeout } from './timeout.js';

/** How much a reason says about the gap: a more informative later report replaces the entry. */
const REASON_RANK: Record<IncompletePageReason, number> = {
  cap: 0,
  'time-budget': 1,
  incomplete: 2,
};

/** Where `runEngine` collects an engine's output. */
export interface EngineOutput {
  findings: Finding[];
  errors: ScanError[];
  passes?: PassRecord[];
  /** Page views (and rules) the engine reported as not finished: budget, cap or gap (ADR 0026). */
  incompletePages?: IncompletePage[];
}

/**
 * Runs one engine on one page context with the page time limit. Its findings, verified passes and
 * incomplete reports go into `out`; a failure becomes a ScanError instead of failing the scan.
 */
export async function runEngine(
  engine: Engine,
  makeCtx: (
    recordPass: NonNullable<PageContext['recordPass']>,
    reportIncomplete: NonNullable<PageContext['reportIncomplete']>,
  ) => PageContext,
  out: EngineOutput,
  options: { config: Pick<ClearA11yConfig, 'timeoutMs'>; log: Logger },
): Promise<void> {
  // Passes and reports are tagged with the engine the runner called, so an engine can't speak for
  // another. Calls arriving after the engine settled (it timed out and kept running) are ignored.
  let open = true;
  const reported = new Map<string, IncompletePage>();
  const reportIncomplete: NonNullable<PageContext['reportIncomplete']> = (reason, opts) => {
    if (!open) return;
    const entry = IncompletePageSchema.safeParse({
      url: ctx.url,
      state: ctx.state,
      viewport: ctx.viewport.name,
      engine: engine.name,
      reason,
      // An empty rule id can't narrow the entry, so it covers the whole engine (claim less).
      ...(opts?.ruleId ? { ruleId: opts.ruleId } : {}),
    });
    if (!entry.success) {
      options.log.debug(`${engine.name}: invalid incomplete report ignored`, { reason, ...opts });
      return;
    }
    // One entry per key (this page view and the rule id), however many loops the budget or a cap
    // cut. A repeat keeps the more informative reason: incomplete > time-budget > cap.
    const key = incompletePageKey(entry.data);
    const previous = reported.get(key);
    if (previous) {
      // `previous` is the object already in `out.incompletePages`; nothing copies that list before
      // the engine settles (and late calls are ignored), so updating it in place is safe.
      if (REASON_RANK[entry.data.reason] > REASON_RANK[previous.reason])
        previous.reason = entry.data.reason;
      return;
    }
    reported.set(key, entry.data);
    (out.incompletePages ??= []).push(entry.data);
  };
  const ctx = makeCtx((pass) => {
    if (!open) return;
    const record = PassRecordSchema.safeParse({
      ...pass,
      engine: engine.name,
      page: { url: ctx.url, state: ctx.state, viewport: ctx.viewport.name },
    });
    if (record.success) (out.passes ??= []).push(record.data);
    else options.log.debug(`${engine.name}: invalid pass record ignored`, { pass });
  }, reportIncomplete);
  try {
    out.findings.push(
      ...(await withTimeout(engine.run(ctx), options.config.timeoutMs, engine.name)),
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    options.log.warn(`${engine.name} failed`, { url: ctx.url, state: ctx.state, message });
    out.errors.push({
      url: ctx.url,
      state: ctx.state,
      viewport: ctx.viewport.name,
      engine: engine.name,
      message,
    });
  } finally {
    open = false;
  }
}

/**
 * Documents other than web pages (PDFs) that engines checked since the last call, deduplicated by
 * URL, so reports list them among the scanned pages.
 */
export function takeDocuments(engines: readonly Engine[]): ScannedPage[] {
  const docs = new Map<string, ScannedPage>();
  for (const engine of engines)
    for (const doc of engine.takeDocuments?.() ?? [])
      if (!docs.has(doc.url)) docs.set(doc.url, doc);
  return [...docs.values()];
}
