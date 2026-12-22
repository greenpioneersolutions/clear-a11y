import type { Candidate } from './classify.js';
import {
  FOCUS_ONLY_POLL_MS,
  FOCUS_ONLY_WAIT_MS,
  focusAloneMoved,
  focusOnlySettled,
  inputStop,
  needsFocusOnlyPass,
  pickStateOpeners,
  skipAfterFocus,
} from './input-probes.js';

const candidate = (selector: string, reason: Candidate['reason']): Candidate => ({
  selector,
  reason,
  name: selector,
  tag: 'button',
  role: '',
  id: '',
  inHeading: false,
  clickable: true,
});

describe('pickStateOpeners', () => {
  it('tries controls linked to hidden form controls first, then other openers', () => {
    const list = [
      candidate('#menu', 'toggle'),
      candidate('#filters', 'summary'),
      candidate('#store', 'button'),
      candidate('#tab-2', 'tab'),
    ];
    expect(pickStateOpeners(list, [false, true, false, true], 6).map((c) => c.selector)).toEqual([
      '#filters',
      '#tab-2',
      '#menu',
      '#store',
    ]);
  });

  it('leaves hover and focus tooltips out, and stops at the limit', () => {
    const list = [
      candidate('#tip', 'tooltip'),
      candidate('#a', 'button'),
      candidate('#b', 'button'),
      candidate('#c', 'button'),
    ];
    expect(pickStateOpeners(list, [true, false, false, false], 2).map((c) => c.selector)).toEqual([
      '#a',
      '#b',
    ]);
    expect(pickStateOpeners(list, [], 0)).toEqual([]);
  });
});

describe('inputStop', () => {
  it('goes on while there is time and room', () => {
    expect(inputStop(100, 200, 3, 25)).toBeNull();
  });

  it('reports the time budget before the cap', () => {
    expect(inputStop(300, 200, 25, 25)).toBe('time-budget');
    expect(inputStop(100, 200, 25, 25)).toBe('cap');
  });
});

describe('skipAfterFocus', () => {
  const seen = { gotFocus: true, focusKept: true, focusMovedTo: null };

  it('probes a control that kept focus', () => {
    expect(skipAfterFocus(seen)).toBeNull();
  });

  it('skips a control whose focus handler moved focus to another element (3.2.1, not 3.2.2)', () => {
    expect(skipAfterFocus({ ...seen, focusKept: false, focusMovedTo: '#postcode' })).toBe(
      'focus-moved',
    );
  });

  it('skips a control that loses focus as soon as it gets it (F55)', () => {
    expect(skipAfterFocus({ ...seen, focusKept: false })).toBe('focus-lost');
  });

  it('skips a control whose focus loaded the page (the recorder is gone)', () => {
    expect(skipAfterFocus(null)).toBe('page-changed');
  });

  it('still probes a control that never took focus (a custom control changed with a click)', () => {
    expect(skipAfterFocus({ gotFocus: false, focusKept: false, focusMovedTo: null })).toBeNull();
    expect(
      skipAfterFocus({ gotFocus: false, focusKept: false, focusMovedTo: '#other' }),
    ).toBeNull();
  });
});

describe('focus-only pass (#397)', () => {
  const kept = { gotFocus: true, focusKept: true, focusMovedTo: null };
  const jumped = { gotFocus: true, focusKept: false, focusMovedTo: '#quantity' };

  it('runs only when the change seemed to move focus', () => {
    expect(needsFocusOnlyPass('focus-moved')).toBe(true);
    for (const kind of [
      'form-submit',
      'navigation',
      'new-window',
      'modal-opened',
      'content-replaced',
    ] as const) {
      expect(needsFocusOnlyPass(kind)).toBe(false);
    }
  });

  it('keeps looking while focus stays on the control, and stops at the first move', () => {
    expect(focusOnlySettled(kept)).toBe(false);
    expect(focusOnlySettled({ gotFocus: false, focusKept: false, focusMovedTo: null })).toBe(false);
    expect(focusOnlySettled(jumped)).toBe(true);
    expect(focusOnlySettled({ ...jumped, focusMovedTo: null })).toBe(true);
    expect(focusOnlySettled(null)).toBe(true);
  });

  it("waits longer than the probe's first 50 ms look, in bounded steps", () => {
    expect(FOCUS_ONLY_WAIT_MS).toBeGreaterThan(50);
    expect(FOCUS_ONLY_WAIT_MS).toBeLessThanOrEqual(500);
    expect(FOCUS_ONLY_POLL_MS).toBeGreaterThan(0);
    expect(FOCUS_ONLY_POLL_MS).toBeLessThan(FOCUS_ONLY_WAIT_MS);
  });

  it('drops the 3.2.2 finding when focusing alone makes the same jump (a late focus timer)', () => {
    expect(focusAloneMoved('#quantity', jumped)).toBe(true);
  });

  it('keeps the finding when focusing alone keeps focus (the change moved it)', () => {
    expect(focusAloneMoved('#postcode', kept)).toBe(false);
  });

  it('keeps the finding when focusing alone sends focus somewhere else', () => {
    expect(focusAloneMoved('#postcode', jumped)).toBe(false);
  });

  it('keeps the finding when focusing alone took focus away or loaded the page', () => {
    expect(focusAloneMoved('#quantity', { ...jumped, focusMovedTo: null })).toBe(false);
    expect(focusAloneMoved('#quantity', null)).toBe(false);
  });

  it('keeps the finding for a control that never took focus', () => {
    expect(focusAloneMoved('#quantity', { ...jumped, gotFocus: false })).toBe(false);
  });
});
