import {
  detectPlaceholderOnlyLabel,
  detectSelectOptionOnlyLabel,
  findTextBeside,
  hasTextBeside,
  labelledByAdjacentButton,
  labelPlaceFor,
  namesFieldPurpose,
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

describe('label places for checkboxes and radio buttons (#201)', () => {
  // A 16x16 checkbox at (400, 100).
  const box = { x: 400, y: 100, width: 16, height: 16 };
  const text = (x: number, y: number, width = 120, height = 18) => ({ x, y, width, height });

  it('gives checkboxes, radio buttons and switches the place after them', () => {
    expect(labelPlaceFor('checkbox')).toBe('choice');
    expect(labelPlaceFor('radio')).toBe('choice');
    expect(labelPlaceFor('switch')).toBe('choice');
    expect(labelPlaceFor('textbox')).toBe('field');
    expect(labelPlaceFor('combobox')).toBe('field');
  });

  it('sees text right after a checkbox, and before it on a right-to-left page', () => {
    expect(hasTextBeside(box, [text(422, 99)], false, 'choice')).toBe(true);
    expect(hasTextBeside(box, [text(422, 99)], false, 'field')).toBe(false);
    expect(hasTextBeside(box, [text(260, 99)], true, 'choice')).toBe(true);
  });

  it('still sees text before a checkbox or above it', () => {
    expect(hasTextBeside(box, [text(270, 99)], false, 'choice')).toBe(true);
    expect(hasTextBeside(box, [text(380, 70)], false, 'choice')).toBe(true);
  });

  it('ignores text below a checkbox', () => {
    expect(hasTextBeside(box, [text(400, 130)], false, 'choice')).toBe(false);
  });

  it('returns the nearest text', () => {
    const far = { ...text(100, 99), text: 'far' };
    const near = { ...text(250, 99), text: 'near' };
    expect(findTextBeside(box, [far, near])?.text).toBe('near');
    expect(findTextBeside(box, [])).toBeUndefined();
  });
});

describe('G167: a single field labelled by the button next to it (#201)', () => {
  // A 240x36 search field at (100, 50).
  const field = { x: 100, y: 50, width: 240, height: 36 };
  const button = (name: string, x = 344, y = 50, width = 80, height = 36) => ({
    name,
    x,
    y,
    width,
    height,
  });

  it('knows button text that names a purpose', () => {
    for (const name of [
      'Search',
      'search',
      'Find a store',
      'Look up',
      'Apply code',
      'Track parcel',
    ]) {
      expect(namesFieldPurpose(name)).toBe(true);
    }
    // Only the action: an email field with a "Subscribe" button still needs a label.
    for (const name of ['Go', 'Submit', 'Send', 'OK', 'Subscribe', 'Sign up', 'Apply', '']) {
      expect(namesFieldPurpose(name)).toBe(false);
    }
  });

  it('accepts a purpose button just after the field, inside its end or just below it', () => {
    const run = (b: ReturnType<typeof button>, rtl = false) =>
      labelledByAdjacentButton({ field, buttons: [b], rtl, onlyField: true });
    expect(run(button('Search'))).toBe('Search');
    // An icon button drawn over the end of the field.
    expect(run(button('Search', 304, 52, 32, 32))).toBe('Search');
    // Stacked on a narrow screen.
    expect(run(button('Find a store', 100, 94))).toBe('Find a store');
    // On a right-to-left page the button sits to the left.
    expect(run(button('Search', 16), true)).toBe('Search');
  });

  it('rejects a vague button, a far one, or a field that is not alone', () => {
    const run = (b: ReturnType<typeof button>, onlyField = true) =>
      labelledByAdjacentButton({ field, buttons: [b], rtl: false, onlyField });
    expect(run(button('Go'))).toBeUndefined();
    expect(run(button('Search', 420))).toBeUndefined();
    expect(run(button('Search', 344, 200))).toBeUndefined();
    expect(run(button('Search', 16))).toBeUndefined();
    expect(run(button('Search'), false)).toBeUndefined();
  });
});
