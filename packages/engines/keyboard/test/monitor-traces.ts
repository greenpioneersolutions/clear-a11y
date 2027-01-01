import type { OverlayTrace, TraceKey, TraceStep } from '../src/lib/monitors/trace.js';

/** A hand-written trace for monitor tests: a dialog opened from `#open`, focus moved inside. */
export function trace(steps: TraceStep[], over: Partial<OverlayTrace> = {}): OverlayTrace {
  return {
    overlay: '#dialog',
    trigger: '#open',
    takesFocus: true,
    detected: false,
    besideTrigger: false,
    steps,
    ...over,
  };
}

export const opened = (
  place: TraceStep['place'] = 'inside',
  selector: string | null = '#dialog button',
): TraceStep => ({ action: 'open', open: true, place, selector });

/** The engine puts focus inside the overlay. */
export const focusIn: TraceStep = { action: 'focus', target: '#dialog', place: 'inside' };

/** A Tab (or other key) press and where it left focus. */
export const press = (
  action: TraceKey,
  place: TraceStep['place'],
  open = true,
  selector: string | null = null,
): TraceStep => ({ action, open, place, selector });
