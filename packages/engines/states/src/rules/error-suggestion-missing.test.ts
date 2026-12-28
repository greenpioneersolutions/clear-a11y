import {
  describeErrorSuggestionMissing,
  detectErrorSuggestionMissing,
  errorSuggestionMissingRule,
  isSecretField,
  knownConstraint,
  namesExpectedValue,
  saysSomethingIsWrong,
  type SuggestionField,
} from './error-suggestion-missing.js';

const field = (over: Partial<SuggestionField> = {}): SuggestionField => ({
  type: 'text',
  autocomplete: '',
  idName: '',
  label: '',
  ...over,
});

const dateField = field({ pattern: '\\d{2}/\\d{2}/\\d{4}', label: 'Appointment date' });

describe('states/error-suggestion-missing', () => {
  it('has rule metadata', () => {
    expect(errorSuggestionMissingRule.id).toBe('states/error-suggestion-missing');
    expect(errorSuggestionMissingRule.wcag).toEqual(['3.3.3']);
    expect(errorSuggestionMissingRule.tier).toBe('needs-review');
  });

  describe('knownConstraint', () => {
    it('reads a pattern, a range, a length, a step and a type', () => {
      expect(knownConstraint(dateField)?.kind).toBe('pattern');
      expect(knownConstraint(field({ type: 'number', min: '1', max: '8' }))).toEqual({
        kind: 'range',
        words: 'a number from 1 to 8 (min and max)',
      });
      expect(knownConstraint(field({ type: 'date', max: '2026-12-31' }))?.words).toBe(
        'a date of at most 2026-12-31 (max)',
      );
      expect(knownConstraint(field({ minLength: 3 }))?.kind).toBe('length');
      expect(
        knownConstraint(field({ type: 'textarea', minLength: 20, maxLength: 200 }))?.words,
      ).toBe('20 to 200 characters (minlength and maxlength)');
      expect(knownConstraint(field({ type: 'number', step: '0.5' }))?.kind).toBe('step');
      expect(knownConstraint(field({ type: 'email' }))?.words).toBe(
        'an email address (type="email")',
      );
      expect(knownConstraint(field({ type: 'url' }))?.kind).toBe('type');
    });

    it('reads a free-text date field the way states/format-cue-missing does', () => {
      expect(knownConstraint(field({ label: 'Date of birth' }))?.kind).toBe('date');
      expect(knownConstraint(field({ autocomplete: 'bday' }))?.kind).toBe('date');
    });

    it('finds nothing on fields that take any value', () => {
      expect(knownConstraint(field({ label: 'Full name' }))).toBeUndefined();
      expect(knownConstraint(field({ type: 'tel', label: 'Phone' }))).toBeUndefined();
      expect(knownConstraint(field({ label: 'Full name', maxLength: 100 }))).toBeUndefined();
      expect(knownConstraint(field({ type: 'select' }))).toBeUndefined();
      expect(knownConstraint(field({ type: 'checkbox', pattern: 'x' }))).toBeUndefined();
      expect(knownConstraint(field({ type: 'number', step: 'any' }))?.kind).toBe('type');
    });
  });

  describe('isSecretField', () => {
    it('leaves passwords, one-time codes and card security codes alone', () => {
      expect(isSecretField(field({ type: 'password' }))).toBe(true);
      expect(isSecretField(field({ autocomplete: 'one-time-code' }))).toBe(true);
      expect(isSecretField(field({ idName: 'otpCode' }))).toBe(true);
      expect(isSecretField(field({ label: 'Security code (CVC)' }))).toBe(true);
      expect(isSecretField(field({ label: 'Enter your PIN' }))).toBe(true);
      expect(isSecretField(dateField)).toBe(false);
      expect(isSecretField(field({ label: 'Pincode area', idName: 'spinner' }))).toBe(false);
    });
  });

  describe('saysSomethingIsWrong', () => {
    it.each([
      'Invalid date',
      'Phone number is not valid',
      'This field is not valid',
      'Please check this field',
      'Enter a valid email address',
      'Error: Invalid value',
      'The value is incorrect',
      'That doesn’t match',
    ])('reads "%s" as a bare error', (text) => {
      expect(saysSomethingIsWrong(text)).toBe(true);
    });

    it.each([
      'Enter your email address',
      'Email is required',
      'Error: Enter your date of birth',
      'Enter an email address in the correct format',
      'Date of birth must be a real date',
      '',
    ])('does not read "%s" as a bare error', (text) => {
      expect(saysSomethingIsWrong(text)).toBe(false);
    });
  });

  describe('namesExpectedValue', () => {
    it.each([
      'Enter the date as DD/MM/YYYY',
      'Invalid date, for example 27/03/2027',
      'Enter an email address in the correct format, like name@example.com',
      'Invalid: must include an @',
      'Enter a number from 1 to 8',
      'Not valid: use letters only',
      'Invalid characters',
      'Too short',
      'The date must be in the past',
      'Invalid date: include a day, month and year',
      'Not a valid web address. Start it with https://',
      'Invalid code, e.g. AB-12',
      'Enter a vehicle registration like AB12 CDE',
      'Invalid value: use the format shown',
    ])('finds the expected value in "%s"', (text) => {
      expect(namesExpectedValue(text)).toBe(true);
    });

    it.each([
      'Invalid date',
      'Phone number is not valid',
      'Please check this field',
      'Enter a valid email address',
      'Invalid format',
      'Invalid day',
      'Error: something went wrong, try again',
      'This doesn’t look like a date',
    ])('finds nothing about the expected value in "%s"', (text) => {
      expect(namesExpectedValue(text)).toBe(false);
    });

    it('ignores the typed value and the label it repeats', () => {
      expect(namesExpectedValue('"0" is not valid', ['0'])).toBe(false);
      expect(namesExpectedValue('-1 is invalid', ['-1'])).toBe(false);
      expect(namesExpectedValue('not-an-email is not valid', ['not-an-email'])).toBe(false);
      expect(namesExpectedValue('Address line 2 is invalid', ['', 'Address line 2'])).toBe(false);
      expect(namesExpectedValue('0 is too low, enter 1 or more', ['0'])).toBe(true);
    });

    it('stays fast on long adversarial text', () => {
      const long = `${'like '.repeat(20_000)}${'!'.repeat(20_000)}a${' -'.repeat(20_000)}`;
      expect(typeof namesExpectedValue(long, [long])).toBe('boolean');
      expect(typeof saysSomethingIsWrong(`${'not '.repeat(50_000)}x`)).toBe('boolean');
    });
  });

  describe('detectErrorSuggestionMissing', () => {
    it('reports a date pattern rejected with "Invalid date"', () => {
      const hit = detectErrorSuggestionMissing({
        field: dateField,
        errorTexts: ['Invalid date'],
        shown: 'Appointment date',
        value: '!',
      });
      expect(hit?.constraint.kind).toBe('pattern');
      expect(hit?.message).toBe('Invalid date');
    });

    it('reports the GDS page: a pattern field sent back with "is not valid"', () => {
      const hit = detectErrorSuggestionMissing({
        field: field({ type: 'tel', pattern: '7[0-9]{9}', label: 'Phone number' }),
        errorTexts: ['is not valid'],
        shown: 'Phone number',
        value: '',
      });
      expect(hit?.constraint.kind).toBe('pattern');
    });

    it('reports a number below its minimum rejected with a bare error', () => {
      expect(
        detectErrorSuggestionMissing({
          field: field({ type: 'number', min: '1', max: '8', label: 'Guests' }),
          errorTexts: ['"0" is not a valid value'],
          shown: 'Guests',
          value: '0',
        })?.constraint.kind,
      ).toBe('range');
    });

    it('does not report a message that says what to enter (correct pattern)', () => {
      expect(
        detectErrorSuggestionMissing({
          field: dateField,
          errorTexts: ['Enter the date as DD/MM/YYYY'],
          shown: 'Appointment date',
          value: '!',
        }),
      ).toBeUndefined();
      expect(
        detectErrorSuggestionMissing({
          field: field({ type: 'email', label: 'Email address' }),
          errorTexts: ['Enter an email address in the correct format, like name@example.com'],
          shown: 'Email address',
          value: 'not-an-email',
        }),
      ).toBeUndefined();
    });

    it('does not report when the label or hint beside the field gives the format', () => {
      expect(
        detectErrorSuggestionMissing({
          field: dateField,
          errorTexts: ['Invalid date'],
          shown: 'Appointment date For example, 27/03/2027',
          value: '!',
        }),
      ).toBeUndefined();
    });

    it('does not report a message about an empty field', () => {
      expect(
        detectErrorSuggestionMissing({
          field: field({ type: 'email' }),
          errorTexts: ['Error: Enter your email address'],
          shown: 'Email',
        }),
      ).toBeUndefined();
    });

    it('does not report passwords, one-time codes or fields with no known constraint', () => {
      const base = { errorTexts: ['Invalid'], shown: '', value: 'x' };
      expect(
        detectErrorSuggestionMissing({ ...base, field: field({ type: 'password', minLength: 8 }) }),
      ).toBeUndefined();
      expect(
        detectErrorSuggestionMissing({
          ...base,
          field: field({ autocomplete: 'one-time-code', pattern: '[0-9]{6}' }),
        }),
      ).toBeUndefined();
      expect(
        detectErrorSuggestionMissing({ ...base, field: field({ label: 'Full name' }) }),
      ).toBeUndefined();
    });

    it('does not report when there is no error text', () => {
      expect(
        detectErrorSuggestionMissing({ field: dateField, errorTexts: [' '], shown: '' }),
      ).toBeUndefined();
    });
  });

  describe('describeErrorSuggestionMissing', () => {
    const hit = { constraint: knownConstraint(dateField)!, message: 'Invalid date' };

    it('puts the context first and ends the question with the question mark', () => {
      const after = describeErrorSuggestionMissing({
        hit,
        label: 'Appointment date',
        selector: '#appt-date',
        typed: '!',
      });
      expect(after.question).toBe(
        'The form rejected "!" for "Appointment date" with "Invalid date", and the field\'s code expects a set pattern (pattern="\\d{2}/\\d{2}/\\d{4}"). Does that message tell people how to fix it?',
      );
      expect(after.message).toContain('After the form is submitted');
      const shown = describeErrorSuggestionMissing({ hit, label: '', selector: '#renew-phone' });
      expect(shown.question).toMatch(/^`#renew-phone` shows the error "Invalid date".*\?$/);
    });
  });
});
