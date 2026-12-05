import {
  findReorderedContainers,
  visualOrder,
  visuallyBefore,
  type SpokenItem,
} from '../lib/spoken.js';
import { readingOrderRule } from './reading-order.js';

const r = (x: number, y: number, width = 100, height = 20) => ({ x, y, width, height });
const reorder = { container: '#steps', kind: 'flex-direction: column-reverse' };
const item = (index: number, phrase: string, sel: string, rect = r(0, 0)): SpokenItem => ({
  index,
  phrase,
  selector: sel,
  text: true,
  rect,
  reorder: { ...reorder, item: sel },
});

describe('at/reading-order', () => {
  it('has rule metadata and is never a violation', () => {
    expect(readingOrderRule.id).toBe('at/reading-order');
    expect(readingOrderRule.wcag).toEqual(['1.3.2']);
    expect(readingOrderRule.tier).toBe('needs-review');
  });

  it('orders boxes top to bottom, then left to right on one line', () => {
    expect(visuallyBefore(r(0, 0), r(0, 40))).toBe(true);
    expect(visuallyBefore(r(0, 40), r(0, 0))).toBe(false);
    expect(visuallyBefore(r(0, 0, 50), r(60, 2, 50))).toBe(true);
    expect(visuallyBefore(r(60, 2, 50), r(0, 0, 50))).toBe(false);
    expect(
      visualOrder([
        { rect: r(0, 40), n: 1 },
        { rect: r(0, 0), n: 2 },
      ]).map((x) => x.n),
    ).toEqual([2, 1]);
  });

  it('finds a container whose children are shown in reverse of the reading order', () => {
    const reversed = [
      item(0, 'Step 1: Basket', '#s1', r(0, 60)),
      item(1, 'Step 2: Address', '#s2', r(0, 30)),
      item(2, 'Step 3: Pay', '#s3', r(0, 0)),
    ];
    const [c] = findReorderedContainers(reversed);
    expect(c?.container).toBe('#steps');
    expect(c?.spoken.map((s) => s.item)).toEqual(['#s1', '#s2', '#s3']);
    expect(c?.visual.map((s) => s.item)).toEqual(['#s3', '#s2', '#s1']);
  });

  it('accepts a moved group whose screen order still matches the reading order', () => {
    const items = [
      item(0, 'Step 1: Basket', '#s1', r(0, 0)),
      item(1, 'Step 2: Address', '#s2', r(0, 30)),
    ];
    expect(findReorderedContainers(items)).toEqual([]);
  });

  it('ignores items that CSS does not move, hidden items and single items', () => {
    expect(findReorderedContainers([{ index: 0, phrase: 'Hello', rect: r(0, 0) }])).toEqual([]);
    expect(
      findReorderedContainers([
        item(0, 'Only', '#a', r(0, 30)),
        { ...item(1, 'Hidden', '#b'), rect: undefined },
      ]),
    ).toEqual([]);
    expect(
      findReorderedContainers([
        item(0, 'Text', '#a', r(0, 30)),
        item(1, 'More text', '#a', r(0, 0)),
      ]),
    ).toEqual([]);
  });
});
