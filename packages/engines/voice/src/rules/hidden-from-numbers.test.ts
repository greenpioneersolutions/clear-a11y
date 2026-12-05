import { hiddenFromNumbersRule } from './hidden-from-numbers.js';

describe('voice/hidden-from-numbers', () => {
  it('has rule metadata (the check is classifyClickable, tested with non-actionable-match)', () => {
    expect(hiddenFromNumbersRule.id).toBe('voice/hidden-from-numbers');
    expect(hiddenFromNumbersRule.wcag).toEqual(['4.1.2']);
    expect(hiddenFromNumbersRule.tier).toBe('likely');
  });
});
