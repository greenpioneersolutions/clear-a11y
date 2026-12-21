import { inSequence, ordinalOf, sequenceBroken } from '../lib/sequence.js';
import {
  findReorderedContainers,
  visualOrder,
  visualOrderDiffers,
  visuallyBefore,
  type Reorder,
  type SpokenItem,
} from '../lib/spoken.js';
import { virtualFindings } from '../lib/virtual-checks.js';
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
  const ctx = {
    url: 'http://x/',
    state: 'default',
    viewport: { name: 'desktop', width: 1280, height: 800 },
  };
  const read = (items: SpokenItem[]) =>
    virtualFindings(ctx, { items, headings: [], landmarks: [], truncated: false }).filter(
      (f) => f.ruleId === 'at/reading-order',
    );
  const moved = (
    index: number,
    phrase: string,
    sel: string,
    rect: ReturnType<typeof r>,
    how: Partial<Reorder> = {},
  ): SpokenItem => ({
    index,
    phrase,
    selector: sel,
    text: true,
    rect,
    reorder: { container: '.steps', kind: 'float: right', item: sel, ...how },
  });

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

  it('reads a line right to left on a right-to-left page', () => {
    expect(visuallyBefore(r(60, 0, 50), r(0, 0, 50), 'rtl')).toBe(true);
    expect(visuallyBefore(r(0, 0, 50), r(60, 0, 50), 'rtl')).toBe(false);
    // Lines still go top to bottom.
    expect(visuallyBefore(r(0, 0, 50), r(60, 40, 50), 'rtl')).toBe(true);
    const line = [{ rect: r(120, 0, 50) }, { rect: r(60, 0, 50) }, { rect: r(0, 0, 50) }];
    expect(visualOrderDiffers(line, 'rtl')).toBe(false);
    expect(visualOrderDiffers(line, 'ltr')).toBe(true);
    expect(visualOrderDiffers([...line].reverse(), 'rtl')).toBe(true);
    expect(visualOrderDiffers([{ rect: r(0, 0) }], 'rtl')).toBe(false);
  });

  it('finds floats shown in reverse of the reading order (the GDS float page)', () => {
    // Three boxes floated right: the first in the DOM ends up at the right edge.
    const [c] = findReorderedContainers([
      moved(0, 'Moisturise', '#m', r(400, 0, 200)),
      moved(1, 'Exfoliate', '#e', r(200, 0, 200)),
      moved(2, 'Cleanse', '#c', r(0, 0, 200)),
    ]);
    expect(c?.kind).toBe('float: right');
    expect(c?.direction).toBe('ltr');
    expect(c?.visual.map((v) => v.phrase)).toEqual(['Cleanse', 'Exfoliate', 'Moisturise']);
  });

  it('accepts right floats on a right-to-left page, where right comes first', () => {
    const rtl = { direction: 'rtl' as const };
    expect(
      findReorderedContainers([
        moved(0, 'Moisturise', '#m', r(400, 0, 200), rtl),
        moved(1, 'Exfoliate', '#e', r(200, 0, 200), rtl),
        moved(2, 'Cleanse', '#c', r(0, 0, 200), rtl),
      ]),
    ).toEqual([]);
  });

  it('accepts floats and positioned boxes whose screen order matches the reading order', () => {
    expect(
      findReorderedContainers([
        moved(0, 'Cleanse', '#c', r(0, 0, 200), { kind: 'float: left' }),
        moved(1, 'Exfoliate', '#e', r(200, 0, 200), { kind: 'float: left' }),
      ]),
    ).toEqual([]);
    expect(
      findReorderedContainers([
        moved(0, 'Name', '#n', r(0, 0, 200), { kind: 'position: absolute' }),
        moved(1, 'Price', '#p', r(0, 40, 200), { kind: 'position: absolute' }),
      ]),
    ).toEqual([]);
  });

  it('names every cause found in one container', () => {
    const [c] = findReorderedContainers([
      moved(0, 'Total', '#t', r(0, 60), { kind: 'position: absolute' }),
      moved(1, 'Items', '#i', r(0, 0), { kind: 'transform: translate' }),
    ]);
    expect(c?.kind).toBe('position: absolute, transform: translate');
  });

  it('reads the place an item claims in a sequence', () => {
    expect(ordinalOf('Step 3: Drop the parcel')).toBe(3);
    expect(ordinalOf('step three')).toBe(3);
    expect(ordinalOf('2. Print the label')).toBe(2);
    expect(ordinalOf('2) Print')).toBe(2);
    expect(ordinalOf('4')).toBe(4);
    expect(ordinalOf('#5 Pick up')).toBe(5);
    expect(ordinalOf('1st place')).toBe(1);
    expect(ordinalOf('Second, rinse it')).toBe(2);
    expect(ordinalOf('Finally, dry it')).toBe(Infinity);
    expect(ordinalOf('2024 results')).toBeUndefined();
    expect(ordinalOf('1.5 litres of water')).toBeUndefined();
    expect(ordinalOf('2:30 pm')).toBeUndefined();
    expect(ordinalOf('Then rinse it')).toBeUndefined();
    expect(ordinalOf('Part of the plan')).toBeUndefined();
    expect(ordinalOf('')).toBeUndefined();
  });

  it('knows when numbered items are read out of sequence', () => {
    expect(sequenceBroken(['Step 3: Pay', 'Step 2: Address', 'Step 1: Basket'])).toBe(true);
    expect(sequenceBroken(['First, unplug it', 'Finally, rinse it', 'Second, wait'])).toBe(true);
    expect(sequenceBroken(['Step 1: Basket', 'Step 2: Address'])).toBe(false);
    // An item with no number, a shared number or a lone number with "Finally": a person decides.
    expect(sequenceBroken(['Step 3: Pay', 'Address', 'Step 1: Basket'])).toBe(false);
    expect(sequenceBroken(['1. Pay', '1. Basket'])).toBe(false);
    expect(sequenceBroken(['Finally, pay', '1. Basket'])).toBe(false);
    expect(inSequence(['1. Basket', '2. Address', 'Finally, pay'])).toBe(true);
    expect(inSequence(['2. Address', '1. Basket'])).toBe(false);
  });

  it('reads long and adversarial text quickly', () => {
    const long = `${'1'.repeat(50_000)}.${' '.repeat(50_000)}x`;
    const started = performance.now();
    expect(ordinalOf(long)).toBeUndefined();
    expect(sequenceBroken([long, `${'step '.repeat(20_000)}1`])).toBe(false);
    expect(performance.now() - started).toBeLessThan(200);
  });

  it('reports numbered steps read out of sequence as likely, with no question', () => {
    const [f] = read([
      item(0, 'Step 3: Pay', '#s3', r(0, 60)),
      item(1, 'Step 2: Address', '#s2', r(0, 30)),
      item(2, 'Step 1: Basket', '#s1', r(0, 0)),
    ]);
    expect(f?.tier).toBe('likely');
    expect(f?.question).toBeUndefined();
    expect(f?.evidence.data).toMatchObject({
      reorderedBy: 'flex-direction: column-reverse',
      spokenOrder: ['Step 3: Pay', 'Step 2: Address', 'Step 1: Basket'],
      visualOrder: ['Step 1: Basket', 'Step 2: Address', 'Step 3: Pay'],
    });
  });

  it('asks about reordered items that carry no numbers (the GDS float page)', () => {
    const [f] = read([
      moved(0, 'Moisturise', '#m', r(400, 0, 200)),
      moved(1, 'Exfoliate', '#e', r(200, 0, 200)),
      moved(2, 'Cleanse', '#c', r(0, 0, 200)),
    ]);
    expect(f?.tier).toBe('needs-review');
    expect(f?.target.selector).toBe('.steps');
    expect(f?.question).toMatch(/\?$/);
    expect(f?.evidence.data).toMatchObject({ reorderedBy: 'float: right', direction: 'ltr' });
  });

  it("records each item's box in reading order, for the numbers the report draws (#199)", () => {
    const [f] = read([
      moved(0, 'Moisturise', '#m', r(400.4, 0, 200, 20.6)),
      moved(1, 'Exfoliate', '#e', r(200, 0, 200)),
      moved(2, 'Cleanse', '#c', r(0, 0, 200)),
    ]);
    expect(f?.evidence.data?.['itemBoxes']).toEqual([
      { x: 400, y: 0, width: 200, height: 21 },
      { x: 200, y: 0, width: 200, height: 20 },
      { x: 0, y: 0, width: 200, height: 20 },
    ]);
  });
});
