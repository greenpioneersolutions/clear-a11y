import { arrayItems, forcedClasses } from './forced-state.js';

describe('forcedClasses', () => {
  it('hovers the control, everything above it and the elements holding its words', () => {
    expect(forcedClasses('hover')).toEqual({
      control: ['hover'],
      above: ['hover'],
      inside: ['hover'],
    });
  });

  it('gives the control keyboard focus and everything above it focus-within', () => {
    expect(forcedClasses('focus')).toEqual({
      control: ['focus', 'focus-visible'],
      above: ['focus-within'],
      inside: [],
    });
  });
});

describe('arrayItems', () => {
  it('keeps the array entries that are objects, in index order', () => {
    expect(
      arrayItems([
        { name: 'length', value: {} },
        { name: '1', value: { objectId: 'b' } },
        { name: '0', value: { objectId: 'a' } },
        { name: '2', value: {} },
        { name: '__proto__', value: { objectId: 'proto' } },
        { name: '' },
      ]),
    ).toEqual(['a', 'b']);
  });
});
