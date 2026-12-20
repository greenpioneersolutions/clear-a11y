import type { Box } from '../lib/geometry.js';
import {
  cutOffItems,
  reflowFixedCutOffRule,
  type FixedItem,
  type FixedMeasure,
} from './reflow-fixed-cut-off.js';

const VIEWPORT = { width: 320, height: 256 };
const box = (x: number, width: number, y = 200, height = 20): Box => ({ x, y, width, height });
const text = (b: Box, selector = '#t'): FixedItem => ({ selector, kind: 'text', box: b });
const control = (b: Box, selector = '#c'): FixedItem => ({ selector, kind: 'control', box: b });
const fixed = (root: Box, items: FixedItem[]): FixedMeasure => ({
  id: 1,
  selector: '#banner',
  box: root,
  items,
});

describe('visual/reflow-fixed-cut-off', () => {
  it('has rule metadata', () => {
    expect(reflowFixedCutOffRule.id).toBe('visual/reflow-fixed-cut-off');
    expect(reflowFixedCutOffRule.wcag).toEqual(['1.4.10']);
    expect(reflowFixedCutOffRule.tier).toBe('violation');
  });

  it('reports a line of text that runs past the right edge of a wide fixed banner', () => {
    const banner = fixed(box(0, 600, 196, 60), [text(box(16, 520))]);
    expect(cutOffItems(banner, VIEWPORT)).toEqual([
      expect.objectContaining({ selector: '#t', hidden: 216 }),
    ]);
  });

  it('reports a control wholly past the edge but inside the fixed element', () => {
    const banner = fixed(box(0, 600, 196, 60), [control(box(500, 80), '#accept')]);
    expect(cutOffItems(banner, VIEWPORT)).toEqual([
      expect.objectContaining({ selector: '#accept', hidden: 80 }),
    ]);
  });

  it('counts both edges of a centered panel wider than the screen', () => {
    const panel = fixed(box(-50, 420, 50, 150), [text(box(-40, 400, 80))]);
    expect(cutOffItems(panel, VIEWPORT)[0]?.hidden).toBe(80);
  });

  it('ignores a control with most of it still on screen', () => {
    const bar = fixed(box(0, 330, 0, 48), [control(box(280, 48, 0, 48))]);
    expect(cutOffItems(bar, VIEWPORT)).toEqual([]);
  });

  it('ignores a fixed element that fits, and sub-pixel overhang', () => {
    const bar = fixed(box(0, 320, 0, 48), [text(box(16, 288, 12)), text(box(16, 305.5, 30))]);
    expect(cutOffItems(bar, VIEWPORT)).toEqual([]);
  });

  it('ignores an off-canvas drawer waiting off screen', () => {
    const drawer = fixed(box(-300, 300, 0, 256), [
      text(box(-280, 200, 20)),
      control(box(-280, 80, 60)),
    ]);
    expect(cutOffItems(drawer, VIEWPORT)).toEqual([]);
  });

  it('ignores text moved far outside its own box on purpose (text-indent: -9999px)', () => {
    const header = fixed(box(0, 320, 0, 56), [text(box(-9983, 90, 18), '#logo')]);
    expect(cutOffItems(header, VIEWPORT)).toEqual([]);
  });

  it('ignores items below the viewport (content cut off vertically is a separate check)', () => {
    const tall = fixed(box(0, 600, 100, 400), [text(box(16, 520, 300))]);
    expect(cutOffItems(tall, VIEWPORT)).toEqual([]);
  });
});
