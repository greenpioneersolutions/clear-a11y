/**
 * Pure model of how voice control software resolves a spoken command against a page.
 *
 * Dragon, Apple Voice Control and Windows Voice Access all work the same way at the level we can
 * test: the user says what they see ("click Subscribe"), and the software looks for an
 * *actionable* element of the accessibility tree whose accessible name matches the words. One
 * match is activated; several matches get numbers to choose from; no match does nothing. "Show
 * numbers" puts a number on every visible actionable element, so an element the tree does not
 * expose as a control gets no number. No browser I/O here.
 */
import {
  labelWords,
  matchLabel,
  normalizeLabelText,
  stripTrailingHint,
  stripTrailingShortcut,
} from '@clear-a11y/browser/page-helpers';

/**
 * Roles voice software can act on (CDP accessibility roles). Static text, headings, images and
 * generic containers are not on the list: "click <their text>" finds nothing to activate.
 */
export const ACTIONABLE_ROLES: ReadonlySet<string> = new Set([
  'button',
  'link',
  'checkbox',
  'radio',
  'switch',
  'tab',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'treeitem',
  'combobox',
  'textbox',
  'searchbox',
  'spinbutton',
  'slider',
  'listbox',
  'gridcell',
  'columnheader',
  'rowheader',
  'row',
  'DisclosureTriangle',
  'PopUpButton',
  'ToggleButton',
  'MenuListPopup',
  'ColorWell',
  'date',
  'DateTime',
  'InputTime',
]);

export const isActionableRole = (role: string): boolean => ACTIONABLE_ROLES.has(role);

/** Case, punctuation, symbols and spacing don't matter to speech recognition. */
export function normalizeSpeech(text: string): string {
  return normalizeLabelText(withoutIconGlyphs(text));
}

/**
 * Icon fonts (Font Awesome, Material Icons) draw their glyphs from Unicode's Private Use Areas.
 * They show as pictures, not words, so nobody can say them: drop them from visible text.
 */
export function withoutIconGlyphs(text: string): string {
  return text.replace(/\p{Co}+/gu, ' ');
}

/** True when the text has something a person can say (letters or digits). */
export const isSpeakable = (text: string): boolean => /[\p{L}\p{N}]/u.test(text);

export type MatchKind = 'exact' | 'prefix' | 'contains';

const MATCH_RANK: Record<MatchKind, number> = { exact: 0, prefix: 1, contains: 2 };

/**
 * How a spoken phrase matches an accessible name, as whole words after normalization: the whole
 * name, the start of it, or somewhere inside it. Undefined when the words are not in the name.
 * Words of scripts written without spaces (Japanese, Chinese, Thai) are found with
 * `Intl.Segmenter` in `lang` (see `matchLabel`), so "検索" is a word of "商品を検索".
 */
export function matchKind(phrase: string, name: string, lang?: string): MatchKind | undefined {
  return matchLabel(phrase, name, lang);
}

/** An element voice software could act on: an actionable, visible node of the accessibility tree. */
export interface SpeechTarget {
  /** Stable selector of the element. */
  selector: string;
  role: string;
  /** Accessible name. */
  name: string;
}

export interface Resolution<T extends SpeechTarget = SpeechTarget> {
  /** The best matches: every target matching as well as the best one does. */
  matches: T[];
  kind?: MatchKind;
}

/**
 * Resolves "click <phrase>" the way voice software does: the best match kind wins (an exact
 * name beats a name that starts with the words, which beats one that contains them). One match
 * is activated directly; several mean the user is shown numbers to choose from.
 */
export function resolveCommand<T extends SpeechTarget>(
  phrase: string,
  targets: readonly T[],
  lang?: string,
): Resolution<T> {
  let best: MatchKind | undefined;
  let matches: T[] = [];
  for (const t of targets) {
    const kind = matchKind(phrase, t.name, lang);
    if (!kind) continue;
    if (!best || MATCH_RANK[kind] < MATCH_RANK[best]) {
      best = kind;
      matches = [t];
    } else if (kind === best) {
      matches.push(t);
    }
  }
  return best ? { matches, kind: best } : { matches: [] };
}

/** Longest visible label we treat as one spoken phrase. Longer texts are split into lines. */
const MAX_PHRASE_WORDS = 8;

export interface PhraseOptions {
  /** Language of the control (its `lang`), for splitting words of scripts without spaces. */
  lang?: string;
  /** Also try each phrase without a keyboard shortcut at its end ("Save Ctrl+S"): menu items. */
  shortcuts?: boolean;
}

/**
 * The phrases a sighted user might say for a visible label: the whole label when it is short,
 * and each of its lines (a card link reads "Ridge trail guide / Twelve kilometres..."; people say
 * the first line). Unspeakable pieces (icons, icon-font glyphs, symbols) are dropped. A hint in parentheses at the
 * end ("Search by date (YYYY-MM-DD)") is also tried without it: people leave it out, and
 * Understanding 2.5.3 lets the name leave it out too. With `shortcuts`, so is a keyboard shortcut
 * at the end of a menu item ("Rename F2"): people say the command, not its keys.
 */
export function spokenPhrases(visibleLabel: string, options: PhraseOptions = {}): string[] {
  const lines = withoutIconGlyphs(visibleLabel)
    .split(/\n+/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => isSpeakable(l));
  const whole = lines.join(' ');
  const out = new Set<string>();
  const add = (phrase: string) => {
    const variants = [phrase, stripTrailingHint(phrase)];
    if (options.shortcuts) variants.push(stripTrailingShortcut(phrase));
    for (const p of variants) {
      if (p && labelWords(p, options.lang).length <= MAX_PHRASE_WORDS) out.add(p);
    }
  };
  if (whole) add(whole);
  for (const l of lines) add(l);
  return [...out];
}

/**
 * The elements "show numbers" labels: every visible actionable element, in document order.
 * Returns the 1-based number of `selector`, or undefined when it gets no number.
 */
export function numberFor(selector: string, targets: readonly SpeechTarget[]): number | undefined {
  const i = targets.findIndex((t) => t.selector === selector);
  return i < 0 ? undefined : i + 1;
}
