import {
  classifyDoubleClick,
  doubleClickMessage,
  doubleClickOnlyRule,
  type DoubleClickFacts,
} from './double-click-only.js';

const cell: DoubleClickFacts = {
  dblclickChanged: true,
  focusable: false,
  keySameResult: false,
  keyOtherChange: false,
};

describe('keyboard/double-click-only', () => {
  it('has rule metadata', () => {
    expect(doubleClickOnlyRule.id).toBe('keyboard/double-click-only');
    expect(doubleClickOnlyRule.wcag).toEqual(['2.1.1']);
    expect(doubleClickOnlyRule.tier).toBe('likely');
  });

  it('detects the barrier: double-click to edit on an element the keyboard cannot reach', () => {
    expect(classifyDoubleClick(cell)).toBe('likely');
  });

  it('detects a focusable cell where no key does anything', () => {
    expect(classifyDoubleClick({ ...cell, focusable: true })).toBe('likely');
  });

  it('asks a person when a key does something different', () => {
    expect(classifyDoubleClick({ ...cell, focusable: true, keyOtherChange: true })).toBe(
      'needs-review',
    );
  });

  it('does not flag the correct pattern: Enter or F2 does the same', () => {
    expect(classifyDoubleClick({ ...cell, focusable: true, keySameResult: true })).toBeNull();
  });

  it('does not flag a double-click that changes nothing', () => {
    expect(classifyDoubleClick({ ...cell, dblclickChanged: false })).toBeNull();
  });
});

describe('doubleClickMessage', () => {
  it('says why the keyboard cannot do it', () => {
    expect(
      doubleClickMessage({
        name: 'Buy milk',
        focusable: false,
        keyOtherChange: false,
        change: 'adds a text field',
      }),
    ).toContain('can’t take keyboard focus');
    expect(
      doubleClickMessage({ name: '', focusable: true, keyOtherChange: false, change: 'x' }),
    ).toContain('Enter, F2, Space do nothing');
    expect(
      doubleClickMessage({ name: '', focusable: true, keyOtherChange: true, change: 'x' }),
    ).toContain('in a different way');
  });
});
