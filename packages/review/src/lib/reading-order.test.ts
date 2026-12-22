import type { Finding } from '@clear-a11y/core';
import { toOverlayItem } from './live.js';
import { MAX_ORDER_BOXES, readingOrderView } from './reading-order.js';
import { finding } from '../../test/data.js';

const box = (x: number, y: number, width = 120, height = 40) => ({ x, y, width, height });

/** An `at/reading-order` question with three items read in another order than shown. */
const reordered = (data: Record<string, unknown>): Finding =>
  finding({
    ruleId: 'at/reading-order',
    wcag: ['1.3.2'],
    tier: 'needs-review',
    engine: 'engine-at',
    selector: '.steps',
    message: 'A screen reader reads these items as "Pay", "Ship", "Review".',
    question: 'Does reading these items in the order "Pay", "Ship", "Review" change their meaning?',
    evidence: { data },
  });

describe('the reading-order view (#199 item 6)', () => {
  it('numbers each item in the order a screen reader reads it, in page CSS px', () => {
    const f = reordered({
      spokenOrder: ['Pay', 'Ship', 'Review'],
      visualOrder: ['Review', 'Ship', 'Pay'],
      itemBoxes: [box(400.4, 1200), box(200, 1200.6), box(0, 1200)],
    });
    expect(readingOrderView(f)).toEqual({
      kind: 'reading',
      boxes: [
        { n: 1, x: 400, y: 1200, width: 120, height: 40 },
        { n: 2, x: 200, y: 1201, width: 120, height: 40 },
        { n: 3, x: 0, y: 1200, width: 120, height: 40 },
      ],
      text: '3 items are numbered on the page in the order a screen reader reads them, at the places the scan saw them.',
    });
  });

  it('words the numbers for the pieces of a name and for table cells', () => {
    const name = reordered({
      spokenParts: ['Price', '42 euros'],
      visualParts: ['42 euros', 'Price'],
      itemBoxes: [box(10, 10), box(0, 10)],
    });
    expect(readingOrderView(name)?.text).toBe(
      "2 pieces of the control's name are numbered on the page in the order a screen reader announces them, at the places the scan saw them.",
    );
    const table = reordered({
      linearReading: ['Step 1', 'Step 3', 'Step 2', 'Step 4'],
      itemBoxes: [box(0, 0), box(200, 0), box(0, 50), box(200, 50)],
    });
    expect(readingOrderView(table)).toMatchObject({ kind: 'table' });
    expect(readingOrderView(table)?.text).toMatch(/^4 cells are numbered .* row by row, /);
  });

  it('draws nothing without usable boxes that line up with the reading order', () => {
    const orders = { spokenOrder: ['A', 'B'], visualOrder: ['B', 'A'] };
    expect(readingOrderView(reordered(orders))).toBeUndefined();
    expect(readingOrderView(reordered({ ...orders, itemBoxes: [box(0, 0)] }))).toBeUndefined();
    expect(
      readingOrderView(reordered({ ...orders, itemBoxes: [box(0, 0), box(0, 0, 0, 10)] })),
    ).toBeUndefined();
    expect(
      readingOrderView(reordered({ ...orders, itemBoxes: [box(0, 0), { x: '1', y: 0 }] })),
    ).toBeUndefined();
    expect(
      readingOrderView(reordered({ ...orders, itemBoxes: [box(0, 0), box(Number.NaN, 0)] })),
    ).toBeUndefined();
    // More boxes than items read: they no longer match item for item.
    expect(
      readingOrderView(reordered({ ...orders, itemBoxes: [box(0, 0), box(1, 0), box(2, 0)] })),
    ).toBeUndefined();
    expect(readingOrderView(reordered({ ...orders, itemBoxes: 'boxes' }))).toBeUndefined();
  });

  it('draws at most 30 numbers', () => {
    const words = Array.from({ length: 50 }, (_, i) => `Item ${i}`);
    const f = reordered({
      spokenOrder: words,
      visualOrder: [...words].reverse(),
      itemBoxes: words.map((_, i) => box(0, i * 50)),
    });
    const view = readingOrderView(f);
    expect(view?.boxes).toHaveLength(MAX_ORDER_BOXES);
    expect(view?.boxes.at(-1)?.n).toBe(MAX_ORDER_BOXES);
  });

  it('is sent to the overlay with the finding, and left out for other findings', () => {
    const f = reordered({
      spokenOrder: ['Pay', 'Ship'],
      visualOrder: ['Ship', 'Pay'],
      itemBoxes: [box(200, 10), box(0, 10)],
    });
    const shown = toOverlayItem({ finding: f }, 1, 2, 2);
    expect(shown.readingOrder).toEqual({
      boxes: [
        { n: 1, x: 200, y: 10, width: 120, height: 40 },
        { n: 2, x: 0, y: 10, width: 120, height: 40 },
      ],
      text: '2 items are numbered on the page in the order a screen reader reads them, at the places the scan saw them.',
    });
    expect(toOverlayItem({ finding: finding() }, 2, 2, 1).readingOrder).toBeUndefined();
  });
});
