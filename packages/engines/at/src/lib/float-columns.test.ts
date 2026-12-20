import {
  beside,
  columnsOf,
  findFloatColumnBreaks,
  headsOver,
  MAX_GAP,
  sameColumn,
  type FloatCell,
} from './float-columns.js';

const r = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

const STORY_HEAT =
  "After three years of study, city scientists agree that last summer's heat wave was caused by a long spell of hot air from the south.";
const STORY_VIOLIN =
  'The thief who took a rare violin from the town museum was sentenced on Monday. The violin was found in his garden shed, unharmed.';

const cell = (
  selector: string,
  text: string,
  rect: ReturnType<typeof r>,
  more: Partial<FloatCell> = {},
): FloatCell => ({
  selector,
  row: '#news-stories',
  section: 'main',
  rect,
  text,
  heading: false,
  content: true,
  size: 16,
  weight: 400,
  direction: 'ltr',
  ...more,
});

/** fixtures/site/at/reading-order-float-columns.html: h2 left, h2 right, p left, p right. */
const seeded = (): FloatCell[] => [
  cell('#headline-heat', 'Heat wave linked to hot weather', r(16, 80, 353, 32), {
    heading: true,
    size: 20,
    weight: 700,
  }),
  cell('#headline-violin', 'Man gets nine months for stealing a violin', r(399, 80, 353, 62), {
    heading: true,
    size: 20,
    weight: 700,
  }),
  cell('#story-heat', STORY_HEAT, r(16, 128, 353, 96)),
  cell('#story-violin', STORY_VIOLIN, r(399, 158, 353, 96)),
];

describe('float columns read row by row (at/reading-order, F1)', () => {
  it('finds the seeded page: each headline is read before the other column, then its story', () => {
    const [found, ...rest] = findFloatColumnBreaks(seeded());
    expect(rest).toEqual([]);
    expect(found!.selector).toBe('#news-stories');
    expect(found!.columns.map((c) => c.map((x) => x.selector))).toEqual([
      ['#headline-heat', '#story-heat'],
      ['#headline-violin', '#story-violin'],
    ]);
    const first = found!.breaks[0]!;
    expect(first.heading.selector).toBe('#headline-heat');
    expect(first.content.selector).toBe('#story-heat');
    expect(first.between.map((b) => b.selector)).toEqual(['#headline-violin']);
  });

  it('stays silent on the correct pattern: each story floated whole, headline and text together', () => {
    const ok = [
      cell('#article-heat', `Heat wave linked to hot weather ${STORY_HEAT}`, r(16, 80, 353, 160), {
        size: 20,
        weight: 700,
      }),
      cell(
        '#article-violin',
        `Man gets nine months for stealing a violin ${STORY_VIOLIN}`,
        r(399, 80, 353, 190),
        { size: 20, weight: 700 },
      ),
    ];
    expect(findFloatColumnBreaks(ok)).toEqual([]);
  });

  it('stays silent when each column is written in order: headline, story, then the next column', () => {
    const [hh, hv, sh, sv] = seeded();
    expect(findFloatColumnBreaks([hh!, sh!, hv!, sv!])).toEqual([]);
  });

  it('finds the BAD news page: rows in sibling wrappers, headlines only styled large', () => {
    // <p class=headline> at 24px in one row wrapper, the stories at 15px in the next.
    const bad = [
      cell(
        '#main > div:nth-of-type(1) > div:nth-of-type(1)',
        'Heat wave linked to temperatures',
        r(180, 60, 300, 30),
        {
          row: '#main > div:nth-of-type(1)',
          section: '#main',
          size: 24,
        },
      ),
      cell(
        '#main > div:nth-of-type(1) > div:nth-of-type(2)',
        'Man Gets Nine Months in Violin Case',
        r(495, 60, 300, 60),
        {
          row: '#main > div:nth-of-type(1)',
          section: '#main',
          size: 24,
        },
      ),
      cell('#main > div:nth-of-type(2) > div:nth-of-type(1)', STORY_HEAT, r(180, 121, 300, 200), {
        row: '#main > div:nth-of-type(2)',
        section: '#main',
        size: 15,
      }),
      cell('#main > div:nth-of-type(2) > div:nth-of-type(2)', STORY_VIOLIN, r(495, 121, 300, 220), {
        row: '#main > div:nth-of-type(2)',
        section: '#main',
        size: 15,
      }),
    ];
    const [found] = findFloatColumnBreaks(bad);
    expect(found?.selector).toBe('#main');
    expect(found?.breaks[0]?.heading.text).toBe('Heat wave linked to temperatures');
  });

  it('finds the BAD home page: bold link headlines over a row of images over the stories', () => {
    const headline = (i: number, text: string) =>
      cell(`.newsheadline:nth-of-type(${i})`, text, r(180 + (i - 1) * 145, 100, 128, 44), {
        row: '.newsbar:nth-of-type(1)',
        section: '#content',
        content: false,
        weight: 700,
        size: 15,
      });
    const story = (i: number, text: string) =>
      cell(`.story:nth-of-type(${i})`, text, r(180 + (i - 1) * 145, 290, 128, 160), {
        row: '.newsbar:nth-of-type(3)',
        section: '#content',
        size: 15,
      });
    const home = [
      headline(1, 'Heat wave linked to temperatures'),
      headline(2, 'Man Gets Nine Months in Violin Case'),
      headline(3, 'Lack of brains hinders research'),
      // The image row between them has no text, so it isn't read in.
      story(1, STORY_HEAT),
      story(2, STORY_VIOLIN),
      story(
        3,
        'Brain donations: huge drop off in brain donations due to the great success of the policy',
      ),
    ];
    const [found] = findFloatColumnBreaks(home);
    expect(found?.selector).toBe('#content');
    expect(found?.columns).toHaveLength(3);
    // The last headline is read just before the first story, which is not beside it.
    expect(found?.breaks.map((b) => b.heading.text)).toEqual([
      'Heat wave linked to temperatures',
      'Man Gets Nine Months in Violin Case',
    ]);
  });

  it('stays silent on a grid of alike cards floated row by row', () => {
    const card = (i: number, x: number, y: number) =>
      cell(
        `.card:nth-of-type(${i})`,
        `Product ${i} A sturdy lamp for reading at night`,
        r(x, y, 300, 200),
        {
          size: 18,
          weight: 700,
        },
      );
    expect(
      findFloatColumnBreaks([card(1, 0, 0), card(2, 320, 0), card(3, 0, 220), card(4, 320, 220)]),
    ).toEqual([]);
  });

  it('stays silent on short menu items floated in two rows', () => {
    const item = (i: number, x: number, y: number) =>
      cell(`li:nth-of-type(${i})`, `Menu item ${i}`, r(x, y, 120, 30), {
        content: false,
        weight: 700,
      });
    expect(
      findFloatColumnBreaks([item(1, 0, 0), item(2, 130, 0), item(3, 0, 40), item(4, 130, 40)]),
    ).toEqual([]);
  });

  it('leaves out boxes as wide as the section, and text far below the heading', () => {
    const [hh, hv, sh, sv] = seeded();
    const wide = cell(
      '#banner',
      'Read all about it in the weekend paper, out on Saturday',
      r(16, 0, 736, 40),
    );
    const found = findFloatColumnBreaks([wide, hh!, hv!, sh!, sv!]);
    expect(found[0]?.cells.map((c) => c.selector)).not.toContain('#banner');
    const far = (c: FloatCell) => ({ ...c, rect: { ...c.rect, y: c.rect.y + MAX_GAP + 100 } });
    expect(findFloatColumnBreaks([hh!, hv!, far(sh!), far(sv!)])).toEqual([]);
  });

  it('needs at least one box beside the heading to be read in between', () => {
    const [hh, , sh] = seeded();
    // The box read in between sits in another column, but far below the heading's row.
    const other = cell('#aside', STORY_VIOLIN, r(399, 400, 353, 96));
    expect(findFloatColumnBreaks([hh!, other, sh!])).toEqual([]);
  });

  it('orders columns right to left on a right-to-left page', () => {
    const rtl = seeded().map((c) => ({ ...c, direction: 'rtl' as const }));
    expect(columnsOf(rtl).map((c) => c[0]!.selector)).toEqual([
      '#headline-violin',
      '#headline-heat',
    ]);
  });

  it('compares boxes by geometry', () => {
    expect(sameColumn(r(0, 0, 100, 20), r(10, 40, 100, 20))).toBe(true);
    expect(sameColumn(r(0, 0, 100, 20), r(120, 0, 100, 20))).toBe(false);
    expect(beside(r(0, 0, 100, 20), r(120, 5, 100, 20))).toBe(true);
    expect(beside(r(0, 0, 100, 20), r(120, 40, 100, 20))).toBe(false);
    expect(beside(r(0, 0, 100, 20), r(10, 0, 100, 20))).toBe(false);
  });

  it('reads a heading from markup, weight or size, never from a sentence or a caption', () => {
    const body = cell('#p', STORY_HEAT, r(0, 40, 300, 100));
    const h = (text: string, more: Partial<FloatCell>) => cell('#h', text, r(0, 0, 300, 30), more);
    expect(headsOver(h('Heat wave', { heading: true }), body)).toBe(true);
    expect(headsOver(h('Heat wave', { weight: 700 }), body)).toBe(true);
    expect(headsOver(h('Heat wave', { size: 24 }), body)).toBe(true);
    expect(headsOver(h('Heat wave', {}), body)).toBe(false);
    expect(headsOver(h('It was hot.', { weight: 700 }), body)).toBe(false);
    expect(headsOver(h('Heat wave', { weight: 700 }), { ...body, text: 'Photo: J. Doe' })).toBe(
      false,
    );
    expect(headsOver(h('Heat wave', { heading: true }), { ...body, heading: true })).toBe(false);
    expect(headsOver(h('Heat wave', { weight: 700 }), { ...body, content: false })).toBe(false);
  });

  it('stays fast on a page of many floats', () => {
    const many = Array.from({ length: 300 }, (_, i) =>
      cell(`#c${i}`, 'x '.repeat(200).trim(), r((i % 3) * 200, Math.floor(i / 3) * 50, 180, 40)),
    );
    const start = Date.now();
    findFloatColumnBreaks(many);
    expect(Date.now() - start).toBeLessThan(1000);
  });
});
