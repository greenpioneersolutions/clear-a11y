import {
  CAPTCHA_ALT_ANSWER_QUESTION,
  captchaAltAnswerRule,
  looksLikeAnswer,
} from './captcha-alt-answer.js';

describe('at/captcha-alt-answer', () => {
  it('has rule metadata and a question that ends with a question mark', () => {
    expect(captchaAltAnswerRule.id).toBe('at/captcha-alt-answer');
    expect(captchaAltAnswerRule.wcag).toEqual(['1.1.1']);
    expect(captchaAltAnswerRule.tier).toBe('needs-review');
    expect(CAPTCHA_ALT_ANSWER_QUESTION).toMatch(/\?$/);
  });

  it('reads short random-looking strings as a possible answer', () => {
    expect(looksLikeAnswer('x7K9pQ')).toBe(true);
    expect(looksLikeAnswer('4f8k2')).toBe(true);
    expect(looksLikeAnswer('kPqRt')).toBe(true);
    expect(looksLikeAnswer('bkrtz')).toBe(true);
  });

  it('does not read words, phrases or purpose text as an answer', () => {
    expect(looksLikeAnswer('Code')).toBe(false);
    expect(looksLikeAnswer('CAPTCHA')).toBe(false);
    expect(looksLikeAnswer('Security check')).toBe(false);
    expect(looksLikeAnswer('ab')).toBe(false);
    expect(looksLikeAnswer('x7K9pQx7K9pQx7')).toBe(false);
    expect(looksLikeAnswer('x7-K9')).toBe(false);
    expect(looksLikeAnswer('Distorted')).toBe(false);
  });
});
