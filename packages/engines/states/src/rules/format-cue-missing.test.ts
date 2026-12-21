import {
  describeExpected,
  describeRule,
  detectFormatCueBefore,
  detectFormatOnlyInError,
  formatCueMissingRule,
  formatCueTier,
} from './format-cue-missing.js';

describe('states/format-cue-missing', () => {
  it('has rule metadata', () => {
    expect(formatCueMissingRule.id).toBe('states/format-cue-missing');
    expect(formatCueMissingRule.wcag).toEqual(['3.3.2']);
    expect(formatCueMissingRule.tier).toBe('needs-review');
  });

  describe('after submit (likely)', () => {
    it('reports a date format stated only in the error', () => {
      const rules = detectFormatOnlyInError({
        errorTexts: ['Enter your date of birth as DD/MM/YYYY'],
        before: { text: 'Date of birth', placeholder: '' },
      });
      expect(rules.map((r) => r.kind)).toEqual(['date']);
      expect(describeRule(rules[0]!)).toBe('the date format "dd/mm/yyyy"');
    });

    it('reports password rules stated only in the error', () => {
      const rules = detectFormatOnlyInError({
        errorTexts: ['Password must be at least 8 characters and include a number'],
        before: { text: 'Create a password', placeholder: '' },
      });
      expect(rules.map((r) => `${r.kind}:${r.detail}`)).toEqual(['length:8', 'charset:digit']);
    });

    it('does not report a rule the hint gave before the submit', () => {
      expect(
        detectFormatOnlyInError({
          errorTexts: ['Password must be at least 8 characters and include a number'],
          before: {
            text: 'Create a password Must be at least 8 characters and include a number',
            placeholder: '',
          },
        }),
      ).toEqual([]);
    });

    it('does not report errors that state no rule', () => {
      expect(
        detectFormatOnlyInError({
          errorTexts: ['Enter your date of birth', 'Invalid date of birth.'],
          before: { text: 'Date of birth', placeholder: '' },
        }),
      ).toEqual([]);
    });
  });

  describe('before input (needs-review)', () => {
    it('reports a free-text date with no format shown', () => {
      expect(
        detectFormatCueBefore({
          field: { type: 'text', autocomplete: 'bday', idName: 'dob', label: 'Date of birth' },
          before: { text: 'Date of birth', placeholder: '' },
        }),
      ).toEqual({ kind: 'date', from: 'autocomplete' });
    });

    it('reports a pattern with no hint', () => {
      const expected = detectFormatCueBefore({
        field: {
          type: 'text',
          pattern: '[A-Z]{2}[0-9]{6}[A-D]',
          autocomplete: '',
          idName: 'ni',
          label: 'National Insurance number',
        },
        before: { text: 'National Insurance number', placeholder: '' },
      });
      expect(expected?.kind).toBe('pattern');
      expect(describeExpected(expected!)).toContain('pattern=');
    });

    it('does not report a field whose hint gives the format', () => {
      expect(
        detectFormatCueBefore({
          field: { type: 'text', autocomplete: 'bday', idName: 'dob', label: 'Date of birth' },
          before: { text: 'Date of birth For example, 27 3 2007', placeholder: '' },
        }),
      ).toBeUndefined();
    });

    it('does not report a field that expects no format', () => {
      expect(
        detectFormatCueBefore({
          field: { type: 'text', autocomplete: 'name', idName: 'name', label: 'Full name' },
          before: { text: 'Full name', placeholder: '' },
        }),
      ).toBeUndefined();
    });
  });

  it('is likely when the error revealed the rule, needs-review otherwise', () => {
    expect(formatCueTier(true)).toBe('likely');
    expect(formatCueTier(false)).toBe('needs-review');
  });
});
