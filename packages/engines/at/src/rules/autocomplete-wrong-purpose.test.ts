import type { AutocompleteInput } from './autocomplete-missing.js';
import {
  autocompleteWrongPurposeRule,
  detectWrongPurpose,
  wholeAsked,
} from './autocomplete-wrong-purpose.js';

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
    // Wholes and parts, section and contact tokens. A plain "Name" may be a part.
    expect(
      detectWrongPurpose(field({ label: 'Name', autocomplete: 'given-name' })),
    ).toBeUndefined();
    expect(
      detectWrongPurpose(field({ label: 'Your name', autocomplete: 'family-name' })),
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

  describe('a token that names only part of what the field asks for (GOV.UK patterns, #208)', () => {
    it('reports a part of the name on a field that asks for the full name', () => {
      expect(
        detectWrongPurpose(field({ label: 'Full name', autocomplete: 'given-name' })),
      ).toMatchObject({ expected: 'name', found: 'given-name', tier: 'likely', source: 'label' });
      expect(
        detectWrongPurpose(
          field({ label: 'First and last name', autocomplete: 'shipping family-name' }),
        ),
      ).toMatchObject({ expected: 'name', found: 'family-name', tier: 'likely' });
      expect(
        detectWrongPurpose(field({ label: 'Full name', autocomplete: 'given-name' }))?.reason,
      ).toContain('whole name');
    });

    it('reports one address line on a text area for the whole address', () => {
      expect(
        detectWrongPurpose(
          field({
            type: 'textarea',
            label: 'What is your address?',
            autocomplete: 'address-line1',
          }),
        ),
      ).toMatchObject({
        expected: 'street-address',
        found: 'address-line1',
        tier: 'likely',
        source: 'label',
      });
      expect(
        detectWrongPurpose(
          field({ type: 'textarea', label: 'Home address', autocomplete: 'billing address-line2' }),
        ),
      ).toMatchObject({ expected: 'street-address', found: 'address-line2' });
    });

    it('reports the national number where the label or hint asks for the country code', () => {
      expect(
        detectWrongPurpose(
          field({
            type: 'tel',
            label: 'Phone number',
            description: 'For international numbers include the country code',
            autocomplete: 'tel-national',
          }),
        ),
      ).toMatchObject({ expected: 'tel', found: 'tel-national', tier: 'likely', source: 'label' });
      expect(
        detectWrongPurpose(
          field({ type: 'tel', label: 'International phone number', autocomplete: 'tel-local' }),
        ),
      ).toMatchObject({ expected: 'tel', found: 'tel-local' });
      // Only the type says phone: still asked, not stated.
      expect(
        detectWrongPurpose(
          field({
            type: 'tel',
            label: 'Contact',
            description: 'Include your country dialling code',
            autocomplete: 'tel-national',
          }),
        ),
      ).toMatchObject({ expected: 'tel', tier: 'needs-review', source: 'type' });
    });

    it('keeps accepting the whole, and parts where the field asks for a part', () => {
      // GOV.UK's own example pages.
      expect(
        detectWrongPurpose(field({ label: 'Full name', autocomplete: 'name' })),
      ).toBeUndefined();
      expect(
        detectWrongPurpose(
          field({
            type: 'textarea',
            label: 'What is your address?',
            autocomplete: 'street-address',
          }),
        ),
      ).toBeUndefined();
      expect(
        detectWrongPurpose(
          field({
            type: 'tel',
            label: 'Phone number',
            description: 'For international numbers include the country code',
            autocomplete: 'tel',
          }),
        ),
      ).toBeUndefined();
      expect(
        detectWrongPurpose(field({ type: 'tel', label: 'UK phone number', autocomplete: 'tel' })),
      ).toBeUndefined();
      // A one-line address field, a UK-only number, a hint that says to leave the code out.
      expect(
        detectWrongPurpose(field({ label: 'Address', autocomplete: 'address-line1' })),
      ).toBeUndefined();
      expect(
        detectWrongPurpose(
          field({ type: 'textarea', label: 'Address line 1', autocomplete: 'address-line1' }),
        ),
      ).toBeUndefined();
      expect(
        detectWrongPurpose(
          field({ type: 'tel', label: 'UK phone number', autocomplete: 'tel-national' }),
        ),
      ).toBeUndefined();
      for (const description of [
        'Do not include the country code',
        "Don't include the international dialling code",
        'Country code optional',
        'UK numbers only, no international numbers',
        'Without the country code',
      ])
        expect(
          detectWrongPurpose(
            field({
              type: 'tel',
              label: 'Phone number',
              description,
              autocomplete: 'tel-national',
            }),
          ),
        ).toBeUndefined();
      // A hint on another kind of field says nothing about the phone number.
      expect(
        detectWrongPurpose(
          field({
            label: 'Email address',
            description: 'For international numbers include the country code',
            autocomplete: 'email',
          }),
        ),
      ).toBeUndefined();
    });

    it('reads long adversarial labels and hints in linear time', () => {
      const long = 'full '.repeat(20_000) + 'name';
      const spaces = ' '.repeat(50_000);
      const country = 'country '.repeat(20_000);
      const started = performance.now();
      for (const input of [
        field({ label: long, autocomplete: 'given-name' }),
        field({ label: `full${spaces}name`, autocomplete: 'given-name' }),
        field({ type: 'textarea', label: `address${spaces}`, autocomplete: 'address-line1' }),
        field({
          type: 'tel',
          label: 'Phone number',
          description: `${country}${spaces}dialling`,
          autocomplete: 'tel-national',
        }),
        field({
          type: 'tel',
          label: `international${'!'.repeat(50_000)}`,
          description: "don't ".repeat(20_000),
          autocomplete: 'tel-national',
        }),
      ])
        detectWrongPurpose(input);
      expect(performance.now() - started).toBeLessThan(2000);
      // Text past the limit isn't read: the hint's ask is too far in.
      expect(
        wholeAsked(
          { type: 'tel', label: 'Phone number', description: `${'x'.repeat(600)} country code` },
          { token: 'tel', source: 'label' },
        ),
      ).toBeUndefined();
    });
  });
});
