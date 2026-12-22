import {
  classifyHoverable,
  detectHoverContentNotHoverable,
  hoverContentNotHoverableRule,
} from './hover-content-not-hoverable.js';

describe('visual/hover-content-not-hoverable', () => {
  it('has rule metadata', () => {
    expect(hoverContentNotHoverableRule.id).toBe('visual/hover-content-not-hoverable');
    expect(hoverContentNotHoverableRule.wcag).toEqual(['1.4.13']);
  });

  it('detects hover content that vanishes on the way to it', () => {
    expect(
      detectHoverContentNotHoverable({ appearedOnHover: true, visibleWhenPointerOnContent: false }),
    ).toBe(true);
  });

  it('does not flag hoverable content or focus-only content', () => {
    expect(
      detectHoverContentNotHoverable({ appearedOnHover: true, visibleWhenPointerOnContent: true }),
    ).toBe(false);
    expect(
      detectHoverContentNotHoverable({
        appearedOnHover: false,
        visibleWhenPointerOnContent: false,
      }),
    ).toBe(false);
  });

  describe('classifyHoverable', () => {
    const vanished = { appearedOnHover: true, visibleWhenPointerOnContent: false };

    it('proves the failure when the path never left trigger or content (F95)', () => {
      expect(classifyHoverable({ ...vanished, pathInside: true, pathClean: true })).toBe(
        'violation',
      );
    });

    it('stays likely with a gap, or with something else on the way', () => {
      expect(classifyHoverable({ ...vanished, pathInside: false, pathClean: true })).toBe('likely');
      expect(classifyHoverable({ ...vanished, pathInside: true, pathClean: false })).toBe('likely');
    });

    it('reports nothing when the content stayed', () => {
      expect(
        classifyHoverable({
          appearedOnHover: true,
          visibleWhenPointerOnContent: true,
          pathInside: true,
          pathClean: true,
        }),
      ).toBeUndefined();
    });
  });
});
