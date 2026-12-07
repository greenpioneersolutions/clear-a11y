import { describe, expect, it } from 'vitest';
import type { FocusStop } from '@clear-a11y/core';
import { badgePosition, layoutStops, type Box } from './layout.js';

const box = (x: number, y: number, width = 10, height = 10): Box => ({ x, y, width, height });
const boxes: Record<string, Box> = { a: box(0, 0), b: box(100, 0), c: box(100, 100) };
const resolve = (s: string) => boxes[s];

describe('layoutStops', () => {
  it('makes one segment from two stops, centre to centre', () => {
    const out = layoutStops(
      [
        { index: 0, selector: 'a' },
        { index: 1, selector: 'b' },
      ],
      resolve,
    );
    expect(out.stops).toHaveLength(2);
    expect(out.segments).toEqual([{ from: { x: 5, y: 5 }, to: { x: 105, y: 5 }, backward: false }]);
    expect(out.missing).toBe(0);
  });

  it('marks a segment backward from the destination stop', () => {
    const stops: FocusStop[] = [
      { index: 0, selector: 'b' },
      { index: 1, selector: 'a', backward: true },
      { index: 2, selector: 'c' },
    ];
    const out = layoutStops(stops, resolve);
    expect(out.segments.map((s) => s.backward)).toEqual([true, false]);
  });

  it('skips unresolvable stops, counts them and joins the rest', () => {
    const out = layoutStops(
      [
        { index: 0, selector: 'a' },
        { index: 1, selector: 'gone' },
        { index: 2, selector: 'c' },
      ],
      resolve,
    );
    expect(out.missing).toBe(1);
    expect(out.stops.map((s) => s.index)).toEqual([0, 2]);
    expect(out.segments).toHaveLength(1);
    expect(out.segments[0]?.to).toEqual({ x: 105, y: 105 });
  });

  it('falls back to the recorded rect', () => {
    const out = layoutStops([{ index: 0, selector: 'gone', rect: box(20, 30, 4, 6) }], resolve);
    expect(out.missing).toBe(0);
    expect(out.stops[0]?.box).toEqual(box(20, 30, 4, 6));
  });

  it('uses 1-based labels', () => {
    const out = layoutStops(
      [
        { index: 0, selector: 'a' },
        { index: 4, selector: 'b' },
      ],
      resolve,
    );
    expect(out.stops.map((s) => s.label)).toEqual(['1', '5']);
  });

  it('returns nothing drawn when no stop resolves', () => {
    const out = layoutStops([{ index: 0, selector: 'gone' }], resolve);
    expect(out).toEqual({ stops: [], segments: [], missing: 1 });
  });
});

describe('badgePosition', () => {
  it('clamps negatives to zero', () => {
    expect(badgePosition(box(-5, -8))).toEqual({ x: 0, y: 0 });
  });
  it('keeps positive corners', () => {
    expect(badgePosition(box(12, 34))).toEqual({ x: 12, y: 34 });
  });
});
