/**
 * The words forms use to mark a field as required or optional, per language, for
 * states/required-color-only. Each list holds the inflected forms in full (Spanish "obligatorio,
 * obligatoria, obligatorios, obligatorias"), so matching is a lookup of whole lower-case words:
 * no stemming, no patterns. German compounds are listed whole ("pflichtfeld", "pflichtangabe").
 *
 * Words that are also everyday words in the same language are left out: Italian "richiesta" is a
 * request ("Tipo di richiesta"), so only "obbligatorio" and "facoltativo" count there.
 */
const MARKERS: Record<string, string> = {
  en: 'required mandatory optional compulsory obligatory',
  fr: 'obligatoire obligatoires facultatif facultative facultatifs facultatives optionnel optionnelle optionnels optionnelles requis requise requises',
  de: 'pflichtfeld pflichtfelder pflichtangabe pflichtangaben erforderlich erforderliche erforderlichen optional optionale optionalen freiwillig freiwillige freiwilligen',
  es: 'obligatorio obligatoria obligatorios obligatorias opcional opcionales requerido requerida requeridos requeridas',
  nl: 'verplicht verplichte optioneel optionele vereist vereiste',
  it: 'obbligatorio obbligatoria obbligatori obbligatorie facoltativo facoltativa facoltativi facoltative opzionale opzionali',
  pt: 'obrigatório obrigatória obrigatórios obrigatórias obrigatorio obrigatoria opcional opcionais facultativo facultativa facultativos facultativas',
  pl: 'wymagane wymagany wymagana obowiązkowe obowiązkowy obowiązkowa opcjonalne opcjonalny opcjonalna nieobowiązkowe nieobowiązkowy nieobowiązkowa',
};

/** The languages with a list of marker words, as primary language subtags. */
export const MARKER_LANGUAGES = Object.keys(MARKERS);

const split = (forms: string) => forms.split(' ').filter(Boolean);
const cache = new Map<string, ReadonlySet<string>>();

/**
 * Pure: the language key for a `lang` value: its primary subtag when there is a list for it
 * ("de-AT" is `de`), `unknown` when `lang` is missing or empty, `other` for any other language.
 */
export function markerLanguage(lang: string | undefined): string {
  const primary = (lang ?? '').trim().toLowerCase().split(/[-_]/)[0] ?? '';
  if (!primary) return 'unknown';
  return Object.prototype.hasOwnProperty.call(MARKERS, primary) ? primary : 'other';
}

/**
 * Pure: the marker words that count in text of language `lang`:
 * - a language with a list: its words plus the English ones (English words are common in forms
 *   everywhere);
 * - unknown (no `lang`): every list, because a marker word only ever stops a report;
 * - any other language: the English words.
 */
export function markerWords(lang: string | undefined): ReadonlySet<string> {
  const key = markerLanguage(lang);
  const cached = cache.get(key);
  if (cached) return cached;
  const words = new Set<string>(split(MARKERS['en']!));
  if (key === 'unknown') {
    for (const forms of Object.values(MARKERS)) for (const w of split(forms)) words.add(w);
  } else if (key !== 'en' && key !== 'other') {
    for (const w of split(MARKERS[key]!)) words.add(w);
  }
  cache.set(key, words);
  return words;
}
