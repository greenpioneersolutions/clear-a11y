import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createFinding, type Finding } from '@clear-a11y/core';
import {
  createCssSourceResolver,
  cssRuleRefOf,
  decodeDataUrl,
  decodeVlqSegment,
  lineAt,
  linesAgree,
  MAX_FETCHES,
  originalLine,
  parseSourceMap,
  repoPathFromMapSource,
  servedPathCandidates,
  sourceMappingUrlOf,
  type SourceMapV3,
  type TextFetch,
} from './css-rules.js';
import { mapFindingsToSource } from './map-findings.js';

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Base64 VLQ for one number (the encoder the map format specifies). */
const vlq = (n: number): string => {
  let v = n < 0 ? (-n << 1) | 1 : n << 1;
  let out = '';
  do {
    let digit = v & 31;
    v >>>= 5;
    if (v) digit |= 32;
    out += B64[digit];
  } while (v);
  return out;
};

/** `mappings` from absolute [generated column, source, original line, original column] per line. */
const mappingsOf = (lines: [number, number, number, number][][]): string => {
  let src = 0;
  let line = 0;
  let col = 0;
  return lines
    .map((segments) => {
      let gen = 0;
      return segments
        .map(([g, s, l, c]) => {
          const out = [g - gen, s - src, l - line, c - col].map(vlq).join('');
          gen = g;
          src = s;
          line = l;
          col = c;
          return out;
        })
        .join(',');
    })
    .join(';');
};

const ORIGIN = 'http://127.0.0.1:5173';

const finding = (data: Record<string, unknown>, source?: Finding['source']): Finding =>
  createFinding({
    ruleId: 'keyboard/focus-not-visible',
    wcag: ['2.4.7'],
    tier: 'violation',
    confidence: 1,
    engine: 'engine-keyboard',
    page: { url: `${ORIGIN}/` },
    target: { selector: 'button.buy' },
    evidence: { data },
    message: 'Focus is not visible.',
    ...(source ? { source } : {}),
  });

const focusRules = (url: string, line: number) => ({
  focusStyleRules: [
    {
      selector: '.buy:focus',
      declarations: 'outline: none',
      source: { url, line },
      removesOutline: true,
      focusRule: true,
    },
  ],
});

describe('cssRuleRefOf', () => {
  it("reads engine-keyboard's focus style rules: the winning rule that removes the outline", () => {
    const f = finding({
      focusStyleRules: [
        { selector: 'button', declarations: 'border: 0', removesOutline: false, focusRule: false },
        {
          selector: '.buy:focus',
          declarations: 'outline: 0',
          source: { url: `${ORIGIN}/src/app.css`, line: 12 },
          removesOutline: true,
          focusRule: true,
        },
        {
          selector: '*:focus',
          declarations: 'outline: 2px solid',
          source: { url: `${ORIGIN}/src/base.css`, line: 3 },
          removesOutline: false,
          focusRule: true,
        },
      ],
    });
    expect(cssRuleRefOf(f)).toEqual({ url: `${ORIGIN}/src/app.css`, line: 12 });
  });

  it("reads engine-visual's color rule and the first layout cause with a sheet", () => {
    expect(
      cssRuleRefOf(
        finding({ colorRule: { selector: 'p', sheet: { url: `${ORIGIN}/a.css`, line: 4 } } }),
      ),
    ).toEqual({ url: `${ORIGIN}/a.css`, line: 4 });
    expect(
      cssRuleRefOf(
        finding({
          cause: [
            { property: 'width', value: '600px', selector: 'style attribute' },
            { property: 'min-width', sheet: { url: `${ORIGIN}/b.css`, line: 9 } },
          ],
        }),
      ),
    ).toEqual({ url: `${ORIGIN}/b.css`, line: 9 });
  });

  it('ignores missing, non-http, over-long and out-of-range references', () => {
    expect(cssRuleRefOf(finding({}))).toBeUndefined();
    expect(cssRuleRefOf(finding({ colorRule: { source: 'a.css line 3' } }))).toBeUndefined();
    for (const sheet of [
      { url: 'data:text/css,a{}', line: 1 },
      { url: 'javascript:alert(1)', line: 1 },
      { url: `${ORIGIN}/${'a'.repeat(3000)}.css`, line: 1 },
      { url: `${ORIGIN}/a.css`, line: 0 },
      { url: `${ORIGIN}/a.css`, line: 1.5 },
      { url: `${ORIGIN}/a.css`, line: 2_000_000 },
      { url: `${ORIGIN}/a.css`, line: '3' },
    ])
      expect(cssRuleRefOf(finding({ colorRule: { sheet } }))).toBeUndefined();
  });
});

describe('lines', () => {
  it('reads one line, with CRLF line ends', () => {
    expect(lineAt('a\r\nb\nc', 2)).toBe('b');
    expect(lineAt('a\nb', 3)).toBeUndefined();
    expect(lineAt('a\nb\n', 3)).toBe('');
  });

  it('agrees when the line and its neighbours read the same, ignoring indentation', () => {
    const repo = '.a {\n  color: red;\n}\n.buy:focus {\n  outline: none;\n}\n';
    const served = '.a {\n    color: red;\n}\n.buy:focus {\n    outline: none;\n}\n';
    expect(linesAgree(served, repo, 4)).toBe(true);
    // A brace alone proves nothing.
    expect(linesAgree(served, repo, 3)).toBe(false);
    // A neighbour differs: the build added a line below the rule.
    const changed = '.a {\n  color: red;\n}\n.buy:focus {\n  /* added */\n  outline: none;\n}\n';
    expect(linesAgree(changed, repo, 4)).toBe(false);
    expect(linesAgree(served, repo, 40)).toBe(false);
  });
});

describe('sourceMappingUrlOf', () => {
  it('reads the last /*# and /*@ comment, and only a CSS comment', () => {
    expect(sourceMappingUrlOf('a{}\n/*# sourceMappingURL=app.css.map */')).toBe('app.css.map');
    expect(sourceMappingUrlOf('a{}\n/*@ sourceMappingURL=old.map*/')).toBe('old.map');
    expect(
      sourceMappingUrlOf('/*# sourceMappingURL=first.map */\n/*# sourceMappingURL=last.map */'),
    ).toBe('last.map');
    expect(sourceMappingUrlOf('//# sourceMappingURL=app.js.map')).toBeUndefined();
    expect(sourceMappingUrlOf('a{content:"sourceMappingURL=x"}')).toBeUndefined();
    expect(sourceMappingUrlOf('/*# sourceMappingURL=open.map')).toBeUndefined();
    expect(sourceMappingUrlOf('a{}')).toBeUndefined();
  });

  it('stays linear on hostile input', () => {
    const hostile = `/*# ${'sourceMappingURL='.repeat(100_000)}${' '.repeat(100_000)}`;
    expect(sourceMappingUrlOf(hostile)).toBeUndefined();
    const longUrl = `/*# sourceMappingURL=${'a'.repeat(1_000_000)}`;
    expect(sourceMappingUrlOf(longUrl)).toBeUndefined();
  });
});

describe('data: URLs', () => {
  it('decodes base64 and percent-encoded JSON maps, and nothing else', () => {
    const json = '{"version":3}';
    expect(
      decodeDataUrl(`data:application/json;base64,${Buffer.from(json).toString('base64')}`),
    ).toBe(json);
    expect(
      decodeDataUrl(
        `data:application/json;charset=utf-8;base64,${Buffer.from(json).toString('base64')}`,
      ),
    ).toBe(json);
    expect(decodeDataUrl(`data:application/json,${encodeURIComponent(json)}`)).toBe(json);
    expect(decodeDataUrl('data:text/html,<script>')).toBeUndefined();
    expect(decodeDataUrl('data:application/json,%E0%A4%A')).toBeUndefined();
    expect(decodeDataUrl('http://x/a.map')).toBeUndefined();
  });
});

describe('parseSourceMap', () => {
  it("reads version 3 maps, with or without the )]}' line", () => {
    const map = { version: 3, sources: ['a.css', null], mappings: 'AAAA', sourceRoot: '/src' };
    expect(parseSourceMap(JSON.stringify(map))).toEqual({
      sources: ['a.css', null],
      mappings: 'AAAA',
      sourceRoot: '/src',
    });
    expect(parseSourceMap(`)]}'\n${JSON.stringify(map)}`)).toMatchObject({ mappings: 'AAAA' });
  });

  it('refuses other versions, index maps, bad JSON and bad fields', () => {
    expect(parseSourceMap('{"version":2,"sources":[],"mappings":""}')).toBeUndefined();
    expect(parseSourceMap('{"version":3,"sections":[]}')).toBeUndefined();
    expect(parseSourceMap('{"version":3,"sources":[1],"mappings":""}')).toBeUndefined();
    expect(parseSourceMap('not json')).toBeUndefined();
  });
});

describe('decodeVlqSegment', () => {
  it('decodes fields, signs and continuation digits', () => {
    expect(decodeVlqSegment('AAAA')).toEqual([0, 0, 0, 0]);
    expect(decodeVlqSegment('SAAQ')).toEqual([9, 0, 0, 8]);
    expect(decodeVlqSegment('D')).toEqual([-1]);
    expect(decodeVlqSegment('gB')).toEqual([16]);
    for (const n of [0, 1, -1, 15, 16, -16, 1000, -123456, 2 ** 20])
      expect(decodeVlqSegment(vlq(n))).toEqual([n]);
  });

  it('refuses bad characters, unfinished numbers and numbers past 32 bits', () => {
    expect(decodeVlqSegment('A*A')).toBeUndefined();
    expect(decodeVlqSegment('g')).toBeUndefined();
    expect(decodeVlqSegment('g'.repeat(100_000))).toBeUndefined();
  });
});

describe('originalLine', () => {
  const map = (lines: [number, number, number, number][][], extra: Partial<SourceMapV3> = {}) => ({
    sources: ['src/app.scss', 'src/other.scss'],
    mappings: mappingsOf(lines),
    ...extra,
  });

  it("gives the line's first mapped segment, 1-based", () => {
    const m = map([
      [[0, 0, 0, 0]],
      [],
      [
        [0, 0, 7, 0],
        [12, 0, 8, 2],
      ],
    ]);
    expect(originalLine(m, 1)).toEqual({ source: 'src/app.scss', line: 1 });
    expect(originalLine(m, 3)).toEqual({ source: 'src/app.scss', line: 8 });
    // No segment on the line, or past the last line.
    expect(originalLine(m, 2)).toBeUndefined();
    expect(originalLine(m, 9)).toBeUndefined();
  });

  it('keeps state across lines and joins sourceRoot', () => {
    const m = map([[[0, 1, 30, 0]], [[0, 1, 31, 4]]], { sourceRoot: 'webpack:///' });
    expect(originalLine(m, 2)).toEqual({ source: 'webpack:///src/other.scss', line: 32 });
  });

  it('gives nothing for minified lines: several sources or far-apart lines', () => {
    expect(
      originalLine(
        map([
          [
            [0, 0, 1, 0],
            [10, 1, 1, 0],
          ],
        ]),
        1,
      ),
    ).toBeUndefined();
    expect(
      originalLine(
        map([
          [
            [0, 0, 1, 0],
            [10, 0, 40, 0],
          ],
        ]),
        1,
      ),
    ).toBeUndefined();
  });

  it('refuses broken mappings and sources it does not have', () => {
    expect(originalLine({ sources: ['a'], mappings: 'AA' }, 1)).toBeUndefined();
    expect(originalLine({ sources: ['a'], mappings: '!!!!' }, 1)).toBeUndefined();
    expect(originalLine({ sources: ['a'], mappings: mappingsOf([[[0, 3, 0, 0]]]) }, 1)).toBe(
      undefined,
    );
    expect(originalLine({ sources: [null], mappings: 'AAAA' }, 1)).toBeUndefined();
  });

  it('reads long mappings in one pass', () => {
    const lines = Array.from({ length: 50_000 }, (_, i): [number, number, number, number][] => [
      [0, 0, i, 0],
    ]);
    expect(originalLine(map(lines), 50_000)).toEqual({ source: 'src/app.scss', line: 50_000 });
  });
});

describe('repoPathFromMapSource', () => {
  const root = '/home/me/shop';
  const mapUrl = `${ORIGIN}/assets/app.css.map`;
  it('reads webpack, file, absolute, Vite /@fs, server and relative paths', () => {
    expect(repoPathFromMapSource('webpack://shop/./src/app.css', mapUrl, root)).toBe('src/app.css');
    expect(repoPathFromMapSource('webpack:///./src/app.css?abc', mapUrl, root)).toBe('src/app.css');
    expect(repoPathFromMapSource(pathToFileURL(`${root}/src/a.scss`).href, mapUrl, root)).toBe(
      'src/a.scss',
    );
    expect(repoPathFromMapSource(`${root}/src/a.scss`, mapUrl, root)).toBe('src/a.scss');
    expect(repoPathFromMapSource(`/@fs${root}/src/a.scss`, mapUrl, root)).toBe('src/a.scss');
    expect(repoPathFromMapSource('/src/a.css', mapUrl, root)).toBe('src/a.css');
    expect(repoPathFromMapSource('../src/a.scss', mapUrl, root)).toBe('src/a.scss');
  });

  it('refuses other origins, paths outside the repo and node_modules', () => {
    expect(repoPathFromMapSource('http://evil.test/src/a.css', mapUrl, root)).toBeUndefined();
    expect(repoPathFromMapSource('file:///etc/passwd', mapUrl, root)).toBeUndefined();
    expect(repoPathFromMapSource('/@fs/etc/passwd', mapUrl, root)).toBeUndefined();
    expect(repoPathFromMapSource('C:\\other\\a.css', mapUrl, root)).toBeUndefined();
    expect(repoPathFromMapSource('webpack://shop/../../etc/passwd', mapUrl, root)).toBe(undefined);
    expect(repoPathFromMapSource('webpack://shop', mapUrl, root)).toBeUndefined();
    expect(
      repoPathFromMapSource('/node_modules/bootstrap/dist/bootstrap.css', mapUrl, root),
    ).toBeUndefined();
    expect(repoPathFromMapSource('', mapUrl, root)).toBeUndefined();
    expect(repoPathFromMapSource(`/${'a/'.repeat(2000)}`, mapUrl, root)).toBeUndefined();
  });
});

describe('servedPathCandidates', () => {
  it('tries the path, index.html for a folder, and public/', () => {
    expect(servedPathCandidates(`${ORIGIN}/src/app.css?t=123`, '/r')).toEqual([
      'src/app.css',
      'public/src/app.css',
    ]);
    expect(servedPathCandidates(`${ORIGIN}/`, '/r')).toEqual(['index.html', 'public/index.html']);
    expect(servedPathCandidates(`${ORIGIN}/a%2F..%2F..%2Fetc%2Fpasswd`, '/r')).toEqual([]);
    expect(servedPathCandidates(`${ORIGIN}/%E0%A4%A`, '/r')).toEqual([]);
    expect(servedPathCandidates('not a url', '/r')).toEqual([]);
  });
});

describe('createCssSourceResolver and mapFindingsToSource', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'clear-a11y-css-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });
  const write = async (rel: string, text: string) => {
    await mkdir(dirname(join(root, rel)), { recursive: true });
    await writeFile(join(root, rel), text);
  };

  /** A fake local dev server: URL -> body (or a status). */
  const server = (routes: Record<string, string | number>) => {
    const seen: string[] = [];
    const fetch: TextFetch = async (url, init) => {
      seen.push(url);
      expect(init?.redirect).toBe('manual');
      const body = routes[url];
      if (body === undefined || typeof body === 'number')
        return { ok: false, status: body ?? 404, text: async () => '' };
      return { ok: true, status: 200, text: async () => body };
    };
    return { fetch, seen };
  };

  const appCss = '.a {\n  color: red;\n}\n.buy:focus {\n  outline: none;\n}\n';

  it('maps a style sheet the dev server serves as it is (served-file)', async () => {
    await write('src/app.css', appCss);
    const { fetch } = server({ [`${ORIGIN}/src/app.css`]: appCss });
    const resolve = createCssSourceResolver(root, { fetch });
    expect(await resolve({ url: `${ORIGIN}/src/app.css`, line: 4 }, `${ORIGIN}/`)).toEqual({
      file: 'src/app.css',
      line: 4,
      via: 'served-file',
    });
  });

  it('maps a public/ file and a page <style> by its document line', async () => {
    await write('public/theme.css', appCss);
    const html = '<!doctype html>\n<style>\n  .buy:focus { outline: 0 }\n</style>\n';
    await write('index.html', html);
    const { fetch } = server({ [`${ORIGIN}/theme.css`]: appCss, [`${ORIGIN}/`]: html });
    const resolve = createCssSourceResolver(root, { fetch });
    expect(await resolve({ url: `${ORIGIN}/theme.css`, line: 5 }, `${ORIGIN}/`)).toMatchObject({
      file: 'public/theme.css',
      line: 5,
    });
    expect(await resolve({ url: `${ORIGIN}/`, line: 3 }, `${ORIGIN}/`)).toMatchObject({
      file: 'index.html',
      line: 3,
      via: 'served-file',
    });
  });

  it('follows a source map to the original file and line (source-map)', async () => {
    const scss = '$c: red;\n.buy {\n  &:focus {\n    outline: none;\n  }\n}\n';
    await write('src/styles/app.scss', scss);
    const built = '.buy:focus {\n  outline: none;\n}\n/*# sourceMappingURL=app.css.map */';
    const map = JSON.stringify({
      version: 3,
      sources: ['webpack://shop/./src/styles/app.scss'],
      mappings: mappingsOf([[[0, 0, 2, 2]], [[2, 0, 3, 4]]]),
    });
    const { fetch, seen } = server({
      [`${ORIGIN}/assets/app.css`]: built,
      [`${ORIGIN}/assets/app.css.map`]: map,
    });
    const resolve = createCssSourceResolver(root, { fetch });
    expect(await resolve({ url: `${ORIGIN}/assets/app.css`, line: 1 }, `${ORIGIN}/`)).toEqual({
      file: 'src/styles/app.scss',
      line: 3,
      via: 'source-map',
    });
    expect(await resolve({ url: `${ORIGIN}/assets/app.css`, line: 2 }, `${ORIGIN}/`)).toEqual({
      file: 'src/styles/app.scss',
      line: 4,
      via: 'source-map',
    });
    // Each URL fetched once.
    expect(seen.filter((u) => u.endsWith('app.css.map'))).toHaveLength(1);
  });

  it('reads an inline data: source map', async () => {
    await write('src/app.scss', '.x {\n  color: #aaa;\n}\n');
    const map = JSON.stringify({
      version: 3,
      sources: [`${root}/src/app.scss`],
      mappings: mappingsOf([[[0, 0, 0, 0]], [[2, 0, 1, 2]]]),
    });
    const css = `.x {\n  color: #aaa;\n}\n/*# sourceMappingURL=data:application/json;base64,${Buffer.from(map).toString('base64')} */`;
    const { fetch } = server({ [`${ORIGIN}/src/app.scss?direct`]: css });
    const resolve = createCssSourceResolver(root, { fetch });
    expect(await resolve({ url: `${ORIGIN}/src/app.scss?direct`, line: 2 }, `${ORIGIN}/`)).toEqual({
      file: 'src/app.scss',
      line: 2,
      via: 'served-file',
    });
    // The served text differs from the repo file: only the map can say where the line is.
    await write('src/app.scss', '// theme\n.x {\n  color: #aaa;\n}\n');
    const map2 = JSON.stringify({
      version: 3,
      sources: [`${root}/src/app.scss`],
      mappings: mappingsOf([[[0, 0, 1, 0]], [[2, 0, 2, 2]]]),
    });
    const css2 = `.x {\n  color: #aaa;\n}\n/*# sourceMappingURL=data:application/json;base64,${Buffer.from(map2).toString('base64')} */`;
    const { fetch: fetch2 } = server({ [`${ORIGIN}/src/app.scss?direct`]: css2 });
    expect(
      await createCssSourceResolver(root, { fetch: fetch2 })(
        { url: `${ORIGIN}/src/app.scss?direct`, line: 2 },
        `${ORIGIN}/`,
      ),
    ).toEqual({ file: 'src/app.scss', line: 3, via: 'source-map' });
  });

  it('fetches nothing off this machine or off the page origin, and maps nothing outside the repo', async () => {
    const { fetch, seen } = server({});
    const resolve = createCssSourceResolver(root, { fetch });
    expect(await resolve({ url: 'https://cdn.test/app.css', line: 1 }, `${ORIGIN}/`)).toBe(
      undefined,
    );
    expect(
      await resolve({ url: 'http://127.0.0.1:9999/app.css', line: 1 }, `${ORIGIN}/`),
    ).toBeUndefined();
    expect(
      await resolve({ url: 'https://shop.test/app.css', line: 1 }, 'https://shop.test/'),
    ).toBeUndefined();
    expect(seen).toEqual([]);

    const built = '.a{}\n/*# sourceMappingURL=http://evil.test/app.css.map */';
    const outside = JSON.stringify({
      version: 3,
      sources: ['file:///etc/passwd'],
      mappings: 'AAAA',
    });
    const s2 = server({
      [`${ORIGIN}/a.css`]: built,
      [`${ORIGIN}/b.css`]: '.a{}\n/*# sourceMappingURL=b.css.map */',
      [`${ORIGIN}/b.css.map`]: outside,
      [`${ORIGIN}/c.css`]: 302,
    });
    const r2 = createCssSourceResolver(root, { fetch: s2.fetch });
    expect(await r2({ url: `${ORIGIN}/a.css`, line: 1 }, `${ORIGIN}/`)).toBeUndefined();
    expect(s2.seen).not.toContain('http://evil.test/app.css.map');
    expect(await r2({ url: `${ORIGIN}/b.css`, line: 1 }, `${ORIGIN}/`)).toBeUndefined();
    expect(await r2({ url: `${ORIGIN}/c.css`, line: 1 }, `${ORIGIN}/`)).toBeUndefined();
  });

  it('refuses oversized responses and stops fetching after MAX_FETCHES', async () => {
    const big: TextFetch = async () => ({
      ok: true,
      status: 200,
      headers: { get: (n: string) => (n === 'content-length' ? '999999999' : null) },
      text: async () => {
        throw new Error('should not read the body');
      },
    });
    expect(
      await createCssSourceResolver(root, { fetch: big })(
        { url: `${ORIGIN}/a.css`, line: 1 },
        `${ORIGIN}/`,
      ),
    ).toBeUndefined();
    const { fetch, seen } = server({});
    const resolve = createCssSourceResolver(root, { fetch });
    for (let i = 0; i < MAX_FETCHES + 10; i++)
      await resolve({ url: `${ORIGIN}/s${i}.css`, line: 1 }, `${ORIGIN}/`);
    expect(seen).toHaveLength(MAX_FETCHES);
  });

  it('never throws when fetch fails', async () => {
    const failing: TextFetch = async () => Promise.reject(new Error('ECONNREFUSED'));
    expect(
      await createCssSourceResolver(root, { fetch: failing })(
        { url: `${ORIGIN}/a.css`, line: 1 },
        `${ORIGIN}/`,
      ),
    ).toBeUndefined();
  });

  it("uses the stylesheet line as the finding's source when the element can't be found", async () => {
    await write('src/app.css', appCss);
    const { fetch } = server({ [`${ORIGIN}/src/app.css`]: appCss });
    const [mapped] = await mapFindingsToSource(
      [finding(focusRules(`${ORIGIN}/src/app.css`, 4))],
      root,
      { css: { fetch }, files: [] },
    );
    expect(mapped?.source).toEqual({ file: 'src/app.css', line: 4 });
    expect(mapped?.evidence.data).toMatchObject({
      cssSource: { file: 'src/app.css', line: 4, via: 'served-file' },
      sourceMatch: { strategy: 'css-rule', via: 'served-file', confidence: 0.95 },
    });
  });

  it('keeps an existing source and adds cssSource next to it', async () => {
    await write('src/app.css', appCss);
    const { fetch } = server({ [`${ORIGIN}/src/app.css`]: appCss });
    const own = { file: 'src/Buy.tsx', line: 8 };
    const [mapped] = await mapFindingsToSource(
      [finding(focusRules(`${ORIGIN}/src/app.css`, 4), own)],
      root,
      { css: { fetch }, files: [] },
    );
    expect(mapped?.source).toEqual(own);
    expect(mapped?.evidence.data?.['cssSource']).toEqual({
      file: 'src/app.css',
      line: 4,
      via: 'served-file',
    });
    expect(mapped?.evidence.data?.['sourceMatch']).toBeUndefined();
  });

  it('keeps an element match over the stylesheet line, and respects minConfidence', async () => {
    await write('src/Buy.tsx', '<button\n  data-testid="buy-now"\n>Buy</button>\n');
    await write('src/app.css', appCss);
    const { fetch } = server({ [`${ORIGIN}/src/app.css`]: appCss });
    const f = {
      ...finding(focusRules(`${ORIGIN}/src/app.css`, 4)),
      target: { selector: '[data-testid="buy-now"]' },
    };
    const [byElement] = await mapFindingsToSource([f], root, {
      css: { fetch },
      files: ['src/Buy.tsx'],
    });
    expect(byElement?.source?.file).toBe('src/Buy.tsx');
    expect(byElement?.evidence.data?.['cssSource']).toMatchObject({ file: 'src/app.css' });

    const [strict] = await mapFindingsToSource(
      [finding(focusRules(`${ORIGIN}/src/app.css`, 4))],
      root,
      { css: { fetch }, files: [], minConfidence: 0.99 },
    );
    expect(strict?.source).toBeUndefined();
    expect(strict?.evidence.data?.['cssSource']).toMatchObject({ file: 'src/app.css' });
  });

  it('does nothing with css: false', async () => {
    const { seen } = server({});
    const [mapped] = await mapFindingsToSource(
      [finding(focusRules(`${ORIGIN}/src/app.css`, 4))],
      root,
      { css: false, files: [] },
    );
    expect(mapped?.evidence.data?.['cssSource']).toBeUndefined();
    expect(seen).toEqual([]);
  });
});
