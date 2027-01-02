import {
  captchaPurposeMissingRule,
  detectCaptchaPurposeMissing,
  hasCaptchaPurpose,
} from './captcha-purpose-missing.js';

describe('at/captcha-purpose-missing', () => {
  it('has rule metadata', () => {
    expect(captchaPurposeMissingRule.id).toBe('at/captcha-purpose-missing');
    expect(captchaPurposeMissingRule.wcag).toEqual(['1.1.1']);
    expect(captchaPurposeMissingRule.tier).toBe('likely');
  });

  it('flags a text alternative that says nothing about a CAPTCHA', () => {
    expect(detectCaptchaPurposeMissing({ text: 'Distorted characters' })).toBe(true);
    expect(detectCaptchaPurposeMissing({ text: 'Code' })).toBe(true);
  });

  it('accepts purpose words', () => {
    for (const text of [
      'CAPTCHA security check: type the characters in this image',
      'Security check',
      "Prove you're human",
      'Verification image',
      'Anti-spam check',
      "I'm not a robot",
    ]) {
      expect(hasCaptchaPurpose(text)).toBe(true);
      expect(detectCaptchaPurposeMissing({ text })).toBe(false);
    }
  });

  it('leaves an empty text alternative to static/image-alt', () => {
    expect(detectCaptchaPurposeMissing({ text: '' })).toBe(false);
    expect(detectCaptchaPurposeMissing({ text: '   ' })).toBe(false);
  });

  it('stays fast on long input', () => {
    expect(detectCaptchaPurposeMissing({ text: 'a '.repeat(100_000) })).toBe(true);
  });
});
