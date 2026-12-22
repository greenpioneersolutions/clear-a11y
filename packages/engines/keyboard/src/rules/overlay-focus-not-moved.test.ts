import {
  detectOverlayFocusNotMoved,
  nextTabIntoOverlay,
  overlayFocusNotMovedRule,
} from './overlay-focus-not-moved.js';

describe('keyboard/overlay-focus-not-moved', () => {
  it('has rule metadata', () => {
    expect(overlayFocusNotMovedRule.id).toBe('keyboard/overlay-focus-not-moved');
    expect(overlayFocusNotMovedRule.wcag).toEqual(['2.4.3']);
  });

  it('detects the barrier: focus stays on the trigger behind the dialog', () => {
    expect(
      detectOverlayFocusNotMoved({ kind: 'modal', overlayVisible: true, focusInside: false }),
    ).toBe(true);
  });

  it('does not flag the correct pattern', () => {
    expect(
      detectOverlayFocusNotMoved({ kind: 'modal', overlayVisible: true, focusInside: true }),
    ).toBe(false);
  });

  it('only expects dialogs to take focus', () => {
    expect(
      detectOverlayFocusNotMoved({ kind: 'menu', overlayVisible: true, focusInside: false }),
    ).toBe(false);
    expect(
      detectOverlayFocusNotMoved({ kind: 'modal', overlayVisible: false, focusInside: false }),
    ).toBe(false);
  });

  it('checks overlays recognized by behaviour, whatever the state kind', () => {
    expect(
      detectOverlayFocusNotMoved({
        kind: 'default',
        overlayVisible: true,
        focusInside: false,
        detected: true,
      }),
    ).toBe(true);
    expect(
      detectOverlayFocusNotMoved({
        kind: undefined,
        overlayVisible: true,
        focusInside: true,
        detected: true,
      }),
    ).toBe(false);
  });
});

describe('overlays placed right after their trigger (#196, SCR26)', () => {
  const detected = { kind: 'default', overlayVisible: true, focusInside: false, detected: true };

  it('does not report an overlay the next Tab goes into', () => {
    // GDS "focus is not retained within the lightbox": the lightbox follows its link in <main>.
    expect(detectOverlayFocusNotMoved({ ...detected, nextTabInside: true })).toBe(false);
    expect(detectOverlayFocusNotMoved({ ...detected, nextTabInside: false })).toBe(true);
  });

  it('still reports a declared dialog the next Tab would reach', () => {
    expect(
      detectOverlayFocusNotMoved({
        kind: 'modal',
        overlayVisible: true,
        focusInside: false,
        nextTabInside: true,
      }),
    ).toBe(true);
  });

  it('needs both: placed beside the trigger, and the next Tab inside', () => {
    expect(nextTabIntoOverlay({ besideTrigger: true, nextTabInside: true })).toBe(true);
    // GDS "focus is not moved immediately": appended to <body>, even when Tab reaches it next.
    expect(nextTabIntoOverlay({ besideTrigger: false, nextTabInside: true })).toBe(false);
    expect(nextTabIntoOverlay({ besideTrigger: true, nextTabInside: false })).toBe(false);
  });
});
