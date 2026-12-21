/** Lower-case words with punctuation and extra spaces removed: "W3C-logo!" -> "w3c logo". */
export function plainWords(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** True when `text` has something a person would read aloud (letters or digits). */
export function hasWords(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text);
}

/**
 * True when the words of `text` appear together, as whole words, in `nearby`: the image's text
 * alternative is already said by the text around it.
 */
export function repeatsNearby(text: string, nearby: string): boolean {
  const needle = plainWords(text);
  if (!needle) return false;
  return ` ${plainWords(nearby)} `.includes(` ${needle} `);
}

const DECORATIVE =
  /\b(decorative|decoration|ornament|ornamental|flourish|spacer|divider|separator|ignore|ignored)\b/;

/** Text in which the author says the image is decoration ("Decorative line", "ignore me"). */
export function saysDecorative(text: string): boolean {
  return DECORATIVE.test(plainWords(text));
}

/**
 * True when every word drawn or shown (`texts`) is also in `nearby`, so the information is
 * available as text. Words of one or two characters (axis ticks, units) are not required.
 */
export function wordsAllNearby(texts: readonly string[], nearby: string): boolean {
  const around = new Set(plainWords(nearby).split(' '));
  const needed = texts.flatMap((t) => plainWords(t).split(' ')).filter((w) => w.length > 2);
  return needed.length > 0 && needed.every((w) => around.has(w));
}
