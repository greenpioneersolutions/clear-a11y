import {
  captchaSignInRule,
  decideCaptchaSignIn,
  isAuthForm,
  signInMethods,
} from './captcha-sign-in.js';

describe('at/captcha-sign-in', () => {
  it('has rule metadata', () => {
    expect(captchaSignInRule.id).toBe('at/captcha-sign-in');
    expect(captchaSignInRule.wcag).toEqual(['3.3.8']);
    expect(captchaSignInRule.tier).toBe('likely');
  });

  it('recognizes sign-in forms, not sign-up or other forms', () => {
    expect(isAuthForm({ currentPassword: true, otp: false, names: 'login Sign in' })).toBe(true);
    expect(isAuthForm({ currentPassword: true, otp: false, names: '' })).toBe(true);
    expect(isAuthForm({ currentPassword: false, otp: true, names: '' })).toBe(true);
    expect(
      isAuthForm({ currentPassword: false, otp: false, names: 'Log in to your account' }),
    ).toBe(true);
    expect(isAuthForm({ currentPassword: true, otp: false, names: 'Create an account' })).toBe(
      false,
    );
    expect(
      isAuthForm({ currentPassword: false, otp: false, names: 'Contact us Send message' }),
    ).toBe(false);
  });

  it('finds other sign-in methods by control name', () => {
    expect(
      signInMethods([
        'Sign in',
        'Sign in with a passkey',
        'Email me a sign-in link',
        'Continue with Google',
        'Sign in with your password',
        'Forgot your password?',
      ]),
    ).toEqual(['passkey', 'email-link', 'account: Google']);
    expect(signInMethods(['Sign in', 'Forgot your password?', 'Create an account'])).toEqual([]);
  });

  it('is likely with no other method, needs-review with one', () => {
    expect(decideCaptchaSignIn({ challenge: 'text', signIn: true, methods: [] })).toBe('likely');
    expect(decideCaptchaSignIn({ challenge: 'sum', signIn: true, methods: [] })).toBe('likely');
    expect(decideCaptchaSignIn({ challenge: 'question', signIn: true, methods: ['passkey'] })).toBe(
      'needs-review',
    );
  });

  it('leaves image selection (object recognition) and CAPTCHAs outside sign-in alone', () => {
    expect(
      decideCaptchaSignIn({ challenge: 'image-selection', signIn: true, methods: [] }),
    ).toBeNull();
    expect(decideCaptchaSignIn({ challenge: 'text', signIn: false, methods: [] })).toBeNull();
  });
});
