import {
  nameWords,
  phraseMatcher,
  type CaptchaChallenge,
  type RuleMeta,
  type Tier,
} from '@clear-a11y/core';

export const captchaSignInRule: RuleMeta = {
  id: 'at/captcha-sign-in',
  engine: 'engine-at',
  wcag: ['3.3.8'],
  tier: 'likely',
  title: 'Sign-in asks to solve a CAPTCHA or puzzle',
  description:
    'A sign-in form (it has a password or one-time-code field, or is named for signing in) asks people to transcribe characters from an image, solve a sum or answer a question. WCAG 3.3.8 does not allow a cognitive function test at any step of signing in unless there is another method without one or a mechanism that helps. People with dyslexia, dyscalculia, memory or cognitive disabilities, and blind users faced with an image, can be locked out of their account.',
  fix: 'Remove the puzzle from sign-in, or offer a way to sign in without it: a passkey, an emailed sign-in link, or a sign-in with another account. Protect the form with rate limits, risk checks or a provider set up with an accessible fallback instead.',
};

/** Challenges that are a cognitive function test under 3.3.8. Image selection (object recognition) is allowed. */
const COGNITIVE: ReadonlySet<CaptchaChallenge> = new Set(['text', 'sum', 'question']);

const SIGN_IN = phraseMatcher([
  'sign in',
  'signin',
  'log in',
  'login',
  'log on',
  'logon',
  'authenticate',
  'verify your identity',
]);
const SIGN_UP = phraseMatcher([
  'sign up',
  'signup',
  'register',
  'registration',
  'create account',
  'create an account',
  'create your account',
]);

export interface AuthFormInput {
  /** A password field whose autocomplete isn't `new-password`. */
  currentPassword: boolean;
  /** A field with `autocomplete="one-time-code"`. */
  otp: boolean;
  /** The form's aria-label, id, name, action, legend, heading and submit text, joined. */
  names: string;
}

/**
 * Pure: is this form a step of signing in? A one-time-code field, or a password field that isn't
 * a new password in a form not named for signing up, or a form named for signing in and not for
 * signing up. A sign-up form is not authentication.
 */
export function isAuthForm(form: AuthFormInput): boolean {
  if (form.otp) return true;
  const names = form.names.slice(0, 1000);
  const signIn = SIGN_IN.test(names);
  const signUp = SIGN_UP.test(names);
  if (form.currentPassword) return signIn || !signUp;
  return signIn && !signUp;
}

const PASSKEY = phraseMatcher([
  'passkey',
  'passkeys',
  'security key',
  'face id',
  'touch id',
  'windows hello',
  'fingerprint',
  'webauthn',
]);
const EMAIL_LINK = phraseMatcher([
  'magic link',
  'email link',
  'email me a link',
  'email me a sign in link',
  'email me a login link',
  'send me a link',
  'send me a sign in link',
  'send me a login link',
  'sign in link',
  'login link',
  'log in link',
]);
/** Words before the name of another account: "Sign in with Google", "Continue with Apple". */
const FEDERATED_LEAD = [
  ['sign', 'in', 'with'],
  ['log', 'in', 'with'],
  ['login', 'with'],
  ['continue', 'with'],
] as const;
/** Words after a lead that are not another account: "Sign in with your password". */
const NOT_AN_ACCOUNT = new Set([
  'password',
  'email',
  'username',
  'user',
  'phone',
  'code',
  'your',
  'the',
  'a',
  'an',
  'this',
  'sms',
  'text',
]);

/**
 * Pure: the other sign-in methods the page offers, from the names of its buttons and links:
 * `passkey`, `email-link`, and `account: <Name>` for "Sign in with Google" and the like. Each is
 * listed once.
 */
export function signInMethods(controls: readonly string[]): string[] {
  const found = new Set<string>();
  for (const raw of controls.slice(0, 300)) {
    const name = raw.slice(0, 200);
    if (PASSKEY.test(name)) {
      found.add('passkey');
      continue;
    }
    if (EMAIL_LINK.test(name)) {
      found.add('email-link');
      continue;
    }
    const words = nameWords(name);
    for (const lead of FEDERATED_LEAD) {
      const at = words.findIndex((_, i) => lead.every((w, j) => words[i + j] === w));
      if (at < 0) continue;
      const next = words[at + lead.length];
      if (next && !NOT_AN_ACCOUNT.has(next)) {
        found.add(`account: ${next.charAt(0).toUpperCase()}${next.slice(1)}`);
      }
      break;
    }
  }
  return [...found];
}

export interface CaptchaSignInInput {
  challenge: CaptchaChallenge;
  /** The CAPTCHA sits in a sign-in form (`isAuthForm`). */
  signIn: boolean;
  /** Other sign-in methods on the page (`signInMethods`). */
  methods: readonly string[];
}

/**
 * Pure analysis for at/captcha-sign-in: a transcription, sum or question CAPTCHA in a sign-in
 * form. `likely` when the page offers no other way to sign in, `needs-review` when it does (a
 * person checks that the other way really avoids the test). Image selection is object
 * recognition, which 3.3.8 allows: not reported. Returns the tier, or null.
 */
export function decideCaptchaSignIn(input: CaptchaSignInInput): Tier | null {
  if (!input.signIn || !COGNITIVE.has(input.challenge)) return null;
  return input.methods.length === 0 ? 'likely' : 'needs-review';
}
