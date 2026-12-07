/**
 * Text comparison for native labels. Labels and on-screen text are app content: data only.
 */

/** Apostrophes join a word ("don't" -> "dont") instead of splitting it. */
const APOSTROPHES = /['‘’ʼ]/gu;
/**
 * Punctuation, symbols (including emoji and arrows), format characters (zero-width joiners) and
 * private-use characters (icon-font glyphs, which a screen reader cannot speak) become spaces.
 */
const NOISE = /[\p{P}\p{S}\p{Cf}\p{Co}]+/gu;

/**
 * Lower case, punctuation and symbols stripped, whitespace collapsed and trimmed:
 * "  Send   Message! " -> "send message".
 */
export function normalizeText(s: string): string {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(APOSTROPHES, '')
    .replace(NOISE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Does the accessible name (`label`) contain the visible text, as whole words, ignoring case and
 * punctuation (WCAG 2.5.3)? Visible text with nothing speakable in it (only symbols or icon
 * glyphs) is contained in any label.
 */
export function labelContains(label: string, visible: string): boolean {
  const v = normalizeText(visible);
  if (!v) return true;
  const l = normalizeText(label);
  return ` ${l} `.includes(` ${v} `);
}
