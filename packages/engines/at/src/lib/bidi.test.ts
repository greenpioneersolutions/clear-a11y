import { bidiClass, drawn, resolveLevels, visualOrder, visualRuns } from './bidi.js';

const cps = (s: string) => Array.from(s);
const cls = (s: string) => cps(s).map((c) => bidiClass(c.codePointAt(0)!));

describe('bidiClass', () => {
  it('classes letters, digits, separators and marks', () => {
    expect(cls('a')).toEqual(['L']);
    expect(cls('ש')).toEqual(['R']);
    expect(cls('م')).toEqual(['AL']);
    expect(cls('1')).toEqual(['EN']);
    expect(cls('٣')).toEqual(['AN']);
    expect(cls('۳')).toEqual(['EN']);
    expect(cls('+-')).toEqual(['ES', 'ES']);
    expect(cls('$%#')).toEqual(['ET', 'ET', 'ET']);
    expect(cls(',.:/')).toEqual(['CS', 'CS', 'CS', 'CS']);
    expect(cls(' ')).toEqual(['WS']);
    expect(cls('!?"()')).toEqual(['ON', 'ON', 'ON', 'ON', 'ON']);
    expect(cls('\t\n')).toEqual(['S', 'B']);
    expect(cls('\u05b4')).toEqual(['NSM']); // Hebrew point hiriq
    expect(cls('\u064e')).toEqual(['NSM']); // Arabic fatha
  });

  it('classes the direction marks and the explicit controls', () => {
    expect(cls('\u200e\u200f\u061c')).toEqual(['L', 'R', 'AL']);
    expect(cls('\u202b\u202c\u2067\u2069')).toEqual(['X', 'X', 'X', 'X']);
    expect(cls('\u200b\ufeff\u00ad')).toEqual(['BN', 'BN', 'BN']);
  });
});

describe('resolveLevels and visualOrder', () => {
  it('keeps left-to-right text in order', () => {
    expect(resolveLevels(cps('abc'), 0)).toEqual([0, 0, 0]);
    expect(visualOrder([0, 0, 0])).toEqual([0, 1, 2]);
  });

  it('draws right-to-left letters from right to left', () => {
    expect(resolveLevels(cps('אבג'), 0)).toEqual([1, 1, 1]);
    expect(visualOrder([1, 1, 1])).toEqual([2, 1, 0]);
  });

  it('gives punctuation after right-to-left text the page direction (the H34 problem)', () => {
    // On a left-to-right page the "!" joins the left-to-right side: it is drawn to the right.
    expect(resolveLevels(cps('שלום!'), 0)).toEqual([1, 1, 1, 1, 0]);
    expect(drawn(cps('שלום!'), [1, 1, 1, 1, 0])).toBe('םולש!');
    // Right to left, it ends the sentence on the left.
    expect(resolveLevels(cps('שלום!'), 1)).toEqual([1, 1, 1, 1, 1]);
    expect(drawn(cps('שלום!'), [1, 1, 1, 1, 1])).toBe('!םולש');
    // A right-to-left mark after it keeps it with the Hebrew.
    expect(resolveLevels(cps('שלום!\u200f'), 0)).toEqual([1, 1, 1, 1, 1, 1]);
  });

  it('keeps numbers inside right-to-left text left to right', () => {
    // R WS EN: the space takes R, the number sits two levels up.
    expect(resolveLevels(cps('שלום 12'), 0)).toEqual([1, 1, 1, 1, 1, 2, 2]);
    expect(visualOrder([1, 1, 1, 1, 1, 2, 2])).toEqual([5, 6, 4, 3, 2, 1, 0]);
    // European digits after left-to-right text are left to right (W7).
    expect(resolveLevels(cps('a 12'), 0)).toEqual([0, 0, 0, 0]);
    // After Arabic letters they are Arabic digits (W2).
    expect(resolveLevels(cps('م 12'), 0)).toEqual([1, 1, 2, 2]);
  });

  it('joins a number across one separator (W4) and its currency sign (W5)', () => {
    expect(resolveLevels(cps('ש 1,5'), 0)).toEqual([1, 1, 2, 2, 2]);
    expect(resolveLevels(cps('ש $5'), 0)).toEqual([1, 1, 2, 2]);
  });

  it('gives paired brackets the direction of what they hold (N0)', () => {
    // The brackets hold Hebrew, but the text before them is English: they stay left to right.
    expect(resolveLevels(cps('a (שלום)'), 0)).toEqual([0, 0, 0, 1, 1, 1, 1, 0]);
    // After Hebrew they are right to left, the closing one too.
    expect(resolveLevels(cps('שלום (עולם) a'), 0)).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0]);
  });

  it('mirrors brackets drawn right to left (L4)', () => {
    expect(drawn(cps('(א)'), [1, 1, 1])).toBe('(א)');
    expect(drawn(cps('(a)'), [0, 0, 0])).toBe('(a)');
  });

  it('puts trailing whitespace back at the paragraph level (L1)', () => {
    expect(resolveLevels(cps('אב '), 1)).toEqual([1, 1, 1]);
    expect(resolveLevels(cps('a אב '), 0)).toEqual([0, 0, 1, 1, 0]);
  });

  it('reverses runs from the highest level down', () => {
    expect(visualOrder([0, 1, 1, 0])).toEqual([0, 2, 1, 3]);
    expect(visualOrder([1, 1, 2, 2])).toEqual([2, 3, 1, 0]);
    expect(visualOrder([])).toEqual([]);
  });

  it('stays fast on long and deeply bracketed input', () => {
    const long = `${'(א'.repeat(20_000)}${'!'.repeat(20_000)}`;
    const start = Date.now();
    const levels = resolveLevels(cps(long), 0);
    visualOrder(levels);
    expect(levels).toHaveLength(long.length);
    expect(Date.now() - start).toBeLessThan(2_000);
  });
});

describe('visualRuns', () => {
  it('splits drawn text into pieces read in one go, each in written order', () => {
    const chars = cps('שלום!');
    expect(visualRuns(chars, [3, 2, 1, 0, 4])).toEqual(['שלום', '!']);
    expect(visualRuns(chars, [4, 3, 2, 1, 0])).toEqual(['שלום!']);
    expect(visualRuns(cps('ab'), [0, 1])).toEqual(['ab']);
  });
});
