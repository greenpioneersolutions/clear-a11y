import {
  colorDifferences,
  colorWordsIn,
  hueName,
  nonColorCues,
  words,
  type ItemStyle,
} from './color-cues.js';

function look(over: Partial<ItemStyle> = {}): ItemStyle {
  return {
    color: 'rgb(26, 26, 26)',
    background: 'rgb(255, 255, 255)',
    fontWeight: 400,
    fontStyle: 'normal',
    fontSize: 16,
    fontFamily: 'system-ui, sans-serif',
    textTransform: 'none',
    decorated: false,
    borders: [0, 0, 0, 0],
    borderColors: ['', '', '', ''],
    outline: 0,
    shadow: '',
    backgroundImage: false,
    marker: '',
    icons: 0,
    opacity: 1,
    height: 0,
    ...over,
  };
}

describe('nonColorCues', () => {
  it('finds nothing when only colours differ', () => {
    expect(nonColorCues(look({ color: 'rgb(200, 0, 0)' }), look())).toEqual([]);
    expect(
      nonColorCues(
        look({ borders: [0, 0, 3, 0], borderColors: ['', '', 'rgb(0, 0, 200)', ''] }),
        look({ borders: [0, 0, 3, 0], borderColors: ['', '', 'rgb(200, 200, 200)', ''] }),
      ),
    ).toEqual([]);
  });

  it('counts a border that appears, a weight step, an underline, an icon and a marker', () => {
    expect(nonColorCues(look({ borders: [0, 0, 3, 0] }), look())).toEqual(['border']);
    expect(nonColorCues(look({ fontWeight: 600 }), look())).toEqual(['weight']);
    expect(nonColorCues(look({ fontWeight: 450 }), look())).toEqual([]);
    expect(nonColorCues(look({ decorated: true }), look())).toEqual(['underline']);
    expect(nonColorCues(look({ icons: 1 }), look())).toEqual(['icon']);
    expect(nonColorCues(look({ marker: '::after:box' }), look())).toEqual(['marker']);
    expect(nonColorCues(look({ fontFamily: 'monospace' }), look())).toEqual(['font']);
    expect(nonColorCues(look({ opacity: 0.5 }), look())).toEqual(['opacity']);
    expect(nonColorCues(look({ height: 48 }), look({ height: 40 }))).toEqual(['shape']);
    expect(nonColorCues(look({ height: 42 }), look({ height: 40 }))).toEqual([]);
  });
});

describe('colorDifferences', () => {
  it('reports text and background differences with their lightness contrast', () => {
    const diffs = colorDifferences(
      look({ color: 'rgb(0, 0, 0)' }),
      look({ color: 'rgb(255, 255, 255)' }),
    );
    expect(diffs).toEqual([{ channel: 'text', ratio: 21 }]);
    const bg = colorDifferences(
      look({ background: 'rgb(29, 78, 216)' }),
      look({ background: 'rgb(255, 255, 255)' }),
    );
    expect(bg[0]!.channel).toBe('background');
    expect(bg[0]!.ratio).toBeGreaterThan(3);
  });

  it('ignores colours a few units apart', () => {
    expect(colorDifferences(look({ color: 'rgb(30, 26, 26)' }), look())).toEqual([]);
  });

  it('compares border colours on sides both draw', () => {
    const diffs = colorDifferences(
      look({ borders: [0, 0, 3, 0], borderColors: ['', '', 'rgb(0, 102, 204)', ''] }),
      look({ borders: [0, 0, 3, 0], borderColors: ['', '', 'rgb(220, 220, 220)', ''] }),
    );
    expect(diffs.map((d) => d.channel)).toEqual(['border']);
  });
});

describe('hueName', () => {
  it('names the usual colours', () => {
    expect(hueName('rgb(161, 21, 11)')).toBe('red'); // GDS #a1150b
    expect(hueName('rgb(10, 103, 3)')).toBe('green'); // GDS #0a6703
    expect(hueName('rgb(217, 119, 6)')).toBe('orange');
    expect(hueName('rgb(255, 221, 0)')).toBe('yellow');
    expect(hueName('rgb(29, 78, 216)')).toBe('blue');
    expect(hueName('rgb(124, 58, 237)')).toBe('purple');
    expect(hueName('rgb(219, 39, 119)')).toBe('pink');
    expect(hueName('rgb(92, 51, 23)')).toBe('brown');
  });

  it('has no name for greys, black, white and transparent', () => {
    expect(hueName('rgb(26, 26, 26)')).toBeUndefined();
    expect(hueName('rgb(118, 118, 118)')).toBeUndefined();
    expect(hueName('rgb(255, 255, 255)')).toBeUndefined();
    expect(hueName('rgba(255, 0, 0, 0)')).toBeUndefined();
    expect(hueName('rgb(110, 105, 100)')).toBeUndefined();
  });
});

describe('colour words', () => {
  it('reads colour words as whole words', () => {
    expect([...colorWordsIn('The green mushrooms are OK. The red ones will kill you.')]).toEqual([
      'green',
      'red',
    ]);
    expect(colorWordsIn('Fred bored the greenhouse staff').size).toBe(0);
  });

  it('reads long adversarial text quickly and only up to its limit', () => {
    const long = `${'a '.repeat(50_000)}red`;
    const start = Date.now();
    expect(colorWordsIn(long).size).toBe(0);
    expect(words('x'.repeat(100_000)).length).toBe(1);
    expect(Date.now() - start).toBeLessThan(1000);
  });
});
