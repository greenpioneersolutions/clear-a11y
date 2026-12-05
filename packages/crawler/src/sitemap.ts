export interface ParsedSitemap {
  /** Page URLs from `<urlset><url><loc>`. */
  urls: string[];
  /** Child sitemaps from `<sitemapindex><sitemap><loc>`. */
  sitemaps: string[];
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

function decodeXml(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, ref: string) => {
      if (ref[0] === '#') {
        const code =
          ref[1]?.toLowerCase() === 'x' ? parseInt(ref.slice(2), 16) : Number(ref.slice(1));
        return Number.isFinite(code) && code > 0 && code < 0x110000
          ? String.fromCodePoint(code)
          : whole;
      }
      return ENTITIES[ref.toLowerCase()] ?? whole;
    })
    .trim();
}

/**
 * Reads the `<loc>` entries of a sitemap or sitemap index (sitemaps.org protocol). Tolerant of
 * namespaces and whitespace; never throws. Gzipped sitemaps are not supported (the caller gets
 * nothing back and crawls links as before).
 */
export function parseSitemap(xml: string, maxEntries = 50_000): ParsedSitemap {
  const urls: string[] = [];
  const sitemaps: string[] = [];
  const text = xml.slice(0, 50_000_000);
  const block = /<(?:[\w-]+:)?(url|sitemap)\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?\1\s*>/gi;
  for (const m of text.matchAll(block)) {
    if (urls.length + sitemaps.length >= maxEntries) break;
    const loc = /<(?:[\w-]+:)?loc\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?loc\s*>/i.exec(m[2] as string);
    if (!loc) continue;
    const value = decodeXml(loc[1] as string);
    if (!value) continue;
    ((m[1] as string).toLowerCase() === 'url' ? urls : sitemaps).push(value);
  }
  return { urls, sitemaps };
}
