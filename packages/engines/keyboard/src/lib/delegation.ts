/**
 * Pure helpers for event delegation (F54): one listener on a container (often `document`) that
 * acts on clicks inside it by testing the event target with a CSS selector, such as
 * `event.target.closest('.product-card')`. The browser reports the listener on the container,
 * not on the cards, so the selectors are read from the handler's own source.
 */

/** Calls whose first argument is a selector the handler tests the target with. */
const SELECTOR_CALLS = ['.closest(', '.matches(', '.webkitMatchesSelector(', '.msMatchesSelector('];
/** `classList.contains('card')` tests a class: it becomes the selector `.card`. */
const CLASS_CALL = '.classList.contains(';
/** Most handler source read, in characters. */
export const MAX_HANDLER_SOURCE = 50_000;
/** Longest selector taken from one call. */
const MAX_SELECTOR = 200;
/** Most selectors taken from one handler. */
const MAX_SELECTORS = 20;
/** Spaces skipped between `(` and the opening quote. */
const MAX_GAP = 8;

const QUOTES = new Set(['"', "'", '`']);

/**
 * The string literal starting at or just after `from` (after up to `MAX_GAP` spaces), or null
 * when there is none, it is too long, or it holds an escape, a line break or a template
 * placeholder (a selector built at run time can't be resolved).
 */
function literalAt(source: string, from: number): string | null {
  let i = from;
  while (i < source.length && i - from < MAX_GAP && /\s/.test(source.charAt(i))) i++;
  const quote = source.charAt(i);
  if (!QUOTES.has(quote)) return null;
  const end = source.indexOf(quote, i + 1);
  if (end < 0 || end - i - 1 > MAX_SELECTOR) return null;
  const text = source.slice(i + 1, end);
  if (text.includes('\\') || text.includes('\n') || text.includes('${')) return null;
  const trimmed = text.trim();
  return trimmed || null;
}

/** True for a plain class name (`card`, `todo-item`, `is_open`). */
function isClassName(name: string): boolean {
  if (!name || name.length > 100 || /^[0-9-]/.test(name)) return false;
  for (const ch of name) if (!/[A-Za-z0-9_-]/.test(ch)) return false;
  return true;
}

/**
 * The selectors a handler's source tests event targets with: the string arguments of `closest`,
 * `matches` (and its prefixed forms), and `.classList.contains('x')` as `.x`. Read by hand (no
 * regular expression runs over the source), from at most `MAX_HANDLER_SOURCE` characters, and at
 * most 20 selectors. Unique, in source order. Pure.
 */
export function delegatedSelectors(source: string): string[] {
  const text = source.slice(0, MAX_HANDLER_SOURCE);
  const found: { at: number; selector: string }[] = [];
  const scan = (token: string, toSelector: (literal: string) => string | null) => {
    let from = 0;
    while (found.length < MAX_SELECTORS * 4) {
      const at = text.indexOf(token, from);
      if (at < 0) break;
      from = at + token.length;
      const literal = literalAt(text, from);
      const selector = literal ? toSelector(literal) : null;
      if (selector) found.push({ at, selector });
    }
  };
  for (const call of SELECTOR_CALLS) scan(call, (s) => s);
  scan(CLASS_CALL, (name) => (isClassName(name) ? `.${name}` : null));
  const out: string[] = [];
  for (const { selector } of found.sort((a, b) => a.at - b.at)) {
    if (!out.includes(selector)) out.push(selector);
    if (out.length >= MAX_SELECTORS) break;
  }
  return out;
}
