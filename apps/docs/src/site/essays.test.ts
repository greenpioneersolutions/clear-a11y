import { describe, expect, it } from 'vitest';
import {
  escapeXml,
  essaysRss,
  longDate,
  readingMinutes,
  rssDate,
  textOf,
  wordCount,
} from './essays.ts';
import { ESSAYS, type EssayPage } from './pages.ts';

describe('reading time', () => {
  it('reads the text without tags, comments, styles or scripts', () => {
    expect(
      textOf(
        '<p>One <a href="x">two</a></p><!-- no --><style>p{}</style><script>x()</script>three',
      ),
    ).toBe(' One  two  three');
  });

  it('counts words', () => {
    expect(wordCount('  one two\nthree\u00a0four  ')).toBe(4);
    expect(wordCount('')).toBe(0);
  });

  it('rounds to whole minutes, at least one', () => {
    expect(readingMinutes('<p>short</p>')).toBe(1);
    expect(readingMinutes(`<p>${'word '.repeat(1100)}</p>`)).toBe(5);
  });

  it('stays linear on an unclosed tag and a long run of angle brackets', () => {
    expect(wordCount(textOf(`${'<'.repeat(100_000)}`))).toBe(0);
    expect(textOf('<p unclosed')).toBe(' ');
  });
});

describe('dates', () => {
  it('writes the long date and the RSS date', () => {
    expect(longDate('2027-01-01')).toBe('1 January 2027');
    expect(rssDate('2027-01-01')).toBe('Fri, 01 Jan 2027 00:00:00 GMT');
  });
});

describe('essaysRss', () => {
  const essay = (path: string, date: string, title = 'A & B'): EssayPage => ({
    path,
    label: title,
    title,
    description: 'd',
    dek: 'Less <than> more',
    date,
    author: 'The Clear A11Y maintainers',
    tags: ['Testing'],
  });
  const feed = {
    title: 'Feed',
    description: 'All essays',
    link: 'https://example.org/what-we-believe/',
    self: 'https://example.org/what-we-believe/rss.xml',
    url: (p: string) => `https://example.org/${p}`,
  };

  it('lists essays newest first with escaped text and absolute links', () => {
    const xml = essaysRss(feed, [essay('a/', '2026-12-01'), essay('b/', '2027-01-01')]);
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml.indexOf('https://example.org/b/')).toBeLessThan(
      xml.indexOf('https://example.org/a/'),
    );
    expect(xml).toContain('<title>A &amp; B</title>');
    expect(xml).toContain('<description>Less &lt;than&gt; more</description>');
    expect(xml).toContain('<guid isPermaLink="true">https://example.org/b/</guid>');
    expect(xml).toContain('<category>Testing</category>');
    expect(xml).toContain('rel="self"');
    expect(xml).toContain('<lastBuildDate>Fri, 01 Jan 2027 00:00:00 GMT</lastBuildDate>');
  });

  it('escapes every XML special character', () => {
    expect(escapeXml(`<a href="x">'&'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&apos;&amp;&apos;&lt;/a&gt;',
    );
  });

  it('gives every essay a date, an author and at least one tag', () => {
    for (const e of ESSAYS) {
      expect(e.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(e.author.length).toBeGreaterThan(0);
      expect(e.tags.length).toBeGreaterThan(0);
      expect(e.path.startsWith('what-we-believe/')).toBe(true);
    }
  });
});
