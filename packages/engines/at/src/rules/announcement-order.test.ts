import { partsOutOfOrder } from '../lib/spoken.js';
import { virtualFindings } from '../lib/virtual-checks.js';
import { announcementOrderRule } from './announcement-order.js';

const r = (x: number, y: number) => ({ x, y, width: 40, height: 20 });

describe('at/announcement-order', () => {
  it('has rule metadata', () => {
    expect(announcementOrderRule.id).toBe('at/announcement-order');
    expect(announcementOrderRule.wcag).toEqual(['1.3.2']);
    expect(announcementOrderRule.tier).toBe('likely');
  });

  it('detects name pieces read in a different order than shown', () => {
    expect(
      partsOutOfOrder([
        { text: 'Qty 2', rect: r(60, 0) },
        { text: 'Lamp', rect: r(0, 0) },
      ]),
    ).toBe(true);
  });

  it('accepts pieces read in visual order, and single pieces', () => {
    expect(
      partsOutOfOrder([
        { text: 'Lamp', rect: r(0, 0) },
        { text: 'Qty 2', rect: r(60, 0) },
      ]),
    ).toBe(false);
    expect(partsOutOfOrder([{ text: 'Lamp', rect: r(0, 0) }])).toBe(false);
  });

  it("records each piece's box in the order the name uses, for the numbers the report draws (#199)", () => {
    const [f] = virtualFindings(
      {
        url: 'http://x/',
        state: 'default',
        viewport: { name: 'desktop', width: 1280, height: 800 },
      },
      {
        items: [
          {
            index: 0,
            phrase: 'link, Lamp Qty 2',
            selector: '#deal',
            nameParts: [
              { text: 'Lamp', rect: r(60, 0) },
              { text: 'Qty 2', rect: r(0, 0) },
            ],
          },
        ],
        headings: [],
        landmarks: [],
        truncated: false,
      },
    ).filter((x) => x.ruleId === 'at/announcement-order');
    expect(f?.evidence.data).toMatchObject({
      spokenParts: ['Lamp', 'Qty 2'],
      visualParts: ['Qty 2', 'Lamp'],
      itemBoxes: [r(60, 0), r(0, 0)],
    });
  });
});
