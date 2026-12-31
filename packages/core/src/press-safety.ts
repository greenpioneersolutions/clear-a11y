/**
 * Press safety: the one list of control names no engine ever activates (#119).
 *
 * Several engines press buttons and other controls to probe a page (the state explorer, engine-at's
 * button and field probes, engine-keyboard's overlay and pointer probes, engine-widgets' contracts,
 * engine-visual's motion fallback) and the runner taps controls in native apps. None of them may
 * delete data, end the session or spend or move money on the site being scanned. Each used to keep
 * its own list of names and the lists drifted apart; they now all include `NEVER_PRESS_PHRASES`.
 * An engine may refuse more words of its own (engine-at refuses "send" and "submit", engine-visual
 * "share" and "print"), but never fewer.
 *
 * The flow list (`COMMIT_PHRASES` in `flow.ts`, ADR 0035) is built from this one: it is this list
 * plus the words that commit a form (submit, send, confirm, order...), which a page reached by a
 * recorded flow must never press either.
 */

/**
 * Names of controls no engine presses on any page, as lower-case words separated by one space.
 * They delete or wipe data, close or cancel an account or subscription, end the session, or
 * spend or move money. A name matches when it holds one of these phrases as whole words, ignoring
 * case and the punctuation between words ("Log-out", "Close  my account").
 *
 * Bare "clear" and "cancel" are left out on purpose: "Clear filters" and a dialog's "Cancel" are
 * safe and the state explorer presses them; only what they clear or cancel counts here. Engines
 * that refuse the bare words (engine-at, engine-visual, flow pages) add them on top.
 */
export const NEVER_PRESS_PHRASES: readonly string[] = [
  // Deletes or wipes data.
  'delete',
  'remove',
  'discard',
  'erase',
  'wipe',
  'destroy',
  'deactivate',
  'reset',
  'clear history',
  'clear my history',
  'clear all history',
  'clear data',
  'clear my data',
  'clear all data',
  'clear messages',
  'clear my messages',
  'clear all messages',
  'clear account',
  'clear my account',
  'clear all account',
  // Closes or cancels an account, a subscription, an order or a membership.
  'close account',
  'close my account',
  'cancel account',
  'cancel my account',
  'cancel subscription',
  'cancel my subscription',
  'cancel order',
  'cancel my order',
  'cancel membership',
  'cancel my membership',
  'unsubscribe',
  // Ends the session.
  'log out',
  'logout',
  'sign out',
  'signout',
  // Spends or moves money.
  'buy',
  'pay',
  'make payment',
  'purchase',
  'checkout',
  'check out',
  'place order',
  'order now',
  'subscribe now',
  'transfer',
  'send money',
  'donate',
];

/** Longest name `nameWords` reads (the flow list's contract, ADR 0035). */
const MAX_NAME = 500;

/** Characters with no width that could hide a word's split: dropped before a name is read. */
const ZERO_WIDTH = new Set(['\u00ad', '\u200b', '\u200c', '\u200d', '\u2060', '\ufeff']);

/**
 * Lower-case words of `text`, up to `max` characters of it (see `nameWords`). Linear. With `fold`
 * (press safety only) the text is normalized to NFKC instead of NFC, so full-width and other
 * compatibility letters read as plain ones ("Ｄｅｌｅｔｅ" is "delete"), and the Turkish dotted
 * capital I (U+0130) reads as "i" ("sİgn out" is "sign out"; plain lower-casing would give "i̇").
 * Every default-ignorable character is dropped first (invisible separators, the combining
 * grapheme joiner, variation selectors, tag characters), not only the zero-width ones.
 */
function readWords(text: string, max: number, fold = false): string[] {
  const words: string[] = [];
  let word = '';
  const limited = Number.isFinite(max) ? text.slice(0, max * 2) : text;
  const normal = fold
    ? limited
        .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
        .normalize('NFKC')
        .replace(/\u0130/g, 'i')
    : limited.normalize('NFC');
  let clean = '';
  for (const ch of normal) if (!ZERO_WIDTH.has(ch)) clean += ch;
  if (Number.isFinite(max)) clean = clean.slice(0, max);
  for (const ch of clean.toLowerCase()) {
    if (/[\p{L}\p{N}]/u.test(ch) || (word && /\p{M}/u.test(ch))) word += ch;
    else if (word) {
      words.push(word);
      word = '';
    }
  }
  if (word) words.push(word);
  return words;
}

/**
 * Lower-case words of `text`, read by hand: no regex over the whole page text. The text is
 * normalized to NFC and zero-width characters are dropped first, so "Pl\u200bace order" and a
 * decomposed "é" read as one word. A word is letters, digits and the combining marks inside it.
 * Reads the first 500 characters. Press safety (`isUnsafeToActivate`) reads the whole name and also
 * folds compatibility forms (NFKC, "İ" as "i"); this reader keeps NFC, as ADR 0035 fixes it.
 */
export function nameWords(text: string): string[] {
  return readWords(text, MAX_NAME);
}

type PhraseIndex = ReadonlyMap<string, readonly (readonly string[])[]>;
const indexes = new WeakMap<readonly string[], PhraseIndex>();

/** The phrases split into words, grouped by their first word. Built once per list. */
function phraseIndex(phrases: readonly string[]): PhraseIndex {
  const cached = indexes.get(phrases);
  if (cached) return cached;
  const index = new Map<string, string[][]>();
  for (const phrase of phrases) {
    const words = phrase.split(' ');
    const first = words[0] as string;
    const list = index.get(first) ?? [];
    list.push(words);
    index.set(first, list);
  }
  indexes.set(phrases, index);
  return index;
}

/** True when `words` holds one of `phrases` as consecutive words. Pure, linear in `words`. */
export function wordsHavePhrase(words: readonly string[], phrases: readonly string[]): boolean {
  const index = phraseIndex(phrases);
  for (let i = 0; i < words.length; i++) {
    const starts = index.get(words[i] as string);
    if (!starts) continue;
    for (const phrase of starts) {
      if (i + phrase.length <= words.length && phrase.every((w, j) => words[i + j] === w)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Regex source that matches any of `phrases` as whole words, for code that runs inside the page
 * and can't import this module (`new RegExp(source, 'i')`). Between words it allows any run of
 * characters that are not ASCII letters or digits; around the phrase, none of them. No quantifier
 * sits next to another that can match the same characters, so it runs in linear time on page text
 * (CodeQL js/polynomial-redos). It refuses everything the word reader refuses except a word split
 * by a zero-width character, or written in full-width or other compatibility letters, which the
 * word reader folds; `phraseMatcher` checks both, and code that picks controls inside the page
 * reads the picked names again in Node before it presses them.
 */
export function phrasePatternSource(phrases: readonly string[]): string {
  const alternatives = [...new Set(phrases)].map((phrase) => {
    const words = phrase.split(' ');
    for (const w of words) {
      if (!/^[a-z0-9]+$/.test(w)) throw new Error(`phrase word must be [a-z0-9]: ${phrase}`);
    }
    return words.join('[^a-z0-9]+');
  });
  return `(?<![a-z0-9])(?:${alternatives.join('|')})(?![a-z0-9])`;
}

/** A phrase list with both ways of reading a name: by words in Node, by pattern in the page. */
export interface PhraseMatcher {
  readonly phrases: readonly string[];
  /** Case-insensitive pattern of `phrasePatternSource(phrases)`; send `.source` into the page. */
  readonly pattern: RegExp;
  /** True when the name holds one of the phrases, read by words or by the pattern. Pure. */
  test(name: string): boolean;
}

/** Builds a `PhraseMatcher` for a phrase list (lower-case words, one space between). */
export function phraseMatcher(phrases: readonly string[]): PhraseMatcher {
  const list = [...new Set(phrases)];
  const pattern = new RegExp(phrasePatternSource(list), 'i');
  return {
    phrases: list,
    pattern,
    test: (name) => pattern.test(name) || wordsHavePhrase(readWords(name, Infinity, true), list),
  };
}

const NEVER_PRESS = phraseMatcher(NEVER_PRESS_PHRASES);

/**
 * `NEVER_PRESS_PHRASES` as a case-insensitive pattern, for code that runs inside the page
 * (`new RegExp(NEVER_PRESS_PATTERN.source, 'i')`). Prefer `isUnsafeToActivate` in Node.
 */
export const NEVER_PRESS_PATTERN: RegExp = NEVER_PRESS.pattern;

/**
 * True when a control with this accessible name must never be pressed, clicked, typed into or
 * changed by a probe: its name holds a phrase of `NEVER_PRESS_PHRASES` as whole words, ignoring
 * case, whitespace and punctuation between words, with compatibility forms folded (NFKC, so
 * full-width "Ｄｅｌｅｔｅ" counts, and "İ" read as "i"). "Delete account", "Log-out", "Pay £20" and
 * "Close  my account" match; "Payment options help", "Wiped towels", "Clear filters" and "Close"
 * don't. The whole name is read, in linear time. Pure.
 */
export function isUnsafeToActivate(name: string): boolean {
  return NEVER_PRESS.test(name);
}
