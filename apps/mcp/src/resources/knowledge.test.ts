import { decodeRuleResourceId, ruleResourcePayload, wcagResourcePayload } from './knowledge.js';

describe('knowledge resources', () => {
  it('decodes one encoded slash and resolves only exact in-memory rule IDs', () => {
    expect(decodeRuleResourceId('keyboard%2Ffocus-order-backward')).toBe(
      'keyboard/focus-order-backward',
    );
    expect(ruleResourcePayload('keyboard%2Ffocus-order-backward').rule.id).toBe(
      'keyboard/focus-order-backward',
    );
    expect(() => decodeRuleResourceId('keyboard%252Ffocus-order-backward')).toThrow();
  });

  it.each(['%ZZ', '..%2Fsecret', '%00bad', 'a'.repeat(129), 'keyboard/focus-order-backward'])(
    'rejects unsafe resource ID %s',
    (value) => {
      expect(() => decodeRuleResourceId(value)).toThrow();
    },
  );

  it('returns explicit WCAG status, linked rules, link, coverage, and notice', () => {
    const current = wcagResourcePayload('2.4.3');
    expect(current).toMatchObject({ status: 'current', criterion: { sc: '2.4.3' } });
    expect(current.criterion.link).toMatch(/^https:\/\/www\.w3\.org/);
    expect(current.rules.length).toBeGreaterThan(0);
    expect(wcagResourcePayload('4.1.1')).toMatchObject({
      status: 'removed',
      criterion: { sc: '4.1.1', removed: true },
      rules: [],
    });
    expect(() => wcagResourcePayload('9.9.9')).toThrow(/Unknown WCAG/);
  });
});
