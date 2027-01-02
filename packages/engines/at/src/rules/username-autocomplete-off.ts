import { phraseMatcher, type RuleMeta } from '@clear-a11y/core';

export const usernameAutocompleteOffRule: RuleMeta = {
  id: 'at/username-autocomplete-off',
  engine: 'engine-at',
  wcag: ['3.3.8'],
  tier: 'needs-review',
  title: 'Sign-in username field turns off autocomplete',
  description:
    'The username or email field of a sign-in form has autocomplete="off" (on the field, or on its form with no token on the field). Password managers use the username field to find the right saved sign-in, and some browsers then skip the password too, so people may have to remember and type both (technique H100 marks these fields up so they can be filled). Browsers often ignore "off" on sign-in forms, so a person checks whether filling still works.',
  fix: 'Use autocomplete="username" on the username or email field of a sign-in form, and autocomplete="current-password" on its password field.',
};

/** Label words of a field that identifies the account. */
const ACCOUNT = phraseMatcher([
  'username',
  'user name',
  'user id',
  'userid',
  'login',
  'log in',
  'email',
  'e mail',
  'email address',
  'account',
  'account number',
  'customer number',
  'member id',
  'phone',
  'mobile number',
]);

export interface UsernameFieldInput {
  /** Lower-case `type` attribute ("" when absent). */
  type: string;
  /** The field's own autocomplete attribute, lower case, or null. */
  autocomplete: string | null;
  /** Its form's autocomplete attribute, lower case, or null. */
  formAutocomplete: string | null;
  /** Label text (labels, aria-label, aria-labelledby, placeholder). */
  label: string;
  /** Words of `name` and `id`. */
  identWords: readonly string[];
  /** The form is a sign-in form (`isAuthForm`) with a password field. */
  signIn: boolean;
  /** The field comes before the form's first password field. */
  beforePassword: boolean;
}

/** Identifier words of an account field ("login_email", "userName"). */
const ACCOUNT_IDENTS = new Set(['username', 'user', 'login', 'email', 'account', 'userid']);

/**
 * Pure analysis for at/username-autocomplete-off: a sign-in form's username or email field (it
 * comes before the password and its label or name says it identifies the account, or its type is
 * email) whose autocomplete is "off", on the field or on the form with no token on the field.
 */
export function detectUsernameAutocompleteOff(f: UsernameFieldInput): boolean {
  if (!f.signIn || !f.beforePassword) return false;
  if (!['', 'text', 'email', 'tel'].includes(f.type)) return false;
  const own = f.autocomplete?.trim();
  const off = own ? own === 'off' : f.formAutocomplete?.trim() === 'off';
  if (!off) return false;
  if (f.type === 'email') return true;
  const label = f.label.slice(0, 300);
  if (label) return ACCOUNT.test(label);
  return f.identWords.some((w) => ACCOUNT_IDENTS.has(w));
}
