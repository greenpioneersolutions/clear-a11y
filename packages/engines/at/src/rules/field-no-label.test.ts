import { detectFieldNoLabel, fieldNoLabelRule, type FieldNoLabelInput } from './field-no-label.js';

describe('at/field-no-label', () => {
  const base: FieldNoLabelInput = {
    role: 'textbox',
    tag: 'input',
    nameSource: 'none',
    disabled: false,
    textBeside: false,
  };

  it('has rule metadata', () => {
    expect(fieldNoLabelRule.id).toBe('at/field-no-label');
    expect(fieldNoLabelRule.wcag).toEqual(['3.3.2']);
    expect(fieldNoLabelRule.tier).toBe('likely');
  });

  it('detects a text field, textarea, checkbox, radio or switch with no name and no text beside it', () => {
    expect(detectFieldNoLabel(base)).toBe(true);
    expect(detectFieldNoLabel({ ...base, tag: 'textarea' })).toBe(true);
    expect(detectFieldNoLabel({ ...base, role: 'searchbox' })).toBe(true);
    expect(detectFieldNoLabel({ ...base, role: 'checkbox' })).toBe(true);
    expect(detectFieldNoLabel({ ...base, role: 'radio' })).toBe(true);
    expect(detectFieldNoLabel({ ...base, role: 'switch', tag: 'div' })).toBe(true);
  });

  it('leaves a field with visible text where its label sits to axe (4.1.2) and hint rules', () => {
    expect(detectFieldNoLabel({ ...base, textBeside: true })).toBe(false);
  });

  it('accepts a single field next to a button naming its purpose (G167)', () => {
    expect(detectFieldNoLabel({ ...base, adjacentButton: 'Search' })).toBe(false);
  });

  it('does not flag named, disabled or non-field controls, or menus', () => {
    expect(detectFieldNoLabel({ ...base, nameSource: 'label' })).toBe(false);
    expect(detectFieldNoLabel({ ...base, nameSource: 'placeholder' })).toBe(false);
    expect(detectFieldNoLabel({ ...base, nameSource: 'title' })).toBe(false);
    expect(detectFieldNoLabel({ ...base, disabled: true })).toBe(false);
    expect(detectFieldNoLabel({ ...base, role: 'button' })).toBe(false);
    // A <select> is at/placeholder-only-label's: the option it shows is its only label.
    expect(detectFieldNoLabel({ ...base, role: 'combobox', tag: 'select' })).toBe(false);
  });
});
