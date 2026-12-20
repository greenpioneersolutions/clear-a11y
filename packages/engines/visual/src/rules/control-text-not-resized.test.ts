import type { FontMeasure } from '../lib/text-size.js';
import {
  controlTextNotResizedRule,
  detectControlTextNotResized,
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

  it('ignores controls missing after the change', () => {
    expect(detectControlTextNotResized([text(1, 16), control(3, 14)], [text(1, 32)], UA)).toEqual(
      [],
    );
  });
});
