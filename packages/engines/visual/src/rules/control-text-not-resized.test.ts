import type { FontMeasure } from '../lib/text-size.js';
import {
  controlTextNotResizedRule,
  detectControlTextNotResized,
  followsParent,
} from './control-text-not-resized.js';

const text = (id: number, fontSize: number): FontMeasure => ({ id, selector: `#t${id}`, fontSize });
const control = (id: number, fontSize: number): FontMeasure => ({
  id,
  selector: `#c${id}`,
  fontSize,
  control: true,
});
const UA = [13.333];

describe('visual/control-text-not-resized', () => {
  it('has rule metadata', () => {
    expect(controlTextNotResizedRule.id).toBe('visual/control-text-not-resized');
    expect(controlTextNotResizedRule.wcag).toEqual(['1.4.4']);
    expect(controlTextNotResizedRule.tier).toBe('likely');
  });

  it('reports a control fixed in pt while the page text doubles (F80 example 1)', () => {
    const [r] = detectControlTextNotResized(
      [text(1, 16), text(2, 32), control(3, 16)],
      [text(1, 32), text(2, 64), control(3, 16)],
      UA,
    );
    expect(r).toMatchObject({ before: { id: 3 }, growth: 1, pageGrowth: 2 });
  });

  it('passes a control that follows the text size (font: inherit or rem)', () => {
    expect(
      detectControlTextNotResized([text(1, 16), control(3, 16)], [text(1, 32), control(3, 32)], UA),
    ).toEqual([]);
  });

  it('reports nothing when the page text does not follow the text size either', () => {
    // Everything in px: the page relies on zoom, which enlarges the controls too.
    expect(
      detectControlTextNotResized(
        [text(1, 16), text(2, 24), control(3, 14)],
        [text(1, 16), text(2, 24), control(3, 14)],
        UA,
      ),
    ).toEqual([]);
  });

  it("skips controls still at the browser's own default size", () => {
    expect(
      detectControlTextNotResized(
        [text(1, 16), control(3, 13.333)],
        [text(1, 32), control(3, 13.333)],
        UA,
      ),
    ).toEqual([]);
  });

  it('passes a control that inherits a px size on a page where only a rem heading grows', () => {
    // static/aria-tooltip-name-ok.html: body 16px, h1 1.5rem, the button has font: inherit.
    const before = [text(1, 24), control(3, 16)];
    const after = [text(1, 48), control(3, 16)];
    // Without the parent's size the heading alone makes the page grow.
    expect(detectControlTextNotResized(before, after, UA)).toHaveLength(1);
    expect(
      detectControlTextNotResized(before, after, UA, {
        parentBefore: new Map([[3, 16]]),
        parentAfter: new Map([[3, 16]]),
        chars: new Map([[1, 44]]),
      }),
    ).toEqual([]);
  });

  it('still reports a control pinned in pt when its parent grows (F80 example 1)', () => {
    // fixtures/site/visual/control-text-not-resized.html: 12pt is 16px, the same as the form's
    // 1rem at the default size, but the form doubles and the field doesn't.
    const [r] = detectControlTextNotResized(
      [text(1, 32), text(2, 16), text(4, 16), control(3, 16)],
      [text(1, 64), text(2, 32), text(4, 32), control(3, 16)],
      UA,
      {
        parentBefore: new Map([[3, 16]]),
        parentAfter: new Map([[3, 32]]),
        chars: new Map([
          [1, 10],
          [2, 34],
          [4, 13],
        ]),
      },
    );
    expect(r).toMatchObject({ before: { id: 3 }, growth: 1, pageGrowth: 2 });
  });

  it('reports a control pinned smaller than its parent while the page text grows', () => {
    const [r] = detectControlTextNotResized(
      [text(1, 16), control(3, 12)],
      [text(1, 32), control(3, 12)],
      UA,
      { parentBefore: new Map([[3, 16]]), parentAfter: new Map([[3, 32]]) },
    );
    expect(r).toMatchObject({ before: { id: 3 }, growth: 1 });
  });

  it('reports nothing when most of the page text, by characters, is in px', () => {
    // Three menu items in rem, two long paragraphs in px, a field pinned at 14px.
    const before = [
      text(1, 16),
      text(2, 16),
      text(4, 16),
      text(5, 16),
      text(6, 16),
      control(3, 14),
    ];
    const after = [text(1, 32), text(2, 32), text(4, 32), text(5, 16), text(6, 16), control(3, 14)];
    expect(detectControlTextNotResized(before, after, UA)).toHaveLength(1);
    const chars = new Map([
      [1, 4],
      [2, 5],
      [4, 7],
      [5, 300],
      [6, 250],
    ]);
    expect(detectControlTextNotResized(before, after, UA, { chars })).toEqual([]);
  });

  it('follows the parent only when the sizes match both before and after', () => {
    expect(followsParent(16, 16, 16, 16)).toBe(true);
    expect(followsParent(16, 16, 16.02, 15.99)).toBe(true);
    expect(followsParent(16, 16, 16, 32)).toBe(false);
    expect(followsParent(14, 14, 16, 16)).toBe(false);
    expect(followsParent(16, 16, undefined, 16)).toBe(false);
    expect(followsParent(16, 16, 16, undefined)).toBe(false);
  });

  it('ignores controls missing after the change', () => {
    expect(detectControlTextNotResized([text(1, 16), control(3, 14)], [text(1, 32)], UA)).toEqual(
      [],
    );
  });
});
