import { newTexts, visibleSetDiff } from './visible-set.js';

describe('visibleSetDiff', () => {
  it('returns added, removed and the roots of revealed subtrees', () => {
    const before = [
      [1, 0],
      [2, 1],
      [3, 1],
    ] as const;
    const after = [
      [1, 0],
      [2, 1],
      [4, 1], // new panel
      [5, 4], // inside the new panel
      [6, 5],
      [7, 2], // new element under an existing one
    ] as const;
    expect(visibleSetDiff([...before], [...after])).toEqual({
      added: [4, 5, 6, 7],
      removed: [3],
      roots: [4, 7],
    });
  });

  it('is empty when nothing changed', () => {
    expect(visibleSetDiff([[1, 0]], [[1, 0]])).toEqual({ added: [], removed: [], roots: [] });
  });
});

describe('newTexts', () => {
  it('finds new elements with text and elements whose text changed', () => {
    expect(
      newTexts(
        [
          [1, 'Email'],
          [2, 'Old'],
        ],
        [
          [1, 'Email'],
          [2, 'Required'],
          [3, 'Enter a password'],
          [4, '   '],
        ],
      ),
    ).toEqual([
      [2, 'Required'],
      [3, 'Enter a password'],
    ]);
  });
});
