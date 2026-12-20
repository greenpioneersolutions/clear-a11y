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
});
