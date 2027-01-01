import { dialogContainTier, overlayFocusNotContainedRule } from './overlay-focus-not-contained.js';

// The detection is the `focusContained` trace monitor, tested in ../lib/monitors.
describe('keyboard/overlay-focus-not-contained', () => {
  it('has rule metadata', () => {
    expect(overlayFocusNotContainedRule.id).toBe('keyboard/overlay-focus-not-contained');
    expect(overlayFocusNotContainedRule.wcag).toEqual(['2.4.3']);
    expect(overlayFocusNotContainedRule.tier).toBe('likely');
  });

  it('is likely for a dialog that says it is modal, needs-review otherwise', () => {
    expect(dialogContainTier('aria')).toBe('likely');
    expect(dialogContainTier('native')).toBe('likely');
    expect(dialogContainTier(null)).toBe('needs-review');
  });
});
