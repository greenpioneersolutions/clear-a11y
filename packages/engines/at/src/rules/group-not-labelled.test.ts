import {
  detectGroupNotLabelled,
  groupNotLabelledRule,
  optionsNeedQuestion,
} from './group-not-labelled.js';

describe('at/group-not-labelled', () => {
  it('has rule metadata', () => {
    expect(groupNotLabelledRule.id).toBe('at/group-not-labelled');
    expect(groupNotLabelledRule.wcag).toEqual(['1.3.1', '3.3.2']);
  });

  describe('optionsNeedQuestion', () => {
    it('needs the question for bare answers and short options', () => {
      expect(optionsNeedQuestion(['Yes', 'No'])).toBe(true);
      expect(optionsNeedQuestion(['Mr.', 'Mrs.'])).toBe(true);
      expect(optionsNeedQuestion(['Weekly', 'Monthly', 'Never'])).toBe(true);
      expect(optionsNeedQuestion(['Red', 'Green', 'Blue'])).toBe(true);
      expect(optionsNeedQuestion(['1', '2', '3', '4', '5'])).toBe(true);
      expect(optionsNeedQuestion(['Next day', 'Standard'])).toBe(true);
      // An option with no visible label at all.
      expect(optionsNeedQuestion(['', 'No'])).toBe(true);
      expect(optionsNeedQuestion([])).toBe(true);
    });

    it('does not need it when every option reads as a statement on its own', () => {
      expect(optionsNeedQuestion(['Email me about offers', 'Text me when my order ships'])).toBe(
        false,
      );
      expect(
        optionsNeedQuestion([
          'Waste from animal carcasses',
          'Waste from mines or quarries',
          'Farm or agricultural waste',
        ]),
      ).toBe(false);
    });
  });

  it('passes a named group', () => {
    expect(
      detectGroupNotLabelled({ named: true, question: '', optionLabels: ['Yes', 'No'] }),
    ).toBeNull();
  });

  it('reports a visible question not tied to the options as 1.3.1 (H71)', () => {
    expect(
      detectGroupNotLabelled({
        named: false,
        question: 'Do you already have an account?',
        optionLabels: ['Yes', 'No'],
      }),
    ).toEqual({ kind: 'question-not-linked', wcag: ['1.3.1'], tier: 'likely' });
  });

  it('reports a group with no question at all as 3.3.2', () => {
    expect(
      detectGroupNotLabelled({ named: false, question: '  ', optionLabels: ['Mr.', 'Mrs.'] }),
    ).toEqual({ kind: 'no-question', wcag: ['3.3.2'], tier: 'likely' });
  });

  it('asks when each option explains itself, so the group name may not be needed', () => {
    const options = ['Email me about offers', 'Text me when my order ships'];
    expect(
      detectGroupNotLabelled({ named: false, question: 'Updates', optionLabels: options }),
    ).toEqual({ kind: 'question-not-linked', wcag: ['1.3.1'], tier: 'needs-review' });
    expect(detectGroupNotLabelled({ named: false, question: '', optionLabels: options })).toEqual({
      kind: 'no-question',
      wcag: ['3.3.2'],
      tier: 'needs-review',
    });
  });
});
