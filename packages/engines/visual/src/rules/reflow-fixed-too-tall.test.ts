import type { Box } from '../lib/geometry.js';
import type { FixedItem } from './reflow-fixed-cut-off.js';
import {
  REFLOW_FIXED_TOO_TALL_QUESTION,
  reflowFixedTooTallRule,
  tallFixedCutOff,
  tallFixedTier,
  type TallFixedMeasure,
} from './reflow-fixed-too-tall.js';

const VIEWPORT = { width: 320, height: 256 };
const box = (y: number, height: number, x = 16, width = 280): Box => ({ x, y, width, height });
const text = (b: Box, selector = '#t'): FixedItem => ({ selector, kind: 'text', box: b });
const control = (b: Box, selector = '#c'): FixedItem => ({ selector, kind: 'control', box: b });
const fixed = (
  root: Box,
  items: FixedItem[],
  scrollers: TallFixedMeasure['scrollers'] = [],
): TallFixedMeasure => ({ id: 1, selector: '#dialog', box: root, items, scrollers });

describe('visual/reflow-fixed-too-tall', () => {
  it('has rule metadata', () => {
    expect(reflowFixedTooTallRule.id).toBe('visual/reflow-fixed-too-tall');
    expect(reflowFixedTooTallRule.wcag).toEqual(['1.4.10']);
    expect(reflowFixedTooTallRule.tier).toBe('violation');
  });

  it('reports the buttons of a centered dialog that run off the bottom of a 256px screen', () => {
    const dialog = fixed(box(-60, 380, 0, 320), [
      text(box(-40, 24), '#dialog-title'),
      text(box(100, 24), '#dialog p'),
      control(box(290, 44), '#confirm'),
    ]);
    const r = tallFixedCutOff(dialog, VIEWPORT);
    expect(r.items.map((i) => [i.selector, i.hidden])).toEqual([
      ['#dialog-title', 24],
      ['#confirm', 44],
    ]);
    expect(tallFixedTier(r, false)).toBe('violation');
  });

  it('counts a line cut by the bottom edge, but not a pixel of line-height slack', () => {
    const banner = fixed(box(150, 120), [text(box(240, 24), '#cut'), text(box(234, 24), '#ok')]);
    expect(tallFixedCutOff(banner, VIEWPORT).items.map((i) => i.selector)).toEqual(['#cut']);
  });

  it('ignores a control with most of it still on screen', () => {
    const bar = fixed(box(200, 70), [control(box(220, 44))]);
    expect(tallFixedCutOff(bar, VIEWPORT).items).toEqual([]);
  });

  it('ignores a drawer or sheet entirely off screen', () => {
    const sheet = fixed(box(256, 300), [text(box(280, 24)), control(box(320, 44))]);
    expect(tallFixedCutOff(sheet, VIEWPORT)).toEqual({ items: [], scrollers: [] });
  });

  it('leaves items past the left or right edge to visual/reflow-fixed-cut-off', () => {
    const panel = fixed(box(0, 400, 0, 320), [text(box(300, 24, 400, 100))]);
    expect(tallFixedCutOff(panel, VIEWPORT).items).toEqual([]);
  });

  it('ignores text moved far outside its own box on purpose', () => {
    const header = fixed(box(0, 60), [text(box(-9999, 24))]);
    expect(tallFixedCutOff(header, VIEWPORT).items).toEqual([]);
  });

  it('does not report a dialog whose content scrolls inside the screen', () => {
    // Padding and border run past the edges; the content edge stays inside.
    const dialog = fixed(box(-18, 292), [], [{ selector: '#dialog', top: 0, bottom: 256 }]);
    const r = tallFixedCutOff(dialog, VIEWPORT);
    expect(r).toEqual({ items: [], scrollers: [] });
    expect(tallFixedTier(r, false)).toBeUndefined();
  });

  it('asks about a scrolling box that itself runs past the bottom', () => {
    const drawer = fixed(
      box(40, 400),
      [text(box(48, 24))],
      [{ selector: '#drawer-list', top: 80, bottom: 420 }],
    );
    const r = tallFixedCutOff(drawer, VIEWPORT);
    expect(r.items).toEqual([]);
    expect(r.scrollers).toEqual([{ selector: '#drawer-list', hidden: 164 }]);
    expect(tallFixedTier(r, false)).toBe('needs-review');
  });

  it('asks instead of failing when the element is cut off at the page size too', () => {
    const peek = fixed(box(180, 300), [control(box(300, 44))]);
    const r = tallFixedCutOff(peek, VIEWPORT);
    expect(r.items).toHaveLength(1);
    expect(tallFixedTier(r, true)).toBe('needs-review');
  });

  it('puts the question last', () => {
    expect(REFLOW_FIXED_TOO_TALL_QUESTION.trim().endsWith('?')).toBe(true);
  });
});
