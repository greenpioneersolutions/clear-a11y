import { ensureHelpers, type Page } from '@clear-a11y/browser';
import { fixtureHarness } from '@clear-a11y/test-utils';
import { collectClickCandidates } from '../src/lib/listeners.js';

const harness = fixtureHarness();
afterAll(() => harness.close());

/**
 * A blank page with `links` pointer-cursor links (the first `listenedLinks` with a click listener)
 * and `divs` mouse-only divs (odd ones by listener, even ones by onclick).
 */
async function page(links: number, divs: number, listenedLinks = 0): Promise<Page> {
  const { page } = await harness.open('blank.html');
  await page.evaluate(
    ([links, divs, listenedLinks]) => {
      const main = document.createElement('main');
      for (let i = 0; i < links; i++) {
        const a = document.createElement('a');
        a.href = `#l${i}`;
        a.textContent = `Link ${i}`;
        a.style.display = 'block';
        if (i < listenedLinks) a.addEventListener('click', () => undefined);
        main.append(a);
      }
      for (let i = 0; i < divs; i++) {
        const div = document.createElement('div');
        div.id = `d${i}`;
        div.textContent = `Action ${i}`;
        if (i % 2) div.addEventListener('click', () => undefined);
        else div.setAttribute('onclick', 'void 0');
        main.append(div);
      }
      document.body.append(main);
    },
    [links, divs, listenedLinks],
  );
  await ensureHelpers(page); // the engine installs them before its checks
  return page;
}

describe('collectClickCandidates (keyboard.maxClickCandidates)', () => {
  it('does not count links (focusable, with or without listeners) toward the limit', async () => {
    // 400 links, 10 of them with listeners: under the 4 x 5 = 20 listener targets examined.
    const { candidates, truncated } = await collectClickCandidates(await page(400, 2, 10), 5);
    expect(truncated).toBe(false);
    expect(candidates.map((c) => c.selector).sort()).toEqual(['#d0', '#d1']);
    expect(candidates.every((c) => c.visible && !c.focusableNearby)).toBe(true);
    expect(candidates.find((c) => c.selector === '#d1')?.hasListener).toBe(true);
    expect(candidates.find((c) => c.selector === '#d0')?.hasOnclick).toBe(true);
  });

  it('is not cut when the elements that could be findings exactly fill the limit', async () => {
    const { candidates, truncated } = await collectClickCandidates(await page(10, 4), 4);
    expect(candidates).toHaveLength(4);
    expect(truncated).toBe(false);
  });

  it('is cut when one more element than the limit could be a finding', async () => {
    const { candidates, truncated } = await collectClickCandidates(await page(10, 5), 4);
    expect(candidates).toHaveLength(4);
    expect(truncated).toBe(true);
  });

  it('is cut when listener targets past the examination bound were left unexamined', async () => {
    // 30 links with listeners: past 4 x 5 = 20 targets, so the read claims less.
    const { truncated } = await collectClickCandidates(await page(30, 0, 30), 5);
    expect(truncated).toBe(true);
  });

  it('is cut when listener targets that could be findings were left unmarked', async () => {
    // Six divs: three with listeners. A limit of 2 marks two and finds a third.
    const { truncated } = await collectClickCandidates(await page(0, 6), 2);
    expect(truncated).toBe(true);
  });
});
