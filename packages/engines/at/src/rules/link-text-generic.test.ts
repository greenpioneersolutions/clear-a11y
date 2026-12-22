import {
  detectLinkTextGeneric,
  findGenericLinkGroups,
  linkTextGenericRule,
  withTableHeaders,
  type LinkInfo,
} from './link-text-generic.js';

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
  heading: 'Resources',
  description: '',
  ...extra,
});

describe('at/link-text-generic', () => {
  it('has rule metadata', () => {
    expect(linkTextGenericRule.id).toBe('at/link-text-generic');
    expect(linkTextGenericRule.wcag).toEqual(['2.4.4']);
    expect(linkTextGenericRule.tier).toBe('likely');
  });

  it('detects identical generic links to different places with the same context', () => {
    const links = [
      link('#link-1', 'Click here', '/guide'),
      link('#link-2', 'Click here', '/checklist'),
      link('#link-3', 'Click here', '/webinar'),
    ];
    const [group] = findGenericLinkGroups(links);
    expect(group!.links.map((l) => l.selector)).toEqual(['#link-1', '#link-2', '#link-3']);
    expect(detectLinkTextGeneric(links[0]!, links)).toBe(true);
  });

  it('normalizes case and punctuation', () => {
    const links = [link('#a', 'Read more…', '/a'), link('#b', 'read more', '/b')];
    expect(findGenericLinkGroups(links)).toHaveLength(1);
  });

  it('picks the phrase list by the link language', () => {
    const es = [
      link('#a', 'Leer más', '/a', { lang: 'es' }),
      link('#b', 'Leer más', '/b', { lang: 'es' }),
    ];
    expect(findGenericLinkGroups(es)).toHaveLength(1);
    const fr = [
      link('#a', 'En savoir plus', '/a', { lang: 'fr-FR' }),
      link('#b', 'En savoir plus', '/b', { lang: 'fr-FR' }),
    ];
    expect(findGenericLinkGroups(fr)).toHaveLength(1);
    // English phrases count on a page in another language too.
    expect(
      findGenericLinkGroups([
        link('#a', 'Read more', '/a', { lang: 'de' }),
        link('#b', 'Read more', '/b', { lang: 'de' }),
      ]),
    ).toHaveLength(1);
    // With no lang, only English: the Spanish phrase isn't generic, so the group isn't either.
    const noLang = [link('#a', 'Leer más', '/a'), link('#b', 'Leer más', '/b')];
    expect(findGenericLinkGroups(noLang)).toEqual([]);
  });

  it('does not flag the correct pattern', () => {
    // Different headings above each "Read more" (cards).
    expect(
      findGenericLinkGroups([
        link('#a', 'Read more', '/a', { heading: 'Shipping' }),
        link('#b', 'Read more', '/b', { heading: 'Returns' }),
      ]),
    ).toEqual([]);
    // Context in the same list item.
    expect(
      findGenericLinkGroups([
        link('#a', 'Read more', '/a', { blockText: 'Shipping policy:' }),
        link('#b', 'Read more', '/b', { blockText: 'Returns policy:' }),
      ]),
    ).toEqual([]);
    // Same destination twice is not ambiguous.
    expect(findGenericLinkGroups([link('#a', 'Here', '/a'), link('#b', 'Here', '/a')])).toEqual([]);
    // aria-describedby adds context; aria-label makes the name specific.
    expect(
      findGenericLinkGroups([
        link('#a', 'Read more', '/a', { description: 'Shipping policy' }),
        link('#b', 'Read more', '/b', { description: 'Returns policy' }),
        link('#c', 'Read more about shipping', '/c'),
        link('#d', 'Read more about returns', '/d'),
      ]),
    ).toEqual([]);
    // A single generic link.
    expect(findGenericLinkGroups([link('#a', 'Click here', '/a')])).toEqual([]);
  });

  it('uses associated table headers and parent list items as context', () => {
    // Row headers in <th scope="row"> tell the "Details" links apart.
    expect(
      findGenericLinkGroups([
        link('#a', 'Details', '/a', { tableHeaders: 'Link Shipping policy' }),
        link('#b', 'Details', '/b', { tableHeaders: 'Link Returns policy' }),
      ]),
    ).toEqual([]);
    // A row "header" in a <td> is not associated: only the column header is context.
    expect(
      findGenericLinkGroups([
        link('#a', 'Details', '/a', { tableHeaders: 'Link' }),
        link('#b', 'Details', '/b', { tableHeaders: 'Link' }),
      ]),
    ).toHaveLength(1);
    expect(
      findGenericLinkGroups([
        link('#a', 'More', '/a', { parentItems: 'Shipping' }),
        link('#b', 'More', '/b', { parentItems: 'Returns' }),
      ]),
    ).toEqual([]);
  });

  it('keeps the heading as context next to the sentence container', () => {
    expect(
      findGenericLinkGroups([
        link('#a', 'Read more', '/a', { blockText: 'Policy:', heading: 'Shipping' }),
        link('#b', 'Read more', '/b', { blockText: 'Policy:', heading: 'Returns' }),
      ]),
    ).toEqual([]);
  });

  it('groups links with the same description, and normalizes destinations', () => {
    expect(
      findGenericLinkGroups([
        link('#a', 'More', '/a', { description: 'News' }),
        link('#b', 'More', '/b', { description: 'News' }),
      ]),
    ).toHaveLength(1);
    expect(
      findGenericLinkGroups([
        link('#a', 'More', 'https://example.com/news/'),
        link('#b', 'More', 'https://example.com/news?utm_campaign=x'),
      ]),
    ).toEqual([]);
  });

  it('fills in table header text from the headers attribute or the table model', () => {
    const th = (text: string, axis: 'col' | 'row' = 'col') =>
      ({ kind: 'header', axis, text, control: false, colspan: 1, rowspan: 1 }) as const;
    const td = (text: string) =>
      ({ kind: 'data', axis: 'row', text, control: false, colspan: 1, rowspan: 1 }) as const;
    const tables = [
      [
        [th('Policy'), th('Link')],
        [th('Shipping', 'row'), td('Details')],
      ],
    ];
    const [fromModel, fromAttr, outside] = withTableHeaders({
      tables,
      links: [
        { ...link('#a', 'Details', '/a'), cell: { table: 0, row: 1, index: 1, headers: '' } },
        {
          ...link('#b', 'Details', '/b'),
          cell: { table: 0, row: 1, index: 1, headers: 'Returns' },
        },
        link('#c', 'Details', '/c'),
      ],
    });
    expect(fromModel!.tableHeaders).toBe('Link Shipping');
    expect(fromAttr!.tableHeaders).toBe('Returns');
    expect(outside!.tableHeaders).toBeUndefined();
    expect(fromModel).not.toHaveProperty('cell');
  });
});
