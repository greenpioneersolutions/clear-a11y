/**
 * Link texts that say nothing about where a link goes on their own ("Read more", "Click here"),
 * by language (WCAG 2.4.4 Link Purpose (In Context); see
 * https://www.w3.org/WAI/WCAG22/Understanding/link-purpose-in-context.html).
 *
 * One list for every layer: engine-at's link rules (`at/link-text-generic`,
 * `at/link-purpose-unclear`), the AI layer's link-purpose judge (which picks candidates with it)
 * and the repo layer's `anchor-ambiguous-text` words all read it from here (#195). Pure data and
 * string helpers: no browser, no AI.
 *
 * Phrases are written the way people write them (lower case, accents and apostrophes kept), so a
 * linter that compares raw text can use them as they are. Matching goes through
 * `linkPhraseKey`, which also folds accents ("Leer mas" matches "leer más").
 *
 * Where the non-English phrases come from:
 * - es, de: Lighthouse's `link-text` audit (`nonDescriptiveLinkTexts` in
 *   https://github.com/GoogleChrome/lighthouse/blob/main/core/audits/seo/link-text.js): es
 *   "click aquí", "clicka aquí", "pincha aquí", "aquí", "más", "más información", "este",
 *   "enlace", "este enlace"; de "klicke hier", "hier klicken", "hier", "mehr", "weiterlesen",
 *   "dies". We leave out its "empezar" (our English list has no "start") and German "siehe" and
 *   "das".
 * - de: BIK BITV-Test step 9.2.4.4 "Aussagekräftige Linktexte"
 *   (https://bitvtest.de/pruefschritt/bitv-20-web/bitv-20-web-9-2-4-4-aussagekraeftige-linktexte)
 *   names "mehr", "weiterlesen" and "weiter" as link texts that say nothing alone.
 * - fr: the Canada.ca content style guide, 7.2 "Rédiger des liens descriptifs"
 *   (https://conception.canada.ca/guide-redaction#wp7-2), warns against « cliquez ici » and
 *   « pour en savoir plus ». Lighthouse has no French list.
 * - Every language also carries the plain translations of the English entries ("leer más",
 *   "lire la suite", "mehr erfahren", "détails", "continuer"...), so each list covers the same
 *   ground as the English one. Phrases that are also an ordinary word in another of these
 *   languages are fine because a list is only used for its own language (see
 *   `genericLinkPhrases`).
 */
export const GENERIC_LINK_PHRASES: Readonly<Record<string, readonly string[]>> = {
  en: [
    'click here',
    'click',
    'here',
    'read more',
    'more',
    'learn more',
    'more info',
    'more information',
    'details',
    'link',
    'this link',
    'continue',
    'go',
    'this',
    'info',
    'see more',
    'view more',
    'find out more',
  ],
  es: [
    'haga clic aquí',
    'haz clic aquí',
    'clic aquí',
    'click aquí',
    'clicka aquí',
    'pincha aquí',
    'pulse aquí',
    'aquí',
    'leer más',
    'más',
    'saber más',
    'ver más',
    'seguir leyendo',
    'más info',
    'más información',
    'más detalles',
    'detalles',
    'enlace',
    'este enlace',
    'continuar',
    'ir',
    'este',
    'info',
  ],
  fr: [
    'cliquez ici',
    'cliquer ici',
    'clique ici',
    'ici',
    'en savoir plus',
    'pour en savoir plus',
    'lire la suite',
    'lire plus',
    'en lire plus',
    'la suite',
    'suite',
    'plus',
    "plus d'info",
    "plus d'infos",
    "plus d'informations",
    'plus de détails',
    'détails',
    'voir plus',
    'lien',
    'ce lien',
    'continuer',
    'ceci',
    'info',
  ],
  de: [
    'hier klicken',
    'klicke hier',
    'klicken sie hier',
    'hier',
    'mehr',
    'weiterlesen',
    'weiter',
    'mehr erfahren',
    'mehr lesen',
    'mehr dazu',
    'mehr anzeigen',
    'mehr info',
    'mehr infos',
    'mehr informationen',
    'weitere informationen',
    'details',
    'link',
    'dieser link',
    'diesen link',
    'dies',
    'info',
  ],
};

/** Languages with a phrase list (primary language subtags). */
export const LINK_PHRASE_LANGUAGES: readonly string[] = Object.keys(GENERIC_LINK_PHRASES);

/**
 * Link text as rules compare it: lower case, every run of characters that isn't a letter or digit
 * replaced by one space, trimmed. Accents are kept, so names in any script still group as
 * written. One pass of a single character class: linear on any input.
 */
export const normalizeLinkText = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/**
 * The key a phrase is looked up by: `normalizeLinkText` after compatibility decomposition with
 * combining marks removed, so "Leer mas", "LEER MÁS" and "leer más…" are one key. Only for
 * matching against the phrase lists: grouping links by name uses `normalizeLinkText`, which keeps
 * accents.
 */
export const linkPhraseKey = (s: string): string =>
  normalizeLinkText(s.normalize('NFKD').replace(/\p{M}+/gu, ''));

/**
 * The primary language subtag of a `lang` value, lower case: "es-MX" and "ES_mx" give "es", and
 * an empty or missing value gives "". Read by hand, with no regular expression.
 */
export function primaryLanguageSubtag(lang: string | null | undefined): string {
  const value = (lang ?? '').trim().toLowerCase();
  let end = 0;
  while (end < value.length && value[end] !== '-' && value[end] !== '_') end++;
  return value.slice(0, end);
}

const toKeys = (phrases: readonly string[]) => new Set(phrases.map(linkPhraseKey));

const KEYS_BY_LANGUAGE = new Map<string, ReadonlySet<string>>(
  LINK_PHRASE_LANGUAGES.map((lang) => {
    const own = GENERIC_LINK_PHRASES[lang] ?? [];
    const keys = lang === 'en' ? own : [...own, ...(GENERIC_LINK_PHRASES['en'] ?? [])];
    return [lang, toKeys(keys)];
  }),
);

/**
 * The phrase keys (see `linkPhraseKey`) for an element or page language: that language's list
 * plus English, since English link text is common on pages in other languages. A missing `lang`,
 * or a language with no list, gives English only: a phrase that is generic in one language can be
 * an ordinary word in another (German "hier" is French for "yesterday"), so other lists are used
 * only when the page says it is in their language.
 */
export function genericLinkPhrases(lang?: string | null): ReadonlySet<string> {
  return (
    KEYS_BY_LANGUAGE.get(primaryLanguageSubtag(lang)) ?? KEYS_BY_LANGUAGE.get('en') ?? new Set()
  );
}

/** True when the link text, on its own, is a generic phrase in the element's language. */
export function isGenericLinkText(text: string, lang?: string | null): boolean {
  const key = linkPhraseKey(text);
  return key !== '' && genericLinkPhrases(lang).has(key);
}

/**
 * Every phrase of every language, as written and without duplicates, for layers that can't tell
 * an element's language (the repo layer reads source, where no `lang` applies).
 */
export function allGenericLinkPhrases(): readonly string[] {
  return [...new Set(Object.values(GENERIC_LINK_PHRASES).flat())];
}
