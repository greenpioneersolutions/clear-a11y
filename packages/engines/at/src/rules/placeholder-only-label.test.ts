import {
  detectPlaceholderOnlyLabel,
  detectSelectOptionOnlyLabel,
  hasTextBeside,
  placeholderOnlyLabelRule,
} from './placeholder-only-label.js';

describe('at/placeholder-only-label', () => {
  it('has rule metadata', () => {
    expect(placeholderOnlyLabelRule.id).toBe('at/placeholder-only-label');
    expect(placeholderOnlyLabelRule.wcag).toEqual(['3.3.2', '1.3.1', '4.1.2']);
  });

  it('detects a text field named only by its placeholder', () => {
    expect(detectPlaceholderOnlyLabel({ role: 'textbox', nameSource: 'placeholder' })).toBe(true);
    expect(detectPlaceholderOnlyLabel({ role: 'searchbox', nameSource: 'placeholder' })).toBe(true);
  });

  it('does not flag the correct pattern', () => {
    expect(detectPlaceholderOnlyLabel({ role: 'textbox', nameSource: 'label' })).toBe(false);
    expect(detectPlaceholderOnlyLabel({ role: 'textbox', nameSource: 'aria-labelledby' })).toBe(
      false,
    );
    expect(detectPlaceholderOnlyLabel({ role: 'button', nameSource: 'placeholder' })).toBe(false);
  });
});

describe('at/placeholder-only-label: a select labelled only by its shown option', () => {
  // A 160x32 select at (400, 100).
  const field = { x: 400, y: 100, width: 160, height: 32 };
  const box = (x: number, y: number, width = 60, height = 20) => ({ x, y, width, height });

  it('sees text just left of the field on the same line', () => {
    expect(hasTextBeside(field, [box(330, 106)])).toBe(true);
    // A label column in a form table, further left.
    expect(hasTextBeside(field, [box(120, 106)])).toBe(true);
  });

  it('sees text just above the field', () => {
    expect(hasTextBeside(field, [box(400, 76)])).toBe(true);
    expect(hasTextBeside(field, [box(500, 60, 40)])).toBe(true);
  });

  it('sees a floating label that overlaps the top edge', () => {
    expect(hasTextBeside(field, [box(408, 92, 50, 14)])).toBe(true);
  });

  it('looks right of the field on a right-to-left page', () => {
    expect(hasTextBeside(field, [box(570, 106)], true)).toBe(true);
    expect(hasTextBeside(field, [box(330, 106)], true)).toBe(false);
  });

  it('measures the gaps inclusively', () => {
    // Ends exactly 320 px left of the field, or exactly 48 px above it.
    expect(hasTextBeside(field, [box(20, 106)])).toBe(true);
    expect(hasTextBeside(field, [box(400, 32)])).toBe(true);
    expect(hasTextBeside(field, [box(19, 106)])).toBe(false);
    expect(hasTextBeside(field, [box(400, 31)])).toBe(false);
  });

  it('ignores text to the right, below, or far away', () => {
    expect(hasTextBeside(field, [box(570, 106)])).toBe(false);
    expect(hasTextBeside(field, [box(400, 140)])).toBe(false);
    expect(hasTextBeside(field, [box(10, 106)])).toBe(false);
    expect(hasTextBeside(field, [box(400, 10)])).toBe(false);
    expect(hasTextBeside(field, [box(330, 300)])).toBe(false);
    expect(hasTextBeside(field, [])).toBe(false);
  });

  it('detects an unnamed select with no text beside it', () => {
    expect(
      detectSelectOptionOnlyLabel({ tag: 'select', nameSource: 'none', textBeside: false }),
    ).toBe(true);
  });

  it('does not flag a named select, a visibly labelled one, or other fields', () => {
    expect(
      detectSelectOptionOnlyLabel({ tag: 'select', nameSource: 'label', textBeside: false }),
    ).toBe(false);
    expect(
      detectSelectOptionOnlyLabel({ tag: 'select', nameSource: 'title', textBeside: false }),
    ).toBe(false);
    // Visible text next to it: labelled for sighted users (axe still reports the missing name).
    expect(
      detectSelectOptionOnlyLabel({ tag: 'select', nameSource: 'none', textBeside: true }),
    ).toBe(false);
    expect(
      detectSelectOptionOnlyLabel({ tag: 'input', nameSource: 'none', textBeside: false }),
    ).toBe(false);
  });
});
