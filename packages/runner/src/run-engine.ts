import { restoreWaitMs, type Engine, type Logger, type PageContext } from '@clear-a11y/browser';
import { PassRecordSchema, type ClearA11yConfig, type Finding } from '@clear-a11y/core';
import type { IncompletePage, ScanError, ScannedPage, PassRecord } from '@clear-a11y/core';
import { createIncompleteRecorder } from './incomplete-recorder.js';
import { withTimeout } from './timeout.js';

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
  const recorder = createIncompleteRecorder({
    engine: engine.name,
    log: options.log,
    push: (entry) => {
      (out.incompletePages ??= []).push(entry);
    },
  });
  const reportIncomplete: NonNullable<PageContext['reportIncomplete']> = (reason, opts) =>
    recorder.report({ url: ctx.url, state: ctx.state, viewport: ctx.viewport.name }, reason, opts);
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
      // Time spent waiting for replays of a flow step isn't the engine's own (Amendment 2).
      ...(await withTimeout(engine.run(ctx), options.config.timeoutMs, engine.name, () =>
        restoreWaitMs(ctx),
      )),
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
    recorder.close();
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
