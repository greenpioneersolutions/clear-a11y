/** Longest `content` value read: page CSS is untrusted, and real values are short. */
const MAX_CONTENT = 2_000;

/**
 * Pure: the text a computed CSS `content` value draws (`"New: "`, `attr(data-label) " →"`), from its
 * quoted strings (escapes kept as the character after the backslash) and `attr()` values, up to
 * the ` / ` that starts its alternative text. Counters, images and the quotes keywords add
 * nothing. Parsed by hand, so no backtracking pattern runs over the value. The page probe runs a
 * copy of it (`installVisualProbe`), because the page can't import this module.
 */
export function generatedContentText(
  content: string,
  attr: (name: string) => string | null,
): string {
  let out = '';
  const v = content.slice(0, MAX_CONTENT);
  let i = 0;
  while (i < v.length) {
    const ch = v[i] as string;
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < v.length && v[j] !== ch) {
        if (v[j] === '\\' && j + 1 < v.length) j++;
        out += v[j];
        j++;
      }
      i = j + 1;
    } else if (ch === '/') {
      break;
    } else if (v.startsWith('attr(', i)) {
      const close = v.indexOf(')', i);
      if (close < 0) break;
      const name = (
        v
          .slice(i + 5, close)
          .trim()
          .split(/\s/)[0] ?? ''
      ).trim();
      if (name) out += attr(name) ?? '';
      i = close + 1;
    } else i++;
  }
  return out;
}

/**
 * Pure: true when generated text reads as words (a letter or a digit in any script), so SC 1.4.3's
 * text bar applies. Symbols, punctuation and spaces alone (an icon font glyph, a separator) are
 * left out.
 */
export function hasWords(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text);
}
