import * as svelte from 'svelte/compiler';
import { FindingSchema } from '@clear-a11y/core';
import { toFindings } from '../to-finding.js';
import {
  lintSvelteSource,
  loadSvelteCompiler,
  offsetOf,
  type SvelteCompiler,
  type SvelteWarning,
} from './lint.js';

// The Svelte 5 dev dependency; Svelte 4 is covered below with its recorded warnings.
const compiler = svelte as unknown as SvelteCompiler;
const lint = (code: string, file = 'src/lib/Card.svelte') => lintSvelteSource(compiler, code, file);

describe('loadSvelteCompiler', () => {
  it('loads the installed compiler from our own resolution', async () => {
    const loaded = await loadSvelteCompiler();
    expect(loaded.ok).toBe(true);
  });

  it('explains, without throwing, when svelte is not installed', async () => {
    const loaded = await loadSvelteCompiler(() => Promise.reject(new Error('Cannot find package')));
    expect(loaded).toEqual({
      ok: false,
      reason: expect.stringContaining('optional peer dependency'),
    });
  });

  it('refuses versions whose warnings are not mapped', async () => {
    const loaded = await loadSvelteCompiler(() =>
      Promise.resolve({ VERSION: '3.59.2', compile: () => ({ warnings: [] }), parse: () => ({}) }),
    );
    expect(loaded).toEqual({ ok: false, reason: expect.stringContaining('3.59.2') });
  });
});

describe('lintSvelteSource (Svelte 5)', () => {
  it('reports file, line, column, element, component and a clean message', () => {
    const r = lint(['<article>', '  <img src={url}>', '</article>'].join('\n'));
    expect(r.error).toBeUndefined();
    expect(r.messages).toEqual([
      expect.objectContaining({
        file: 'src/lib/Card.svelte',
        lintRuleId: 'svelte/a11y_missing_attribute',
        line: 2,
        column: 3,
        message: '`<img>` element should have an alt attribute',
        component: 'Card',
        snippet: '<img src={url}>',
      }),
    ]);
    expect(r.messages[0]?.element).toMatchObject({
      tag: 'img',
      isDomElement: true,
      hasSpread: false,
    });
  });

  it('ignores svelte-ignore comments: a repo cannot hide barriers from an audit', () => {
    const r = lint('<!-- svelte-ignore a11y_autofocus -->\n<input aria-label="Search" autofocus>');
    expect(r.messages.map((m) => m.lintRuleId)).toEqual(['svelte/a11y_autofocus']);
    expect(r.messages[0]?.line).toBe(2);
  });

  it('reads TypeScript and preprocessor styles without moving positions', () => {
    const r = lint(
      [
        '<script lang="ts">',
        '  enum Size { S, M }',
        '  let size: Size = Size.S;',
        '</script>',
        '<div onclick={() => (size = Size.M)}>Grow</div>',
        '<style lang="scss">',
        '  $c: red;',
        '  div { color: $c; }',
        '</style>',
      ].join('\n'),
    );
    expect(r.error).toBeUndefined();
    expect(r.messages.map((m) => [m.lintRuleId, m.line, m.column])).toEqual(
      expect.arrayContaining([
        ['svelte/a11y_click_events_have_key_events', 5, 1],
        ['svelte/a11y_no_static_element_interactions', 5, 1],
      ]),
    );
  });

  it('drops warnings that are not about accessibility', () => {
    const r = lint(
      '<script>export let unused;</script>\n<p class="x">Hi</p>\n<style>.y { color: red; }</style>',
    );
    expect(r.messages).toEqual([]);
  });

  it('reports a file the compiler cannot read as an error, not as findings', () => {
    const r = lint('<div>{#if a}</div>');
    expect(r.messages).toEqual([]);
    expect(r.error).toMatch(/line \d+/);
  });

  it('becomes valid findings with the criteria of the element the warning is about', () => {
    const r = lint(
      [
        '<img src="/a.png">',
        '<iframe src="/map"></iframe>',
        '<button><svg viewBox="0 0 4 4"><path d="M0 0h4v4H0z"></path></svg></button>',
        '<h2></h2>',
      ].join('\n'),
      'src/routes/+page.svelte',
    );
    const findings = toFindings(r.messages);
    for (const f of findings) expect(() => FindingSchema.parse(f)).not.toThrow();
    const byLine = new Map(findings.map((f) => [f.source?.line, f]));
    expect(byLine.get(1)).toMatchObject({
      ruleId: 'repo/svelte/a11y_missing_attribute',
      wcag: ['1.1.1'],
      tier: 'violation',
      target: { selector: '<img src="/a.png">' },
    });
    expect(byLine.get(2)).toMatchObject({ wcag: ['4.1.2'], tier: 'likely' });
    expect(byLine.get(2)?.message).toContain('iframe');
    expect(byLine.get(3)).toMatchObject({
      ruleId: 'repo/svelte/a11y_consider_explicit_label',
      wcag: ['4.1.2'],
    });
    expect(byLine.get(4)).toMatchObject({
      ruleId: 'repo/svelte/a11y_missing_content',
      wcag: ['1.3.1', '2.4.6'],
    });
    expect(findings[0]?.source?.component).toBe('Page');
  });

  it('keeps alt from a spread prop or an action a question of likely, not violation', () => {
    const r = lint('<img src="/a.png" {...rest}>\n<img src="/b.png" use:lazy>');
    // Svelte stays quiet when spread props could supply alt; an action could set it too.
    const findings = toFindings(r.messages);
    expect(findings.every((f) => f.tier !== 'violation')).toBe(true);
  });
});

describe('lintSvelteSource (Svelte 4 warnings)', () => {
  // Recorded from svelte@4.2.20 compiling this component with its types blanked out (it refuses
  // the TypeScript as written: "Unexpected token", line 2), plus one warning that isn't about
  // accessibility. Positions are Svelte's: line 1-based, column 0-based.
  const code = [
    '<script lang="ts">',
    '  export let src: string;',
    '  let quantity: number = 1;',
    '</script>',
    '<img {src}>',
    '<input type="number" bind:value={quantity} autofocus>',
    '<figure><img src="/m.png" alt="Trail map"><figcaption>Map</figcaption><p>2026</p></figure>',
  ].join('\n');
  const recorded: SvelteWarning[] = [
    {
      code: 'a11y-missing-attribute',
      message: 'A11y: <img> element should have an alt attribute',
      start: { line: 5, column: 0, character: 83 },
    },
    {
      code: 'a11y-autofocus',
      message: 'A11y: Avoid using autofocus',
      start: { line: 6, column: 43, character: 138 },
    },
    {
      code: 'a11y-structure',
      message: 'A11y: <figcaption> must be first or last child of <figure>',
      start: { line: 7, column: 42, character: 191 },
    },
    { code: 'missing-declaration', message: "'x' is not defined", start: { line: 1, column: 0 } },
  ];
  const sources: string[] = [];
  const svelte4: SvelteCompiler = {
    VERSION: '4.2.20',
    compile: (source) => {
      sources.push(source);
      // Svelte 4 reads only JavaScript: like the real compiler, refuse type annotations.
      if (source.includes(': string'))
        throw Object.assign(new Error('Unexpected token'), { start: { line: 2, column: 16 } });
      return { warnings: recorded };
    },
    // Svelte 4 and 5 return the same legacy AST.
    parse: (source) => svelte.parse(source),
  };

  it('normalizes codes and messages to the Svelte 5 rule ids', () => {
    const r = lintSvelteSource(svelte4, code, 'src/lib/Map.svelte');
    expect(r.error).toBeUndefined();
    expect(r.messages.map((m) => [m.lintRuleId, m.line, m.column, m.message])).toEqual([
      ['svelte/a11y_missing_attribute', 5, 1, '<img> element should have an alt attribute'],
      ['svelte/a11y_autofocus', 6, 44, 'Avoid using autofocus'],
      [
        'svelte/a11y_figcaption_index',
        7,
        43,
        '<figcaption> must be first or last child of <figure>',
      ],
    ]);
    expect(r.messages[0]?.element?.tag).toBe('img');
    expect(r.messages[2]?.element?.tag).toBe('figcaption');
  });

  it('gives the compiler the TypeScript with its types blanked out, offsets unchanged', () => {
    sources.length = 0;
    lintSvelteSource(svelte4, code, 'src/lib/Map.svelte');
    const stripped = sources.at(-1) ?? '';
    expect(stripped).toContain('export let src');
    expect(stripped).toContain('let quantity');
    expect(stripped).not.toContain(': number');
    expect(stripped.length).toBe(code.length);
  });
});

describe('offsetOf', () => {
  it('turns a 1-based line and 0-based column into an offset', () => {
    expect(offsetOf('ab\ncd', 2, 1)).toBe(4);
    expect(offsetOf('ab', 3, 0)).toBeUndefined();
    expect(offsetOf('ab', 0, 0)).toBeUndefined();
  });
});
