import { check } from './monitor.js';
import { focusMovedIn } from './focus-moved-in.js';
import { focusIn, opened, press, trace } from '../../../test/monitor-traces.js';
import { openStep } from './trace.js';

describe('focusMovedIn (keyboard/overlay-focus-not-moved)', () => {
  it('checks the rule it is named for', () => {
    expect(focusMovedIn.rule).toBe('keyboard/overlay-focus-not-moved');
  });

  it('reports focus left on the trigger behind a dialog', () => {
    expect(check(focusMovedIn, trace([opened('outside', '#open')]))).toEqual({
      step: 0,
      focus: '#open',
    });
  });

  it('reports focus dropped to the page body', () => {
    expect(check(focusMovedIn, trace([opened('none', null)]))).toEqual({ step: 0, focus: null });
  });

  it('does not flag the correct pattern: focus moved inside', () => {
    expect(check(focusMovedIn, trace([opened('inside')]))).toBe(null);
  });

  it('only expects overlays that take focus (dialogs) to take it', () => {
    // A menu or popover state.
    expect(check(focusMovedIn, trace([opened('outside', '#open')], { takesFocus: false }))).toBe(
      null,
    );
  });

  it('does not judge an overlay that is not open, or a trace without its opening', () => {
    expect(check(focusMovedIn, trace([{ ...opened('outside', '#open'), open: false }]))).toBe(null);
    expect(check(focusMovedIn, trace([press('Tab', 'outside', true, '#open')]))).toBe(null);
    expect(check(focusMovedIn, trace([{ action: 'open', open: true }]))).toBe(null);
    expect(check(focusMovedIn, trace([]))).toBe(null);
  });

  it('reads only the opening: later steps that leave the overlay are other properties', () => {
    expect(
      check(focusMovedIn, trace([opened('inside'), focusIn, press('Tab', 'outside', true, 'a')])),
    ).toBe(null);
  });

  describe('panels found by behaviour, placed right after their trigger (#196, SCR26)', () => {
    const detected = { detected: true, besideTrigger: true };
    const backToTrigger = { action: 'focus', target: '#open' } as const;

    it('does not report a panel the next Tab goes into', () => {
      // GDS "focus is not retained within the lightbox": the lightbox follows its link in <main>.
      const t = trace(
        [opened('outside', '#open'), press('Tab', 'inside', true, '#dialog a'), backToTrigger],
        detected,
      );
      expect(check(focusMovedIn, t)).toBe(null);
    });

    it('reports it when the next Tab lands outside', () => {
      const t = trace(
        [opened('outside', '#open'), press('Tab', 'outside', true, '#next'), backToTrigger],
        detected,
      );
      expect(check(focusMovedIn, t)).toEqual({ step: 0, focus: '#open' });
    });

    it('reports it when no Tab was pressed after it opened (focus was not on the trigger)', () => {
      expect(check(focusMovedIn, trace([opened('outside', '#other')], detected))).toEqual({
        step: 0,
        focus: '#other',
      });
      expect(check(focusMovedIn, trace([opened('outside', '#other'), focusIn], detected))).toEqual({
        step: 0,
        focus: '#other',
      });
    });

    it('needs the panel right after its trigger', () => {
      // GDS "focus is not moved immediately": appended to <body>, even when Tab reaches it next.
      const t = trace([opened('outside', '#open'), press('Tab', 'inside')], {
        detected: true,
        besideTrigger: false,
      });
      expect(check(focusMovedIn, t)).toEqual({ step: 0, focus: '#open' });
    });

    it('needs the Tab right after the opening, not a later one', () => {
      const t = trace([opened('outside', '#open'), focusIn, press('Tab', 'inside')], detected);
      expect(check(focusMovedIn, t)).toEqual({ step: 0, focus: '#open' });
    });

    it('still reports a declared dialog the next Tab would reach', () => {
      const t = trace([opened('outside', '#open'), press('Tab', 'inside')], {
        detected: false,
        besideTrigger: true,
      });
      expect(check(focusMovedIn, t)).toEqual({ step: 0, focus: '#open' });
    });
  });
});

describe('openStep', () => {
  it('records where focus was right after the overlay opened', () => {
    expect(openStep(true, '#dialog button')).toEqual({
      action: 'open',
      open: true,
      place: 'inside',
      selector: '#dialog button',
    });
    expect(openStep(false, '#open').place).toBe('outside');
    expect(openStep(false, null).place).toBe('none');
  });
});
