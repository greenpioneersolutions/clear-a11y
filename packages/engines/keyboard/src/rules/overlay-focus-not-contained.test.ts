import {
  detectOverlayFocusNotContained,
  overlayFocusNotContainedRule,
  type ContainStep,
} from './overlay-focus-not-contained.js';

const step = (place: ContainStep['place'], overlayOpen = true, selector: string | null = null) => ({
  place,
  overlayOpen,
  selector,
});

describe('keyboard/overlay-focus-not-contained', () => {
  it('has rule metadata', () => {
    expect(overlayFocusNotContainedRule.id).toBe('keyboard/overlay-focus-not-contained');
    expect(overlayFocusNotContainedRule.wcag).toEqual(['2.4.3']);
    expect(overlayFocusNotContainedRule.tier).toBe('needs-review');
  });

  it('detects the barrier: Tab reaches the page behind the open overlay', () => {
    expect(
      detectOverlayFocusNotContained([step('inside'), step('outside', true, 'a.boats')]),
    ).toEqual({ index: 1, selector: 'a.boats' });
  });

  it('counts a return to the page after a stop in the browser UI', () => {
    expect(
      detectOverlayFocusNotContained([
        step('inside'),
        step('none'),
        step('outside', true, '#open'),
      ]),
    ).toEqual({ index: 2, selector: '#open' });
  });

  it('does not flag the correct pattern: focus stays inside', () => {
    expect(detectOverlayFocusNotContained([step('inside'), step('inside'), step('inside')])).toBe(
      null,
    );
  });

  it('allows the browser UI hop of a native modal dialog', () => {
    expect(detectOverlayFocusNotContained([step('inside'), step('none'), step('inside')])).toBe(
      null,
    );
  });

  it('stops reading once the overlay closed by itself', () => {
    expect(detectOverlayFocusNotContained([step('inside'), step('outside', false, 'a')])).toBe(
      null,
    );
    expect(detectOverlayFocusNotContained([step('none', false), step('outside', true, 'a')])).toBe(
      null,
    );
  });

  it('needs focus to have been inside to begin with', () => {
    expect(detectOverlayFocusNotContained([])).toBe(null);
  });
});
