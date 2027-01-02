import type { PageKeyboardParity } from '@clear-a11y/runner';

/**
 * Keyboard parity across the seeded pages (#193): the runner's per-page "N of M mouse-reachable
 * states reached by keyboard" (`PageScanResult.keyboardParity`), summed. Reporting only: printed
 * on the console, never scored and not written to `bench-results/`.
 */
export interface KeyboardParitySummary {
  /** Fixture pages where the parity step ran. */
  pages: number;
  mouseReachable: number;
  checked: number;
  reached: number;
  pointerOnly: number;
  unjudged: number;
  multiStep: { mouseReachable: number; checked: number; reached: number; pointerOnly: number };
  /** Page views whose counts undercount (a cap, the time budget or a cut search). */
  incomplete: number;
}

/** Sums the per-page parity metric. Pure. */
export function summarizeKeyboardParity(
  byPage: ReadonlyMap<string, readonly PageKeyboardParity[]>,
): KeyboardParitySummary {
  const sum: KeyboardParitySummary = {
    pages: 0,
    mouseReachable: 0,
    checked: 0,
    reached: 0,
    pointerOnly: 0,
    unjudged: 0,
    multiStep: { mouseReachable: 0, checked: 0, reached: 0, pointerOnly: 0 },
    incomplete: 0,
  };
  for (const views of byPage.values()) {
    if (!views.length) continue;
    sum.pages++;
    for (const v of views) {
      sum.mouseReachable += v.mouseReachable;
      sum.checked += v.checked;
      sum.reached += v.reached;
      sum.pointerOnly += v.pointerOnly;
      sum.unjudged += v.unjudged;
      sum.multiStep.mouseReachable += v.multiStep.mouseReachable;
      sum.multiStep.checked += v.multiStep.checked;
      sum.multiStep.reached += v.multiStep.reached;
      sum.multiStep.pointerOnly += v.multiStep.pointerOnly;
      if (!v.complete) sum.incomplete++;
    }
  }
  return sum;
}

/** One console line for the summary, or undefined when the parity step ran on no page. Pure. */
export function keyboardParityLine(s: KeyboardParitySummary): string | undefined {
  if (!s.pages) return undefined;
  return (
    `Keyboard parity: ${s.reached} of ${s.mouseReachable} mouse-reachable states reached by keyboard ` +
    `on ${s.pages} page(s) (${s.checked} checked, ${s.pointerOnly} pointer-only, ${s.unjudged} unjudged) · ` +
    `multi-step: ${s.multiStep.reached} of ${s.multiStep.mouseReachable} ` +
    `(${s.multiStep.pointerOnly} pointer-only)` +
    (s.incomplete ? ` · ${s.incomplete} page view(s) incomplete` : '') +
    ' (reporting only)'
  );
}
