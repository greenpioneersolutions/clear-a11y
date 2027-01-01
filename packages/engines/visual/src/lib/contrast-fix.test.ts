import { boundaryFix, contrastFix, customProperty, describeSource } from './contrast-fix.js';

const suggestion = {
  hex: '#767676',
  color: { r: 118, g: 118, b: 118, a: 1 },
  ratio: 4.54,
  direction: 'darker' as const,
};

describe('customProperty', () => {
  it('names the custom property a value uses', () => {
    expect(customProperty('var(--muted)')).toBe('--muted');
    expect(customProperty('var( --brand-400, #999)')).toBe('--brand-400');
    expect(customProperty('#999')).toBeUndefined();
  });

  it('reads a long adversarial value quickly', () => {
    const t = Date.now();
    customProperty(`var(${' '.repeat(100_000)}`);
    expect(Date.now() - t).toBeLessThan(200);
  });
});

describe('describeSource', () => {
  it('names the rule, the property and where it is', () => {
    expect(
      describeSource({
        selector: '.hero p',
        property: 'color',
        value: '#aaa',
        source: 'site.css line 12',
      }),
    ).toBe('`.hero p { color: #aaa }` in site.css line 12');
  });

  it('names a style attribute and an !important rule', () => {
    expect(describeSource({ selector: 'style attribute', property: 'color', value: '#ccc' })).toBe(
      "the element's style attribute (`color: #ccc`)",
    );
    expect(
      describeSource({ selector: '.x', property: 'color', value: 'red', important: true }),
    ).toBe('`.x { color: red !important }`');
  });
});

describe('contrastFix (#188)', () => {
  it('names the nearest passing color and the rule that sets the color now', () => {
    const fix = contrastFix({
      threshold: 4.5,
      suggestion,
      source: {
        selector: '.note',
        property: 'color',
        value: 'var(--muted)',
        source: 'site.css line 3',
      },
    });
    expect(fix).toContain('at least 4.5:1');
    expect(fix).toContain('#767676, darker than now: 4.54:1');
    expect(fix).toContain('set by `.note { color: var(--muted) }` in site.css line 3');
    expect(fix).toContain('custom property --muted');
  });

  it('says when the color is inherited', () => {
    const fix = contrastFix({
      threshold: 3,
      suggestion,
      source: { selector: '.card', property: 'color', value: '#bbb', inherited: true },
    });
    expect(fix).toContain('inherited from `.card { color: #bbb }`');
  });

  it('speaks of the placeholder, the generated text or the symbol', () => {
    expect(contrastFix({ threshold: 4.5, part: 'placeholder', suggestion })).toContain(
      '`::placeholder` rule',
    );
    expect(contrastFix({ threshold: 4.5, part: 'after', suggestion })).toContain(
      'color of the `::after` text',
    );
    expect(contrastFix({ threshold: 3, symbols: true, suggestion })).toContain('symbol color');
  });

  it('asks for a backing when no color of the hue works', () => {
    const fix = contrastFix({ threshold: 4.5 });
    expect(fix).toContain('No text color of the same hue reaches 4.5:1');
    expect(fix).toContain('backing');
  });

  it('asks to remove the opacity when no color works while faded', () => {
    const fix = contrastFix({
      threshold: 4.5,
      part: 'placeholder',
      suggestion: { ...suggestion, withoutOpacity: 0.2 },
    });
    expect(fix).toContain('faded to (0.2)');
    expect(fix).toContain('Remove the opacity');
    expect(fix).toContain('#767676');
  });

  it('asks only to remove the opacity when the color itself is enough', () => {
    const fix = contrastFix({
      threshold: 4.5,
      part: 'placeholder',
      suggestion: {
        ...suggestion,
        hex: '#1a1a1a',
        direction: 'same',
        ratio: 17.4,
        withoutOpacity: 0.2,
      },
    });
    expect(fix).toContain('Remove the opacity: the color itself (#1a1a1a)');
  });

  it('asks for an opaque color when transparency in the color is the problem', () => {
    const fix = contrastFix({
      threshold: 4.5,
      suggestion: { ...suggestion, hex: '#000000', direction: 'same', ratio: 21 },
    });
    expect(fix).toContain('fully opaque: #000000');
  });

  it('speaks of gradient colors for gradient text', () => {
    const fix = contrastFix({ threshold: 3, part: 'gradient', worst: 1.19 });
    expect(fix).toContain('gradient colors');
    expect(fix).toContain('faintest part measured 1.19:1');
  });

  it('never claims the page passes', () => {
    const fix = contrastFix({ threshold: 4.5, suggestion });
    expect(fix).not.toMatch(/\b(passes|conforms|compliant|meets)\b/i);
  });
});

describe('boundaryFix (#194 item 5)', () => {
  const pass = /\b(passes|conforms to|compliant with|meets) (wcag|the success criterion|\d\.\d)/i;

  it('names the nearest passing border color and the rule that sets it now', () => {
    const text = boundaryFix({
      what: 'form field',
      part: 'border',
      outside: '#ffffff',
      suggestion: { ...suggestion, hex: '#949494', ratio: 3.03 },
      source: {
        selector: '.field',
        property: 'border',
        value: '1px solid var(--line, #ddd)',
        source: 'shop.css line 12',
      },
    });
    expect(text).toContain('Change the border color');
    expect(text).toContain('#949494, darker than now: 3.03:1');
    expect(text).toContain('(#ffffff)');
    expect(text).toContain('`.field { border: 1px solid var(--line, #ddd) }` in shop.css line 12');
    expect(text).toContain('custom property --line');
    expect(text).not.toMatch(pass);
  });

  it('speaks of a box-shadow ring and of a color that only needs to be opaque', () => {
    const text = boundaryFix({
      what: 'custom checkbox',
      part: 'ring',
      outside: '#ffffff',
      suggestion: { ...suggestion, direction: 'same' },
    });
    expect(text).toContain('Make the box-shadow ring color fully opaque');
    expect(text).toContain('next to the custom checkbox');
  });

  it('asks for a border or fill when there is no color to change', () => {
    expect(boundaryFix({ what: 'form field', part: 'border', outside: '#f4f4f4' })).toBe(
      'Give the form field a border or a fill with a contrast ratio of at least 3:1 against the background next to it (#f4f4f4).',
    );
  });
});
