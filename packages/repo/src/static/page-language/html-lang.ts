/**
 * The page language in source (WCAG 3.1.1, #209 item 4): is `lang` on the document's `<html>`
 * element present, non-empty and a valid language tag? Pure functions, shared by the JSX lint rules
 * (`plugin.ts`) and the HTML template check (`templates.ts`). No regular expression here runs over
 * more than one bounded attribute value.
 */

/** What is wrong with the `<html>` element's `lang`. */
export type HtmlLangProblem =
  | { kind: 'missing' }
  | { kind: 'empty' }
  | {
      kind: 'invalid';
      /** The value as written. */
      value: string;
      /** A valid tag the value most likely meant (`en_US` -> `en-US`, `english` -> `en`). */
      suggestion?: string;
    };

export interface HtmlLangInput {
  /**
   * The `lang` attribute: its literal value, `undefined` when there is none, or `null` when it is
   * computed (`lang={locale}`, `:lang="locale"`, `lang="{{ locale }}"`).
   */
  lang: string | null | undefined;
  /**
   * The element has attributes we can't see: spread props (`{...props}`), template code inside
   * the tag (`<html {{ attrs }}>`), or a bound `lang` under another name (`[attr.lang]`).
   */
  dynamic: boolean;
}

/** Longest value judged. A language tag is rarely over 35 characters (RFC 5646 section 4.4.1). */
const MAX_VALUE = 64;

/** True for a value written as plain text: letters, digits, `-`, `_` and spaces only. */
function plain(value: string): boolean {
  for (const ch of value) {
    const c = ch.charCodeAt(0);
    const letter = (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
    const digit = c >= 48 && c <= 57;
    if (!letter && !digit && ch !== '-' && ch !== '_' && ch !== ' ') return false;
  }
  return true;
}

const englishNames = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'code' });

/** True when the runtime has a name for `code` (an ISO 639 language it knows). */
function knownLanguage(code: string): boolean {
  try {
    const name = englishNames.of(code);
    return !!name && name.toLowerCase() !== code.toLowerCase();
  } catch {
    return false;
  }
}

/**
 * True when `value` is a well-formed BCP 47 language tag (`Intl.getCanonicalLocales`) whose primary
 * language subtag names a language: two letters the runtime knows (ISO 639-1), or three letters
 * (ISO 639-2/3, accepted as written: the runtime doesn't name every one). Primary subtags of five
 * to eight letters are well-formed but registered for no language, so `english` isn't valid.
 */
export function isValidLanguageTag(value: string): boolean {
  const tag = value.trim();
  if (!tag || tag.length > MAX_VALUE) return false;
  try {
    Intl.getCanonicalLocales(tag);
  } catch {
    return false;
  }
  const primary = (tag.split('-')[0] ?? '').toLowerCase();
  if (primary.length === 3) return true;
  return primary.length === 2 && knownLanguage(primary);
}

let byName: Map<string, string> | undefined;

/** Language names in English and in the language itself ("german", "deutsch") -> two-letter code. */
function languagesByName(): Map<string, string> {
  if (byName) return byName;
  byName = new Map();
  const a = 'a'.charCodeAt(0);
  for (let i = 0; i < 26; i++)
    for (let j = 0; j < 26; j++) {
      const code = String.fromCharCode(a + i, a + j);
      if (!knownLanguage(code)) continue;
      const names = [englishNames.of(code)];
      try {
        names.push(new Intl.DisplayNames([code], { type: 'language' }).of(code));
      } catch {
        // No data for that locale: the English name is enough.
      }
      // Deprecated codes map to their current ones (`iw` -> `he`).
      const current = Intl.getCanonicalLocales(code)[0] ?? code;
      for (const name of names) {
        const key = name?.toLowerCase();
        if (key && !byName.has(key)) byName.set(key, current);
      }
    }
  return byName;
}

/**
 * A valid tag that an invalid `lang` value most likely meant, or undefined: underscores for
 * hyphens (`en_US` -> `en-US`, the form many locale libraries print), or a language's name in
 * English or in itself (`English` -> `en`, `Deutsch` -> `de`).
 */
export function suggestLanguageTag(value: string): string | undefined {
  const tag = value.trim();
  if (!tag || tag.length > MAX_VALUE) return undefined;
  const hyphens = tag.replace(/_/g, '-');
  if (hyphens !== tag && isValidLanguageTag(hyphens)) return Intl.getCanonicalLocales(hyphens)[0];
  return languagesByName().get(tag.toLowerCase());
}

/**
 * Pure: the problem with the `<html>` element's `lang`, or null. A computed `lang` is never judged,
 * and a missing one only when every attribute is visible. Values written with template code or
 * punctuation (`{{ locale }}`, `<%= lang %>`, `%LANG%`) count as computed.
 */
export function judgeHtmlLang(input: HtmlLangInput): HtmlLangProblem | null {
  if (input.lang === null) return null;
  if (input.lang === undefined) return input.dynamic ? null : { kind: 'missing' };
  const value = input.lang.trim();
  if (!value) return { kind: 'empty' };
  if (!plain(value) || value.length > MAX_VALUE) return null;
  if (isValidLanguageTag(value)) return null;
  const suggestion = suggestLanguageTag(value);
  return { kind: 'invalid', value: input.lang, ...(suggestion ? { suggestion } : {}) };
}

/**
 * The lint message for a problem; `subject` names where `lang` is written (default `<tag>`, for
 * example `htmlAttrs in nuxt.config.ts`). Messages for an invalid value end with `Suggested:
 * lang="<tag>".` when there is a suggestion, so the rule map can name the exact attribute in the
 * fix (`suggestedLang`).
 */
export function problemMessage(
  problem: HtmlLangProblem,
  tag: string,
  subject = `<${tag}>`,
): string {
  switch (problem.kind) {
    case 'missing':
      return `${subject} has no lang attribute, so the page's language is not set.`;
    case 'empty':
      return `${subject} has lang="", which says the page's language is unknown.`;
    case 'invalid':
      return `${subject} has lang="${problem.value}", which is not a valid language tag.${
        problem.suggestion ? ` Suggested: lang="${problem.suggestion}".` : ''
      }`;
  }
}

/** The suggested tag in a lint message from `problemMessage`, or undefined. */
export function suggestedLang(message: string): string | undefined {
  const at = message.lastIndexOf('Suggested: lang="');
  if (at < 0) return undefined;
  const start = at + 'Suggested: lang="'.length;
  const end = message.indexOf('"', start);
  return end > start ? message.slice(start, end) : undefined;
}

/** The invalid value in a lint message from `problemMessage`, or undefined. */
export function writtenLang(message: string): string | undefined {
  const at = message.indexOf(' has lang="');
  if (at < 0) return undefined;
  const start = at + ' has lang="'.length;
  const end = message.indexOf('", which', start);
  return end >= start ? message.slice(start, end) : undefined;
}
