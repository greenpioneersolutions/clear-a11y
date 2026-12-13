import {
  detectHintNotAssociated,
  hintNotAssociatedRule,
  isHintText,
} from './hint-not-associated.js';

describe('at/hint-not-associated', () => {
  it('has rule metadata', () => {
    expect(hintNotAssociatedRule.id).toBe('at/hint-not-associated');
    expect(hintNotAssociatedRule.wcag).toEqual(['1.3.1']);
    expect(hintNotAssociatedRule.tier).toBe('needs-review');
  });

  it.each([
    'For example, QQ 12 34 56 C.',
    'e.g. 07700 900 982',
    'Must be at least 8 characters',
    'Use the format DD/MM/YYYY',
    'Between 3 and 20 characters',
    "You'll find it on your bill",
    "It's on your passport, as it appears on the photo page",
    "We'll only use this to send your receipt",
    'Up to 500 words',
    'It\u2019ll be on your last payslip.',
  ])('reads %j as a hint', (text) => {
    expect(isHintText(text)).toBe(true);
  });

  it.each([
    'Email address',
    'Required',
    'Sign in',
    'Information about you',
    '',
    'Save up to 50% on selected items',
    'Free delivery on orders of at least 2 items',
    'Brands such as ours',
    'We will use cookies',
  ])('does not read %j as a hint', (text) => {
    expect(isHintText(text)).toBe(false);
  });

  it('ignores very long text', () => {
    expect(isHintText(`For example, ${'x'.repeat(200)}`)).toBe(false);
  });

  it('flags a hint the field does not reference', () => {
    expect(detectHintNotAssociated({ hint: 'For example, 1 Pool Lane', associated: false })).toBe(
      true,
    );
  });

  it('accepts a referenced hint', () => {
    expect(detectHintNotAssociated({ hint: 'For example, 1 Pool Lane', associated: true })).toBe(
      false,
    );
  });

  it('ignores text that is not a hint', () => {
    expect(detectHintNotAssociated({ hint: 'Your address', associated: false })).toBe(false);
  });
});
