import { componentAttributes, readSvelte, svelteImports, svelteSetsTitle } from './svelte.js';

const sets = (code: string) => svelteSetsTitle(readSvelte('src/routes/+page.svelte', code));

describe('readSvelte', () => {
  it('finds a <title> in <svelte:head>', () => {
    expect(
      sets('<svelte:head>\n  <title>Cart | Shop</title>\n</svelte:head>\n<h1>Cart</h1>\n'),
    ).toBe(true);
    expect(sets('<svelte:head><title>{data.title}</title></svelte:head>')).toBe(true);
  });

  it('counts a component or {@html} in <svelte:head>, and a title prop on a head-like component', () => {
    expect(sets('<svelte:head><MetaTags /></svelte:head>')).toBe(true);
    expect(sets('<svelte:head>{@html head}</svelte:head>')).toBe(true);
    expect(sets('<Seo title="Orders" />')).toBe(true);
    expect(sets('<MetaTags {title} description="x" />')).toBe(true);
    expect(sets('<PageLayout {...props} />')).toBe(true);
  });

  it('counts document.title in a script, and a script that does not parse', () => {
    expect(sets("<script>\n  document.title = 'Cart';\n</script>\n<h1>Cart</h1>")).toBe(true);
    expect(sets('<script lang="ts">\n  let = = ;\n</script>')).toBe(true);
  });

  it('ignores an SVG <title>, a <title> in a comment or a string, and a title on other components', () => {
    expect(sets('<svg><title>Cart icon</title></svg>\n<h1>Cart</h1>')).toBe(false);
    expect(sets('<!-- <svelte:head><title>x</title></svelte:head> -->\n<h1>Cart</h1>')).toBe(false);
    expect(
      sets("<script>\n  const t = '<svelte:head><title>x</title></svelte:head>';\n</script>"),
    ).toBe(false);
    expect(sets('<Card title="Orders" />\n<h1>Orders</h1>')).toBe(false);
  });

  it("lists the scripts' imports", () => {
    const file = readSvelte(
      'src/routes/+page.svelte',
      '<script context="module">\n  import { load } from \'./data\';\n</script>\n<script lang="ts">\n  import Seo from \'$lib/Seo.svelte\';\n</script>\n<Seo />',
    );
    expect(svelteImports(file)).toEqual(['./data', '$lib/Seo.svelte']);
  });

  it('reads attribute names by hand', () => {
    expect(
      componentAttributes(
        ' title="a > b" {count} bind:value={v} on:click={() => go({ a: 1 })} />',
        0,
      ),
    ).toEqual(['title', 'count', 'value', 'click']);
  });

  it('reads a long adversarial file quickly', () => {
    const long = `<Seo ${'{'.repeat(50_000)} ${'<svelte:head'.repeat(5_000)} ${'<script'.repeat(5_000)}`;
    const started = Date.now();
    readSvelte('x.svelte', long);
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});
