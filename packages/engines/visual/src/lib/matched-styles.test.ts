import {
  borderColorProperties,
  borderColorSource,
  colorSource,
  sheetLocation,
  sheetSource,
  winningDeclarations,
  type RuleMatchLike,
} from './matched-styles.js';

const rule = (
  selector: string,
  props: [string, string, boolean?][],
  origin = 'regular',
  styleSheetId = 's1',
): RuleMatchLike => ({
  rule: {
    selectorList: { text: selector },
    origin,
    styleSheetId,
    style: {
      cssProperties: props.map(([name, value, important], i) => ({
        name,
        value,
        ...(important ? { important } : {}),
        range: { startLine: 10 + i },
      })),
    },
  },
});

const sheets = new Map([
  ['s1', { sourceURL: 'https://shop.test/css/shop.css?v=3', isInline: false, startLine: 0 }],
  ['s2', { sourceURL: 'https://shop.test/', isInline: true, startLine: 6 }],
]);

describe('winningDeclarations', () => {
  it('takes the last declaration, with its selector and file line', () => {
    const d = winningDeclarations(
      {
        matchedCSSRules: [rule('p', [['height', 'auto']]), rule('#note', [['height', '1.2em']])],
      },
      sheets,
    );
    expect(d.height).toEqual({
      value: '1.2em',
      selector: '#note',
      source: 'shop.css line 11',
      sheet: { url: 'https://shop.test/css/shop.css?v=3', line: 11 },
    });
  });

  it('keeps an !important declaration over later normal ones, and the style attribute last', () => {
    const d = winningDeclarations(
      {
        matchedCSSRules: [
          rule('.card p', [['height', '40px', true]]),
          rule('#note', [['height', '2em']]),
        ],
        inlineStyle: { cssProperties: [{ name: 'max-height', value: '3em' }] },
      },
      sheets,
    );
    expect(d.height).toMatchObject({ value: '40px', important: true, selector: '.card p' });
    expect(d['max-height']).toEqual({ value: '3em', selector: 'style attribute' });
  });

  it("ignores the browser's own rules, disabled and unparsed declarations, and other properties", () => {
    const d = winningDeclarations(
      {
        matchedCSSRules: [
          rule('button', [['overflow', 'hidden']], 'user-agent'),
          {
            rule: {
              selectorList: { text: '#x' },
              origin: 'regular',
              style: {
                cssProperties: [
                  { name: 'height', value: '10px', disabled: true },
                  { name: 'width', value: 'nonsense', parsedOk: false },
                  { name: 'color', value: 'red' },
                ],
              },
            },
          },
        ],
      },
      sheets,
    );
    expect(d).toEqual({});
  });
});

describe('sheetSource', () => {
  it('names the file, the page style element, or nothing for constructed sheets', () => {
    expect(sheetSource(sheets.get('s1'), 4)).toBe('shop.css line 5');
    expect(sheetSource(sheets.get('s2'), 4)).toBe("the page's <style> (line 11)");
    expect(sheetSource({ sourceURL: '', isInline: false, startLine: 0 })).toBe(undefined);
    expect(sheetSource(undefined)).toBe(undefined);
  });
});

describe('sheetLocation (#192)', () => {
  it("gives the sheet's URL and the line in what it serves, the document line for a <style>", () => {
    expect(sheetLocation(sheets.get('s1'), 4)).toEqual({
      url: 'https://shop.test/css/shop.css?v=3',
      line: 5,
    });
    expect(sheetLocation(sheets.get('s2'), 4)).toEqual({ url: 'https://shop.test/', line: 11 });
  });

  it('gives nothing for constructed sheets, data: sheets, very long URLs or unknown lines', () => {
    expect(sheetLocation({ sourceURL: '', isInline: false, startLine: 0 }, 1)).toBeUndefined();
    expect(
      sheetLocation({ sourceURL: 'data:text/css,a{}', isInline: false, startLine: 0 }, 1),
    ).toBeUndefined();
    expect(
      sheetLocation(
        { sourceURL: `http://localhost/${'a'.repeat(3000)}.css`, isInline: false, startLine: 0 },
        1,
      ),
    ).toBeUndefined();
    expect(sheetLocation(sheets.get('s1'))).toBeUndefined();
    expect(sheetLocation(undefined, 1)).toBeUndefined();
  });
});

describe('winningDeclarations with a property list', () => {
  it('reads the properties it is given instead of the clip properties', () => {
    const matched = {
      matchedCSSRules: [
        rule('.row', [
          ['display', 'flex'],
          ['height', '40px'],
        ]),
      ],
    };
    const d = winningDeclarations(matched, sheets, ['display', 'flex-wrap'] as const);
    expect(d).toEqual({
      display: {
        value: 'flex',
        selector: '.row',
        source: 'shop.css line 11',
        sheet: { url: 'https://shop.test/css/shop.css?v=3', line: 11 },
      },
    });
  });
});

describe('colorSource (#188)', () => {
  it("names the rule that sets the element's own color, with its file line", () => {
    expect(
      colorSource(
        { matchedCSSRules: [rule('p', [['color', '#333']]), rule('.hero p', [['color', '#aaa']])] },
        sheets,
      ),
    ).toEqual({
      selector: '.hero p',
      property: 'color',
      value: '#aaa',
      source: 'shop.css line 11',
      sheet: { url: 'https://shop.test/css/shop.css?v=3', line: 11 },
    });
  });

  it('goes up to the ancestor the color is inherited from', () => {
    expect(
      colorSource(
        {
          matchedCSSRules: [rule('p', [['margin', '0']])],
          inherited: [{ matchedCSSRules: [rule('.card', [['color', 'var(--muted)']])] }],
        },
        sheets,
      ),
    ).toMatchObject({ selector: '.card', value: 'var(--muted)', inherited: true });
  });

  it("skips inherit and currentcolor, and the browser's own rules", () => {
    expect(
      colorSource(
        {
          matchedCSSRules: [
            rule('a', [['color', 'inherit']]),
            rule('a', [['color', 'blue']], 'user-agent'),
          ],
          inherited: [{ matchedCSSRules: [rule('nav', [['color', '#999']])] }],
        },
        sheets,
      ),
    ).toMatchObject({ selector: 'nav', value: '#999' });
    expect(
      colorSource({ matchedCSSRules: [rule('a', [['color', 'blue']], 'user-agent')] }, sheets),
    ).toBeUndefined();
  });

  it('prefers a -webkit-text-fill-color set to a color', () => {
    expect(
      colorSource(
        {
          matchedCSSRules: [
            rule('.t', [
              ['color', '#000'],
              ['-webkit-text-fill-color', '#bbb'],
            ]),
          ],
        },
        sheets,
      ),
    ).toMatchObject({ property: '-webkit-text-fill-color', value: '#bbb' });
  });

  it('reads a ::before or ::after rule first, then the element it inherits from', () => {
    const matched = {
      matchedCSSRules: [rule('.badge', [['color', '#222']])],
      pseudoElements: [
        { pseudoType: 'after', matches: [rule('.badge::after', [['color', '#ccc']])] },
      ],
    };
    expect(colorSource(matched, sheets, 'after')).toMatchObject({
      selector: '.badge::after',
      value: '#ccc',
    });
    expect(colorSource(matched, sheets, 'before')).toMatchObject({
      selector: '.badge',
      inherited: true,
    });
  });

  it('names the style attribute', () => {
    expect(
      colorSource({ inlineStyle: { cssProperties: [{ name: 'color', value: '#ddd' }] } }, sheets),
    ).toEqual({ selector: 'style attribute', property: 'color', value: '#ddd' });
  });
});

describe('declarations as written', () => {
  it('keeps the declaration as written over the parsed copy CDP adds after it', () => {
    const r = rule('.m', [['color', '#c4c4c4']]);
    r.rule.style.cssProperties.push({ name: 'color', value: 'rgb(196, 196, 196)' });
    expect(colorSource({ matchedCSSRules: [r] }, sheets)).toMatchObject({ value: '#c4c4c4' });
  });
});

describe('borderColorSource (#194 item 5)', () => {
  it('names the shorthand that sets the border color, as written', () => {
    const src = borderColorSource(
      {
        matchedCSSRules: [
          rule('input', [['border', '1px solid #767676']]),
          rule('.field', [
            ['padding', '8px'],
            ['border', '1px solid var(--line, #ddd)'],
          ]),
        ],
      },
      sheets,
      'top',
    );
    expect(src).toEqual({
      property: 'border',
      value: '1px solid var(--line, #ddd)',
      selector: '.field',
      source: 'shop.css line 12',
      sheet: { url: 'https://shop.test/css/shop.css?v=3', line: 12 },
    });
  });

  it('lets a later longhand for the side win over an earlier shorthand', () => {
    const src = borderColorSource(
      {
        matchedCSSRules: [
          rule('.field', [['border', '1px solid #767676']]),
          rule('.field--quiet', [['border-bottom-color', '#e0e0e0']]),
        ],
      },
      sheets,
      'bottom',
    );
    expect(src).toMatchObject({ property: 'border-bottom-color', selector: '.field--quiet' });
    // Another side keeps the shorthand.
    expect(
      borderColorSource(
        {
          matchedCSSRules: [
            rule('.field', [['border', '1px solid #767676']]),
            rule('.field--quiet', [['border-bottom-color', '#e0e0e0']]),
          ],
        },
        sheets,
        'top',
      ),
    ).toMatchObject({ property: 'border', selector: '.field' });
  });

  it('keeps an !important declaration over a later normal one, and the style attribute last', () => {
    const important = borderColorSource(
      {
        matchedCSSRules: [
          rule('.a', [['border-color', '#ccc', true]]),
          rule('.b', [['border-color', '#000']]),
        ],
      },
      sheets,
      'left',
    );
    expect(important).toMatchObject({ selector: '.a', important: true });
    const inline = borderColorSource(
      {
        matchedCSSRules: [rule('.b', [['border-color', '#000']])],
        inlineStyle: {
          cssProperties: [{ name: 'border-color', value: '#eee', range: { startLine: 0 } }],
        },
      },
      sheets,
      'left',
    );
    expect(inline).toMatchObject({ selector: 'style attribute', value: '#eee' });
  });

  it('ignores parsed longhands next to the written shorthand, browser rules and other sides', () => {
    const r = rule('.field', [['border', '1px solid #ddd']]);
    r.rule.style.cssProperties.push({ name: 'border-top-color', value: 'rgb(221, 221, 221)' });
    const src = borderColorSource(
      {
        matchedCSSRules: [
          rule('input', [['border', '2px inset #000']], 'user-agent'),
          r,
          rule('.x', [['border-right-color', '#000']]),
        ],
      },
      sheets,
      'top',
    );
    expect(src).toMatchObject({ property: 'border', value: '1px solid #ddd' });
    expect(borderColorSource({ matchedCSSRules: [] }, sheets, 'top')).toBeUndefined();
  });

  it('reads logical border properties for a horizontal writing mode', () => {
    expect(borderColorProperties('bottom')).toContain('border-block-end-color');
    expect(borderColorProperties('left')).toContain('border-inline-start');
    const src = borderColorSource(
      { matchedCSSRules: [rule('.f', [['border-block-end', '2px solid #ccc']])] },
      sheets,
      'bottom',
    );
    expect(src).toMatchObject({ property: 'border-block-end' });
  });

  it('names the box-shadow behind a ring', () => {
    const src = borderColorSource(
      { matchedCSSRules: [rule('.field', [['box-shadow', '0 0 0 1px #ddd']])] },
      sheets,
      'ring',
    );
    expect(src).toMatchObject({ property: 'box-shadow', value: '0 0 0 1px #ddd' });
  });
});
