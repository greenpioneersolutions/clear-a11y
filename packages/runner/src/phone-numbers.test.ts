import { phoneNumbersIn } from './phone-numbers.js';

const keys = (text: string) => phoneNumbersIn(text).map((m) => m.key);

describe('phoneNumbersIn (3.2.6)', () => {
  it('finds international numbers, keyed like a tel: link', () => {
    expect(phoneNumbersIn('Call +49 30 1234567 today')).toEqual([
      { text: '+49 30 1234567', key: 'tel:+49301234567' },
    ]);
    expect(keys('+33 1 23 45 67 89')).toEqual(['tel:+33123456789']);
    expect(keys('Teléfono: +34 912 345 678')).toEqual(['tel:+34912345678']);
    expect(keys('+1 (555) 123-4567')).toEqual(['tel:+15551234567']);
  });

  it('leaves out a "(0)" trunk prefix after the country code', () => {
    expect(keys('+44 (0)20 7946 0958')).toEqual(['tel:+442079460958']);
    expect(keys('+44(0)20 7946 0958')).toEqual(['tel:+442079460958']);
  });

  it('finds national numbers with a trunk prefix or an area code in parentheses', () => {
    expect(keys('Tel. 030 1234567')).toEqual(['tel:0301234567']);
    expect(keys('030/1234567')).toEqual(['tel:0301234567']);
    expect(keys('01.23.45.67.89')).toEqual(['tel:0123456789']);
    expect(keys('03-1234-5678')).toEqual(['tel:0312345678']);
    expect(keys('(555) 123-4567')).toEqual(['tel:5551234567']);
    expect(keys('0800 123 4567')).toEqual(['tel:08001234567']);
  });

  it('reads full-width digits and dashes', () => {
    expect(keys('０３－１２３４－５６７８')).toEqual(['tel:0312345678']);
  });

  it('finds North American numbers', () => {
    expect(keys('555-123-4567')).toEqual(['tel:5551234567']);
    expect(keys('555.123.4567')).toEqual(['tel:5551234567']);
    expect(keys('1-800-555-0199')).toEqual(['tel:18005550199']);
  });

  it('finds several numbers in one text', () => {
    expect(keys('Tel. 030 1234567 / 030 1234568 (Fax)')).toEqual([
      'tel:0301234567',
      'tel:0301234568',
    ]);
    expect(keys('Call +49 30 1234567 or 0800 123 4567')).toEqual([
      'tel:+49301234567',
      'tel:08001234567',
    ]);
  });

  it('ignores dates, years, postcodes, prices, tax and bank numbers', () => {
    for (const text of [
      '© 2020-2024 Example GmbH',
      '01.02.2024',
      '12/05/2024',
      '12345 Berlin',
      'DE123456789',
      'USt-IdNr. DE 123 456 789',
      'IBAN DE89 3704 0044 0532 0130 00',
      '12345678x',
      'Preis 1.234.567',
      'Order 123 456 789',
      '555 0100',
      '+49',
    ])
      expect(keys(text), text).toEqual([]);
  });

  it('ignores a run of digits too long to be one number', () => {
    expect(keys('1'.repeat(40))).toEqual([]);
    expect(keys(`0${' 12'.repeat(30)}`)).toEqual([]);
  });

  it('handles long adversarial text', () => {
    for (const text of [
      '+1 '.repeat(100_000),
      '('.repeat(100_000),
      '(1'.repeat(100_000),
      '1)'.repeat(100_000),
      '0 '.repeat(100_000),
      '1-'.repeat(100_000),
      '+'.repeat(100_000),
      `${'0-'.repeat(100_000)}x`,
    ])
      expect(Array.isArray(phoneNumbersIn(text))).toBe(true);
  });

  it('returns at most ten numbers', () => {
    expect(phoneNumbersIn('030 1234567, '.repeat(50))).toHaveLength(10);
  });
});
