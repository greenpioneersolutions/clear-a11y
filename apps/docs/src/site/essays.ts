/**
 * Helpers for the essays in What we believe (#223): reading time, the dates shown on the page and
 * in the feed, and the RSS feed itself. Pure functions, so they unit-test without a build.
 */
import type { EssayPage } from './pages.ts';

/** Words a minute for the reading time: a common estimate for adults reading on screen. */
export const WORDS_PER_MINUTE = 220;

/** Elements whose content is not text a reader reads: skipped whole, with their content. */
const SKIPPED_BLOCKS = [
  ['<!--', '-->'],
  ['<style', '</style>'],
  ['<script', '</script>'],
] as const;

/** The text of an HTML fragment, without tags, comments, styles or scripts. Linear in the input. */
export function textOf(html: string): string {
  let out = '';
  let i = 0;
  const lower = html.toLowerCase();
  while (i < html.length) {
    const c = html[i];
    if (c !== '<') {
      out += c;
      i++;
      continue;
    }
    const block = SKIPPED_BLOCKS.find(([open]) => lower.startsWith(open, i));
    if (block) {
      const [open, close] = block;
      const end = lower.indexOf(close, i + open.length);
      i = end < 0 ? html.length : end + close.length;
      continue;
    }
    const end = html.indexOf('>', i);
    i = end < 0 ? html.length : end + 1;
    out += ' ';
  }
  return out;
}

/** How many words a piece of text holds: runs of non-space characters. */
export function wordCount(text: string): number {
  let words = 0;
  let inWord = false;
  for (const c of text) {
    const space = c === ' ' || c === '\n' || c === '\t' || c === '\r' || c === '\u00a0';
    if (!space && !inWord) words++;
    inWord = !space;
  }
  return words;
}

/** Whole minutes to read an HTML fragment, at least one. */
export const readingMinutes = (html: string): number =>
  Math.max(1, Math.round(wordCount(textOf(html)) / WORDS_PER_MINUTE));

/** "1 January 2027", the way the site writes dates. */
export const longDate = (iso: string): string =>
  new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${iso}T00:00:00Z`));

/** The RFC 822 date RSS asks for: "Fri, 01 Jan 2027 00:00:00 GMT". */
export const rssDate = (iso: string): string => new Date(`${iso}T00:00:00Z`).toUTCString();

/** Text safe inside an XML element or attribute. */
export const escapeXml = (s: string): string =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

export interface Feed {
  title: string;
  description: string;
  /** Absolute URL of the section page. */
  link: string;
  /** Absolute URL of the feed itself. */
  self: string;
  /** Absolute URL for a path under the base path. */
  url: (path: string) => string;
}

/** An RSS 2.0 feed of the essays, newest first. */
export function essaysRss(feed: Feed, essays: readonly EssayPage[]): string {
  const sorted = [...essays].sort((a, b) => b.date.localeCompare(a.date));
  const items = sorted.map((e) => {
    const link = escapeXml(feed.url(e.path));
    return [
      '    <item>',
      `      <title>${escapeXml(e.title)}</title>`,
      `      <link>${link}</link>`,
      `      <guid isPermaLink="true">${link}</guid>`,
      `      <pubDate>${rssDate(e.date)}</pubDate>`,
      `      <description>${escapeXml(e.dek)}</description>`,
      ...e.tags.map((t) => `      <category>${escapeXml(t)}</category>`),
      '    </item>',
    ].join('\n');
  });
  const latest = sorted[0]?.date;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    `    <title>${escapeXml(feed.title)}</title>`,
    `    <link>${escapeXml(feed.link)}</link>`,
    `    <description>${escapeXml(feed.description)}</description>`,
    '    <language>en</language>',
    `    <atom:link href="${escapeXml(feed.self)}" rel="self" type="application/rss+xml"/>`,
    ...(latest ? [`    <lastBuildDate>${rssDate(latest)}</lastBuildDate>`] : []),
    ...items,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');
}
