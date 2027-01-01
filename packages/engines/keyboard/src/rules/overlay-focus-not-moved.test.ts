import { overlayFocusNotMovedRule } from './overlay-focus-not-moved.js';

// The detection is the `focusMovedIn` trace monitor, tested in ../lib/monitors.
describe('keyboard/overlay-focus-not-moved', () => {
  it('has rule metadata', () => {
    expect(overlayFocusNotMovedRule.id).toBe('keyboard/overlay-focus-not-moved');
    expect(overlayFocusNotMovedRule.wcag).toEqual(['2.4.3']);
    expect(overlayFocusNotMovedRule.tier).toBe('likely');
  });
});
