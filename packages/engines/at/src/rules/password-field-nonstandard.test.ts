import {
  detectPasswordFieldNonstandard,
  identWords,
  isKeypad,
  isSecretField,
  passwordFieldNonstandardRule,
  type PasswordFieldInput,
} from './password-field-nonstandard.js';

const field = (over: Partial<PasswordFieldInput>): PasswordFieldInput => ({
  type: 'password',
  autocomplete: 'current-password',
  label: 'Password',
  identWords: ['password'],
  readOnly: false,
  inputModeNone: false,
  keypad: false,
  signIn: true,
  revealToggle: false,
  singleChar: false,
  ...over,
});

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

describe('at/password-field-nonstandard', () => {
  it('has rule metadata', () => {
    expect(passwordFieldNonstandardRule.id).toBe('at/password-field-nonstandard');
    expect(passwordFieldNonstandardRule.wcag).toEqual(['3.3.8']);
    expect(passwordFieldNonstandardRule.tier).toBe('needs-review');
  });

  it('detects a text field that asks for the password in a sign-in form', () => {
    expect(
      detectPasswordFieldNonstandard(field({ type: 'text', autocomplete: '', label: 'Password' })),
    ).toEqual(['not-masked-type']);
    expect(
      detectPasswordFieldNonstandard(
        field({ type: '', autocomplete: '', label: '', identWords: ['user', 'pwd'] }),
      ),
    ).toEqual(['not-masked-type']);
  });

  it('detects a read-only passcode field behind an on-screen keypad', () => {
    expect(
      detectPasswordFieldNonstandard(
        field({ type: 'text', label: 'Passcode', readOnly: true, keypad: true, signIn: false }),
      ),
    ).toEqual(['not-masked-type', 'read-only']);
    expect(
      detectPasswordFieldNonstandard(field({ inputModeNone: true, keypad: true, signIn: false })),
    ).toEqual(['read-only']);
  });

  it('does not flag a normal password field or fields about the password', () => {
    expect(detectPasswordFieldNonstandard(field({}))).toEqual([]);
    expect(
      detectPasswordFieldNonstandard(
        field({ type: 'text', autocomplete: '', label: 'Password hint' }),
      ),
    ).toEqual([]);
    // A show/hide button: the text field may be a password the user chose to show.
    expect(detectPasswordFieldNonstandard(field({ type: 'text', revealToggle: true }))).toEqual([]);
    // Outside sign-in with no keypad: a generated password shown on a settings page.
    expect(
      detectPasswordFieldNonstandard(field({ type: 'text', signIn: false, readOnly: true })),
    ).toEqual([]);
    // One box of a partial-password prompt belongs to at/partial-password.
    expect(detectPasswordFieldNonstandard(field({ type: 'text', singleChar: true }))).toEqual([]);
    expect(
      isSecretField({ type: 'text', autocomplete: 'username', label: 'Username', identWords: [] }),
    ).toBe(false);
    // A code that was sent is copied, not remembered.
    expect(
      isSecretField({ type: 'text', autocomplete: '', label: 'One-time passcode', identWords: [] }),
    ).toBe(false);
    expect(
      isSecretField({
        type: 'text',
        autocomplete: 'one-time-code',
        label: 'Passcode',
        identWords: [],
      }),
    ).toBe(false);
  });

  it('splits identifiers into words', () => {
    expect(identWords('userPwd_2')).toEqual(['user', 'pwd']);
    expect(identWords('login-password')).toEqual(['login', 'password']);
    expect(identWords('x'.repeat(10_000))).toHaveLength(1);
  });

  it('recognizes a keypad only when every digit has a button', () => {
    expect(isKeypad([...DIGITS, 'Clear', 'Delete'])).toBe(true);
    expect(isKeypad(DIGITS.slice(0, 9))).toBe(false);
    expect(isKeypad(['10', '11'])).toBe(false);
  });
});
