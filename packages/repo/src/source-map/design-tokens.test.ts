import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createFinding, type Finding } from '@clear-a11y/core';
import {
  aliasOf,
  buildDesignTokenIndex,
  colorKey,
  createDesignTokenLoader,
  cssTokenDefinitions,
  designTokenFix,
  failingColorOf,
  isTokenFile,
  jsonTokenDefinitions,
  loadDesignTokens,
  matchDesignTokens,
  MAX_TOKENS_LISTED,
  parseTokenColor,
  styleBlocks,
  tokenDefinitionsOf,
  withDesignTokens,
  type TokenDefinition,
} from './design-tokens.js';
import { parseJsonWithLines } from './json-lines.js';
import { mapFindingsToSource } from './map-findings.js';

const key = (value: string) => {
  const c = parseTokenColor(value);
  return c ? colorKey(c) : undefined;
};

describe('parseTokenColor', () => {
  it('reads hex in every length', () => {
    expect(key('#777')).toBe('#777777');
    expect(key('#777777')).toBe('#777777');
    expect(key('#7778')).toBe('#77777788');
    expect(key('#77777780')).toBe('#77777780');
    expect(key('  #AbCdEf ')).toBe('#abcdef');
  });

  it('reads rgb() and rgba() in the comma and the space syntax', () => {
    expect(key('rgb(119, 119, 119)')).toBe('#777777');
    expect(key('rgb(119 119 119)')).toBe('#777777');
    expect(key('rgba(119, 119, 119, 1)')).toBe('#777777');
    expect(key('rgb(119 119 119 / 50%)')).toBe('#77777780');
    expect(key('rgba(0, 0, 0, 0.5)')).toBe('#00000080');
    expect(key('rgb(100% 0% 0%)')).toBe('#ff0000');
  });

  it('reads hsl() with and without units', () => {
    expect(key('hsl(0 0% 55%)')).toBe('#8c8c8c');
    expect(key('hsl(0, 0%, 46.7%)')).toBe('#777777');
    expect(key('hsl(120deg 100% 25%)')).toBe('#008000');
    expect(key('hsla(0.5turn, 100%, 50%, 1)')).toBe('#00ffff');
    expect(key('hsl(240 100 50)')).toBe('#0000ff');
  });

  it('reads oklch(), oklab() and color(srgb) the way Chrome computes them', () => {
    expect(key('color(srgb 0.4667 0.4667 0.4667)')).toBe('#777777');
    expect(key('oklch(0 0 0)')).toBe('#000000');
    expect(key('oklch(1 0 0)')).toBe('#ffffff');
    // The same color written two ways gives the same key.
    expect(key('oklch(60% 0 0)')).toBe(key('oklch(0.6 0 0)'));
  });

  it('gives nothing for keywords, var(), color-mix() and broken values', () => {
    for (const v of [
      '',
      'gray',
      'transparent',
      'currentColor',
      'var(--gray-500)',
      'color-mix(in srgb, #777 50%, white)',
      'rgb(1, 2)',
      'rgb(a, b, c)',
      '#12',
      '#ggg',
      'rgb(0x10 0 0)',
      'color(display-p3 0.5 0.5 0.5)',
      'hsl(none 0% 50%)',
    ])
      expect(parseTokenColor(v), v).toBeUndefined();
  });

  it('is linear on long hostile input', () => {
    const long = `rgb(${'1 '.repeat(50_000)})`;
    expect(parseTokenColor(long)).toBeUndefined();
    expect(parseTokenColor(`oklch(${'1'.repeat(150)}`)).toBeUndefined();
  });
});

describe('cssTokenDefinitions', () => {
  it('finds custom properties with their lines, and skips uses, comments and strings', () => {
    const css = [
      '/* --commented: #111; */',
      ':root {',
      '  --gray-500: #777777;',
      '  --color-text-muted: var(--gray-500) !important;',
      '}',
      '.note { color: var(--color-text-muted); content: "--quoted: #222;"; }',
      ':root{--a:#fff;--b:rgb(0 0 0)}',
      '@property --registered { syntax: "<color>"; initial-value: #333; }',
      '@theme {',
      '  --color-brand: oklch(0.6 0.1 250);',
      '  --color-*: initial;',
      '}',
    ].join('\n');
    expect(cssTokenDefinitions(css, 'a.css')).toEqual([
      { name: '--gray-500', file: 'a.css', line: 3, value: '#777777', format: 'css' },
      {
        name: '--color-text-muted',
        file: 'a.css',
        line: 4,
        value: 'var(--gray-500)',
        format: 'css',
      },
      { name: '--a', file: 'a.css', line: 7, value: '#fff', format: 'css' },
      { name: '--b', file: 'a.css', line: 7, value: 'rgb(0 0 0)', format: 'css' },
      {
        name: '--color-brand',
        file: 'a.css',
        line: 10,
        value: 'oklch(0.6 0.1 250)',
        format: 'css',
      },
    ]);
  });

  it('counts lines inside multi-line comments and values', () => {
    const css = ':root {\n  /* one\n two */\n  --shadow: 0 1px\n    2px #000;\n  --after: #abc;\n}';
    expect(cssTokenDefinitions(css, 'a.css').map((d) => [d.name, d.line])).toEqual([
      ['--shadow', 4],
      ['--after', 6],
    ]);
  });

  it('reads Sass variables with flags and line comments', () => {
    const scss =
      '// $commented: #111;\n$text-faint: #777 !default;\n$alias: $text-faint; // note\n.a { $local: #123; color: $local; }';
    expect(cssTokenDefinitions(scss, 'a.scss', { scss: true })).toEqual([
      { name: '$text-faint', file: 'a.scss', line: 2, value: '#777', format: 'scss' },
      { name: '$alias', file: 'a.scss', line: 3, value: '$text-faint', format: 'scss' },
      { name: '$local', file: 'a.scss', line: 4, value: '#123', format: 'scss' },
    ]);
  });

  it('reads the indented Sass syntax, where a line break ends a declaration', () => {
    const sass = '$muted: #777\n$alias: $muted // same\n.a\n  color: $muted';
    expect(
      cssTokenDefinitions(sass, 'a.sass', { scss: true, indented: true }).map((d) => [
        d.name,
        d.line,
        d.value,
      ]),
    ).toEqual([
      ['$muted', 1, '#777'],
      ['$alias', 2, '$muted'],
    ]);
  });

  it('ignores Sass variables in plain CSS and is linear on hostile input', () => {
    expect(cssTokenDefinitions('$x: #777;', 'a.css')).toEqual([]);
    const hostile = `{${'--'.repeat(100_000)}`;
    expect(cssTokenDefinitions(hostile, 'a.css')).toEqual([]);
    const deep = `:root{--x:${'('.repeat(100_000)}`;
    expect(cssTokenDefinitions(deep, 'a.css')).toHaveLength(1);
    const quotes = `${"'".repeat(50_000)}\n:root { --ok: #fff; }`;
    expect(cssTokenDefinitions(quotes, 'a.css').map((d) => d.name)).toEqual(['--ok']);
  });
});

describe('styleBlocks and tokenDefinitionsOf', () => {
  it('reads the style blocks of Vue, Svelte and HTML files with their lines', () => {
    const vue = [
      '<template>',
      '  <span class="badge" style="--inline: #000">x</span>',
      '</template>',
      '<script>const x = { a: 1 }; --y;</script>',
      '<style scoped lang="scss">',
      '.badge {',
      '  --badge-fg: #6e6e6e;',
      '  $badge-bg: #fff;',
      '}',
      '</style>',
      '<STYLE>:root { --second: #010203; }</STYLE>',
    ].join('\n');
    expect(styleBlocks(vue).map((b) => b.lineOffset)).toEqual([4, 10]);
    expect(tokenDefinitionsOf(vue, 'src/Badge.vue').map((d) => [d.name, d.line])).toEqual([
      ['--badge-fg', 7],
      ['$badge-bg', 8],
      ['--second', 11],
    ]);
  });

  it('skips tags that only start like <style', () => {
    expect(styleBlocks('<styles>--a: #fff;</styles><style>:root{--b:#000}</style>')).toEqual([
      { text: ':root{--b:#000}', lineOffset: 0 },
    ]);
  });

  it('keeps positions right after non-ASCII text', () => {
    expect(styleBlocks('İİİ <style>:root{--a:#fff}</style>')).toEqual([
      { text: ':root{--a:#fff}', lineOffset: 0 },
    ]);
  });

  it('chooses the reader by extension', () => {
    expect(tokenDefinitionsOf('$a: #fff;', 'a.scss')).toHaveLength(1);
    expect(tokenDefinitionsOf('$a: #fff;', 'a.less')).toHaveLength(0);
    expect(tokenDefinitionsOf('{"c":{"$value":"#fff"}}', 'x.tokens')).toHaveLength(1);
  });
});

describe('isTokenFile', () => {
  it('reads style sheets and components, and only token JSON', () => {
    expect(isTokenFile('src/styles/tokens.css')).toBe(true);
    expect(isTokenFile('src/App.vue')).toBe(true);
    expect(isTokenFile('tokens.json')).toBe(true);
    expect(isTokenFile('design/color.tokens.json')).toBe(true);
    expect(isTokenFile('tokens/color.json')).toBe(true);
    expect(isTokenFile('packages/ds/design-tokens/base.json')).toBe(true);
    expect(isTokenFile('brand.tokens')).toBe(true);
    expect(isTokenFile('package.json')).toBe(false);
    expect(isTokenFile('tsconfig.json')).toBe(false);
    expect(isTokenFile('src/App.tsx')).toBe(false);
  });
});

describe('parseJsonWithLines', () => {
  it('records the line of each key and rejects invalid JSON', () => {
    const parsed = parseJsonWithLines('{\n  "a": {\n    "b": 1\n  },\n  "c": [true, null, "x"]\n}');
    expect(JSON.stringify(parsed?.value)).toBe('{"a":{"b":1},"c":[true,null,"x"]}');
    const root = parsed?.value as Record<string, unknown>;
    expect(parsed?.lines.get(root)?.get('c')).toBe(5);
    expect(parsed?.lines.get(root['a'] as object)?.get('b')).toBe(3);
    for (const bad of ['{', '{"a":1,}', '{"a" 1}', '[1 2]', '{"a":"x\ny"}', '{} x', 'nul'])
      expect(parseJsonWithLines(bad), bad).toBeUndefined();
  });

  it('keeps a __proto__ key as a plain member and limits nesting', () => {
    const parsed = parseJsonWithLines('{"__proto__": {"polluted": true}}');
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    expect(Object.keys(parsed?.value as object)).toEqual(['__proto__']);
    expect(parseJsonWithLines(`${'['.repeat(100)}${']'.repeat(100)}`)).toBeUndefined();
  });
});

describe('jsonTokenDefinitions', () => {
  const json = [
    '{',
    '  "color": {',
    '    "$type": "color",',
    '    "gray": {',
    '      "500": { "$value": "#777777" },',
    '      "700": { "$value": { "colorSpace": "srgb", "components": [0.349, 0.349, 0.349] } },',
    '      "glass": { "$value": { "colorSpace": "srgb", "components": [1, 1, 1], "alpha": 0.5, "hex": "#ffffff" } }',
    '    },',
    '    "text": { "subtle": { "$value": "{color.gray.500}" } }',
    '  },',
    '  "size": { "$type": "dimension", "small": { "$value": "#777777" } },',
    '  "legacy": { "muted": { "value": "#777", "type": "color" }, "gap": { "value": "4px", "type": "spacing" } }',
    '}',
  ].join('\n');

  it('reads color tokens by path, with inherited types, aliases and color objects', () => {
    expect(jsonTokenDefinitions(json, 't.tokens.json')).toEqual([
      { name: 'color.gray.500', file: 't.tokens.json', line: 5, value: '#777777', format: 'json' },
      {
        name: 'color.gray.700',
        file: 't.tokens.json',
        line: 6,
        value: 'rgb(89 89 89)',
        format: 'json',
      },
      {
        name: 'color.gray.glass',
        file: 't.tokens.json',
        line: 7,
        value: '#ffffff80',
        format: 'json',
      },
      {
        name: 'color.text.subtle',
        file: 't.tokens.json',
        line: 9,
        value: '{color.gray.500}',
        format: 'json',
      },
      { name: 'legacy.muted', file: 't.tokens.json', line: 12, value: '#777', format: 'json' },
    ]);
  });

  it('gives nothing for invalid JSON or a non-object root', () => {
    expect(jsonTokenDefinitions('{', 'a.json')).toEqual([]);
    expect(jsonTokenDefinitions('[1]', 'a.json')).toEqual([]);
  });
});

describe('aliasOf', () => {
  it('reads var(), Sass and JSON aliases', () => {
    expect(aliasOf('var(--gray-500)')).toEqual({ name: '--gray-500' });
    expect(aliasOf('var( --gray-500 , #777 )')).toEqual({ name: '--gray-500', fallback: '#777' });
    expect(aliasOf('$text-faint')).toEqual({ name: '$text-faint' });
    expect(aliasOf('{color.gray.500}')).toEqual({ name: 'color.gray.500' });
    for (const v of ['#777', 'var(gray)', 'calc(var(--a) + 1px)', '$a + 1', '{}', 'var(--)'])
      expect(aliasOf(v), v).toBeUndefined();
  });
});

const def = (name: string, value: string, file = 'src/tokens.css', line = 1): TokenDefinition => ({
  name,
  value,
  file,
  line,
  format: name.startsWith('--') ? 'css' : name.startsWith('$') ? 'scss' : 'json',
});

describe('buildDesignTokenIndex', () => {
  it('follows aliases across formats, with fallbacks, and survives cycles', () => {
    const index = buildDesignTokenIndex([
      def('--gray-500', '#777777', 'src/tokens.css', 1),
      def('--muted', 'var(--gray-500)', 'src/tokens.css', 2),
      def('--caption', 'var(--muted)', 'src/tokens.css', 3),
      def('--missing', 'var(--nowhere, #123456)', 'src/tokens.css', 4),
      def('--loop-a', 'var(--loop-b)', 'src/tokens.css', 5),
      def('--loop-b', 'var(--loop-a)', 'src/tokens.css', 6),
      def('$faint', '#777', 'src/a.scss', 1),
      def('color.gray.500', '#777777', 't.tokens.json', 5),
      def('color.text', '{color.gray.500}', 't.tokens.json', 9),
    ]);
    expect(index.size).toBe(9);
    expect(index.byColor.get('#777777')?.map((t) => t.name)).toEqual([
      '--gray-500',
      '--muted',
      '--caption',
      '$faint',
      'color.gray.500',
      'color.text',
    ]);
    expect(index.byName.get('--caption')?.[0]?.via).toEqual(['--muted', '--gray-500']);
    expect(index.byColor.get('#123456')?.map((t) => t.name)).toEqual(['--missing']);
    expect(index.byName.get('--loop-a')?.[0]?.colors).toEqual([]);
  });

  it('gives a name defined twice every color it has', () => {
    const index = buildDesignTokenIndex([
      def('--muted', '#777', 'src/tokens.css', 2),
      def('--muted', '#a0a0a0', 'src/tokens.css', 9),
      def('--note', 'var(--muted)', 'src/tokens.css', 3),
    ]);
    expect(index.byName.get('--note')?.[0]?.colors).toEqual(['#777777', '#a0a0a0']);
  });

  it('indexes many tokens with the same color in linear time', () => {
    const many = Array.from({ length: 20_000 }, (_, i) => def(`--t${i}`, '#777'));
    expect(buildDesignTokenIndex(many).byColor.get('#777777')).toHaveLength(20_000);
  });
});

const staticFinding = (fg: string, extra: Record<string, unknown> = {}): Finding =>
  createFinding({
    ruleId: 'static/color-contrast',
    wcag: ['1.4.3'],
    tier: 'violation',
    confidence: 0.95,
    engine: 'engine-static',
    page: { url: 'http://127.0.0.1:6006/iframe.html?id=card' },
    target: { selector: '.note' },
    message: `Elements must meet minimum color contrast ratio thresholds: Element has insufficient color contrast of 4.47 (foreground color: ${fg}, background color: #ffffff, font size: 12.0pt (16px), font weight: normal). Expected contrast ratio of 4.5:1`,
    fix: 'Change the text color.',
    evidence: { data: { axeRule: 'color-contrast', suggestedColor: '#767676', ...extra } },
  });

const visualFinding = (
  data: Record<string, unknown>,
  ruleId = 'visual/contrast-over-background',
): Finding =>
  createFinding({
    ruleId,
    wcag: ['1.4.3'],
    tier: 'violation',
    confidence: 0.9,
    engine: 'engine-visual',
    page: { url: 'http://127.0.0.1:5173/' },
    target: { selector: '.hero p' },
    message: 'Text "Sale" over a background image has a median contrast of 2.1:1.',
    fix: 'Change the text color.',
    evidence: { data },
  });

describe('failingColorOf', () => {
  it('reads the foreground color from axe, or the background when the suggestion is for it', () => {
    expect(failingColorOf(staticFinding('#777777'))).toEqual({ color: '#777777', part: 'text' });
    expect(failingColorOf(staticFinding('#777777', { suggestedFor: 'background' }))).toEqual({
      color: '#ffffff',
      part: 'background',
    });
    expect(failingColorOf(staticFinding('not-a-color'))).toBeUndefined();
  });

  it('reads the computed color and the custom property the rule uses from engine-visual', () => {
    expect(
      failingColorOf(
        visualFinding({
          color: 'rgb(119, 119, 119)',
          colorRule: { selector: '.note', property: 'color', value: 'var(--color-text-muted)' },
        }),
      ),
    ).toEqual({ color: '#777777', part: 'text', reference: '--color-text-muted' });
    expect(
      failingColorOf(
        visualFinding(
          { colorRule: { property: 'border-color', value: '#999' } },
          'visual/non-text-contrast',
        ),
      ),
    ).toEqual({ color: '#999999', part: 'border' });
    // A field boundary finding names the declaration, not the color.
    expect(
      failingColorOf(
        visualFinding(
          { colorRule: { property: 'border-color', value: 'var(--field-border)' } },
          'visual/non-text-contrast',
        ),
      ),
    ).toEqual({ part: 'border', reference: '--field-border' });
    expect(
      failingColorOf(visualFinding({ color: 'rgb(140, 140, 140)' }, 'visual/placeholder-contrast')),
    ).toEqual({ color: '#8c8c8c', part: 'placeholder' });
  });

  it('gives nothing for other rules or a finding without a color', () => {
    expect(failingColorOf(visualFinding({ color: '' }))).toBeUndefined();
    expect(
      failingColorOf(visualFinding({ color: '#777' }, 'visual/graphic-contrast')),
    ).toBeUndefined();
  });
});

describe('matchDesignTokens and designTokenFix', () => {
  const index = buildDesignTokenIndex([
    def('--gray-500', '#777777', 'src/styles/tokens.css', 5),
    def('--color-text-muted', '#777', 'src/styles/tokens.css', 10),
    def('--color-caption', 'var(--gray-500)', 'src/styles/tokens.css', 11),
    def('--color-text-muted', '#a0a0a0', 'src/styles/tokens.css', 18),
    def('--gray-400', '#999', 'src/styles/tokens.css', 6),
    def('$text-faint', '#777', 'src/styles/_legacy.scss', 2),
    def('color.gray.500', '#777777', 'tokens/color.tokens.json', 5),
  ]);

  it('prefers the token the CSS rule references, only its definitions with the color', () => {
    const m = matchDesignTokens(
      visualFinding({
        color: 'rgb(119, 119, 119)',
        colorRule: { value: 'var(--color-text-muted)' },
      }),
      index,
    );
    expect(m).toEqual({
      color: '#777777',
      part: 'text',
      match: 'reference',
      tokens: [
        {
          name: '--color-text-muted',
          file: 'src/styles/tokens.css',
          line: 10,
          value: '#777',
          format: 'css',
        },
      ],
      total: 1,
    });
    expect(designTokenFix(m!, '#767676')).toBe(
      'The text color #777777 comes from the design token `--color-text-muted` in src/styles/tokens.css:10; the suggested passing color is #767676. Change the token, not this one element, if it is meant for this use: every element that uses it gets the fix.',
    );
  });

  it('names every definition of a referenced token when none has the color', () => {
    const m = matchDesignTokens(
      visualFinding({ color: 'rgb(1, 2, 3)', colorRule: { value: 'var(--color-text-muted)' } }),
      index,
    );
    expect(m?.tokens.map((t) => t.line)).toEqual([10, 18]);
    expect(designTokenFix(m!)).toContain(
      'comes from the design token `--color-text-muted`, defined in src/styles/tokens.css:10 and src/styles/tokens.css:18.',
    );
  });

  it('names the referenced token of a finding that has no color, with every definition', () => {
    const m = matchDesignTokens(
      visualFinding(
        { colorRule: { property: 'border-color', value: 'var(--gray-400)' } },
        'visual/non-text-contrast',
      ),
      index,
    );
    expect(m).toMatchObject({ part: 'border', match: 'reference', total: 1 });
    expect(m?.color).toBeUndefined();
    expect(designTokenFix(m!, '#6b6b6b')).toBe(
      'The border color comes from the design token `--gray-400` in src/styles/tokens.css:6; the suggested passing color is #6b6b6b. Change the token, not this one element, if it is meant for this use: every element that uses it gets the fix.',
    );
  });

  it('names nothing when the referenced token is not defined in the repo', () => {
    expect(
      matchDesignTokens(
        visualFinding({ color: 'rgb(119, 119, 119)', colorRule: { value: 'var(--lib-muted)' } }),
        index,
      ),
    ).toBeUndefined();
  });

  it('lists every token with the value, aliases first, and says several share it', () => {
    const m = matchDesignTokens(staticFinding('#777777'), index);
    expect(m?.match).toBe('value');
    expect(m?.total).toBe(5);
    expect(m?.tokens.map((t) => `${t.name} ${t.file}:${t.line}`)).toEqual([
      '--color-caption src/styles/tokens.css:11',
      '$text-faint src/styles/_legacy.scss:2',
      '--gray-500 src/styles/tokens.css:5',
      '--color-text-muted src/styles/tokens.css:10',
      'color.gray.500 tokens/color.tokens.json:5',
    ]);
    expect(m?.tokens[0]?.via).toEqual(['--gray-500']);
    expect(designTokenFix(m!, '#767676')).toBe(
      "The text color #777777 is the value of 5 design tokens: `--color-caption` in src/styles/tokens.css:11 (an alias of `--gray-500`), `$text-faint` in src/styles/_legacy.scss:2, `--gray-500` in src/styles/tokens.css:5, `--color-text-muted` in src/styles/tokens.css:10 and `color.gray.500` in tokens/color.tokens.json:5; the suggested passing color is #767676. If this element's color comes from one of them, change that token, not this one element: every element that uses it gets the fix.",
    );
  });

  it('caps the list and says how many there are', () => {
    const many = buildDesignTokenIndex(
      Array.from({ length: 8 }, (_, i) => def(`--t${i}`, '#777', 'src/t.css', i + 1)),
    );
    const m = matchDesignTokens(staticFinding('#777777'), many);
    expect(m?.tokens).toHaveLength(MAX_TOKENS_LISTED);
    expect(m?.total).toBe(8);
    expect(designTokenFix(m!)).toContain(
      'is the value of 8 design tokens (the first 5 are listed): ',
    );
  });

  it('names a single token with the value', () => {
    const m = matchDesignTokens(staticFinding('#999999'), index);
    expect(designTokenFix(m!)).toBe(
      "The text color #999999 is the value of the design token `--gray-400` in src/styles/tokens.css:6. If this element's color comes from that token, change the token, not this one element: every element that uses it gets the fix.",
    );
  });

  it('names nothing for a color no token has', () => {
    expect(matchDesignTokens(staticFinding('#4a4a4a'), index)).toBeUndefined();
  });
});

describe('withDesignTokens', () => {
  const index = buildDesignTokenIndex([def('--gray-400', '#999', 'src/tokens.css', 6)]);

  it('adds the evidence and the fix sentence, and keeps id, tier, target and message', () => {
    const f = staticFinding('#999999');
    const out = withDesignTokens(f, index);
    expect(out.id).toBe(f.id);
    expect(out.tier).toBe(f.tier);
    expect(out.target).toEqual(f.target);
    expect(out.message).toBe(f.message);
    expect(out.evidence.data?.['designTokens']).toMatchObject({
      color: '#999999',
      match: 'value',
      tokens: [{ name: '--gray-400', file: 'src/tokens.css', line: 6 }],
      total: 1,
    });
    expect(out.fix).toBe(
      "Change the text color. The text color #999999 is the value of the design token `--gray-400` in src/tokens.css:6; the suggested passing color is #767676. If this element's color comes from that token, change the token, not this one element: every element that uses it gets the fix.",
    );
    // Idempotent: a second pass changes nothing.
    expect(withDesignTokens(out, index)).toBe(out);
  });

  it('leaves out a suggestion that is for the other part', () => {
    const f = staticFinding('#999999', { suggestedFor: 'background', suggestedColor: '#000000' });
    const bg = buildDesignTokenIndex([def('--surface', '#fff', 'src/tokens.css', 2)]);
    expect(withDesignTokens(f, bg).fix).toContain(
      'The background color #ffffff is the value of the design token `--surface` in src/tokens.css:2; the suggested passing color is #000000.',
    );
    // The text color matches a token, but the suggestion is for the background: no suggestion.
    const text = visualFinding({
      color: 'rgb(153, 153, 153)',
      suggestedColor: '#000000',
      suggestedFor: 'background',
    });
    const out = withDesignTokens(text, index);
    expect(out.evidence.data?.['designTokens']).toMatchObject({ part: 'text' });
    expect(out.fix).not.toContain('suggested passing color');
  });

  it('leaves findings without a match, or with no index, unchanged', () => {
    const f = staticFinding('#4a4a4a');
    expect(withDesignTokens(f, index)).toBe(f);
    expect(
      withDesignTokens(staticFinding('#999999'), undefined).evidence.data?.['designTokens'],
    ).toBeUndefined();
  });
});

describe('loadDesignTokens and mapFindingsToSource', () => {
  let root: string;
  const put = async (file: string, text: string) => {
    await mkdir(dirname(join(root, file)), { recursive: true });
    await writeFile(join(root, file), text);
  };
  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'clear-a11y-tokens-'));
    await put('src/styles/tokens.css', ':root {\n  --gray-400: #999;\n}\n');
    await put(
      'tokens/color.json',
      '{ "color": { "$type": "color", "faint": { "$value": "#999999" } } }',
    );
    await put('package.json', '{ "name": "x", "color": { "$value": "#999999" } }');
    await put('node_modules/lib/tokens.css', ':root { --lib: #999; }');
    await put('dist/app.css', ':root { --built: #999; }');
  });
  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('reads style sheets and token JSON, not package.json, node_modules or build output', async () => {
    const index = await loadDesignTokens(root);
    expect(index.byColor.get('#999999')?.map((t) => `${t.name} ${t.file}:${t.line}`)).toEqual([
      '--gray-400 src/styles/tokens.css:2',
      'color.faint tokens/color.json:1',
    ]);
  });

  it('shares one read through a loader', async () => {
    const load = createDesignTokenLoader(root);
    expect(await load()).toBe(await load());
  });

  it('names the tokens of contrast findings only, and can be turned off', async () => {
    const contrast = staticFinding('#999999');
    const other = createFinding({
      ruleId: 'static/label',
      wcag: ['1.3.1'],
      tier: 'violation',
      confidence: 1,
      engine: 'engine-static',
      page: { url: 'http://127.0.0.1:5173/' },
      target: { selector: '#email' },
      message: 'foreground color: #999999',
    });
    const [mapped, untouched] = await mapFindingsToSource([contrast, other], root, {
      css: false,
      files: [],
    });
    expect(mapped?.evidence.data?.['designTokens']).toMatchObject({ total: 2 });
    expect(mapped?.fix).toContain('is the value of 2 design tokens');
    expect(untouched?.evidence.data?.['designTokens']).toBeUndefined();
    const [off] = await mapFindingsToSource([contrast], root, {
      css: false,
      files: [],
      designTokens: false,
    });
    expect(off?.evidence.data?.['designTokens']).toBeUndefined();
  });
});
