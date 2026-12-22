import {
  blankBlocks,
  isTypeScriptTag,
  mapBlocks,
  neutralizeSvelteIgnores,
  prepareSvelteSource,
} from './source.js';

const lines = (s: string) => s.split('\n').length;

describe('neutralizeSvelteIgnores', () => {
  it('makes every svelte-ignore comment inert without moving anything', () => {
    const code =
      '<!-- svelte-ignore a11y_autofocus -->\n<input autofocus>\n<!-- svelte-ignore a11y-autofocus -->';
    const out = neutralizeSvelteIgnores(code);
    expect(out).not.toContain('svelte-ignore');
    expect(out.length).toBe(code.length);
    expect(out.indexOf('<input')).toBe(code.indexOf('<input'));
  });
});

describe('blankBlocks', () => {
  it('blanks style contents and keeps tags, offsets and line breaks', () => {
    const code =
      '<p>a</p>\n<style lang="scss">\n  $c: red;\n  p { color: $c; }\n</style>\n<p>b</p>';
    const out = blankBlocks(code, 'style');
    expect(out.length).toBe(code.length);
    expect(lines(out)).toBe(lines(code));
    expect(out).not.toContain('$c');
    expect(out).toContain('<style lang="scss">');
    expect(out).toContain('</style>');
    expect(out.indexOf('<p>b</p>')).toBe(code.indexOf('<p>b</p>'));
  });

  it('blanks every block, and only blocks of that tag', () => {
    const code = '<script>let a = 1;</script><styles>x</styles><script context="module">b</script>';
    const out = blankBlocks(code, 'script');
    expect(out).toBe(
      '<script>          </script><styles>x</styles><script context="module"> </script>',
    );
    expect(blankBlocks(code, 'style')).toBe(code);
  });

  it('leaves an unterminated block alone', () => {
    expect(blankBlocks('<style>p { }', 'style')).toBe('<style>p { }');
  });

  it('is linear on adversarial input', () => {
    const code = '<style'.repeat(50_000) + '<style>'.repeat(50_000);
    const t0 = Date.now();
    blankBlocks(code, 'style');
    blankBlocks(code, 'script');
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});

describe('mapBlocks', () => {
  it('gives up when a mapper gives up or changes the length', () => {
    expect(mapBlocks('<script>a</script>', 'script', () => undefined)).toBeUndefined();
    expect(mapBlocks('<script>a</script>', 'script', () => 'ab')).toBeUndefined();
    expect(mapBlocks('<script>a</script>', 'script', () => 'b')).toBe('<script>b</script>');
  });
});

describe('isTypeScriptTag', () => {
  it.each([
    ['<script lang="ts">', true],
    ["<script lang='ts'>", true],
    ['<script context="module" lang="typescript">', true],
    ['<script>', false],
    ['<script lang="coffee">', false],
  ])('%s', (tag, ts) => expect(isTypeScriptTag(tag)).toBe(ts));
});

describe('prepareSvelteSource', () => {
  const code =
    '<script lang="ts">let n: number = 1;</script>\n<style lang="scss">$x: 1;</style>\n<p>{n}</p>';

  it('always blanks styles; scripts stay as written by default', () => {
    const out = prepareSvelteSource(code) ?? '';
    expect(out).toContain('let n: number = 1;');
    expect(out).not.toContain('$x');
  });

  it('strips types with the given function, only in TypeScript scripts', () => {
    const out = prepareSvelteSource(code, 'strip-types', (s) =>
      s.split(': number').join('        '),
    );
    expect(out).toContain('let n         = 1;');
    expect(prepareSvelteSource('<script>let a;</script>', 'strip-types', (s) => s)).toBeUndefined();
  });

  it('blanks scripts last', () => {
    const out = prepareSvelteSource(code, 'blank') ?? '';
    expect(out).not.toContain('number');
    expect(out.length).toBe(code.length);
  });
});
