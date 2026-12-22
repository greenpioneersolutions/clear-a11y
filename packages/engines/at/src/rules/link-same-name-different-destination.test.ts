import {
  findSameNameDifferentDestinationGroups,
  linkSameNameDifferentDestinationRule,
  locationAssignment,
  MAX_SAME_NAME_GROUPS,
  MAX_SCRIPT_LENGTH,
  scriptedDestination,
  sharedParagraphCase,
  withScriptedDestinations,
} from './link-same-name-different-destination.js';
import type { LinkInfo, LinkParagraph } from './link-text-generic.js';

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

  describe('links that share one paragraph (ACT fd3a94)', () => {
    const ACT = 'https://www.w3.org/WAI/content-assets/wcag-act-rules/test-assets/b20e66/';
    const para = (index: number, text: string, before?: string, id = 0): LinkParagraph => ({
      id,
      index,
      text,
      ...(before !== undefined ? { before } : {}),
    });
    // A link in a <p> with other text: the block text is the paragraph's text.
    const inPara = (selector: string, name: string, href: string, p: LinkParagraph) =>
      link(selector, name, href, { blockText: p.text, paragraph: p });

    it('asks when the links open one page with different parameters (Failed 1)', () => {
      const text = 'To get in touch with us, you can either via chat or by phone.';
      const [group, ...rest] = findSameNameDifferentDestinationGroups([
        inPara(
          '#a',
          'contact us',
          `${ACT}contact-us.html?page=1`,
          para(0, text, 'To get in touch'),
        ),
        inPara('#b', 'contact us', `${ACT}contact-us.html?page=2`, para(1, text, 'via chat or')),
      ]);
      expect(rest).toEqual([]);
      expect(group!.sharedParagraph).toBe('same-page');
      expect(group!.links.map((l) => l.selector)).toEqual(['#a', '#b']);
    });

    it('asks when the links sit side by side on one site (Failed 7 and 8)', () => {
      const text = 'Contact us Chat Phone';
      const [group] = findSameNameDifferentDestinationGroups([
        inPara('#a', 'Contact Us', `${ACT}index.html`, para(0, text, 'Contact us Chat Phone')),
        inPara('#b', 'Contact Us', `${ACT}redirect1.html`, para(1, text, '')),
      ]);
      expect(group!.sharedParagraph).toBe('side-by-side');
    });

    it('leaves same-name links side by side to two sites out (Passed 9)', () => {
      const text = 'We are on social media:';
      expect(
        findSameNameDifferentDestinationGroups([
          inPara('#a', 'ACT rules', 'https://act-rules.github.io/', para(0, text, text)),
          inPara('#b', 'ACT rules', 'https://www.w3.org/community/act-r/', para(1, text, '')),
        ]),
      ).toEqual([]);
    });

    it('leaves links with words between them that open separate pages out (Passed 3 to 6)', () => {
      const text = 'Learn more ( ) and get in touch ( )';
      for (const [a, b] of [
        ['index.html', 'index-copy.html'],
        ['about/contact.html', 'careers/contact.html'],
        ['page1.html', 'page2.html'],
        ['page1.html', 'page3.html'],
      ]) {
        expect(
          findSameNameDifferentDestinationGroups([
            inPara('#a', 'Contact us', `${ACT}${a}`, para(0, text, 'Learn more (')),
            inPara('#b', 'Contact us', `${ACT}${b}`, para(1, text, ') and get in touch (')),
          ]),
        ).toEqual([]);
      }
    });

    it('counts a <div> written as a paragraph as text around the links (Passed 2)', () => {
      // The links sit in a <div> with text of its own: no sentence container, so no block text,
      // but they don't stand alone.
      const text = 'Learn more ( ) and get in touch ( )';
      const p = (index: number, before: string): Partial<LinkInfo> => ({
        paragraph: para(index, text, before),
      });
      expect(
        findSameNameDifferentDestinationGroups([
          link('#a', 'About us', `${ACT}index.html`, p(0, 'Learn more (')),
          link('#b', 'About us', `${ACT}redirect.html`, p(1, ') and get in touch (')),
        ]),
      ).toEqual([]);
    });

    it('leaves parts of one page named alike in one sentence out', () => {
      const text = 'Learn about the team ( ) or plan a trip to the north office ( ).';
      expect(
        findSameNameDifferentDestinationGroups([
          inPara('#a', 'Visit us', 'https://example.com/offices#ghent', para(0, text, 'Learn')),
          inPara('#b', 'Visit us', 'https://example.com/offices#leeds', para(1, text, 'or plan')),
        ]),
      ).toEqual([]);
    });

    it('needs the links next to each other, with text known to be empty between them', () => {
      const base = (b: LinkParagraph) =>
        sharedParagraphCase({
          name: 'contact us',
          generic: false,
          hrefs: ['https://example.com/chat', 'https://example.com/phone'],
          links: [
            inPara('#a', 'Contact us', 'https://example.com/chat', para(0, 'Contact', 'Contact')),
            inPara('#b', 'Contact us', 'https://example.com/phone', b),
          ],
        });
      expect(base(para(1, 'Contact', ''))).toBe('side-by-side');
      // Another link between them.
      expect(base(para(2, 'Contact', ''))).toBeUndefined();
      // The text between couldn't be read.
      expect(base(para(1, 'Contact'))).toBeUndefined();
      // Different paragraphs.
      expect(base(para(1, 'Contact', '', 1))).toBeUndefined();
    });

    it('leaves links in a paragraph of their own each, with other text, out', () => {
      // Each link shares its own paragraph with words that differ: separate contexts.
      expect(
        findSameNameDifferentDestinationGroups([
          inPara('#a', 'Contact us', 'https://example.com/c?p=1', para(0, 'Ghent:', 'Ghent:', 0)),
          inPara('#b', 'Contact us', 'https://example.com/c?p=2', para(0, 'Ghent:', 'Ghent:', 1)),
        ]),
      ).toEqual([]);
    });
  });

  describe('scripted links (role="link" with an inline handler)', () => {
    const base = 'https://example.com/dir/page.html';

    it('reads a literal assigned to the page location', () => {
      expect(locationAssignment("location='/a.html'")).toBe('/a.html');
      expect(locationAssignment('location.href = "/b.html";')).toBe('/b.html');
      expect(locationAssignment('window.location = `/c.html`')).toBe('/c.html');
      expect(locationAssignment("document.location.href='d.html'; return false")).toBe('d.html');
      expect(locationAssignment("if (ok) { location = 'e.html' }")).toBe('e.html');
      expect(locationAssignment("location = 'it\\'s.html'")).toBe("it's.html");
    });

    it('ignores anything built at run time or not the page location', () => {
      expect(locationAssignment("location = '/item?id=' + id")).toBeNull();
      expect(locationAssignment('location = `/item/${id}`')).toBeNull();
      expect(locationAssignment('location = next')).toBeNull();
      expect(locationAssignment("frame.location = '/a.html'")).toBeNull();
      expect(locationAssignment("mylocation = '/a.html'")).toBeNull();
      expect(locationAssignment("location == '/a.html'")).toBeNull();
      expect(locationAssignment("location.assign('/a.html')")).toBeNull();
      expect(locationAssignment("location = '/never-closed")).toBeNull();
      expect(locationAssignment('')).toBeNull();
    });

    it('scans long hostile handlers in one bounded pass', () => {
      const inputs = [
        'location'.repeat(200_000),
        `${'window.'.repeat(100_000)}location='/a'`,
        `location = '${'\\'.repeat(200_000)}`,
        `location${' '.repeat(200_000)}= '/a'`,
        `${'location ='.repeat(100_000)}`,
        `location = '${'a'.repeat(200_000)}'`,
      ];
      const started = Date.now();
      for (const input of inputs) expect(locationAssignment(input)).toBeNull();
      expect(Date.now() - started).toBeLessThan(2000);
      // Only the first MAX_SCRIPT_LENGTH characters are read.
      expect(locationAssignment(`${' '.repeat(MAX_SCRIPT_LENGTH)}location='/late'`)).toBeNull();
    });

    it('resolves the address and keeps only web pages', () => {
      expect(scriptedDestination("location='other.html?page=1'", base)).toBe(
        'https://example.com/dir/other.html?page=1',
      );
      expect(scriptedDestination("location='javascript:alert(1)'", base)).toBeNull();
      expect(scriptedDestination("location='data:text/html,hi'", base)).toBeNull();
      expect(scriptedDestination("location='vbscript:msgbox'", base)).toBeNull();
      expect(scriptedDestination("location=''", base)).toBeNull();
    });

    it('gives scripted links with no href their destination (Failed 6, Passed 7)', () => {
      const links = withScriptedDestinations(
        [
          { ...link('#a', 'Contact Us', ''), onclick: "location='contact-us.html?page=1'" },
          { ...link('#b', 'Contact Us', ''), onclick: "location='contact-us.html?page=2'" },
          { ...link('#c', 'Home', 'https://example.com/'), onclick: "location='/x'" },
        ],
        base,
      );
      expect(links.map((l) => l.href)).toEqual([
        'https://example.com/dir/contact-us.html?page=1',
        'https://example.com/dir/contact-us.html?page=2',
        'https://example.com/',
      ]);
      expect(links.every((l) => !('onclick' in l))).toBe(true);
      // Failed 6: two scripted links with nothing else around them go to two pages.
      expect(findSameNameDifferentDestinationGroups(links)).toHaveLength(1);
      // Passed 7: both open the same page.
      const same = withScriptedDestinations(
        [
          { ...link('#a', 'My university', ''), onclick: "location='index.html'" },
          { ...link('#b', 'My university', ''), onclick: "location='index.html'" },
        ],
        base,
      );
      expect(findSameNameDifferentDestinationGroups(same)).toEqual([]);
    });
  });
});
