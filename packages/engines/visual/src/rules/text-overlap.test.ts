import type { TextBox } from '../lib/geometry.js';
import { detectTextOverlap, overlapWcag, textOverlapRule } from './text-overlap.js';

const text = (id: number, y: number, height: number, kind: TextBox['kind'] = 'text'): TextBox => ({
  id,
  selector: `#t${id}`,
  kind,
  rects: [{ x: 0, y, width: 200, height }],
  ancestors: [],
});

describe('visual/text-overlap', () => {
  it('has rule metadata', () => {
    expect(textOverlapRule.id).toBe('visual/text-overlap');
    expect(textOverlapRule.wcag).toEqual(['1.4.4', '1.4.10']);
    expect(overlapWcag('reflow')).toEqual(['1.4.10']);
    expect(overlapWcag('text-only')).toEqual(['1.4.4']);
  });

  it('detects a heading that runs into the next paragraph after resize', () => {
    const before = [text(1, 0, 24), text(2, 40, 20)];
    const after = [text(1, 0, 60), text(2, 40, 20)];
    expect(detectTextOverlap(before, after).map(({ a, b }) => [a.id, b.id])).toEqual([[1, 2]]);
  });

  it('detects text running into a control', () => {
    const before = [text(1, 0, 24), text(2, 40, 30, 'control')];
    const after = [text(1, 0, 60), text(2, 40, 30, 'control')];
    expect(detectTextOverlap(before, after)).toHaveLength(1);
  });

  describe('open popups (#188)', () => {
    const inPopup = (box: TextBox, layer = 9): TextBox => ({ ...box, layer });

    it('ignores an open listbox drawn over the list under it when text grows', () => {
      // Before: option 1 sits over store 1. After: options move down over stores 2 and 3.
      const before = [text(1, 0, 20), text(2, 30, 20), text(3, 60, 20), inPopup(text(4, 0, 20))];
      const after = [
        text(1, 0, 40),
        text(2, 50, 40),
        text(3, 100, 40),
        inPopup(text(4, 50, 40)),
        inPopup(text(5, 100, 40, 'control')),
      ];
      expect(detectTextOverlap(before, after)).toEqual([]);
    });

    it('still reports text inside one popup running into its own text', () => {
      const before = [inPopup(text(1, 0, 24)), inPopup(text(2, 40, 20))];
      const after = [inPopup(text(1, 0, 60)), inPopup(text(2, 40, 20))];
      expect(detectTextOverlap(before, after).map(({ a, b }) => [a.id, b.id])).toEqual([[1, 2]]);
    });

    it('does not compare two different popups', () => {
      const before = [inPopup(text(1, 0, 24), 7), inPopup(text(2, 40, 20), 8)];
      const after = [inPopup(text(1, 0, 60), 7), inPopup(text(2, 40, 20), 8)];
      expect(detectTextOverlap(before, after)).toEqual([]);
    });
  });

  it('does not flag text that flows instead of overlapping', () => {
    expect(
      detectTextOverlap([text(1, 0, 24), text(2, 40, 20)], [text(1, 0, 48), text(2, 60, 20)]),
    ).toEqual([]);
  });
});
