import { detectLabelPurposeMismatch, labelPurposeMismatchRule } from './label-purpose-mismatch.js';

const field = (
  label: string,
  more: Partial<Parameters<typeof detectLabelPurposeMismatch>[0]> = {},
) =>
  detectLabelPurposeMismatch({
    type: 'text',
    label,
    name: '',
    id: '',
    autocomplete: null,
    ...more,
  });

describe('at/label-purpose-mismatch', () => {
  it('has rule metadata', () => {
    expect(labelPurposeMismatchRule.id).toBe('at/label-purpose-mismatch');
    expect(labelPurposeMismatchRule.wcag).toEqual(['2.4.6']);
    expect(labelPurposeMismatchRule.tier).toBe('needs-review');
  });

  it('asks about "Menu" on a first name field (ACT cc0f0a failed 1 to 3)', () => {
    expect(field('Menu', { name: 'fname', id: 'fname' })).toEqual({
      purpose: 'given-name',
      from: 'attr',
    });
  });

  it('asks about "Info:" on a date of birth (ACT cc0f0a failed 6)', () => {
    expect(field('Info:', { type: 'date', name: 'dob', id: 'dob' })).toEqual({
      purpose: 'bday',
      from: 'attr',
    });
  });

  it('asks when an autocomplete token claims a purpose the label never names', () => {
    expect(field('Handle', { autocomplete: 'username' })).toEqual({
      purpose: 'username',
      from: 'autocomplete',
    });
    expect(field('Contact', { type: 'email', autocomplete: 'email' })).toEqual({
      purpose: 'email',
      from: 'autocomplete',
    });
  });

  it('passes labels that name the purpose (ACT cc0f0a passed 1 to 7)', () => {
    expect(field('First name:', { name: 'fname', id: 'fname' })).toBeUndefined();
    expect(field('Date of birth:', { type: 'date', name: 'dob', id: 'dob' })).toBeUndefined();
    expect(field('Name', { name: 'name', id: 'shipping-name' })).toBeUndefined();
    expect(field('Vorname', { name: 'fname', lang: 'de' })).toBeUndefined();
  });

  it('passes labels that use a word of the purpose', () => {
    expect(field('Display name', { autocomplete: 'name' })).toBeUndefined();
    expect(field('Login name', { autocomplete: 'username' })).toBeUndefined();
    expect(field('Pairing code', { autocomplete: 'one-time-code' })).toBeUndefined();
  });

  it('passes date and phone parts', () => {
    expect(field('Day', { type: 'number', name: 'dob-day' })).toBeUndefined();
    expect(field('Month', { autocomplete: 'bday-month' })).toBeUndefined();
    expect(field('Extension', { autocomplete: 'tel-extension' })).toBeUndefined();
  });

  it('leaves labels that name a different purpose to at/autocomplete-wrong-purpose', () => {
    expect(field('Phone number', { autocomplete: 'email' })).toBeUndefined();
    expect(field('Contact', { type: 'tel', autocomplete: 'email' })).toBeUndefined();
  });

  it('passes long labels, symbol labels, someone else and service settings', () => {
    expect(field('Where should we send the receipt?', { autocomplete: 'email' })).toBeUndefined();
    expect(field('*', { name: 'fname' })).toBeUndefined();
    expect(field('Recipient', { name: 'fname' })).toBeUndefined();
    expect(
      field('API key', { autocomplete: 'current-password', type: 'password' }),
    ).toBeUndefined();
  });

  it('only trusts names and ids for name parts and birth dates', () => {
    expect(field('Search', { name: 'mobile-search' })).toBeUndefined();
    expect(field('Subject', { name: 'email-subject' })).toBeUndefined();
    expect(field('Server', { name: 'address' })).toBeUndefined();
  });

  it('skips purposes the field type cannot hold', () => {
    expect(field('Pages', { type: 'number', autocomplete: 'email' })).toBeUndefined();
  });

  // Part of #208: correct labels in other languages are read with that language's words.
  it('passes correct Arabic, Hebrew, Dutch, French, German and Spanish labels', () => {
    expect(field('الرمز البريدي', { lang: 'ar', autocomplete: 'postal-code' })).toBeUndefined();
    expect(field('الاسم الأول', { lang: 'ar-EG', autocomplete: 'given-name' })).toBeUndefined();
    expect(
      field('البريد الإلكتروني', { lang: 'ar', type: 'email', autocomplete: 'email' }),
    ).toBeUndefined();
    expect(field('رقم الهاتف', { lang: 'ar', type: 'tel', autocomplete: 'tel' })).toBeUndefined();
    expect(
      field('تاريخ الميلاد', { lang: 'ar', type: 'date', autocomplete: 'bday' }),
    ).toBeUndefined();
    expect(field('שם פרטי', { lang: 'he', autocomplete: 'given-name' })).toBeUndefined();
    expect(field('שם משפחה', { lang: 'he', autocomplete: 'family-name' })).toBeUndefined();
    expect(field('דוא״ל', { lang: 'he', type: 'email', autocomplete: 'email' })).toBeUndefined();
    expect(field('מיקוד', { lang: 'he', autocomplete: 'postal-code' })).toBeUndefined();
    expect(field('Achternaam', { lang: 'nl', autocomplete: 'family-name' })).toBeUndefined();
    expect(field('Postcode', { lang: 'nl-BE', autocomplete: 'postal-code' })).toBeUndefined();
    expect(field('Geboortedatum', { lang: 'nl', name: 'dob' })).toBeUndefined();
    expect(field('Nom de famille', { lang: 'fr', autocomplete: 'family-name' })).toBeUndefined();
    expect(field('Nachname', { lang: 'de', autocomplete: 'family-name' })).toBeUndefined();
    expect(field('Apellidos', { lang: 'es', autocomplete: 'family-name' })).toBeUndefined();
  });

  it('reads Arabic and Hebrew labels by their script when the page does not say', () => {
    expect(field('الرمز البريدي', { autocomplete: 'postal-code' })).toBeUndefined();
    expect(field('الرمز البريدي', { lang: 'en', autocomplete: 'postal-code' })).toBeUndefined();
    expect(field('מיקוד', { autocomplete: 'postal-code' })).toBeUndefined();
    // With no language given, a purpose word from any list counts.
    expect(field('Achternaam', { autocomplete: 'family-name' })).toBeUndefined();
  });

  it('still asks about a label that names nothing, in a language we read', () => {
    expect(field('القائمة', { lang: 'ar', autocomplete: 'given-name' })).toEqual({
      purpose: 'given-name',
      from: 'autocomplete',
    });
    expect(field('תפריט', { lang: 'he', autocomplete: 'given-name' })).toEqual({
      purpose: 'given-name',
      from: 'autocomplete',
    });
    expect(field('Menu', { lang: 'nl', name: 'fname' })).toEqual({
      purpose: 'given-name',
      from: 'attr',
    });
  });

  it("doesn't ask when the language has no word list or the script can't be read", () => {
    // Japanese, Polish and Persian: the label may name the purpose in words we don't know.
    expect(field('郵便番号', { lang: 'ja', autocomplete: 'postal-code' })).toBeUndefined();
    expect(field('Kod pocztowy', { lang: 'pl', autocomplete: 'postal-code' })).toBeUndefined();
    expect(field('کد پستی', { lang: 'fa', autocomplete: 'postal-code' })).toBeUndefined();
    // No language given, and letters in a script no list is written in.
    expect(field('Почтовый индекс', { autocomplete: 'postal-code' })).toBeUndefined();
    expect(field('郵便番号', { autocomplete: 'postal-code' })).toBeUndefined();
  });

  it('reads the group question for fields labelled only by their part (OTP boxes)', () => {
    // states/context-change-on-input-otp.html: "Digit 1" in a fieldset "Code from your text message".
    expect(
      field('Digit 1', {
        lang: 'en',
        autocomplete: 'one-time-code',
        group: 'Code from your text message',
      }),
    ).toBeUndefined();
    expect(
      field('Box 1', { autocomplete: 'one-time-code', group: 'Verification code' }),
    ).toBeUndefined();
    // A group that names a different purpose doesn't excuse the label.
    expect(field('Digit 1', { autocomplete: 'one-time-code', group: 'Your address' })).toEqual({
      purpose: 'one-time-code',
      from: 'autocomplete',
    });
    // With no group the label alone still says nothing.
    expect(field('Digit 1', { autocomplete: 'one-time-code' })).toEqual({
      purpose: 'one-time-code',
      from: 'autocomplete',
    });
  });
});
