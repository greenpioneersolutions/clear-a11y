import { describe, expect, it } from 'vitest';
import { isNearCaptcha } from './captcha-guard.js';

describe('isNearCaptcha (#232)', () => {
  it('stays away from controls in or near a CAPTCHA hint', () => {
    expect(isNearCaptcha({ near: true, questions: [] })).toBe(true);
  });

  it('stays away from forms whose text field asks a CAPTCHA question', () => {
    expect(isNearCaptcha({ near: false, questions: ['Username', 'What is 3 + 4?'] })).toBe(true);
  });

  it('stays away when the target could not be read', () => {
    expect(isNearCaptcha(undefined)).toBe(true);
  });

  it('lets probes try ordinary controls and forms', () => {
    expect(isNearCaptcha({ near: false, questions: ['Username', 'Password'] })).toBe(false);
    expect(isNearCaptcha({ near: false, questions: [] })).toBe(false);
  });
});
