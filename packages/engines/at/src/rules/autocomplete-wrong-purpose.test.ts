import type { AutocompleteInput } from './autocomplete-missing.js';
import { autocompleteWrongPurposeRule, detectWrongPurpose } from './autocomplete-wrong-purpose.js';

const field = (over: Partial<AutocompleteInput> = {}): AutocompleteInput => ({
  type: 'text',
  label: '',
  name: '',
  id: '',
  autocomplete: null,
  ...over,
});

describe('at/autocomplete-wrong-purpose', () => {
  it('has rule metadata', () => {
    expect(autocompleteWrongPurposeRule.id).toBe('at/autocomplete-wrong-purpose');
    expect(autocompleteWrongPurposeRule.wcag).toEqual(['1.3.5']);
    expect(autocompleteWrongPurposeRule.tier).toBe('likely');
  });

  it('reports a valid token that names another purpose than the label (F107)', () => {
    expect(
      detectWrongPurpose(field({ type: 'tel', label: 'Phone number', autocomplete: 'email' })),
    ).toEqual({ expected: 'tel', found: 'email', tier: 'likely', source: 'label' });
    expect(
      detectWrongPurpose(field({ label: 'First name', autocomplete: 'family-name' })),
    ).toMatchObject({ expected: 'given-name', found: 'family-name', tier: 'likely' });
    expect(
      detectWrongPurpose(field({ label: 'Postcode', autocomplete: 'shipping address-level2' })),
    ).toMatchObject({ expected: 'postal-code', found: 'address-level2', tier: 'likely' });
    expect(
      detectWrongPurpose(
        field({ group: 'Expiry date', label: 'Year', autocomplete: 'cc-exp-month' }),
      ),
    ).toMatchObject({ expected: 'cc-exp-year', found: 'cc-exp-month', source: 'group' });
  });

  it('reads labels in other languages', () => {
    expect(
      detectWrongPurpose(field({ lang: 'de', label: 'Nachname', autocomplete: 'given-name' })),
    ).toMatchObject({ expected: 'family-name', tier: 'likely' });
    expect(
      detectWrongPurpose(field({ lang: 'fr', label: 'Courriel', autocomplete: 'tel' })),
    ).toMatchObject({ expected: 'email', tier: 'likely' });
    expect(
      detectWrongPurpose(field({ lang: 'es', label: 'Código postal', autocomplete: 'country' })),
    ).toMatchObject({ expected: 'postal-code', tier: 'likely' });
    expect(
      detectWrongPurpose(field({ lang: 'nl', label: 'Achternaam', autocomplete: 'given-name' })),
    ).toMatchObject({ expected: 'family-name', tier: 'likely' });
    expect(
      detectWrongPurpose(field({ lang: 'ar', label: 'رقم الهاتف', autocomplete: 'email' })),
    ).toMatchObject({ expected: 'tel', tier: 'likely' });
    expect(
      detectWrongPurpose(field({ lang: 'he', label: 'מיקוד', autocomplete: 'address-level2' })),
    ).toMatchObject({ expected: 'postal-code', tier: 'likely' });
  });

  it('passes correct tokens on Arabic, Hebrew and Dutch labels (part of #208)', () => {
    expect(
      detectWrongPurpose(
        field({ lang: 'ar', label: 'الرمز البريدي', autocomplete: 'postal-code' }),
      ),
    ).toBeUndefined();
    expect(
      detectWrongPurpose(field({ lang: 'he', label: 'שם פרטי', autocomplete: 'given-name' })),
    ).toBeUndefined();
    expect(
      detectWrongPurpose(
        field({ lang: 'nl', label: 'Woonplaats', autocomplete: 'address-level2' }),
      ),
    ).toBeUndefined();
  });

  it('only asks when English words name the purpose in a language with no word list', () => {
    // "Email" on an Italian page is probably the same word, but it is not ours to read.
    expect(
      detectWrongPurpose(field({ lang: 'it', label: 'Email', autocomplete: 'tel' })),
    ).toMatchObject({ expected: 'email', tier: 'needs-review' });
  });

  it('asks when only the field type or name points to a purpose', () => {
    expect(
      detectWrongPurpose(field({ type: 'tel', label: 'Contact', autocomplete: 'email' })),
    ).toMatchObject({ expected: 'tel', tier: 'needs-review', source: 'type' });
    expect(
      detectWrongPurpose(field({ name: 'postcode', autocomplete: 'address-level2' })),
    ).toMatchObject({ expected: 'postal-code', tier: 'needs-review', source: 'attr' });
  });

  it('accepts tokens that fit the purpose', () => {
    // Sign-in identifiers are marked as username so password managers save them.
    expect(
      detectWrongPurpose(field({ type: 'email', label: 'Email', autocomplete: 'username' })),
    ).toBeUndefined();
    // Wholes and parts, section and contact tokens.
    expect(
      detectWrongPurpose(field({ label: 'Full name', autocomplete: 'given-name' })),
    ).toBeUndefined();
    expect(
      detectWrongPurpose(
        field({ label: 'Billing address- first line', autocomplete: 'billing address-line1' }),
      ),
    ).toBeUndefined();
    expect(
      detectWrongPurpose(field({ label: 'Work email', autocomplete: 'section-a work email' })),
    ).toBeUndefined();
    expect(
      detectWrongPurpose(field({ label: 'Birthday day', type: 'tel', autocomplete: 'bday-day' })),
    ).toBeUndefined();
    // A plain "Password" label fits both password tokens.
    expect(
      detectWrongPurpose(
        field({ type: 'password', label: 'Password', autocomplete: 'new-password' }),
      ),
    ).toBeUndefined();
    expect(
      detectWrongPurpose(
        field({ type: 'password', label: 'Password', autocomplete: 'current-password webauthn' }),
      ),
    ).toBeUndefined();
  });

  it('stays quiet without a valid token or a purpose to compare', () => {
    expect(detectWrongPurpose(field({ label: 'Email', autocomplete: 'off' }))).toBeUndefined();
    expect(detectWrongPurpose(field({ label: 'Email', autocomplete: 'mail' }))).toBeUndefined();
    expect(detectWrongPurpose(field({ label: 'Notes', autocomplete: 'email' }))).toBeUndefined();
    expect(
      detectWrongPurpose(field({ label: "Partner's email address", autocomplete: 'tel' })),
    ).toBeUndefined();
    // No word list for Japanese, and the label says nothing English: no guess.
    expect(
      detectWrongPurpose(field({ lang: 'ja', label: '電話番号', autocomplete: 'email' })),
    ).toBeUndefined();
  });
});
