import { phraseMatcher, type RuleMeta } from '@clear-a11y/core';

export const passwordFieldNonstandardRule: RuleMeta = {
  id: 'at/password-field-nonstandard',
  engine: 'engine-at',
  wcag: ['3.3.8'],
  tier: 'needs-review',
  title: 'Password field that a password manager may not fill',
  description:
    'A sign-in field asks for a password or passcode but is not a normal password field: it is a text field (often masked with CSS), or it is read-only and filled by an on-screen keypad. Password managers look for type="password" and type into the field, so they may not offer to fill it, and people must remember and enter the secret themselves, a cognitive function test under WCAG 3.3.8. Whether a password manager or paste still works needs a person to check.',
  fix: 'Use <input type="password" autocomplete="current-password"> and let people type, paste or autofill into it. An on-screen keypad can be offered as an extra way to enter the secret, but the field itself must stay editable.',
};

/** Words that say a field holds a remembered secret. */
const SECRET = phraseMatcher(['password', 'passcode', 'passphrase', 'pin', 'memorable word']);
/**
 * Words that say a field is about the password, not the password ("Password hint"), or is a code
 * that was sent ("One-time passcode", "Passcode we sent by text message"), which people copy, not
 * remember.
 */
const NOT_THE_SECRET = phraseMatcher([
  'one time',
  'sent',
  'verification',
  'sms',
  'text message',
  'authenticator',
  'temporary',
  'hint',
  'reminder',
  'question',
  'strength',
  'forgot',
  'forgotten',
  'reset',
]);
/** Identifier words in `name` and `id` ("user_password", "pwd"). */
const SECRET_IDENTS = new Set(['password', 'passwd', 'pwd', 'pass', 'passcode', 'pin']);

export interface PasswordFieldInput {
  /** Lower-case `type` attribute ("" when absent). */
  type: string;
  /** Lower-case `autocomplete` attribute. */
  autocomplete: string;
  /** Label text (labels, aria-label, aria-labelledby, placeholder). */
  label: string;
  /** Words of `name` and `id`, split at case changes, digits and punctuation, lower case. */
  identWords: readonly string[];
  readOnly: boolean;
  /** `inputmode="none"`: the page keeps the on-screen keyboard away. */
  inputModeNone: boolean;
  /** Its form (or the region around it) has a keypad: 10 or more buttons named by one digit. */
  keypad: boolean;
  /** Its form is a sign-in form (`isAuthForm`). */
  signIn: boolean;
  /** Its form has a show/hide password button: a text field may be a password the user chose to show. */
  revealToggle: boolean;
  /** `maxlength="1"`: one box of a partial-password prompt or split code (their own rules). */
  singleChar: boolean;
}

export type PasswordFieldProblem = 'not-masked-type' | 'read-only';

/** Pure: does this field ask for the password or passcode itself? */
export function isSecretField(
  f: Pick<PasswordFieldInput, 'type' | 'autocomplete' | 'label' | 'identWords'>,
): boolean {
  if (f.type === 'password') return true;
  const tokens = f.autocomplete.slice(0, 200).split(' ');
  if (tokens.includes('one-time-code')) return false;
  if (tokens.includes('current-password') || tokens.includes('new-password')) return true;
  const label = f.label.slice(0, 300);
  if (label && NOT_THE_SECRET.test(label)) return false;
  if (label && SECRET.test(label)) return true;
  return !label && f.identWords.some((w) => SECRET_IDENTS.has(w));
}

/**
 * Pure analysis for at/password-field-nonstandard. The problems found, empty for a normal field:
 * - `not-masked-type`: a text field (type text, tel, number or none) that asks for a password or
 *   passcode in a sign-in form. A form with a show/hide button is left alone: the field may be a
 *   password the user chose to show.
 * - `read-only`: a password field that is read-only (or keeps the keyboard away with
 *   `inputmode="none"`) next to an on-screen keypad, or read-only in a sign-in form.
 */
export function detectPasswordFieldNonstandard(f: PasswordFieldInput): PasswordFieldProblem[] {
  if (f.singleChar || !isSecretField(f)) return [];
  const problems: PasswordFieldProblem[] = [];
  const textType = ['', 'text', 'tel', 'number'].includes(f.type);
  if (textType && (f.signIn || f.keypad) && !f.revealToggle) problems.push('not-masked-type');
  if ((f.readOnly || f.inputModeNone) && (f.keypad || (f.signIn && f.readOnly)))
    problems.push('read-only');
  return problems;
}

/** Pure: words of an identifier, split at case changes, digits and punctuation ("userPwd_2"). */
export function identWords(ident: string): string[] {
  const words: string[] = [];
  let word = '';
  let prevLower = false;
  for (const ch of ident.slice(0, 200)) {
    const lower = ch >= 'a' && ch <= 'z';
    const upper = ch >= 'A' && ch <= 'Z';
    if (upper && prevLower && word) {
      words.push(word);
      word = '';
    }
    if (lower || upper) word += ch.toLowerCase();
    else if (word) {
      words.push(word);
      word = '';
    }
    prevLower = lower;
  }
  if (word) words.push(word);
  return words;
}

/** Pure: is this a keypad? Ten or more buttons each named by one digit, 0 to 9 all present. */
export function isKeypad(buttonNames: readonly string[]): boolean {
  const digits = new Set<string>();
  for (const name of buttonNames.slice(0, 100)) {
    const t = name.trim();
    if (t.length === 1 && t >= '0' && t <= '9') digits.add(t);
  }
  return digits.size === 10;
}
