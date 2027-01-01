import { onlyControls, orderMeaning, readsOn } from '../lib/order-meaning.js';
import { inSequence, ordinalOf, sequenceBroken } from '../lib/sequence.js';
import {
  findReorderedContainers,
  isDecorativeChild,
  movedOutOfPlace,
  saysWords,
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

  describe('whether the order changes the meaning (#199, #202)', () => {
    /** A stop inside a moved child: `text` for a run of text, otherwise an element's phrase. */
    const stop = (
      index: number,
      phrase: string,
      child: string,
      rect: ReturnType<typeof r>,
      how: Partial<Reorder> & { text?: boolean } = {},
    ): SpokenItem => {
      const { text = false, ...move } = how;
      return {
        index,
        phrase,
        selector: child,
        text,
        rect,
        reorder: { container: 'body > main > form', kind: 'grid placement', item: child, ...move },
      };
    };

    it('says nothing about form fields with their labels moved by grid placement (keyboard/focus-order-backward)', () => {
      // First name, Country (row 2), Last name (row 1, right), Continue: the order of the
      // fields is a Tab order question for engine-keyboard, not a change of meaning.
      const items = [
        stop(0, 'First name', '#first-name-field', r(0, 0, 200), { text: true }),
        stop(1, 'textbox, First name', '#first-name-field', r(0, 24, 200)),
        stop(2, 'Country', '#country-field', r(0, 80, 420), { text: true }),
        stop(
          3,
          'combobox, Country, Belgium, has popup listbox, not expanded',
          '#country-field',
          r(0, 104, 420),
        ),
        stop(
          4,
          'option, Belgium, not selected, position 1, set size 2',
          '#country-field',
          r(0, 104, 420),
        ),
        stop(5, 'Last name', '#last-name-field', r(220, 0, 200), { text: true }),
        stop(6, 'textbox, Last name', '#last-name-field', r(220, 24, 200)),
        stop(7, 'button, Continue', '#submit', r(0, 160, 100)),
      ];
      expect(findReorderedContainers(items)).toHaveLength(1);
      expect(read(items)).toEqual([]);
    });

    it.each([
      ['row-reverse', 'ltr', 'button, Continue', 'button, Back'],
      ['row-reverse on a right-to-left page', 'rtl', 'button, رجوع', 'button, متابعة'],
    ] as const)(
      'says nothing about buttons reversed with %s (keyboard/focus-order-row-reverse and -rtl)',
      (_, direction, first, second) => {
        const how = {
          container: 'body > main > form > div:nth-of-type(2)',
          kind: 'flex-direction: row-reverse',
          direction,
        };
        // Drawn against the line's direction: the first in the DOM is at the far end.
        const firstX = direction === 'rtl' ? 0 : 100;
        const secondX = direction === 'rtl' ? 100 : 0;
        const items = [
          stop(0, first, '#a', r(firstX, 0, 80), how),
          stop(1, second, '#b', r(secondX, 0, 80), how),
        ];
        expect(findReorderedContainers(items)).toHaveLength(1);
        expect(read(items)).toEqual([]);
      },
    );

    it('still reports numbered links read out of sequence', () => {
      const how = { kind: 'flex-direction: column-reverse' };
      const [f] = read([
        stop(0, 'link, Step 3: Pay', '#s3', r(0, 60), how),
        stop(1, 'link, Step 2: Address', '#s2', r(0, 30), how),
        stop(2, 'link, Step 1: Basket', '#s1', r(0, 0), how),
      ]);
      expect(f?.tier).toBe('likely');
      expect(f?.evidence.data?.['meaning']).toBe('numbered');
    });

    it('still asks about moved cards that have content of their own beside a button', () => {
      const how = { kind: 'order: 2' };
      const [f] = read([
        stop(0, 'heading, Desk lamp, level 3', '#lamp', r(200, 0, 180), how),
        stop(1, 'button, Add to basket', '#lamp', r(200, 40, 180), how),
        stop(2, 'heading, Floor lamp, level 3', '#floor', r(0, 0, 180), how),
        stop(3, 'button, Add to basket', '#floor', r(0, 40, 180), how),
      ]);
      expect(f?.tier).toBe('needs-review');
      expect(f?.evidence.data?.['meaning']).toBe('unclear');
      expect(f?.question).toMatch(/\?$/);
    });

    it('asks about a sentence the reading order splits (fixtures/site/at/reading-order-sentence.html)', () => {
      const how = { container: '#delivery-note', kind: 'order: 2, order: 1' };
      const [f] = read([
        stop(0, 'paragraph', '#end', r(0, 24, 400), how),
        stop(1, 'the parcel goes back to the depot.', '#end', r(0, 24, 400), {
          ...how,
          text: true,
        }),
        stop(2, 'paragraph', '#start', r(0, 0, 400), how),
        stop(3, 'If nobody is home to sign for it,', '#start', r(0, 0, 400), {
          ...how,
          text: true,
        }),
      ]);
      expect(f?.tier).toBe('needs-review');
      expect(f?.target.selector).toBe('#delivery-note');
      expect(f?.confidence).toBe(0.7);
      expect(f?.evidence.data).toMatchObject({
        meaning: 'continuation',
        from: 'If nobody is home to sign for it,',
        to: 'the parcel goes back to the depot.',
      });
      expect(f?.message).toContain('runs on into');
      expect(f?.question).toMatch(/\?$/);
    });

    it('asks about a hint read next to a different field than it is shown with', () => {
      const how = { container: '#card-form', kind: 'order: 1' };
      const [f] = read([
        stop(0, 'The last 3 digits on the back of your card.', '#hint', r(0, 120, 300), {
          ...how,
          text: true,
        }),
        stop(1, 'Card number', '#card-field', r(0, 0, 300), { ...how, text: true }),
        stop(2, 'textbox, Card number', '#card-field', r(0, 24, 300), how),
        stop(3, 'Security code', '#cvc-field', r(0, 60, 300), { ...how, text: true }),
        stop(4, 'textbox, Security code', '#cvc-field', r(0, 84, 300), how),
      ]);
      expect(f?.tier).toBe('needs-review');
      expect(f?.evidence.data).toMatchObject({
        meaning: 'text-among-fields',
        text: 'The last 3 digits on the back of your card.',
      });
      expect(f?.question).toMatch(/\?$/);
    });

    it('tells a control and its label from a child with content of its own', () => {
      const child = (...stops: Array<[string, boolean]>) => ({
        stops: stops.map(([phrase, text]) => ({ phrase, text })),
      });
      expect(onlyControls(child(['Email *', true], ['textbox, Email *, required', false]))).toBe(
        true,
      );
      expect(onlyControls(child(['link, Home', false], ['Home', true]))).toBe(true);
      expect(onlyControls(child(['paragraph', false], ['button, Back', false]))).toBe(true);
      // Text that is not part of a control's name, an image or a heading is content.
      expect(onlyControls(child(['Free returns', true], ['button, Buy', false]))).toBe(false);
      expect(onlyControls(child(['image, Lamp', false], ['button, Buy', false]))).toBe(false);
      expect(onlyControls(child(['heading, Lamp, level 3', false], ['link, Buy', false]))).toBe(
        false,
      );
      // No control at all.
      expect(onlyControls(child(['Moisturise', true]))).toBe(false);
      expect(onlyControls(child())).toBe(false);
    });

    it('knows when text runs on into the next item', () => {
      expect(readsOn('If nobody is home,', 'the parcel goes back')).toBe(true);
      expect(readsOn('Opening hours:', 'Monday to Friday')).toBe(true);
      expect(readsOn('Delivered by', 'our own drivers')).toBe(true);
      expect(readsOn('Cleanse', 'Exfoliate')).toBe(false);
      expect(readsOn('Ends Sunday.', 'half price on face creams')).toBe(false);
      expect(readsOn('Ready?', 'then press start')).toBe(false);
      expect(readsOn('', 'the rest')).toBe(false);
      expect(readsOn('Wait', '')).toBe(false);
    });

    it('reads a continuation only between items read apart', () => {
      const child = (item: string, phrase: string, y: number) => ({
        item,
        phrase,
        rect: r(0, y),
        stops: [{ phrase, text: true }],
      });
      const a = child('#a', 'If nobody is home,', 0);
      const b = child('#b', 'the parcel goes back.', 30);
      const c = child('#c', 'Ends Sunday.', 60);
      // Read a, b, then c shown first: the sentence a + b still holds.
      expect(orderMeaning({ spoken: [a, b, c], visual: [c, a, b] }).kind).toBe('unclear');
      expect(orderMeaning({ spoken: [b, c, a], visual: [a, b, c] }).kind).toBe('continuation');
    });

    it('reads long and adversarial phrases quickly', () => {
      const long = `${'a, '.repeat(30_000)}${'!'.repeat(30_000)}`;
      const started = performance.now();
      expect(readsOn(`${'word '.repeat(40_000)},`, `${'x'.repeat(50_000)}`)).toBe(true);
      expect(
        onlyControls({
          stops: [
            { phrase: long, text: true },
            { phrase: `button, ${long}`, text: false },
          ],
        }),
      ).toBe(true);
      expect(performance.now() - started).toBeLessThan(500);
    });
  });

  describe('a lone move among unmoved siblings (#199)', () => {
    const C = '#reset-steps';
    /** A stop in a child of `C`: moved by `kind` when given, otherwise an unmoved sibling. */
    const kid = (
      index: number,
      phrase: string,
      sel: string,
      rect: ReturnType<typeof r> | undefined,
      kind?: string,
      text = true,
    ): SpokenItem => ({
      index,
      phrase,
      selector: sel,
      text,
      ...(rect ? { rect } : {}),
      ...(kind
        ? { reorder: { container: C, item: sel, kind } }
        : { sibling: { container: C, item: sel } }),
    });
    const WARNING = 'Warning: a reset deletes your Wi-Fi name and password.';
    const steps = (top: number) => [
      kid(0, 'Find the reset hole on the back.', '#s1', r(0, top)),
      kid(1, 'Press and hold the reset button.', '#s2', r(0, top + 30)),
      kid(2, 'Sign in with the password on the label.', '#s3', r(0, top + 60)),
    ];

    it('compares an order: -1 child with the siblings it is drawn ahead of', () => {
      const items = [...steps(30), kid(3, WARNING, '#warn', r(0, 0), 'order: -1')];
      const [c, ...rest] = findReorderedContainers(items);
      expect(rest).toEqual([]);
      expect(c?.container).toBe(C);
      expect(c?.kind).toBe('order: -1');
      expect(c?.spoken.map((s) => s.item)).toEqual(['#s1', '#s2', '#s3', '#warn']);
      expect(c?.visual.map((s) => s.item)).toEqual(['#warn', '#s1', '#s2', '#s3']);
      expect(c?.spoken.filter((s) => s.sibling).map((s) => s.item)).toEqual(['#s1', '#s2', '#s3']);

      const [f, ...others] = read(items);
      expect(others).toEqual([]);
      expect(f?.tier).toBe('needs-review');
      expect(f?.target.selector).toBe(C);
      expect(f?.evidence.data).toMatchObject({
        reorderedBy: 'order: -1',
        meaning: 'unclear',
        spokenOrder: [
          'Find the reset hole on the back.',
          'Press and hold the reset button.',
          'Sign in with the password on the label.',
          WARNING,
        ],
        visualOrder: [
          WARNING,
          'Find the reset hole on the back.',
          'Press and hold the reset button.',
          'Sign in with the password on the label.',
        ],
      });
      expect(f?.question).toMatch(/\?$/);
    });

    it('finds a lone order: 1 or grid placement that draws the first child last', () => {
      for (const kind of ['order: 1', 'grid placement']) {
        const items = [kid(0, WARNING, '#warn', r(0, 90), kind), ...steps(0)];
        const [c] = findReorderedContainers(items);
        expect(c?.kind).toBe(kind);
        expect(c?.visual.map((s) => s.item)).toEqual(['#s1', '#s2', '#s3', '#warn']);
      }
    });

    it('finds a lone move along a line, in the line direction', () => {
      const line = (direction: 'ltr' | 'rtl', moveX: number) => [
        {
          ...kid(0, 'Desk lamp', '#title', r(100, 0, 80)),
          sibling: { container: C, item: '#title', direction },
        },
        {
          ...kid(1, 'Save 20%', '#badge', r(moveX, 0, 80)),
          reorder: { container: C, item: '#badge', kind: 'order: -1', direction },
        },
      ];
      expect(findReorderedContainers(line('ltr', 0))).toHaveLength(1);
      expect(findReorderedContainers(line('rtl', 0))).toEqual([]);
      expect(findReorderedContainers(line('rtl', 200))).toHaveLength(1);
    });

    it('accepts a lone move that keeps the relative order', () => {
      // order: 1 on the last child, which stays last; order: -1 on the first, which stays first.
      expect(
        findReorderedContainers([
          ...steps(0),
          kid(3, 'The reset takes a minute.', '#note', r(0, 90), 'order: 1'),
        ]),
      ).toEqual([]);
      expect(
        findReorderedContainers([kid(0, WARNING, '#warn', r(0, 0), 'order: -1'), ...steps(30)]),
      ).toEqual([]);
    });

    it('does not count unmoved siblings out of order among themselves', () => {
      const items = [
        kid(0, 'Find the reset hole on the back.', '#s1', r(0, 30)),
        kid(1, 'Press and hold the reset button.', '#s2', r(0, 0)),
        kid(2, 'The reset takes a minute.', '#note', r(0, 60), 'order: 1'),
      ];
      expect(findReorderedContainers(items)).toEqual([]);
    });

    it('leaves out decorative children, moved or not', () => {
      // An ornament drawn above the heading it decorates: nothing a reader takes in moves.
      expect(
        findReorderedContainers([
          kid(0, 'heading, Your router, level 2', '#h', r(0, 30), undefined, false),
          kid(1, 'Model R2, bought in 2025.', '#p', r(0, 60)),
          kid(2, '❦', '#ornament', r(0, 0), 'order: -1'),
        ]),
      ).toEqual([]);
      // A separator (a role with no name) moved to the top.
      expect(
        findReorderedContainers([
          ...steps(30),
          kid(3, 'separator', '#rule', r(0, 0), 'order: -1', false),
        ]),
      ).toEqual([]);
      // A moved warning drawn ahead of a bullet only: no sibling with content to compare with.
      expect(
        findReorderedContainers([
          kid(0, '•', '#bullet', r(0, 30)),
          kid(1, WARNING, '#warn', r(0, 0), 'order: -1'),
        ]),
      ).toEqual([]);
      expect(isDecorativeChild({ stops: [{ phrase: '— • ❦', text: true }] })).toBe(true);
      expect(isDecorativeChild({ stops: [{ phrase: 'paragraph', text: false }] })).toBe(true);
      expect(isDecorativeChild({ stops: [{ phrase: 'Step 1', text: true }] })).toBe(false);
      expect(isDecorativeChild({ stops: [{ phrase: '20%', text: true }] })).toBe(false);
      expect(isDecorativeChild({ stops: [{ phrase: 'image, Router', text: false }] })).toBe(false);
    });

    it('accepts a picture drawn above the heading that comes first in the DOM', () => {
      const items = [
        kid(0, 'heading, Desk lamp, level 3', '#h', r(0, 200), undefined, false),
        kid(1, 'A brass lamp with a long arm.', '#p', r(0, 230)),
        kid(2, 'image, Brass desk lamp', '#photo', r(0, 0, 100, 180), 'order: -1', false),
      ];
      expect(findReorderedContainers(items)).toEqual([]);
      expect(saysWords({ stops: [{ phrase: 'image, Brass desk lamp', text: false }] })).toBe(false);
      expect(saysWords({ stops: [{ phrase: 'heading, Steps, level 2', text: false }] })).toBe(true);
      expect(saysWords({ stops: [{ phrase: 'Save 20%', text: true }] })).toBe(true);
      expect(saysWords({ stops: [{ phrase: '❦', text: true }] })).toBe(false);
    });

    it('leaves out hidden siblings, and moved children that say nothing', () => {
      // The only sibling is hidden (no box): nothing to compare the moved warning with.
      expect(
        findReorderedContainers([
          kid(0, 'Hidden step', '#s1', undefined),
          kid(1, WARNING, '#warn', r(0, 0), 'order: -1'),
        ]),
      ).toEqual([]);
      // Only unmoved siblings are spoken (the moved child is hidden from screen readers).
      expect(
        findReorderedContainers([
          kid(0, 'Find the reset hole on the back.', '#s1', r(0, 30)),
          kid(1, 'Press and hold the reset button.', '#s2', r(0, 0)),
        ]),
      ).toEqual([]);
    });

    it('asks nothing when the only moved child is a control', () => {
      const items = [...steps(30), kid(3, 'button, Close', '#close', r(0, 0), 'order: -1', false)];
      expect(findReorderedContainers(items)).toHaveLength(1);
      expect(read(items)).toEqual([]);
    });

    it('reports a lone numbered step moved into sequence as likely', () => {
      const items = [
        kid(0, 'Step 2: Press and hold the reset button.', '#s2', r(0, 30)),
        kid(1, 'Step 3: Sign in again.', '#s3', r(0, 60)),
        kid(2, 'Step 1: Find the reset hole.', '#s1', r(0, 0), 'order: -1'),
      ];
      const [f] = read(items);
      expect(f?.tier).toBe('likely');
      expect(f?.evidence.data?.['meaning']).toBe('numbered');
    });

    it('counts a stop in the container that moves it and in the one it sits still in', () => {
      // #card is an unmoved child of #list, which draws #featured ahead of it; inside #card, a
      // badge is drawn ahead of the title. The badge's stop takes part in both containers.
      const items: SpokenItem[] = [
        {
          index: 0,
          phrase: 'Desk lamp',
          selector: '#title',
          text: true,
          rect: r(0, 130),
          sibling: { container: '#card', item: '#title' },
        },
        {
          index: 1,
          phrase: 'Save 20%',
          selector: '#badge',
          text: true,
          rect: r(0, 100),
          reorder: { container: '#card', item: '#badge', kind: 'order: -1' },
          sibling: { container: '#list', item: '#card' },
        },
        {
          index: 2,
          phrase: 'Featured: reading chair',
          selector: '#featured',
          text: true,
          rect: r(0, 0),
          reorder: { container: '#list', item: '#featured', kind: 'order: -1' },
        },
      ];
      const found = findReorderedContainers(items);
      expect(found.map((c) => c.container).sort()).toEqual(['#card', '#list']);
      const list = found.find((c) => c.container === '#list');
      expect(list?.spoken.map((s) => s.item)).toEqual(['#card', '#featured']);
      expect(list?.visual.map((s) => s.item)).toEqual(['#featured', '#card']);
    });

    it('handles a long list of siblings', () => {
      const many = Array.from({ length: 400 }, (_, i) =>
        kid(i, `Item ${i} text`, `#i${i}`, r(0, 30 + i * 30)),
      );
      const [c] = findReorderedContainers([
        ...many,
        kid(400, WARNING, '#warn', r(0, 0), 'order: -1'),
      ]);
      expect(c?.visual[0]?.item).toBe('#warn');
      expect(movedOutOfPlace(c!.spoken, c!.visual)).toBe(true);
    });
  });
});
