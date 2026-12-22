import { nameHasLabel, normalizeLabelText } from '@clear-a11y/browser/page-helpers';

/**
 * Name normalization for label-in-name style comparisons (WCAG 2.5.3): case, whitespace and
 * punctuation don't matter to speech-input users, so they are ignored.
 */
export function normalizeName(text: string): string {
  return normalizeLabelText(text);
}

/**
 * True when the visible label is contained in the accessible name, as whole words, after
 * normalization. Empty labels are trivially contained. Words of scripts written without spaces
 * (Japanese, Chinese, Thai) are found with `Intl.Segmenter` in `lang`, so "検索" is in "商品を検索"
 * (`nameHasLabel`, shared with engine-voice).
 */
export function nameContainsLabel(name: string, visibleLabel: string, lang?: string): boolean {
  return nameHasLabel(name, visibleLabel, lang);
}

/** True when `text` has something a person would read aloud (letters or digits). */
export function hasReadableText(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text);
}
