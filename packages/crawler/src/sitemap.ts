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

/** Unwraps `<![CDATA[...]]>` sections with indexOf, in linear time. */
function stripCdata(text: string): string {
  let out = '';
  let i = 0;
  for (;;) {
    const open = text.indexOf('<![CDATA[', i);
    if (open === -1) return out + text.slice(i);
    const close = text.indexOf(']]>', open + 9);
    if (close === -1) return out + text.slice(i);
    out += text.slice(i, open) + text.slice(open + 9, close);
    i = close + 3;
  }
}

function decodeXml(text: string): string {
  return stripCdata(text)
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
  // A single forward pass over the tags with indexOf (no backtracking regex): sitemaps come from
  // the scanned site, so a malformed or hostile file must not cost more than linear time.
  let entry: 'url' | 'sitemap' | undefined;
  let locStart = -1;
  let loc: string | undefined;
  let i = 0;
  while (urls.length + sitemaps.length < maxEntries) {
    const lt = text.indexOf('<', i);
    if (lt === -1) break;
    if (text.startsWith('<![CDATA[', lt) || text.startsWith('<!--', lt)) {
      const endMark = text[lt + 2] === '[' ? ']]>' : '-->';
      const end = text.indexOf(endMark, lt + 4);
      if (end === -1) break;
      i = end + endMark.length;
      continue;
    }
    const gt = text.indexOf('>', lt + 1);
    if (gt === -1) break;
    i = gt + 1;
    const tag = tagName(text.slice(lt + 1, gt));
    if (!tag) continue;
    if (!tag.closing && !tag.selfClosing && (tag.name === 'url' || tag.name === 'sitemap')) {
      entry = tag.name;
      loc = undefined;
      locStart = -1;
    } else if (entry && tag.name === 'loc') {
      if (!tag.closing && !tag.selfClosing) locStart = gt + 1;
      else if (tag.closing && locStart !== -1 && loc === undefined) loc = text.slice(locStart, lt);
    } else if (entry && tag.closing && tag.name === entry) {
      const value = loc === undefined ? '' : decodeXml(loc);
      if (value) (entry === 'url' ? urls : sitemaps).push(value);
      entry = undefined;
    }
  }
  return { urls, sitemaps };
}

/** The local name of a tag body such as `ns:loc attr="x"` or `/loc`, lowercased. */
function tagName(
  body: string,
): { name: string; closing: boolean; selfClosing: boolean } | undefined {
  const closing = body.startsWith('/');
  const j = closing ? 1 : 0;
  let k = j;
  while (k < body.length && /[\w:-]/.test(body[k] as string)) k++;
  if (k === j) return undefined;
  const qualified = body.slice(j, k).toLowerCase();
  return {
    name: qualified.slice(qualified.lastIndexOf(':') + 1),
    closing,
    selfClosing: body.endsWith('/'),
  };
}
