import { check } from './monitor.js';
import { focusContained } from './focus-contained.js';
import { focusIn, opened, press, trace } from '../../../test/monitor-traces.js';

const tab = (place: 'inside' | 'outside' | 'none', open = true, selector: string | null = null) =>
  press('Tab', place, open, selector);
const shiftTab = (
  place: 'inside' | 'outside' | 'none',
  open = true,
  selector: string | null = null,
) => press('Shift+Tab', place, open, selector);

describe('focusContained (keyboard/overlay-focus-not-contained)', () => {
  it('checks the rule it is named for', () => {
    expect(focusContained.rule).toBe('keyboard/overlay-focus-not-contained');
  });

  it('reports Tab reaching the page behind the open overlay', () => {
    const t = trace([opened(), focusIn, tab('inside'), tab('outside', true, 'a.boats')]);
    expect(check(focusContained, t)).toEqual({
      step: 3,
      key: 'Tab',
      presses: 2,
      selector: 'a.boats',
    });
  });

  it('counts a return to the page after a stop in the browser UI', () => {
    const t = trace([focusIn, tab('inside'), tab('none'), tab('outside', true, '#open')]);
    expect(check(focusContained, t)).toMatchObject({ presses: 3, selector: '#open' });
  });

  it('does not flag the correct pattern: focus stays inside', () => {
    const t = trace([opened(), focusIn, tab('inside'), tab('inside'), tab('inside')]);
    expect(check(focusContained, t)).toBe(null);
  });

  it('allows the browser UI hop of a native modal dialog', () => {
    expect(check(focusContained, trace([focusIn, tab('inside'), tab('none'), tab('inside')]))).toBe(
      null,
    );
  });

  it('stops reading once the overlay closed by itself', () => {
    expect(check(focusContained, trace([focusIn, tab('inside'), tab('outside', false, 'a')]))).toBe(
      null,
    );
    expect(
      check(focusContained, trace([focusIn, tab('none', false), tab('outside', true, 'a')])),
    ).toBe(null);
  });

  it('needs focus to have been put inside to begin with', () => {
    expect(check(focusContained, trace([]))).toBe(null);
    // focus could not be put inside: no place read, no run.
    const failed = { action: 'focus', target: '#dialog' } as const;
    expect(check(focusContained, trace([failed, tab('outside', true, 'a')]))).toBe(null);
    // focus left on the trigger when it opened: that is focusMovedIn's property, not this one.
    expect(
      check(focusContained, trace([opened('outside', '#open'), tab('outside', true, 'a')])),
    ).toBe(null);
  });

  it('starts over when the engine moves focus: presses are counted from there', () => {
    const t = trace([
      focusIn,
      tab('inside'),
      tab('inside'),
      { action: 'focus', target: '#open' },
      tab('outside', true, '#next'),
      focusIn,
      tab('outside', true, '#next'),
    ]);
    expect(check(focusContained, t)).toEqual({
      step: 6,
      key: 'Tab',
      presses: 1,
      selector: '#next',
    });
  });

  it('does not read presses whose overlay state was not read', () => {
    const unread = { action: 'Tab', place: 'outside', selector: 'a' } as const;
    expect(check(focusContained, trace([focusIn, unread]))).toBe(null);
  });

  describe('a declared dialog: a Tab run, then a Shift+Tab run', () => {
    it('reports the first way out, Tab before Shift+Tab', () => {
      const t = trace([
        opened(),
        focusIn,
        tab('inside'),
        tab('none'),
        tab('outside', true, '#open-help'),
        focusIn,
        shiftTab('outside', true, '#orders'),
      ]);
      expect(check(focusContained, t)).toEqual({
        step: 4,
        key: 'Tab',
        presses: 3,
        selector: '#open-help',
      });
    });

    it('catches a dialog that only keeps Tab inside, not Shift+Tab', () => {
      const t = trace([
        opened(),
        focusIn,
        tab('inside'),
        tab('inside'),
        tab('inside'),
        focusIn,
        shiftTab('outside', true, '#orders'),
      ]);
      expect(check(focusContained, t)).toEqual({
        step: 6,
        key: 'Shift+Tab',
        presses: 1,
        selector: '#orders',
      });
    });

    it('does not flag the correct pattern: focus stays inside both ways', () => {
      const t = trace([
        opened(),
        focusIn,
        tab('inside'),
        tab('inside'),
        tab('inside'),
        focusIn,
        shiftTab('inside'),
        shiftTab('inside'),
        shiftTab('inside'),
      ]);
      expect(check(focusContained, t)).toBe(null);
    });

    it('allows the browser UI hop of a native modal dialog both ways', () => {
      const t = trace([
        focusIn,
        tab('inside'),
        tab('none'),
        tab('inside'),
        focusIn,
        shiftTab('none'),
        shiftTab('inside'),
      ]);
      expect(check(focusContained, t)).toBe(null);
    });
  });
});
