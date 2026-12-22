import { SITE_PAGES } from '../test/template-site.js';
import {
  commonPageKind,
  hashSeed,
  proposeSample,
  seededPick,
  seededRandom,
  type SampleOptions,
} from './sample.js';
import type { PageShape } from './template.js';

const SITE = 'https://shop.test/';
const u = (path: string) => `https://shop.test${path}`;
const opts = (o: Partial<SampleOptions> = {}): SampleOptions => ({ site: SITE, seed: 'abc', ...o });

describe('commonPageKind', () => {
  it('finds the home page', () => {
    expect(commonPageKind(u('/'), SITE)).toBe('home');
    expect(commonPageKind(u('/index.html'), SITE)).toBe('home');
    expect(commonPageKind('https://a.test/app/', 'https://a.test/app/')).toBe('home');
    expect(commonPageKind(u('/?page=2'), SITE)).toBeUndefined();
  });

  it('reads path segments made of a kind word and filler', () => {
    expect(commonPageKind(u('/contact-us'), SITE)).toBe('contact');
    expect(commonPageKind(u('/help/'), SITE)).toBe('help');
    expect(commonPageKind(u('/support/faq'), SITE)).toBe('help');
    expect(commonPageKind(u('/legal/terms-of-service'), SITE)).toBe('legal');
    expect(commonPageKind(u('/privacy-policy.html'), SITE)).toBe('legal');
    expect(commonPageKind(u('/accessibility-statement'), SITE)).toBe('accessibility');
    expect(commonPageKind(u('/help/accessibility'), SITE)).toBe('accessibility');
  });

  it('does not take a product named after a kind word for a common page', () => {
    expect(commonPageKind(u('/products/privacy-screen'), SITE)).toBeUndefined();
    expect(commonPageKind(u('/products/3'), SITE, 'Privacy screen | Shop')).toBeUndefined();
  });

  it('reads the first part of the title when the path says nothing', () => {
    expect(commonPageKind(u('/p/12'), SITE, 'Contact us | Shop')).toBe('contact');
    expect(commonPageKind(u('/p/13'), SITE, 'Help and FAQ – Shop')).toBe('help');
    // The site name after the separator doesn't count.
    expect(commonPageKind(u('/p/14'), SITE, 'Kettles - Help Shop')).toBeUndefined();
  });
});

describe('seeded random', () => {
  it('gives the same numbers for the same seed', () => {
    const a = seededRandom('seed-1');
    const b = seededRandom('seed-1');
    const xs = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(xs);
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(hashSeed('seed-1')).not.toBe(hashSeed('seed-2'));
  });

  it('picks distinct items, reproducibly, and no more than there are', () => {
    const items = ['a', 'b', 'c', 'd', 'e', 'f'];
    const picked = seededPick(items, 3, 'x');
    expect(new Set(picked).size).toBe(3);
    expect(seededPick(items, 3, 'x')).toEqual(picked);
    expect(seededPick(items, 10, 'x')).toHaveLength(6);
    expect(seededPick(items, 0, 'x')).toEqual([]);
    // Different seeds pick differently across a handful of seeds.
    const firsts = new Set('abcdefghij'.split('').map((s) => seededPick(items, 1, s)[0]));
    expect(firsts.size).toBeGreaterThan(1);
  });
});

describe('proposeSample', () => {
  it('picks common pages, one page per template and a random 10%', () => {
    const s = proposeSample(SITE_PAGES, opts());
    expect(s.pages).toBe(11);
    expect(s.templates).toHaveLength(7);
    const structured = s.sample.filter((p) => !p.reasons.includes('random'));
    expect(structured).toEqual([
      { url: u('/'), template: 't1', reasons: ['common'], kind: 'home' },
      { url: u('/contact-us'), template: 't4', reasons: ['common'], kind: 'contact' },
      { url: u('/help/'), template: 't6', reasons: ['common'], kind: 'help' },
      { url: u('/privacy-policy'), template: 't5', reasons: ['common'], kind: 'legal' },
      { url: u('/products/1'), template: 't2', reasons: ['template'] },
      { url: u('/blog/hello-world-again'), template: 't3', reasons: ['template'] },
      { url: u('/help/returns'), template: 't7', reasons: ['template'] },
    ]);
    // 10% of 7 structured pages, rounded up: 1 random page from those left.
    const random = s.sample.filter((p) => p.reasons.includes('random'));
    expect(random).toHaveLength(1);
    expect([
      u('/blog/2026-plans'),
      u('/help/delivery'),
      u('/products/2'),
      u('/products/3'),
    ]).toContain(random[0]?.url);
  });

  it('is reproducible with the seed and independent of crawl order', () => {
    const a = proposeSample(SITE_PAGES, opts({ seed: 'fixed' }));
    expect(proposeSample(SITE_PAGES, opts({ seed: 'fixed' }))).toEqual(a);
    expect(a.seed).toBe('fixed');
    const random = (s: typeof a) =>
      s.sample.filter((p) => p.reasons.includes('random')).map((p) => p.url);
    // /products/2 and /products/3 found the other way round: the same random page.
    const swapped = [...SITE_PAGES];
    [swapped[2], swapped[4]] = [swapped[4] as PageShape, swapped[2] as PageShape];
    expect(random(proposeSample(swapped, opts({ seed: 'fixed' })))).toEqual(random(a));
  });

  it('takes a second representative, the page least like the first, with perTemplate 2', () => {
    const s = proposeSample(SITE_PAGES, opts({ perTemplate: 2 }));
    const urls = s.sample.filter((p) => p.reasons.includes('template')).map((p) => p.url);
    expect(urls).toEqual([
      u('/products/1'),
      u('/products/3'),
      u('/blog/hello-world-again'),
      u('/blog/2026-plans'),
      u('/help/returns'),
      u('/help/delivery'),
    ]);
    // Only /products/2 is left for the random page.
    expect(s.sample.filter((p) => p.reasons.includes('random')).map((p) => p.url)).toEqual([
      u('/products/2'),
    ]);
    expect(s.coveredBy).toEqual({});
  });

  it('always includes essential pages, even ones the crawl did not find', () => {
    const s = proposeSample(
      SITE_PAGES,
      opts({ essential: [u('/checkout'), u('/contact-us'), u('/checkout')], randomShare: 0 }),
    );
    expect(s.sample.find((p) => p.url === u('/contact-us'))?.reasons).toEqual([
      'common',
      'essential',
    ]);
    const checkout = s.sample.find((p) => p.url === u('/checkout'));
    expect(checkout).toMatchObject({ reasons: ['essential'], template: 't8' });
    expect(s.pages).toBe(12);
  });

  it('says which sampled page covers each page left out', () => {
    const s = proposeSample(SITE_PAGES, opts({ randomShare: 0 }));
    expect(s.coveredBy).toEqual({
      [u('/products/2')]: u('/products/1'),
      [u('/products/3')]: u('/products/1'),
      [u('/blog/2026-plans')]: u('/blog/hello-world-again'),
      [u('/help/delivery')]: u('/help/returns'),
    });
    const sampled = new Set(s.sample.map((p) => p.url));
    expect(s.sample.length + Object.keys(s.coveredBy).length).toBe(s.pages);
    expect(Object.values(s.coveredBy).every((rep) => sampled.has(rep))).toBe(true);
  });

  it('counts a common page as its template’s representative', () => {
    // /faq and /help/returns share a template; /faq is a common page, so nothing else is added.
    const pages = [
      { url: u('/'), skeleton: SITE_PAGES[0]?.skeleton },
      { url: u('/faq'), skeleton: SITE_PAGES[9]?.skeleton },
      { url: u('/help/returns'), skeleton: SITE_PAGES[9]?.skeleton },
    ];
    const s = proposeSample(pages, opts({ randomShare: 0 }));
    expect(s.sample.map((p) => [p.url, p.reasons])).toEqual([
      [u('/'), ['common']],
      [u('/faq'), ['common']],
    ]);
    expect(s.coveredBy).toEqual({ [u('/help/returns')]: u('/faq') });
  });

  it('rejects a random share outside 0 to 1', () => {
    expect(() => proposeSample(SITE_PAGES, opts({ randomShare: 2 }))).toThrow(/randomShare/);
  });
});
