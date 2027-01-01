import { check, type Monitor, type Violation } from './monitor.js';
import { focusIn, opened, press, trace } from '../../../test/monitor-traces.js';

/** Reports every Tab press that lands outside: to test `check` itself. */
const everyOutside: Monitor<number, Violation & { seen: number }> = {
  rule: 'test/every-outside',
  start: () => 0,
  next: (seen, step, index) =>
    step.place === 'outside'
      ? { state: seen + 1, violation: { step: index, seen: seen + 1 } }
      : { state: seen + 1 },
  end: (seen) => ({ step: -1, seen }),
};

describe('check', () => {
  it('returns the first violation only, one per trace', () => {
    const t = trace([opened(), press('Tab', 'outside'), press('Tab', 'outside')]);
    expect(check(everyOutside, t)).toEqual({ step: 1, seen: 2 });
  });

  it('asks the monitor at the end of the trace when no step broke the property', () => {
    expect(check(everyOutside, trace([opened(), focusIn]))).toEqual({ step: -1, seen: 2 });
  });

  it('returns null for a monitor without an end when nothing broke', () => {
    const { end: _end, ...noEnd } = everyOutside;
    expect(check(noEnd, trace([opened()]))).toBe(null);
  });

  it('reads an empty trace', () => {
    expect(check(everyOutside, trace([]))).toEqual({ step: -1, seen: 0 });
  });
});
