import {
  check,
  escapeCloses,
  focusContained,
  focusMovedIn,
  focusReturned,
} from './monitors/index.js';
import type { TraceStep } from './monitors/trace.js';
import {
  behaviorOverlayTrace,
  closeSteps,
  pressStep,
  stateOverlayTrace,
  type CloseFacts,
  type FocusFacts,
} from './overlay.js';

// The overlay rules became trace monitors in #196 with no detection change intended. These tests
// pin that: the traces the engine records give the monitors the same answers as the checks they
// replaced, written out here as reference.

describe('pressStep', () => {
  it('records a press with what focusPlace read after it', () => {
    expect(pressStep('Tab', { overlayOpen: true, place: 'outside', selector: 'a.boats' })).toEqual({
      action: 'Tab',
      open: true,
      place: 'outside',
      selector: 'a.boats',
    });
  });
});

describe('stateOverlayTrace', () => {
  it('starts with the open step and never applies the SCR26 exception', () => {
    const t = stateOverlayTrace(
      { selector: '#dialog', focusInside: false, activeSelector: '#open' },
      '#open',
      true,
    );
    expect(t).toEqual({
      overlay: '#dialog',
      trigger: '#open',
      takesFocus: true,
      detected: false,
      besideTrigger: false,
      steps: [{ action: 'open', open: true, place: 'outside', selector: '#open' }],
    });
  });

  it('has no trigger when the state names none', () => {
    const overlay = { selector: '#dialog', focusInside: true, activeSelector: '#dialog button' };
    expect(stateOverlayTrace(overlay, undefined, false).trigger).toBe(null);
    expect(stateOverlayTrace(overlay, '', false).trigger).toBe(null);
  });
});

describe('overlay-focus-not-moved on a state overlay: same answers as before #196', () => {
  // Before: reported when the state is a dialog kind and focus is not inside the visible overlay.
  it.each([
    [true, true, '#dialog button'],
    [true, false, '#open'],
    [true, false, null],
    [false, true, '#dialog button'],
    [false, false, '#open'],
    [false, false, null],
  ] as const)('dialog kind %s, focus inside %s, active %s', (dialog, inside, active) => {
    const t = stateOverlayTrace(
      { selector: '#dialog', focusInside: inside, activeSelector: active },
      '#open',
      dialog,
    );
    const before = dialog && !inside;
    const v = check(focusMovedIn, t);
    expect(v !== null).toBe(before);
    if (v) expect(v.focus).toBe(active);
  });
});

describe('overlay-focus-not-moved on a panel found by behaviour: same answers as before #196', () => {
  const bools = [true, false] as const;
  // Before: reported when focus is not inside, unless the panel sits right after its trigger,
  // focus was on the trigger and one Tab from it landed inside (SCR26). The look could fail.
  for (const focusInside of bools)
    for (const onTrigger of bools)
      for (const besideTrigger of bools)
        for (const tabInside of bools)
          for (const lookFailed of bools)
            it(`inside ${focusInside}, on trigger ${onTrigger}, beside ${besideTrigger}, Tab inside ${tabInside}, look failed ${lookFailed}`, () => {
              const active = focusInside ? '#panel a' : '#open';
              // What tabFromTrigger returns: it presses Tab only from the trigger, beside it.
              const pressed = onTrigger && besideTrigger;
              const fromTrigger = focusInside
                ? null
                : lookFailed
                  ? null
                  : {
                      besideTrigger,
                      steps: pressed
                        ? [
                            pressStep('Tab', {
                              overlayOpen: true,
                              place: tabInside ? 'inside' : 'outside',
                              selector: tabInside ? '#panel a' : '#next',
                            }),
                            { action: 'focus', target: '#open' } as const,
                          ]
                        : [],
                    };
              const trace = behaviorOverlayTrace(
                '#panel',
                '#open',
                { focusInside, activeSelector: active },
                fromTrigger,
              );
              const nextTabInside = focusInside
                ? false
                : lookFailed
                  ? false
                  : onTrigger && besideTrigger && tabInside;
              const before = !(nextTabInside === true) && !focusInside;
              const v = check(focusMovedIn, trace);
              expect(v !== null).toBe(before);
              if (v) expect(v.focus).toBe(active);
            });
});

describe('closing an overlay: same answers as before #196', () => {
  const bools = [true, false] as const;
  const cases: CloseFacts[] = [];
  for (const escapeClosed of bools)
    for (const control of [null, '#close'] as const)
      for (const closedByControl of bools)
        for (const trigger of [
          null,
          ...bools.flatMap((focusOnTrigger) =>
            bools.map((triggerAvailable) => ({ focusOnTrigger, triggerAvailable })),
          ),
        ])
          for (const active of [null, '#skip'] as const) {
            // closeOverlay looks for a close control only when Escape left the overlay open.
            const closeControl = escapeClosed ? null : control;
            const closedBy = escapeClosed ? 'escape' : closeControl && closedByControl ? 'c' : null;
            cases.push({
              overlay: '#dialog',
              escapeClosed,
              closeControl,
              closedByControl: closeControl !== null && closedByControl,
              // describeActive is read only once the overlay closed.
              activeAfterClose: closedBy ? active : null,
              trigger,
            });
          }

  it.each(cases)('%o', (facts) => {
    const trace = stateOverlayTrace(
      { selector: '#dialog', focusInside: true, activeSelector: '#dialog button' },
      facts.trigger ? '#open' : undefined,
      true,
    );
    trace.steps.push(...closeSteps(facts));

    // Before: escape-does-not-close was reported when Escape left the overlay open.
    expect(check(escapeCloses, trace) !== null).toBe(!facts.escapeClosed);

    // Before: focus-not-returned was reported with a trigger, when the overlay closed (by Escape
    // or the close control) and the trigger is available without focus on it.
    const closedBy = facts.escapeClosed
      ? 'escape'
      : facts.closeControl && facts.closedByControl
        ? 'close-control'
        : null;
    const before =
      facts.trigger !== null &&
      closedBy !== null &&
      facts.trigger.triggerAvailable &&
      !facts.trigger.focusOnTrigger;
    const v = check(focusReturned, trace);
    expect(v !== null).toBe(before);
    if (v) {
      expect(v.via === 'Escape' ? 'escape' : 'close-control').toBe(closedBy);
      expect(v.selector).toBe(facts.activeAfterClose);
      // The finding's selector and its focus path's close control.
      expect(v.control).toBe(closedBy === 'close-control' ? facts.closeControl : null);
      expect(v.control).toBe(facts.closeControl);
    }
  });
});

describe('overlay-focus-not-contained: same answers as before #196', () => {
  // What the old check read after each press: the same facts focusPlace reads now.
  type OldStep = FocusFacts;
  // The check it replaced, as it was.
  const oldDetect = (steps: readonly OldStep[]) => {
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i] as OldStep;
      if (!step.overlayOpen) return null;
      if (step.place === 'outside') return { index: i, selector: step.selector };
    }
    return null;
  };
  const oldDialog = (forward: readonly OldStep[], backward: readonly OldStep[]) => {
    const tab = oldDetect(forward);
    if (tab) return { key: 'Tab', ...tab };
    const shiftTab = oldDetect(backward);
    if (shiftTab) return { key: 'Shift+Tab', ...shiftTab };
    return null;
  };

  const kinds: OldStep[] = (['inside', 'outside', 'none'] as const).flatMap((place) =>
    [true, false].map((overlayOpen) => ({
      place,
      overlayOpen,
      selector: place === 'none' ? null : `#${place}`,
    })),
  );
  const sequences = (max: number): OldStep[][] => {
    const out: OldStep[][] = [[]];
    let last: OldStep[][] = [[]];
    for (let n = 1; n <= max; n++) {
      last = last.flatMap((seq) => kinds.map((k) => [...seq, k]));
      out.push(...last);
    }
    return out;
  };
  const toSteps = (key: 'Tab' | 'Shift+Tab', steps: readonly OldStep[]): TraceStep[] =>
    steps.length === 0
      ? [{ action: 'focus', target: '#dialog' }]
      : [
          { action: 'focus', target: '#dialog', place: 'inside' },
          ...steps.map((s) => pressStep(key, s)),
        ];

  it('matches on every Tab and Shift+Tab sequence up to three presses each way', () => {
    const all = sequences(3);
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    const mismatches: unknown[] = [];
    let compared = 0;
    for (const focusInside of [true, false])
      for (const forward of all)
        for (const backward of all) {
          const trace = stateOverlayTrace(
            { selector: '#dialog', focusInside, activeSelector: '#a' },
            '#open',
            true,
          );
          trace.steps.push(...toSteps('Tab', forward), ...toSteps('Shift+Tab', backward));
          const before = oldDialog(forward, backward);
          const v = check(focusContained, trace);
          const now = v && { key: v.key, index: v.presses - 1, selector: v.selector };
          if (!same(now, before)) mismatches.push({ focusInside, forward, backward, now, before });
          compared++;
        }
    expect(mismatches).toEqual([]);
    expect(compared).toBe(2 * 259 * 259);
  });
});
