import {
  classifyDismissible,
  detectHoverContentNotDismissible,
  hoverContentNotDismissibleRule,
} from './hover-content-not-dismissible.js';

describe('visual/hover-content-not-dismissible', () => {
  it('has rule metadata', () => {
    expect(hoverContentNotDismissibleRule.id).toBe('visual/hover-content-not-dismissible');
    expect(hoverContentNotDismissibleRule.wcag).toEqual(['1.4.13']);
  });

  it('detects a covering tooltip that ignores Escape', () => {
    expect(
      detectHoverContentNotDismissible({
        obscures: true,
        isError: false,
        visibleAfterEscape: true,
      }),
    ).toBe(true);
  });

  it('does not flag content that closes, covers nothing, or reports an input error', () => {
    expect(
      detectHoverContentNotDismissible({
        obscures: true,
        isError: false,
        visibleAfterEscape: false,
      }),
    ).toBe(false);
    expect(
      detectHoverContentNotDismissible({
        obscures: false,
        isError: false,
        visibleAfterEscape: true,
      }),
    ).toBe(false);
    expect(
      detectHoverContentNotDismissible({ obscures: true, isError: true, visibleAfterEscape: true }),
    ).toBe(false);
  });

  describe('classifyDismissible', () => {
    const stuck = { obscures: true, isError: false, visibleAfterEscape: true };

    it('is a violation when the capture confirms what is covered, or could not be taken', () => {
      expect(classifyDismissible({ ...stuck, coverOnScreen: true })).toBe('violation');
      expect(classifyDismissible({ ...stuck, coverOnScreen: undefined })).toBe('violation');
    });

    it('is likely when the capture shows nothing under the content', () => {
      expect(classifyDismissible({ ...stuck, coverOnScreen: false })).toBe('likely');
    });

    it('reports nothing for content that closes on Escape', () => {
      expect(
        classifyDismissible({ ...stuck, visibleAfterEscape: false, coverOnScreen: true }),
      ).toBeUndefined();
    });
  });
});
