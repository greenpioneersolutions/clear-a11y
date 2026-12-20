import { detectFocusInvisibleRun, focusInvisibleRunRule } from './focus-invisible-run.js';

describe('keyboard/focus-invisible-run', () => {
  it('has rule metadata', () => {
    expect(focusInvisibleRunRule.id).toBe('keyboard/focus-invisible-run');
    expect(focusInvisibleRunRule.wcag).toEqual(['2.4.3']);
    expect(focusInvisibleRunRule.tier).toBe('likely');
  });

  it('detects the barrier: a closed drawer whose three links take focus out of sight', () => {
    // Menu button, three drawer links, then the page.
    expect(detectFocusInvisibleRun([false, true, true, true, false, false])).toEqual([[1, 3]]);
  });

  it('reports each run once, including one that ends the walk', () => {
    expect(detectFocusInvisibleRun([true, true, false, true, false, true, true])).toEqual([
      [0, 1],
      [5, 6],
    ]);
  });

  it('leaves a single hidden stop to keyboard/focus-not-visible', () => {
    expect(detectFocusInvisibleRun([false, true, false, true, false])).toEqual([]);
  });

  it('does not flag the correct pattern: nothing hidden', () => {
    expect(detectFocusInvisibleRun([false, false, false])).toEqual([]);
    expect(detectFocusInvisibleRun([])).toEqual([]);
  });
});
