import type { Monitor, Violation } from './monitor.js';

/** Escape left the overlay open. */
export type EscapeClosesViolation = Violation;

/**
 * keyboard/escape-does-not-close: after Escape, the overlay is no longer open. Reads every Escape
 * press whose result the engine read; a press after which the overlay is still open breaks the
 * property. (Escape can't open it, so still open means it was open when Escape was pressed.)
 */
export const escapeCloses: Monitor<null, EscapeClosesViolation> = {
  rule: 'keyboard/escape-does-not-close',
  start: () => null,
  next: (state, step, index) =>
    step.action === 'Escape' && step.open === true
      ? { state, violation: { step: index } }
      : { state },
};
