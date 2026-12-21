/**
 * Word matching for label-in-name checks (WCAG 2.5.3), shared by engine-at and engine-voice so
 * both layers agree on whether a visible label is in an accessible name.
 *
 * Spaces separate words in most scripts, so the label "Search" is a whole word of "Search
 * products" and not of "Research". Japanese, Chinese, Thai, Lao, Khmer and Burmese are written
 * without spaces: "検索" (search) is a word of "商品を検索" (search products), but splitting on
 * spaces gives one long "word" and the label is never found. Text in those scripts is split with
 * `Intl.Segmenter` (word granularity) in the element's language. Text in other scripts is split
 * on spaces exactly as before, so results for space-separated languages don't change.
 *
 * See https://www.w3.org/WAI/WCAG22/Understanding/label-in-name.html
 */

/** Scripts written without spaces between words. */
const UNSPACED_SCRIPT =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

/** Longest text we split. Page text is untrusted; labels and names are far shorter than this. */
const MAX_CHARS = 2000;

/** True when the text has characters of a script written without spaces between words. */
export const hasUnspacedScript = (text: string): boolean => UNSPACED_SCRIPT.test(text);

/**
 * Text as speech-input software hears it: case, punctuation, symbols and spacing don't matter.
 * NFKC also folds full-width and half-width forms ("Ｓｅａｒｃｈ", "ｹﾝｻｸ") into their usual ones.
 */
export function normalizeLabelText(text: string): string {
  return text
    .slice(0, MAX_CHARS)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const segmenters = new Map<string, Intl.Segmenter | null>();

/**
 * A word segmenter for the language tag, or for the default locale when the tag is missing or
 * invalid (`lang` comes from the page). Undefined when the runtime has no `Intl.Segmenter`.
 */
function segmenterFor(lang: string | undefined): Intl.Segmenter | undefined {
  if (typeof Intl === 'undefined' || typeof Intl.Segmenter !== 'function') return undefined;
  const key = (lang ?? '').trim().slice(0, 35);
  const cached = segmenters.get(key);
  if (cached !== undefined) return cached ?? undefined;
  let made: Intl.Segmenter | null = null;
  try {
    made = new Intl.Segmenter(key || undefined, { granularity: 'word' });
  } catch {
    // An invalid language tag throws a RangeError: fall back to the default locale.
    made = key ? (segmenterFor(undefined) ?? null) : null;
  }
  if (segmenters.size < 64) segmenters.set(key, made);
  return made ?? undefined;
}

const SPEAKABLE = /[\p{L}\p{N}\p{M}]/u;

/**
 * The words of a label or name, after `normalizeLabelText`. Runs of text in scripts written
 * without spaces are split with `Intl.Segmenter` in `lang` ("商品を検索" becomes "商品", "を",
 * "検索"); other text is split on spaces.
 */
export function labelWords(text: string, lang?: string): string[] {
  const norm = normalizeLabelText(text);
  if (!norm) return [];
  const chunks = norm.split(' ');
  if (!hasUnspacedScript(norm)) return chunks;
  const segmenter = segmenterFor(lang);
  if (!segmenter) return chunks;
  const out: string[] = [];
  for (const chunk of chunks) {
    if (!hasUnspacedScript(chunk)) {
      out.push(chunk);
      continue;
    }
    for (const s of segmenter.segment(chunk)) if (SPEAKABLE.test(s.segment)) out.push(s.segment);
  }
  return out;
}

/** Where the label's words are in the name: all of it, its start, or somewhere inside. */
export type LabelMatch = 'exact' | 'prefix' | 'contains';

/** Index of the first run of `needle` inside `hay`, or -1. */
function indexOfRun(hay: readonly string[], needle: readonly string[]): number {
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

const kindAt = (start: number, length: number, total: number): LabelMatch =>
  start === 0 ? (length === total ? 'exact' : 'prefix') : 'contains';

/**
 * Whether the visible label is in the accessible name as whole words, and where: the whole
 * name, its start, or inside it. Undefined when it isn't, or either is empty.
 *
 * For a label in a script written without spaces, a dictionary segmenter can split the same
 * characters differently in a longer text. So when the label's words aren't found as a run, its
 * characters still count when they appear in the name starting or ending on a word boundary of
 * the name: "東京都" is in "東京都庁" (it starts where the name starts), but "京都" is not in
 * "東京都" (it starts and ends inside words).
 */
export function matchLabel(label: string, name: string, lang?: string): LabelMatch | undefined {
  const l = labelWords(label, lang);
  const n = labelWords(name, lang);
  if (l.length === 0 || n.length === 0) return undefined;
  const run = indexOfRun(n, l);
  if (run >= 0) return kindAt(run, l.length, n.length);
  if (!hasUnspacedScript(label)) return undefined;
  const compactLabel = l.join('');
  const compactName = n.join('');
  const boundaries = new Set<number>([0]);
  let at = 0;
  for (const w of n) boundaries.add((at += w.length));
  for (
    let i = compactName.indexOf(compactLabel);
    i >= 0;
    i = compactName.indexOf(compactLabel, i + 1)
  ) {
    if (boundaries.has(i) || boundaries.has(i + compactLabel.length))
      return kindAt(i, compactLabel.length, compactName.length);
  }
  return undefined;
}

/** True when the visible label is in the accessible name (see `matchLabel`). An empty label is. */
export function nameHasLabel(name: string, label: string, lang?: string): boolean {
  if (labelWords(label, lang).length === 0) return true;
  return matchLabel(label, name, lang) !== undefined;
}

/** Modifier keys, by name or symbol. */
const MODIFIER =
  /^(ctrl|control|strg|alt|option|opt|shift|cmd|command|meta|win|super|fn|⌘|⌥|⇧|⌃)$/i;
/** Named keys that follow a modifier ("Ctrl+Home", "Alt+F4"). */
const NAMED_KEY =
  /^(f([1-9]|1\d|2[0-4])|esc|escape|del|delete|ins|insert|enter|return|tab|space|home|end|pgup|pgdn|pageup|pagedown|backspace)$/i;
/** Keys that read as a shortcut with no modifier: function keys, Esc, Del, Ins. */
const STANDALONE_KEY = /^(f([1-9]|1\d|2[0-4])|esc|del|ins)$/i;
const SYMBOL_MODIFIERS = new Set(['⌘', '⌥', '⇧', '⌃']);

/** True when one whitespace-free token reads as a keyboard shortcut ("Ctrl+S", "⌘⇧N", "F2"). */
function isShortcutToken(token: string): boolean {
  if (token.length === 0 || token.length > 40) return false;
  if (STANDALONE_KEY.test(token)) return true;
  // Symbol form: one or more of ⌘⌥⇧⌃ followed by a key ("⌘S", "⌥⌘I").
  const chars = Array.from(token);
  let i = 0;
  while (i < chars.length && SYMBOL_MODIFIERS.has(chars[i]!)) i++;
  if (i > 0 && i < chars.length) {
    const key = chars.slice(i).join('');
    return Array.from(key).length === 1 || NAMED_KEY.test(key);
  }
  // Joined form: modifiers and a key joined by "+" or "-" ("Ctrl+Shift+N", "Alt-F4").
  const parts = token.split(/[+-]/);
  if (parts.length < 2 || parts.some((p) => p === '')) return false;
  const key = parts[parts.length - 1]!;
  const mods = parts.slice(0, -1);
  return (
    mods.every((m) => MODIFIER.test(m)) && (Array.from(key).length === 1 || NAMED_KEY.test(key))
  );
}

/**
 * The label without a keyboard shortcut shown at its end, as menus do: "Save Ctrl+S" becomes
 * "Save", "Rename F2" becomes "Rename", "New window ⇧⌘N" becomes "New window". People say the
 * command, not its shortcut. The label is returned unchanged when it has no such ending, or
 * nothing speakable would be left.
 */
export function stripTrailingShortcut(label: string): string {
  const trimmed = label.replace(/\s+/g, ' ').trim();
  const tokens = trimmed.split(' ');
  // A shortcut is one token ("Ctrl+S") or a few spaced ones ("Ctrl + S", "⌘ S"): try the
  // longest ending of up to 5 tokens that reads as one shortcut when joined.
  for (let k = Math.min(5, tokens.length - 1); k >= 1; k--) {
    if (!isShortcutToken(tokens.slice(-k).join(''))) continue;
    const core = tokens.slice(0, -k).join(' ');
    return /[\p{L}\p{N}]/u.test(core) ? core : trimmed;
  }
  return trimmed;
}
