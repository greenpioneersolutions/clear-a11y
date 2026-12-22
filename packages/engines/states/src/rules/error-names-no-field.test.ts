import {
  describeErrorNamesNoField,
  detectErrorNamesNoField,
  errorNamesNoFieldRule,
  fieldList,
  isErrorBox,
  namedFields,
  nearbyErrorText,
  readsAsError,
  type FieldMarks,
} from './error-names-no-field.js';

const field = (selector: string, names: string[], over: Partial<FieldMarks> = {}): FieldMarks => ({
  selector,
  group: selector,
  names,
  ariaInvalid: false,
  linkedMessage: false,
  nearbyText: false,
  icon: false,
  look: false,
  linkedFromMessage: false,
  ...over,
});

// ACT 36b590 Failed Example 1: "Please fill the field correctly." above "Age (years)" and "Name".
const age = field('#age', ['Age (years)']);
const actFields = [age, field('#name', ['Name'])];
// GOV.UK "Errors are not identified": a summary that names none of three fields.
const govFields = [
  field('label:nth-of-type(1) > input', ['Name']),
  field('label:nth-of-type(2) > input', ['Surname']),
  field('label:nth-of-type(3) > input', ['Date of birth']),
];

describe('states/error-names-no-field', () => {
  it('has rule metadata', () => {
    expect(errorNamesNoFieldRule.id).toBe('states/error-names-no-field');
    expect(errorNamesNoFieldRule.wcag).toEqual(['3.3.1']);
    expect(errorNamesNoFieldRule.tier).toBe('needs-review');
  });

  describe('detectErrorNamesNoField', () => {
    it('reports ACT 36b590 Failed Example 1', () => {
      expect(
        detectErrorNamesNoField({
          messages: ['Please fill the field correctly.'],
          fields: actFields,
        }),
      ).toBe(0);
    });

    it('reports the GOV.UK summary that names no field', () => {
      expect(
        detectErrorNamesNoField({
          messages: ['You need to fix the errors on this page before continuing.'],
          fields: govFields,
        }),
      ).toBe(0);
    });

    it('returns the index of the message that reads as an error', () => {
      expect(
        detectErrorNamesNoField({
          messages: ['Step 2 of 3', 'There was a problem with your answers.'],
          fields: actFields,
        }),
      ).toBe(1);
    });

    it('stays quiet when the message names a field (ACT 36b590 Passed Example 2)', () => {
      expect(
        detectErrorNamesNoField({
          messages: ['Name and color cannot be empty. Please complete all required fields.'],
          fields: [
            field('#name', ['Name (required)', 'Shipping']),
            field('#address', ['Address', 'Shipping']),
            field('[name=color]', ['Blue', 'Pick a color (required)'], { group: 'radio:color' }),
          ],
        }),
      ).toBeUndefined();
    });

    it('stays quiet when another message on the page names a field', () => {
      expect(
        detectErrorNamesNoField({
          messages: ['There is a problem', 'Enter your surname'],
          fields: govFields,
        }),
      ).toBeUndefined();
    });

    it('stays quiet when the message links to a field', () => {
      expect(
        detectErrorNamesNoField({
          messages: ['Fix the errors below'],
          fields: [age, field('#name', ['Name'], { linkedFromMessage: true })],
        }),
      ).toBeUndefined();
    });

    it('names a field by the legend of its fieldset', () => {
      expect(
        detectErrorNamesNoField({
          messages: ['Your shipping details are missing'],
          fields: [field('#a', ['Line 1', 'Shipping']), field('#b', ['Line 2', 'Shipping'])],
        }),
      ).toBeUndefined();
    });

    it.each<[string, Partial<FieldMarks>]>([
      ['aria-invalid', { ariaInvalid: true }],
      ['a linked message', { linkedMessage: true }],
      ['a message next to the field', { nearbyText: true }],
      ['an icon', { icon: true }],
      ['a change of look (left to the colour rules)', { look: true }],
    ])('stays quiet when one field is marked by %s', (_label, mark) => {
      expect(
        detectErrorNamesNoField({
          messages: ['Please fill the field correctly.'],
          fields: [age, field('#name', ['Name'], mark)],
        }),
      ).toBeUndefined();
    });

    it('stays quiet on a form with one question (ACT 36b590 Passed Example 1)', () => {
      expect(
        detectErrorNamesNoField({
          messages: ['Invalid value.'],
          fields: [field('#age', ['Age (years)'])],
        }),
      ).toBeUndefined();
    });

    it('counts the radio buttons of one name as one question', () => {
      expect(
        detectErrorNamesNoField({
          messages: ['Please fix the error.'],
          fields: [
            field('#yes', ['Yes'], { group: 'radio:agree' }),
            field('#no', ['No'], { group: 'radio:agree' }),
          ],
        }),
      ).toBeUndefined();
    });

    it('stays quiet when no message reads as an error (ACT 36b590 Passed Example 3)', () => {
      expect(
        detectErrorNamesNoField({
          messages: ['Thank you, we will be in touch.', 'To see all products, leave it empty.'],
          fields: actFields,
        }),
      ).toBeUndefined();
    });
  });

  describe('readsAsError', () => {
    it.each([
      'Please fill the field correctly.',
      'You need to fix the errors on this page before continuing.',
      'Something is wrong',
      'Invalid input',
      "You can't continue yet",
      'You can’t continue yet',
      'Please complete all required fields',
    ])('reads %j as an error', (t) => {
      expect(readsAsError(t)).toBe(true);
    });

    it.each([
      '',
      'Error',
      'Thank you, your message was sent.',
      'Fixtures and fittings',
      'Errorless delivery',
      `Error ${'a'.repeat(400)}`,
    ])('does not read %j as an error', (t) => {
      expect(readsAsError(t)).toBe(false);
    });

    it('reads a long adversarial string quickly', () => {
      const long = `${"'".repeat(50_000)}${' a'.repeat(50_000)}`;
      const start = Date.now();
      expect(readsAsError(long)).toBe(false);
      expect(nearbyErrorText([{ text: long, errorClass: false }])).toBe(false);
      expect(Date.now() - start).toBeLessThan(500);
    });
  });

  describe('isErrorBox', () => {
    it.each([
      [{ role: 'alert', ariaLive: '', idClass: '' }, true],
      [{ role: '', ariaLive: 'assertive', idClass: '' }, true],
      [{ role: '', ariaLive: '', idClass: ' validation-summary' }, true],
      [{ role: '', ariaLive: '', idClass: 'error ' }, true],
      [{ role: '', ariaLive: '', idClass: ' form-problem' }, true],
      [{ role: '', ariaLive: 'polite', idClass: ' message' }, false],
      [{ role: 'status', ariaLive: '', idClass: ' notice' }, false],
    ])('%j is an error box: %s', (box, expected) => {
      expect(isErrorBox(box)).toBe(expected);
    });
  });

  describe('namedFields (label matching)', () => {
    it.each([
      ['Age (years)', 'Please fill the field correctly.', false],
      ['Name', 'Please fill the field correctly.', false],
      ['Surname', 'You need to fix the errors on this page before continuing.', false],
      ['Date of birth', 'Enter your date of birth', true],
      ['Name (required)', 'Name and color cannot be empty.', true],
      ['Email address', 'Email is required', true],
      ['Age', 'Age must be a number', true],
    ])('label %j named in %j: %s', (label, text, expected) => {
      expect(namedFields(text, [field('#f', [label])]).length > 0).toBe(expected);
    });

    it('ignores empty names', () => {
      expect(namedFields('Please fix this', [field('#f', ['', '  '])])).toEqual([]);
    });
  });

  describe('nearbyErrorText', () => {
    it('counts text in an error box or text that reads as an error', () => {
      expect(nearbyErrorText([{ text: 'Enter a name', errorClass: true }])).toBe(true);
      expect(nearbyErrorText([{ text: 'is not valid, fix it', errorClass: false }])).toBe(true);
    });

    it('does not count a hint', () => {
      expect(nearbyErrorText([{ text: 'We only use it to reply', errorClass: false }])).toBe(false);
    });
  });

  describe('fieldList and describeErrorNamesNoField', () => {
    it('lists the labels once, with a count past four', () => {
      expect(fieldList(actFields)).toBe('"Age (years)", "Name"');
      const many = ['A1', 'B2', 'C3', 'D4', 'E5', 'F6'].map((n) => field(`#${n}`, [n]));
      expect(fieldList(many)).toBe('"A1", "B2", "C3", "D4" and 2 more');
      expect(fieldList([field('#x', []), field('#y', [])])).toBe('2 fields');
    });

    it('ends the question with a question mark', () => {
      const d = describeErrorNamesNoField(
        'Please fill the field correctly.',
        actFields,
        'rendered',
      );
      expect(d.question.endsWith('?')).toBe(true);
      expect(d.message).toContain('"Please fill the field correctly."');
      expect(describeErrorNamesNoField('Fix the errors', actFields, 'submitted').message).toMatch(
        /^After the form is submitted/,
      );
    });
  });
});
