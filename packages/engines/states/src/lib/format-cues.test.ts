import {
  charClass,
  examplesIn,
  expectedFormat,
  formatRulesIn,
  formatShown,
  isFormatHint,
  ruleShown,
  rulesOnlyInError,
  type FormatField,
} from './format-cues.js';

const kinds = (text: string) => formatRulesIn(text).map((r) => `${r.kind}:${r.detail}`);

describe('formatRulesIn', () => {
  it.each([
    ['Enter the date as DD/MM/YYYY', ['date:dd/mm/yyyy']],
    ['Expiry date must be in the format MM/YY', ['date:mm/yy']],
    ['Password must be at least 8 characters and include a number', ['length:8', 'charset:digit']],
    ['Use digits only, at least 7', ['charset:digit']],
    ['Enter the 16 digits on the front of your card.', ['length:16']],
    ['Your PIN is a 4-digit number', ['length:4']],
    [
      'Include a capital letter, a number and a symbol',
      ['charset:upper', 'charset:digit', 'charset:symbol'],
    ],
    ['Postcode must not contain spaces. Use no spaces', ['charset:space']],
    ['Enter a postcode, for example AB1 2CD', ['example:ab1 2cd']],
    ['Reference must be in the format shown on your letter', ['format:format']],
  ])('reads the rule in "%s"', (text, expected) => {
    expect(kinds(text)).toEqual(expected);
  });

  it.each([
    'Enter your name',
    'This field is required',
    'Enter an email address in the correct format',
    'Enter an email address like name@example.com',
    'Include the reference number from your letter',
    '',
  ])('reads no rule in "%s"', (text) => {
    expect(formatRulesIn(text)).toEqual([]);
  });

  it('reads a date example as an example', () => {
    expect(
      kinds('Enter your date of birth as day, month and year, for example 07 03 1985.'),
    ).toEqual(['example:07 03 1985']);
  });
});

describe('examplesIn', () => {
  it('reads the words after "for example", "such as" and "e.g."', () => {
    expect(examplesIn('For example, 27 3 2007.')).toEqual(['27 3 2007']);
    expect(examplesIn('e.g. AB1 2CD; we deliver to the UK')).toEqual(['ab1 2cd']);
    expect(examplesIn('A code such as X7Y-22)')).toEqual(['x7y-22']);
  });
});

describe('ruleShown and rulesOnlyInError', () => {
  const none = { text: 'Date of birth', placeholder: '' };

  it('reports rules the error states that the label did not', () => {
    expect(rulesOnlyInError(['Enter the date as DD/MM/YYYY'], none).map((r) => r.kind)).toEqual([
      'date',
    ]);
  });

  it('accepts a format given before in a hint, the label or the placeholder', () => {
    const rule = formatRulesIn('Enter the date as DD/MM/YYYY')[0]!;
    expect(ruleShown(rule, { text: 'Date of birth For example, 27 3 2007', placeholder: '' })).toBe(
      true,
    );
    expect(ruleShown(rule, { text: 'Date of birth (DD/MM/YYYY)', placeholder: '' })).toBe(true);
    expect(ruleShown(rule, { text: 'Date of birth', placeholder: 'DD/MM/YYYY' })).toBe(true);
    expect(ruleShown(rule, none)).toBe(false);
  });

  it('matches a length by its number and a character rule by its class', () => {
    const [length, digit] = formatRulesIn(
      'Password must be at least 8 characters and include a number',
    );
    const hint = { text: 'Password Use 8 or more characters with a number', placeholder: '' };
    expect(ruleShown(length!, hint)).toBe(true);
    expect(ruleShown(digit!, hint)).toBe(true);
    expect(ruleShown(length!, { text: 'Password', placeholder: '' })).toBe(false);
    expect(
      rulesOnlyInError(['Password must be at least 8 characters and include a number'], hint),
    ).toEqual([]);
  });

  it('reports each rule once across several error texts', () => {
    expect(
      rulesOnlyInError(['Use digits only', 'Digits only, please'], {
        text: 'Phone',
        placeholder: '',
      }),
    ).toHaveLength(1);
  });

  it('counts a placeholder with a value as a shown example', () => {
    const [example] = formatRulesIn('Enter a postcode, for example AB1 2CD');
    expect(ruleShown(example!, { text: 'Postcode', placeholder: 'AB1 2CD' })).toBe(true);
    expect(ruleShown(example!, { text: 'Postcode', placeholder: 'Postcode' })).toBe(false);
  });
});

describe('expectedFormat and formatShown', () => {
  const field = (f: Partial<FormatField>): FormatField => ({
    type: 'text',
    autocomplete: '',
    idName: '',
    label: '',
    ...f,
  });

  it('expects a format from a pattern, a free-text date or a password minlength', () => {
    expect(expectedFormat(field({ type: 'tel', pattern: '[0-9 ]{7,}' }))).toEqual({
      kind: 'pattern',
      pattern: '[0-9 ]{7,}',
    });
    expect(expectedFormat(field({ autocomplete: 'bday' }))).toEqual({
      kind: 'date',
      from: 'autocomplete',
    });
    expect(expectedFormat(field({ label: 'Date of birth' }))).toEqual({
      kind: 'date',
      from: 'label',
    });
    expect(expectedFormat(field({ idName: 'startDate start_date' }))).toEqual({
      kind: 'date',
      from: 'name',
    });
    expect(expectedFormat(field({ type: 'password', minLength: 8 }))).toEqual({
      kind: 'length',
      minLength: 8,
    });
  });

  it('expects no format from native date inputs, date parts, plain phones or update fields', () => {
    expect(expectedFormat(field({ type: 'date', label: 'Date of birth' }))).toBeUndefined();
    expect(
      expectedFormat(field({ autocomplete: 'bday-day', idName: 'dob-day', label: 'Day' })),
    ).toBeUndefined();
    expect(expectedFormat(field({ idName: 'dob-year', label: 'Year' }))).toBeUndefined();
    expect(expectedFormat(field({ type: 'tel', label: 'Phone' }))).toBeUndefined();
    expect(expectedFormat(field({ label: 'Update your details' }))).toBeUndefined();
    expect(expectedFormat(field({ type: 'password' }))).toBeUndefined();
    expect(
      expectedFormat(field({ type: 'textarea', label: 'Dates you are free' })),
    ).toBeUndefined();
  });

  it('accepts a visible format, example or rule', () => {
    expect(
      formatShown(
        { kind: 'date', from: 'label' },
        { text: 'Date of birth Use the format DD/MM/YYYY', placeholder: '' },
      ),
    ).toBe(true);
    expect(
      formatShown({ kind: 'date', from: 'label' }, { text: 'Date of birth', placeholder: '' }),
    ).toBe(false);
    expect(
      formatShown(
        { kind: 'length', minLength: 8 },
        { text: 'Password (8 or more)', placeholder: '' },
      ),
    ).toBe(true);
    expect(
      formatShown(
        { kind: 'pattern', pattern: '\\d+' },
        { text: 'Phone Digits and spaces only', placeholder: '' },
      ),
    ).toBe(true);
    expect(
      formatShown(
        { kind: 'pattern', pattern: '\\d+' },
        { text: 'Phone', placeholder: '07700 900123' },
      ),
    ).toBe(true);
    expect(
      formatShown({ kind: 'pattern', pattern: '\\d+' }, { text: 'Phone', placeholder: '' }),
    ).toBe(false);
  });
});

describe('small readers', () => {
  it('names character classes', () => {
    expect(charClass('numbers')).toBe('digit');
    expect(charClass('capital letter')).toBe('upper');
    expect(charClass('lower-case letter')).toBe('lower');
    expect(charClass('special character')).toBe('symbol');
    expect(charClass('letters')).toBe('letter');
  });

  it('reads format hints', () => {
    expect(isFormatHint('Must be 4 digits')).toBe(true);
    expect(isFormatHint('DD/MM/YYYY')).toBe(true);
    expect(isFormatHint('Email')).toBe(false);
  });

  it('handles long adversarial text quickly', () => {
    const start = Date.now();
    const long = `${'1 '.repeat(40_000)}${'dd/'.repeat(20_000)}${'for example '.repeat(5_000)}`;
    formatRulesIn(long);
    examplesIn(long);
    isFormatHint(long);
    ruleShown(
      { kind: 'date', detail: 'dd/mm', phrase: 'dd/mm' },
      { text: long, placeholder: long },
    );
    expectedFormat({ type: 'text', autocomplete: long, idName: long, label: long });
    expect(Date.now() - start).toBeLessThan(500);
  });
});
