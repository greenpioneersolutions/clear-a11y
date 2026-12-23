import {
  ambiguousFields,
  describeErrorNamesNoField,
  describeUnclearErrorMessage,
  detectErrorNamesNoField,
  detectUnclearErrorMessage,
  errorNamesNoFieldRule,
  fieldList,
  isErrorBox,
  labelCore,
  mentionedFields,
  namedFields,
  nearbyErrorText,
  readsAsError,
  statesCause,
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

  // ACT 36b590 Failed Example 5: Name and Address under "Shipping", and again under "Billing".
  const shipBill = [
    field('#shippingName', ['Name', 'Shipping']),
    field('#shippingAddress', ['Address', 'Shipping']),
    field('#billingName', ['Name', 'Billing']),
    field('#billingAddress', ['Address', 'Billing']),
  ];
  const fe5 = 'All required fields must be filled. Please fill Name. Please fill Address';

  describe('labelCore', () => {
    it.each([
      ['Age (years)', 'age'],
      ['Email address *', 'email address'],
      ['Postcode:', 'postcode'],
      ['Name [required]', 'name'],
      ['  Full   name ', 'full name'],
    ])('%j has the core %j', (label, core) => {
      expect(labelCore(label)).toBe(core);
    });
  });

  describe('statesCause', () => {
    it.each([
      'Age must be at least 1.',
      'Enter your postcode',
      'Name and color cannot be empty.',
      'Use 8 characters or more',
      'Enter a date like 27 3 2007',
      'The end date is before the start date',
    ])('%j says what is wrong', (t) => {
      expect(statesCause(t, [age])).toBe(true);
    });

    it.each(['Invalid value for age.', 'Email address is invalid', 'Wrong postcode'])(
      '%j says nothing about what is wrong',
      (t) => {
        expect(
          statesCause(t, [age, field('#e', ['Email address']), field('#p', ['Postcode'])]),
        ).toBe(false);
      },
    );

    it("does not count a word of the form's own labels", () => {
      expect(statesCause('Invalid start date', [field('#s', ['Start date'])])).toBe(false);
      expect(statesCause('Invalid start date', [field('#s', ['Date'])])).toBe(true);
    });

    it('handles a long adversarial string', () => {
      const long = `${"'".repeat(50_000)}${' a'.repeat(50_000)}`;
      expect(statesCause(long, [age])).toBe(false);
      // The core is read from the first 300 characters only: all apostrophes here.
      expect(labelCore(long)).toBe('');
    });
  });

  describe('mentionedFields', () => {
    it('finds a short label by its whole core (ACT 36b590 Failed Example 2)', () => {
      expect(mentionedFields('Invalid value for age.', [age])).toEqual([age]);
      expect(namedFields('Invalid value for age.', [age])).toEqual([]);
    });

    it('matches the core as whole words only', () => {
      expect(mentionedFields('Invalid page number', [age])).toEqual([]);
    });

    it('leaves out radio buttons and checkboxes matched only by their answer', () => {
      const yes = field('#yes', ['Yes'], { group: 'radio:agree' });
      expect(mentionedFields('Answer yes or no is invalid', [yes])).toEqual([]);
    });
  });

  describe('ambiguousFields', () => {
    it('reports a label two fieldsets share (ACT 36b590 Failed Example 5)', () => {
      expect(ambiguousFields(fe5, shipBill).map((f) => f.selector)).toEqual([
        '#shippingName',
        '#billingName',
      ]);
    });

    it('stays quiet when a legend word picks one out', () => {
      expect(ambiguousFields('Please fill the billing name', shipBill)).toEqual([]);
    });

    it('stays quiet when one of them is marked or linked', () => {
      const marked = shipBill.map((f) =>
        f.selector === '#billingName' ? { ...f, ariaInvalid: true } : f,
      );
      expect(ambiguousFields('Please fill Name', marked)).toEqual([]);
      const linked = shipBill.map((f) =>
        f.selector === '#billingName' ? { ...f, linkedFromMessage: true } : f,
      );
      expect(ambiguousFields('Please fill Name', linked)).toEqual([]);
    });

    it('stays quiet when the label is not shared', () => {
      expect(ambiguousFields('Please fill Name', actFields)).toEqual([]);
    });

    it('leaves out radio buttons that share an answer label', () => {
      expect(
        ambiguousFields('Please answer Yes or No', [
          field('#a-yes', ['Yes', 'Do you drive?'], { group: 'radio:a' }),
          field('#b-yes', ['Yes', 'Do you cycle?'], { group: 'radio:b' }),
        ]),
      ).toEqual([]);
    });
  });

  describe('detectUnclearErrorMessage', () => {
    it('reports a message with no field first, as before (ACT 36b590 Failed Example 1)', () => {
      expect(
        detectUnclearErrorMessage({
          messages: ['Please fill the field correctly.'],
          fields: actFields,
        }),
      ).toMatchObject({ index: 0, kind: 'no-field' });
    });

    it('reports a field named without a cause (ACT 36b590 Failed Example 2)', () => {
      expect(
        detectUnclearErrorMessage({ messages: ['Invalid value for age.'], fields: [age] }),
      ).toEqual({ index: 0, kind: 'no-cause', fields: [age] });
    });

    it('reports a label shared by two fieldsets (ACT 36b590 Failed Example 5)', () => {
      expect(detectUnclearErrorMessage({ messages: [fe5], fields: shipBill })).toMatchObject({
        index: 0,
        kind: 'ambiguous',
      });
    });

    it('stays quiet on ACT 36b590 Passed Example 1 (a cause is given)', () => {
      expect(
        detectUnclearErrorMessage({
          messages: ['Invalid value for age. Age must be at least 1.'],
          fields: [age],
        }),
      ).toBeUndefined();
    });

    it('stays quiet on ACT 36b590 Passed Example 2', () => {
      expect(
        detectUnclearErrorMessage({
          messages: ['Name and color cannot be empty. Please complete all required fields.'],
          fields: [
            field('#name', ['Name (required)', 'Shipping']),
            field('#address', ['Address', 'Shipping']),
            field('#blue', ['Blue', 'Pick a color (required)'], { group: 'radio:color' }),
            field('#yellow', ['Yellow', 'Pick a color (required)'], { group: 'radio:color' }),
          ],
        }),
      ).toBeUndefined();
    });

    it('stays quiet on an error summary that names each field and says what to do', () => {
      expect(
        detectUnclearErrorMessage({
          messages: [
            'There is a problem Enter a vehicle registration like AB12 CDE Enter a postcode',
          ],
          fields: [
            field('#reg', ['Vehicle registration'], { ariaInvalid: true }),
            field('#email', ['Email address']),
            field('#postcode', ['Postcode'], { ariaInvalid: true }),
          ],
        }),
      ).toBeUndefined();
    });

    it('lets another message about the same field give the cause', () => {
      expect(
        detectUnclearErrorMessage({
          messages: ['Invalid value for age.', 'Age must be at least 1.'],
          fields: [age],
        }),
      ).toBeUndefined();
    });

    it('stays quiet on a message that points at no field', () => {
      expect(
        detectUnclearErrorMessage({ messages: ['Something went wrong.'], fields: [age] }),
      ).toBeUndefined();
    });

    it('checks only the no-field case when nameAndCause is off (after a submit)', () => {
      expect(
        detectUnclearErrorMessage(
          { messages: ['Invalid value for age.'], fields: [age] },
          { nameAndCause: false },
        ),
      ).toBeUndefined();
      expect(
        detectUnclearErrorMessage({ messages: [fe5], fields: shipBill }, { nameAndCause: false }),
      ).toBeUndefined();
    });
  });

  describe('describeUnclearErrorMessage', () => {
    it('names the shared label and the legends, and ends with a question', () => {
      const d = describeUnclearErrorMessage(
        fe5,
        { kind: 'ambiguous', fields: [shipBill[0]!, shipBill[2]!] },
        'rendered',
      );
      expect(d.message).toContain('2 fields have that label, under "Shipping" and "Billing"');
      expect(d.question.endsWith('?')).toBe(true);
    });

    it('names the field and asks for the cause', () => {
      const d = describeUnclearErrorMessage(
        'Invalid value for age.',
        { kind: 'no-cause', fields: [age] },
        'rendered',
      );
      expect(d.message).toContain('"Age (years)"');
      expect(d.question).toContain('"Invalid value for age."');
      expect(d.question.endsWith('?')).toBe(true);
    });
  });
});
