import { detectSkipLinkLate, MAX_STOPS_BEFORE_SKIP, skipLinkLateRule } from './skip-link-late.js';

describe('keyboard/skip-link-late', () => {
  it('has rule metadata', () => {
    expect(skipLinkLateRule.id).toBe('keyboard/skip-link-late');
    expect(skipLinkLateRule.wcag).toEqual(['2.4.1']);
    expect(skipLinkLateRule.tier).toBe('needs-review');
  });

  it('detects the barrier: the skip link comes after more than five stops of the block', () => {
    expect(detectSkipLinkLate({ stopsBefore: 9, otherBypass: false })).toBe(true);
    expect(detectSkipLinkLate({ stopsBefore: MAX_STOPS_BEFORE_SKIP + 1, otherBypass: false })).toBe(
      true,
    );
  });

  it('does not flag a skip link within the first stops', () => {
    expect(detectSkipLinkLate({ stopsBefore: 0, otherBypass: false })).toBe(false);
    expect(detectSkipLinkLate({ stopsBefore: MAX_STOPS_BEFORE_SKIP, otherBypass: false })).toBe(
      false,
    );
  });

  it('does not flag a page without a skip link, or one a landmark or heading gets past', () => {
    expect(detectSkipLinkLate({ stopsBefore: null, otherBypass: false })).toBe(false);
    expect(detectSkipLinkLate({ stopsBefore: 9, otherBypass: true })).toBe(false);
  });
});
