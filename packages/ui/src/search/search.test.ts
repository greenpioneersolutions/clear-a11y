import { buildSearchIndex, searchIndex, tokenize, type SearchDoc } from './search.js';

describe('tokenize', () => {
  it('lowercases and splits on anything but letters, digits and dots', () => {
    expect(tokenize('Images must have ALT text')).toEqual([
      'images',
      'must',
      'have',
      'alt',
      'text',
    ]);
  });

  it('keeps dotted tokens (criteria, hosts), their parts and their dotted ends', () => {
    expect(tokenize('WCAG 1.4.3 on www.example.com')).toEqual([
      'wcag',
      '1.4.3',
      '1',
      '4',
      '3',
      '4.3',
      'on',
      'www.example.com',
      'www',
      'example',
      'com',
      'example.com',
    ]);
  });

  it('adds dotted ends only for short dotted words, so long runs stay linear', () => {
    expect(tokenize('a.b.c.d.e')).toEqual(['a.b.c.d.e', 'a', 'b', 'c', 'd', 'e']);
    const start = performance.now();
    expect(tokenize('a.'.repeat(100_000))).toHaveLength(2);
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it('splits rule ids and selectors', () => {
    expect(tokenize('static/image-alt #hero')).toEqual(['static', 'image', 'alt', 'hero']);
  });

  it('drops edge dots, empty tokens and duplicates', () => {
    expect(tokenize('..a.. a  ')).toEqual(['a']);
  });

  it('stays fast on long runs of dots (page text is untrusted)', () => {
    const start = performance.now();
    expect(tokenize(`${'.'.repeat(100_000)}x${'.'.repeat(100_000)} ok`)).toEqual(['x', 'ok']);
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it('keeps letters from any script', () => {
    expect(tokenize('Überschrift 見出し')).toEqual(['überschrift', '見出し']);
  });

  it('gives the same token for composed and decomposed text', () => {
    const nfc = 'caf\u00e9';
    const nfd = 'cafe\u0301';
    expect(tokenize(nfd)).toEqual(tokenize(nfc));
    expect(tokenize(nfd)).toEqual([nfc]);
  });

  it('keeps combining marks inside words', () => {
    expect(tokenize('हिन्दी भाषा')).toEqual(['हिन्दी', 'भाषा']);
  });
});

describe('search index', () => {
  const docs: SearchDoc[] = [
    {
      kind: 'finding',
      title: 'Image alt',
      subtitle: 'x.test/a · #hero',
      href: '#finding-1',
      text: 'Images must have alternative text static/image-alt',
    },
    {
      kind: 'problem',
      title: 'Image alt',
      subtitle: '2 findings',
      href: '#findings/problem/static%2Fimage-alt',
      text: 'static/image-alt 1.1.1',
    },
    {
      kind: 'view',
      title: 'Review queue',
      subtitle: '3 questions',
      href: '#review-queue',
      text: 'needs review',
    },
    {
      kind: 'wcag',
      title: '1.1.1 Non-text Content',
      subtitle: '2 findings',
      href: '#findings/wcag/1.1.1',
      text: '1.1.1',
    },
    {
      kind: 'page',
      title: 'x.test/a',
      subtitle: '4 findings',
      href: '#findings/page/https%3A%2F%2Fx.test%2Fa',
      text: 'https://x.test/a',
    },
  ];
  const index = buildSearchIndex(docs);
  const hrefs = (query: string, limit?: number) =>
    searchIndex(index, query, limit).map((h) => h.href);

  it('stores sorted terms, postings and docs without their text', () => {
    expect(index.v).toBe(1);
    expect(index.terms).toEqual([...index.terms].sort());
    expect(index.postings[index.terms.indexOf('hero')]).toEqual([0]);
    expect(index.docs[0]).toEqual({
      kind: 'finding',
      title: 'Image alt',
      subtitle: 'x.test/a · #hero',
      href: '#finding-1',
    });
  });

  it('matches prefixes, ranking title hits, then kind, then order', () => {
    expect(hrefs('imag')).toEqual(['#findings/problem/static%2Fimage-alt', '#finding-1']);
  });

  it('requires every query word', () => {
    expect(hrefs('alt hero')).toEqual(['#finding-1']);
  });

  it('puts title matches first even over a better kind', () => {
    expect(hrefs('1.1')).toEqual(['#findings/wcag/1.1.1', '#findings/problem/static%2Fimage-alt']);
  });

  it('finds views', () => {
    expect(hrefs('review')).toEqual(['#review-queue']);
  });

  it('returns nothing for empty or unknown queries, and respects the limit', () => {
    expect(hrefs('')).toEqual([]);
    expect(hrefs('  ')).toEqual([]);
    expect(hrefs('zzz')).toEqual([]);
    expect(hrefs('a', 1)).toHaveLength(1);
  });

  it('matches a criterion typed from its end', () => {
    const idx = buildSearchIndex([
      { kind: 'wcag', title: '1.4.3 Contrast (Minimum)', subtitle: '', href: '#w', text: '1.4.3' },
      { kind: 'wcag', title: '1.4.11 Non-text Contrast', subtitle: '', href: '#n', text: '1.4.11' },
    ]);
    expect(searchIndex(idx, '4.3').map((h) => h.href)).toEqual(['#w']);
    expect(searchIndex(idx, '4.1').map((h) => h.href)).toEqual(['#n']);
  });

  it('scores a dotted query word once, not once per part', () => {
    const idx = buildSearchIndex([
      { kind: 'finding', title: 'Text contrast', subtitle: '', href: '#text', text: '1.4.3' },
      { kind: 'finding', title: 'Step 1 of 4', subtitle: '', href: '#step', text: '1.4.3 text' },
    ]);
    // "#text" has a typed word ("text") in its title; "#step" only has pieces of "1.4.3".
    expect(searchIndex(idx, '1.4.3 text').map((h) => h.href)).toEqual(['#text', '#step']);
  });

  it('matches a dotted query as typed, not by its parts', () => {
    const idx = buildSearchIndex([
      { kind: 'page', title: 'a', subtitle: '', href: '#a', text: 'example.com' },
      { kind: 'page', title: 'b', subtitle: '', href: '#b', text: 'example org com' },
    ]);
    expect(searchIndex(idx, 'example.com').map((h) => h.href)).toEqual(['#a']);
  });

  it('is deterministic', () => {
    expect(JSON.stringify(buildSearchIndex(docs))).toBe(JSON.stringify(index));
  });
});
