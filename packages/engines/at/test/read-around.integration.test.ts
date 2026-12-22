import { fixtureHarness } from '@clear-a11y/test-utils';
import { formatSpokenAround, readSpokenAround } from '../src/index.js';

// The virtual screen reader's reading of one element and its neighbours (#182): what a logged
// issue in guided review stores in `evidence.announcement`.
const harness = fixtureHarness();
afterAll(() => harness.close());

const PAGE = `<!doctype html><html lang="en"><head><title>Shop</title></head><body>
  <nav aria-label="Main"><a href="/">Home</a> <a href="/shop">Shop</a></nav>
  <main>
    <button id="menu" type="button" value="open">Menu</button>
    <h1>Socks</h1>
    <p>Warm wool socks.</p>
    <p id="gone" hidden>Not shown</p>
    <ul id="sizes"><li>Small</li><li>Large</li></ul>
  </main>
</body></html>`;

async function around(selector: string) {
  const fx = await harness.open('blank.html');
  await fx.page.setContent(PAGE);
  const el = await fx.page.$(selector);
  if (!el) throw new Error(`no ${selector}`);
  try {
    return await readSpokenAround(el);
  } finally {
    await el.dispose();
  }
}

describe('readSpokenAround (integration)', () => {
  it('reads the element and the items just before and after it', async () => {
    const read = await around('#menu');
    expect(read).toBeDefined();
    // The button as real screen readers say it: its value is left out.
    expect(read!.at).toEqual(['button, Menu']);
    expect(read!.before.length).toBeGreaterThan(0);
    expect(read!.before.length).toBeLessThanOrEqual(3);
    expect(read!.before.join(' | ')).toMatch(/Shop/);
    expect(read!.after.length).toBeLessThanOrEqual(3);
    expect(read!.after.join(' | ')).toMatch(/Socks/);
    const text = formatSpokenAround(read!);
    expect(text).toContain('This element: button, Menu');
    expect(text.split('\n').every((l) => /^(Before|This element|After): /.test(l))).toBe(true);
  });

  it('reads every item inside an element that has content of its own', async () => {
    const read = await around('#sizes');
    const said = read?.at.join(' | ') ?? '';
    expect(said).toMatch(/^list/);
    expect(said).toContain('Small');
    expect(said).toContain('Large');
  });

  it('is undefined for an element a screen reader never reaches', async () => {
    expect(await around('#gone')).toBeUndefined();
  });

  it('leaves the page as it was: nothing focused', async () => {
    const fx = await harness.open('blank.html');
    await fx.page.setContent(PAGE);
    const el = await fx.page.$('#menu');
    await readSpokenAround(el!);
    expect(await fx.page.evaluate(() => document.activeElement === document.body)).toBe(true);
    await el!.dispose();
  });
});
