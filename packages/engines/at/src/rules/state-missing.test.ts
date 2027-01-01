import { detectStateMissing, implicitTabSelection, stateMissingRule } from './state-missing.js';

describe('at/state-missing', () => {
  it('has rule metadata', () => {
    expect(stateMissingRule.id).toBe('at/state-missing');
    expect(stateMissingRule.wcag).toEqual(['4.1.2']);
  });

  it('detects a tablist where no tab is selected', () => {
    const group = [{ 'aria-selected': null }, { 'aria-selected': null }];
    expect(detectStateMissing({ role: 'tab', attributes: group[0]!, group })).toBe('aria-selected');
    const allFalse = [{ 'aria-selected': 'false' }, { 'aria-selected': 'false' }];
    expect(detectStateMissing({ role: 'tab', attributes: allFalse[0]!, group: allFalse })).toBe(
      'aria-selected',
    );
  });

  it('does not flag the correct pattern', () => {
    const group = [{ 'aria-selected': 'true' }, { 'aria-selected': null }];
    expect(detectStateMissing({ role: 'tab', attributes: group[1]!, group })).toBeUndefined();
  });

  it('applies the required-state table to single widgets', () => {
    expect(detectStateMissing({ role: 'checkbox', attributes: { 'aria-checked': null } })).toBe(
      'aria-checked',
    );
    expect(
      detectStateMissing({ role: 'checkbox', attributes: { 'aria-checked': 'mixed' } }),
    ).toBeUndefined();
    expect(detectStateMissing({ role: 'button', attributes: {} })).toBeUndefined();
  });
});

describe('implicitTabSelection (Chrome guesses the focused tab is selected)', () => {
  it('is on only while no tab carries aria-selected or aria-expanded', () => {
    expect(implicitTabSelection([{ 'aria-selected': null }, { 'aria-selected': null }])).toBe(true);
    expect(implicitTabSelection([{}, {}])).toBe(true);
    // Any aria-selected on any tab turns the guess off for the whole tablist, "false" included.
    expect(implicitTabSelection([{ 'aria-selected': 'false' }, { 'aria-selected': 'false' }])).toBe(
      false,
    );
    expect(implicitTabSelection([{ 'aria-selected': null }, { 'aria-selected': 'false' }])).toBe(
      false,
    );
    expect(implicitTabSelection([{ 'aria-selected': null, 'aria-expanded': 'false' }])).toBe(false);
  });

  it('is off in a multi-selectable tablist', () => {
    expect(implicitTabSelection([{ 'aria-selected': null }], true)).toBe(false);
  });

  it('does not change what is reported: a tablist with no selected tab is reported either way', () => {
    for (const group of [
      [{ 'aria-selected': null }, { 'aria-selected': null }],
      [{ 'aria-selected': 'false' }, { 'aria-selected': 'false' }],
    ]) {
      expect(detectStateMissing({ role: 'tab', attributes: group[0]!, group })).toBe(
        'aria-selected',
      );
    }
  });
});
