import {
  findSameNameDifferentDestinationGroups,
  linkSameNameDifferentDestinationRule,
  MAX_SAME_NAME_GROUPS,
} from './link-same-name-different-destination.js';
import type { LinkInfo } from './link-text-generic.js';

const link = (
  selector: string,
  name: string,
  href: string,
  extra: Partial<LinkInfo> = {},
): LinkInfo => ({
  selector,
  name,
  href,
  blockText: '',
  heading: '',
  description: '',
  ...extra,
});

describe('at/link-same-name-different-destination', () => {
  it('has rule metadata', () => {
    expect(linkSameNameDifferentDestinationRule.id).toBe('at/link-same-name-different-destination');
    expect(linkSameNameDifferentDestinationRule.wcag).toEqual(['2.4.4']);
    expect(linkSameNameDifferentDestinationRule.tier).toBe('needs-review');
  });

  it('groups any same-name links with the same context and different destinations', () => {
    // ACT fd3a94 Failed 2: "ACT rules" twice, each alone in its paragraph.
    const [group] = findSameNameDifferentDestinationGroups([
      link('#w3c', 'ACT rules', 'https://act-rules.github.io/'),
      link('#cg', 'ACT rules', 'https://www.w3.org/community/act-r/'),
    ]);
    expect(group!.links.map((l) => l.selector)).toEqual(['#w3c', '#cg']);
    expect(group!.generic).toBe(false);
    expect(group!.hrefs).toHaveLength(2);
  });

  it('leaves generic names to at/link-text-generic', () => {
    expect(
      findSameNameDifferentDestinationGroups([
        link('#a', 'Read more', 'https://example.com/a'),
        link('#b', 'Read more', 'https://example.com/b'),
      ]),
    ).toEqual([]);
  });

  it('leaves links that share a list item with other text out', () => {
    // Search results (Pagefind): the title link and the first section link are both named for the
    // page, one to the page and one to "#_top". Each is alone in its paragraph, but the reader
    // passes the rest of the result's list item on as blockText.
    const item = 'Focus order jumps backward The focus order jumps back up the page';
    expect(
      findSameNameDifferentDestinationGroups([
        link('#a', 'Focus order jumps backward', 'https://example.com/focus-order/', {
          blockText: item,
        }),
        link('#b', 'Focus order jumps backward', 'https://example.com/focus-order/#_top', {
          blockText: item,
        }),
      ]),
    ).toEqual([]);
  });

  it('leaves links that share a sentence with other text out', () => {
    // ACT fd3a94 Passed 5: the words next to each link tell them apart.
    const sentence = 'Learn more ( ) and get in touch ( Call us)';
    expect(
      findSameNameDifferentDestinationGroups([
        link('#a', 'Call us', 'https://example.com/page1', { blockText: sentence }),
        link('#b', 'Call us', 'https://example.com/page2', { blockText: sentence }),
      ]),
    ).toEqual([]);
  });

  it('does not group links whose context differs', () => {
    const links = [
      link('#a', 'Contact us', 'https://example.com/chat', { description: 'By chat' }),
      link('#b', 'Contact us', 'https://example.com/phone', { description: 'By phone' }),
      link('#c', 'Overview', 'https://example.com/products', { parentItems: 'Products' }),
      link('#d', 'Overview', 'https://example.com/services', { parentItems: 'Services' }),
      link('#e', 'PDF', 'https://example.com/a.pdf', { tableHeaders: 'Download Annual report' }),
      link('#f', 'PDF', 'https://example.com/b.pdf', { tableHeaders: 'Download Roadmap' }),
      link('#g', 'Report', 'https://example.com/2024', { heading: '2024' }),
      link('#h', 'Report', 'https://example.com/2025', { heading: '2025' }),
    ];
    expect(findSameNameDifferentDestinationGroups(links)).toEqual([]);
  });

  it('treats URLs that differ only in form as one destination', () => {
    const same = (a: string, b: string) =>
      findSameNameDifferentDestinationGroups([
        link('#a', 'About us', a),
        link('#b', 'About us', b),
      ]);
    expect(same('https://example.com/about/', 'https://example.com/about')).toEqual([]);
    expect(same('https://example.com/about/index.html', 'https://example.com/about/')).toEqual([]);
    expect(same('https://Example.com/about?utm_source=news', 'https://example.com/about')).toEqual(
      [],
    );
    expect(same('https://example.com/?b=2&a=1', 'https://example.com/?a=1&b=2')).toEqual([]);
    // Other parameters and fragments are real differences.
    expect(same('https://example.com/c?page=1', 'https://example.com/c?page=2')).toHaveLength(1);
    expect(same('https://example.com/#award', 'https://example.com/#hiring')).toHaveLength(1);
  });

  it('leaves links with no comparable destination out', () => {
    expect(
      findSameNameDifferentDestinationGroups([
        link('#a', 'Contact us', ''),
        link('#b', 'Contact us', 'javascript:void(0)'),
        link('#c', 'Contact us', 'https://example.com/contact'),
      ]),
    ).toEqual([]);
  });

  it(`asks about at most ${MAX_SAME_NAME_GROUPS} groups per page`, () => {
    const links = Array.from({ length: MAX_SAME_NAME_GROUPS + 5 }, (_, i) => [
      link(`#a${i}`, `Item ${i}`, `https://example.com/${i}/a`),
      link(`#b${i}`, `Item ${i}`, `https://example.com/${i}/b`),
    ]).flat();
    expect(findSameNameDifferentDestinationGroups(links)).toHaveLength(MAX_SAME_NAME_GROUPS);
  });
});
