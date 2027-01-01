import { check } from './monitor.js';
import { focusReturned } from './focus-returned.js';
import { focusIn, opened, press, trace } from '../../../test/monitor-traces.js';
import type { TraceStep } from './trace.js';

/** A press that closed the overlay, with what the engine read afterwards. */
const closing = (
  action: TraceStep['action'],
  selector: string | null,
  onTrigger: boolean,
  triggerAvailable = true,
): TraceStep => ({ action, open: false, selector, onTrigger, triggerAvailable });

describe('focusReturned (keyboard/focus-not-returned)', () => {
  it('checks the rule it is named for', () => {
    expect(focusReturned.rule).toBe('keyboard/focus-not-returned');
  });

  it('reports focus dropped to the page body after Escape closed it', () => {
    const t = trace([opened(), focusIn, closing('Escape', null, false)]);
    expect(check(focusReturned, t)).toEqual({
      step: 2,
      via: 'Escape',
      control: null,
      selector: null,
    });
  });

  it('names the close control when Enter on it closed the overlay', () => {
    const t = trace([
      opened(),
      focusIn,
      press('Escape', undefined, true),
      { action: 'focus', target: '#close' },
      closing('Enter', '#skip', false),
    ]);
    expect(check(focusReturned, t)).toEqual({
      step: 4,
      via: 'Enter',
      control: '#close',
      selector: '#skip',
    });
  });

  it('does not flag the correct pattern: focus back on the trigger', () => {
    expect(check(focusReturned, trace([opened(), focusIn, closing('Escape', '#open', true)]))).toBe(
      null,
    );
  });

  it('does not judge when the overlay could not be closed', () => {
    const t = trace([
      opened(),
      focusIn,
      press('Escape', undefined, true),
      { action: 'focus', target: '#close' },
      press('Enter', undefined, true),
    ]);
    expect(check(focusReturned, t)).toBe(null);
  });

  it('does not judge when the trigger is gone or hidden, or there is none', () => {
    expect(
      check(focusReturned, trace([opened(), focusIn, closing('Escape', null, false, false)])),
    ).toBe(null);
    expect(
      check(
        focusReturned,
        trace([opened(), focusIn, closing('Escape', null, false)], { trigger: null }),
      ),
    ).toBe(null);
  });

  it('does not judge a close whose trigger facts were not read', () => {
    // The overlay closed during the containment presses: the engine read no trigger facts there.
    const t = trace([opened(), focusIn, press('Tab', 'outside', false, 'a')]);
    expect(check(focusReturned, t)).toBe(null);
  });

  it('judges the close the engine read, after an earlier close it did not', () => {
    const t = trace([
      opened(),
      focusIn,
      press('Tab', 'outside', false, 'a'),
      focusIn,
      closing('Escape', null, false),
    ]);
    expect(check(focusReturned, t)).toMatchObject({ step: 4, via: 'Escape' });
  });
});
