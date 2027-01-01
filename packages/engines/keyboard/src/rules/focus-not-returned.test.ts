import { focusNotReturnedRule } from './focus-not-returned.js';

// The detection is the `focusReturned` trace monitor, tested in ../lib/monitors.
describe('keyboard/focus-not-returned', () => {
  it('has rule metadata', () => {
    expect(focusNotReturnedRule.id).toBe('keyboard/focus-not-returned');
    expect(focusNotReturnedRule.wcag).toEqual(['2.4.3']);
    expect(focusNotReturnedRule.tier).toBe('likely');
  });
});
