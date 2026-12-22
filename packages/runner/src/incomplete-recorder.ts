import {
  incompletePageKey,
  IncompletePageSchema,
  type IncompletePage,
  type IncompletePageReason,
} from '@clear-a11y/core';

/**
 * How much a reason says about the gap: a more informative later report replaces the entry. Too
 * little text ranks lowest: it isn't a gap (ADR 0026 Amendment 1), so a real gap on the same key
 * replaces it and keeps the run `partial`.
 */
const REASON_RANK: Record<IncompletePageReason, number> = {
  'too-little-text': 0,
  cap: 1,
  'time-budget': 2,
  incomplete: 3,
};

/** The page view a report is about: a web page view, or a native screen on a device. */
export interface IncompleteView {
  url: string;
  state: string;
  viewport: string;
}

/** Records one engine run's `reportIncomplete` calls (ADR 0026). */
export interface IncompleteRecorder {
  /** Records a report on `view`. Ignored once `close` was called. */
  report(view: IncompleteView, reason: IncompletePageReason, options?: { ruleId?: string }): void;
  /** The engine settled: later reports (an engine that timed out and kept running) are ignored. */
  close(): void;
}

/**
 * The shared rule for `reportIncomplete` (web `PageContext`, native `ScreenContext`), so web and
 * app scans can't drift:
 * - each report is tagged with the engine the runner called, so an engine can't speak for another;
 * - one entry per key (page view and rule id); a repeat keeps the more informative reason
 *   (`incomplete` > `time-budget` > `cap`), any other repeat is ignored;
 * - an empty rule id can't narrow the entry, so it covers the whole engine (claim less);
 * - an invalid report (an unknown reason) is logged and ignored;
 * - reports after `close` are ignored.
 *
 * `push` gets each new entry once. The recorder keeps that same object and may raise its reason
 * in place until `close`, so the caller must not copy it before then.
 */
export function createIncompleteRecorder(options: {
  engine: string;
  log: { debug(message: string, data?: Record<string, unknown>): void };
  push: (entry: IncompletePage) => void;
}): IncompleteRecorder {
  const { engine, log, push } = options;
  let open = true;
  const reported = new Map<string, IncompletePage>();
  return {
    report(view, reason, opts) {
      if (!open) return;
      const entry = IncompletePageSchema.safeParse({
        url: view.url,
        state: view.state,
        viewport: view.viewport,
        engine,
        reason,
        ...(opts?.ruleId ? { ruleId: opts.ruleId } : {}),
      });
      if (!entry.success) {
        log.debug(`${engine}: invalid incomplete report ignored`, { reason, ...opts });
        return;
      }
      // One entry per key, however many loops the budget or a cap cut.
      const key = incompletePageKey(entry.data);
      const previous = reported.get(key);
      if (previous) {
        if (REASON_RANK[entry.data.reason] > REASON_RANK[previous.reason])
          previous.reason = entry.data.reason;
        return;
      }
      reported.set(key, entry.data);
      push(entry.data);
    },
    close() {
      open = false;
    },
  };
}
