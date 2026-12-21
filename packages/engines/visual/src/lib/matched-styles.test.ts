import { sheetSource, winningDeclarations, type RuleMatchLike } from './matched-styles.js';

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
    expect(d.height).toEqual({ value: '1.2em', selector: '#note', source: 'shop.css line 11' });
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
      display: { value: 'flex', selector: '.row', source: 'shop.css line 11' },
    });
  });
});
