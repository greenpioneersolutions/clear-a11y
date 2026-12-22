/** Most characters of SVG markup read for text: a picture of words is small. */
export const MAX_SVG_MARKUP = 100_000;
/** Most characters of drawn text kept. */
const MAX_TEXT = 500;

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/** Replaces the XML entities SVG text uses (`&amp;`, `&#163;`, `&#xA3;`). */
function decodeEntities(text: string): string {
  return text.replace(
    /&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z]{2,6});/g,
    (whole, code: string) => {
      if (code.startsWith('#x')) return safeChar(parseInt(code.slice(2), 16)) ?? whole;
      if (code.startsWith('#')) return safeChar(parseInt(code.slice(1), 10)) ?? whole;
      return ENTITIES[code.toLowerCase()] ?? whole;
    },
  );
}

function safeChar(n: number): string | undefined {
  return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : undefined;
}

/** The text of a piece of markup with its tags removed, read character by character. */
function stripTags(markup: string): string {
  let out = '';
  let inTag = false;
  for (const ch of markup) {
    if (ch === '<') {
      inTag = true;
      out += ' ';
    } else if (ch === '>') {
      inTag = false;
    } else if (!inTag) {
      out += ch;
    }
  }
  return out;
}

const NAME_END = new Set([' ', '>', '/', '\n', '\r', '\t']);

/** The contents of every `<tag …>…</tag>` in the markup, found with `indexOf`, not a regex. */
function contentsOf(markup: string, tag: string): string[] {
  const out: string[] = [];
  const open = `<${tag}`;
  const close = `</${tag}>`;
  let i = 0;
  while (i < markup.length) {
    const start = markup.indexOf(open, i);
    if (start < 0) break;
    const next = markup.charAt(start + open.length);
    if (!NAME_END.has(next)) {
      i = start + open.length;
      continue;
    }
    const end = markup.indexOf('>', start);
    if (end < 0) break;
    if (markup.charAt(end - 1) === '/') {
      i = end + 1;
      continue;
    }
    const closing = markup.indexOf(close, end);
    if (closing < 0) break;
    out.push(markup.slice(end + 1, closing));
    i = closing + close.length;
  }
  return out;
}

/**
 * The words an SVG draws: the text of its `<text>` elements (with their `<tspan>` and
 * `<textPath>` children) and of any `<foreignObject>` HTML. `<title>` and `<desc>` are not drawn,
 * so they don't count. Returns "" when the SVG draws no text. Reads at most 100,000 characters.
 */
export function svgTextOf(markup: string): string {
  const svg = markup.slice(0, MAX_SVG_MARKUP);
  const parts = [...contentsOf(svg, 'text'), ...contentsOf(svg, 'foreignObject')];
  const text = decodeEntities(parts.map(stripTags).join(' ')).replace(/\s+/g, ' ').trim();
  return text.slice(0, MAX_TEXT);
}

/**
 * The markup of an SVG `data:` URI (`data:image/svg+xml;utf8,<svg …>`,
 * `data:image/svg+xml,%3Csvg…`, `data:image/svg+xml;base64,PHN2Zy…`), or "" for any other URI.
 */
export function decodeSvgDataUri(uri: string): string {
  const text = uri.slice(0, MAX_SVG_MARKUP * 2);
  if (!/^data:image\/svg\+xml[;,]/i.test(text)) return '';
  const comma = text.indexOf(',');
  if (comma < 0) return '';
  const meta = text.slice(5, comma).toLowerCase();
  const payload = text.slice(comma + 1);
  if (meta.split(';').includes('base64')) {
    try {
      return Buffer.from(payload.replace(/\s/g, ''), 'base64').toString('utf8');
    } catch {
      return '';
    }
  }
  try {
    return decodeURIComponent(payload);
  } catch {
    // A raw `%` that isn't an escape: read the markup as written.
    return payload;
  }
}
