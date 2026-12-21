import {
  contentOutOfContainerRule,
  findOutOfContainer,
  insideShare,
  MIN_GAP,
  readingGap,
  type MovedText,
  type VisualBox,
} from './content-out-of-container.js';

const rect = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

/** Two product cards side by side; their text is read first. */
const cards: VisualBox[] = [
  { selector: '#card-1', rect: rect(0, 0, 300, 200), textLength: 80, readStart: 0, readEnd: 80 },
  {
    selector: '#card-2',
    rect: rect(320, 0, 300, 200),
    textLength: 80,
    readStart: 80,
    readEnd: 160,
  },
];

/** A "Sold out" badge drawn over the second card, rendered at the end of the page. */
const badge = (o: Partial<MovedText> = {}): MovedText => ({
  selector: '#badge',
  text: 'Sold out',
  rect: rect(520, 12, 80, 24),
  movedBy: 'position: absolute',
  readStart: 260,
  readEnd: 268,
  related: [],
  fieldBoxes: [],
  ...o,
});

describe('at/content-out-of-container', () => {
  it('has rule metadata', () => {
    expect(contentOutOfContainerRule.id).toBe('at/content-out-of-container');
    expect(contentOutOfContainerRule.wcag).toEqual(['1.3.2']);
    expect(contentOutOfContainerRule.tier).toBe('needs-review');
  });

  it('finds text drawn inside a box it is read far away from', () => {
    const [found, ...rest] = findOutOfContainer([badge()], cards);
    expect(rest).toEqual([]);
    expect(found?.box.selector).toBe('#card-2');
    expect(found?.gap).toBe(100);
    expect(found?.belongs).toBe(false);
  });

  it('says the text belongs there when code ties it to a field in the box', () => {
    const [found] = findOutOfContainer(
      [badge({ fieldBoxes: [1], fieldRelation: 'description' })],
      cards,
    );
    expect(found?.belongs).toBe(true);
  });

  it('leaves text inside its own box in the DOM alone', () => {
    expect(findOutOfContainer([badge({ related: [1], ownBox: 1 })], cards)).toEqual([]);
  });

  it('leaves text read right next to the box alone', () => {
    expect(findOutOfContainer([badge({ readStart: 160 + MIN_GAP - 1 })], cards)).toEqual([]);
    expect(findOutOfContainer([badge({ readStart: 70, readEnd: 78 })], cards)).toEqual([]);
  });

  it('leaves text that is not inside any box on screen alone', () => {
    expect(findOutOfContainer([badge({ rect: rect(700, 12, 80, 24) })], cards)).toEqual([]);
    // Half in, half out.
    expect(findOutOfContainer([badge({ rect: rect(580, 12, 80, 24) })], cards)).toEqual([]);
  });

  it('needs the box to be clearly bigger than the text, and to have text of its own', () => {
    const twin: VisualBox[] = [
      { selector: '#tag', rect: rect(510, 8, 100, 32), textLength: 10, readStart: 0, readEnd: 10 },
    ];
    expect(findOutOfContainer([badge()], twin)).toEqual([]);
    const empty: VisualBox[] = [{ ...cards[1]!, textLength: 0, readStart: 80, readEnd: 80 }];
    expect(findOutOfContainer([badge()], empty)).toEqual([]);
  });

  it('uses the smallest box that holds the text', () => {
    const nested: VisualBox[] = [
      ...cards,
      {
        selector: '#price',
        rect: rect(500, 0, 120, 60),
        textLength: 12,
        readStart: 140,
        readEnd: 152,
      },
    ];
    const [found] = findOutOfContainer([badge()], nested);
    expect(found?.box.selector).toBe('#price');
  });

  it('leaves text moved over another part of its own box alone, unless it labels a field there', () => {
    const card: VisualBox[] = [
      {
        selector: '#card',
        rect: rect(0, 0, 600, 400),
        textLength: 300,
        readStart: 0,
        readEnd: 300,
      },
      {
        selector: '#card-head',
        rect: rect(300, 0, 300, 100),
        textLength: 20,
        readStart: 0,
        readEnd: 20,
      },
    ];
    const moved = badge({
      rect: rect(400, 10, 80, 24),
      readStart: 290,
      readEnd: 298,
      related: [0],
      ownBox: 0,
    });
    expect(findOutOfContainer([moved], card)).toEqual([]);
    const tied = { ...moved, fieldBoxes: [1], fieldRelation: 'label' as const };
    expect(findOutOfContainer([tied], card)[0]?.belongs).toBe(true);
  });

  it('reports the outermost moved element once', () => {
    const outer = badge();
    const inner = badge({ selector: '#badge span', rect: rect(530, 14, 60, 20), movedParent: 0 });
    expect(findOutOfContainer([outer, inner], cards).map((f) => f.moved.selector)).toEqual([
      '#badge',
    ]);
  });
});

describe('insideShare and readingGap', () => {
  it('measures how much of a box lies inside another', () => {
    expect(insideShare(rect(10, 10, 10, 10), rect(0, 0, 100, 100))).toBe(1);
    expect(insideShare(rect(95, 0, 10, 10), rect(0, 0, 100, 100))).toBeCloseTo(0.6);
    expect(insideShare(rect(200, 0, 10, 10), rect(0, 0, 100, 100))).toBe(0);
    expect(insideShare(rect(0, 0, 0, 0), rect(0, 0, 100, 100))).toBe(0);
  });

  it('counts the characters read between two stretches', () => {
    expect(readingGap({ readStart: 100, readEnd: 110 }, { readStart: 0, readEnd: 40 })).toBe(60);
    expect(readingGap({ readStart: 0, readEnd: 10 }, { readStart: 30, readEnd: 40 })).toBe(20);
    expect(readingGap({ readStart: 0, readEnd: 50 }, { readStart: 10, readEnd: 20 })).toBe(0);
  });
});
