import {
  detectUsernameAutocompleteOff,
  usernameAutocompleteOffRule,
  type UsernameFieldInput,
} from './username-autocomplete-off.js';

const field = (over: Partial<UsernameFieldInput>): UsernameFieldInput => ({
  type: 'text',
  autocomplete: 'off',
  formAutocomplete: null,
  label: 'Username',
  identWords: ['username'],
  signIn: true,
  beforePassword: true,
  ...over,
});

describe('at/username-autocomplete-off', () => {
  it('has rule metadata', () => {
    expect(usernameAutocompleteOffRule.id).toBe('at/username-autocomplete-off');
    expect(usernameAutocompleteOffRule.wcag).toEqual(['3.3.8']);
    expect(usernameAutocompleteOffRule.tier).toBe('needs-review');
  });

  it('detects autocomplete="off" on the username of a sign-in form', () => {
    expect(detectUsernameAutocompleteOff(field({}))).toBe(true);
    expect(detectUsernameAutocompleteOff(field({ type: 'email', label: 'Your address' }))).toBe(
      true,
    );
    // Off on the form, no token on the field.
    expect(
      detectUsernameAutocompleteOff(field({ autocomplete: null, formAutocomplete: 'off' })),
    ).toBe(true);
    expect(
      detectUsernameAutocompleteOff(field({ label: '', identWords: ['login', 'email'] })),
    ).toBe(true);
  });

  it('does not flag the correct pattern or other forms', () => {
    expect(detectUsernameAutocompleteOff(field({ autocomplete: 'username' }))).toBe(false);
    // A token on the field wins over "off" on the form.
    expect(
      detectUsernameAutocompleteOff(field({ autocomplete: 'username', formAutocomplete: 'off' })),
    ).toBe(false);
    expect(detectUsernameAutocompleteOff(field({ signIn: false }))).toBe(false);
    expect(detectUsernameAutocompleteOff(field({ beforePassword: false }))).toBe(false);
    expect(detectUsernameAutocompleteOff(field({ label: 'Promo code' }))).toBe(false);
  });
});
