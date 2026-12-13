import type { RuleMeta } from '@clear-a11y/core';

export const cssGeneratedContentRule: RuleMeta = {
  id: 'at/css-generated-content',
  engine: 'engine-at',
  wcag: ['1.3.1'],
  tier: 'needs-review',
  title: 'Text inserted with CSS',
  description:
    "A ::before or ::after pseudo-element adds words with the CSS content property. That text isn't in the page's HTML: it disappears when styles are turned off or replaced (reader modes, user style sheets, high-contrast tools), some assistive technology doesn't read it, and it can't be selected or translated reliably. If the words carry meaning, people lose it.",
  fix: 'Put text that carries meaning in the HTML. Keep CSS content for decoration only (icons, separators, quotes), and hide decorative content from screen readers with an empty alternative: content: "★" / "".',
};

/**
 * Font families of icon fonts, whose letters are pictures (Font Awesome's "\f007", Material
 * Icons' ligatures such as "home").
 */
const ICON_FONT =
  /icon|awesome|material symbols|glyph|fontello|icomoon|dashicons|feather|ionicons|bootstrap-icons|octicons|remixicon|tabler/i;

/** Private-use characters: icon fonts put their pictures here. */
const PRIVATE_USE = /[\u{E000}-\u{F8FF}]|[\u{F0000}-\u{FFFFD}]|[\u{100000}-\u{10FFFD}]/gu;

/** Decodes the escapes a computed `content` string can hold (`\"`, `\\`, `\f007 `). */
function unescape(s: string): string {
  return s.replace(/\\([0-9a-fA-F]{1,6})\s?|\\(.)/g, (_, hex: string | undefined, ch: string) =>
    // Out-of-range escapes become U+FFFD, as CSS does.
    hex ? String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff) || 0xfffd) : ch,
  );
}

/**
 * The quoted strings in a computed `content` value, before any alternative text (`/ "..."`), and
 * the alternative text itself (`""` marks the content as decorative). `counter()`, `attr()`,
 * `url()` and quote keywords contribute nothing.
 */
export function parseContent(content: string): { text: string; alt: string | null } {
  let text = '';
  let alt: string | null = null;
  let inAlt = false;
  // Functions (`url("a.svg")`, `counter(n)`, `attr(title)`) insert no literal text here.
  const value = content.replace(
    /[a-z-]+\((?:[^()"']|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')*\)/gi,
    '',
  );
  const re = /"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|(\/)/g;
  for (let m = re.exec(value); m; m = re.exec(value)) {
    if (m[3]) {
      inAlt = true;
      alt = '';
      continue;
    }
    const str = unescape(m[1] ?? m[2] ?? '');
    if (inAlt) alt += str;
    else text += str;
  }
  return { text, alt };
}

export interface CssContentInput {
  /** Computed `content` of the pseudo-element (`none`, `normal`, `"Pizza"`, `"\f007"`). */
  content: string;
  /** Computed `font-family` of the pseudo-element. */
  fontFamily: string;
}

/**
 * Pure analysis for at/css-generated-content. Returns the words a `::before`/`::after` inserts, or
 * null when it inserts nothing that reads as words: no text, an empty alternative (decorative),
 * fewer than two letters or digits once private-use (icon font) characters are removed, or an
 * icon font. Separators, bullets, arrows, quotes and required-field stars have no letters.
 */
export function cssContentText(input: CssContentInput): string | null {
  if (input.content === 'none' || input.content === 'normal') return null;
  if (ICON_FONT.test(input.fontFamily)) return null;
  const { text, alt } = parseContent(input.content);
  if (alt !== null && alt.trim() === '') return null;
  const words = text.replace(PRIVATE_USE, '').replace(/\s+/g, ' ').trim();
  if ((words.match(/[\p{L}\p{N}]/gu)?.length ?? 0) < 2) return null;
  return words;
}
