import { phraseMatcher, type RuleMeta } from '@clear-a11y/core';

export const partialPasswordRule: RuleMeta = {
  id: 'at/partial-password',
  engine: 'engine-at',
  wcag: ['3.3.8'],
  tier: 'likely',
  title: 'Password asked for one character at a time',
  description:
    'Signing in asks for some characters of a password or memorable word ("characters 2, 5 and 8"), each in its own one-character box. Password managers and paste can\'t fill these boxes, so people must remember the whole secret and count through it, a cognitive function test that WCAG 3.3.8 does not allow without another method or a mechanism that helps. People with memory, dyslexia, dyscalculia or other cognitive disabilities are locked out or slowed down.',
  fix: 'Ask for the whole password in one field with type="password" and autocomplete="current-password", which password managers can fill. If the extra check is needed, use a one-time code sent to the user (with autocomplete="one-time-code"), a passkey or another method that needs no recall.',
};

/** Words that name a secret people have to remember. */
const SECRET = phraseMatcher([
  'password',
  'passwords',
  'passphrase',
  'passcode',
  'memorable word',
  'memorable information',
  'memorable data',
  'memorable answer',
  'secret word',
]);
/** Words that ask for single characters of something. */
const CHARACTERS = phraseMatcher([
  'character',
  'characters',
  'letter',
  'letters',
  'digit',
  'digits',
]);
/** Words that name a code sent to the user. */
const CODE = phraseMatcher([
  'code',
  'codes',
  'one time',
  'otp',
  'verification',
  'verify',
  'authenticator',
  'sms',
  'text message',
  '2fa',
  'two factor',
  'pin',
]);

/** A group of one-character fields (maxlength 1) that sit together: a fieldset, a form or a row. */
export interface CharGroupInput {
  /** Visible one-character text or password fields in the group. */
  count: number;
  /** How many of them are `type="password"`. */
  passwordTypes: number;
  /** How many of them take only digits (`inputmode="numeric"`, `type="tel"` or `"number"`). */
  numericTypes: number;
  /** A field of the group has `autocomplete="one-time-code"`. */
  oneTimeCode: boolean;
  /** Text around the group: legend, group name, labels, instructions (bounded by the caller). */
  text: string;
}

export type CharGroupKind = 'partial-password' | 'split-code';

/** Most boxes a split one-time code has; longer rows are something else (a grid, a crossword). */
const MAX_CODE_BOXES = 12;
/** Most boxes a partial-password prompt has. */
const MAX_PASSWORD_BOXES = 8;

/**
 * Pure: what a group of one-character fields asks for.
 * - `partial-password`: some characters of a remembered secret. Its text names a password,
 *   passcode or memorable word and asks for characters, letters or digits of it; or every box is
 *   masked (`type="password"`) and nothing says it is a code that was sent.
 * - `split-code`: a code split into boxes (4 to 12), named as a code or taking only digits, or
 *   marked `autocomplete="one-time-code"`.
 * Anything else (two boxes for initials, a crossword) is null.
 */
export function classifyCharGroup(g: CharGroupInput): CharGroupKind | null {
  if (g.count < 2) return null;
  const text = g.text.slice(0, 1000);
  if (g.oneTimeCode) return g.count <= MAX_CODE_BOXES ? 'split-code' : null;
  const secret = SECRET.test(text);
  const code = CODE.test(text);
  if (g.count <= MAX_PASSWORD_BOXES) {
    if (secret && (CHARACTERS.test(text) || g.passwordTypes === g.count)) return 'partial-password';
    if (g.passwordTypes === g.count && !code) return 'partial-password';
  }
  if (g.count >= 4 && g.count <= MAX_CODE_BOXES && (code || g.numericTypes === g.count))
    return 'split-code';
  return null;
}
