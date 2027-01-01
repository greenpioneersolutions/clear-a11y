import { primaryLanguage } from './content-language.js';

/**
 * The fallback language detector for at/page-language-mismatch (3.1.1, #209): a second offline
 * detector, asked only when eld can't judge the page (it doesn't know `lang`'s language, or isn't
 * sure of the text). Its results only ever raise `needs-review` questions. The check sees only this
 * interface, so the library behind it can be swapped.
 */
export interface FallbackDetector {
  /** Library and build, for evidence (e.g. "franc-min"). */
  readonly name: string;
  /**
   * The languages the detector scored for `text`, best first, each once, with the best at 1 and
   * the others below it. Codes are ISO 639-1 where there is one (in the same form
   * `primaryLanguage` gives: `no` for Norwegian, `tl` for Filipino), otherwise ISO 639-3. Empty
   * when the detector can't tell (too little text, or no letters it models).
   */
  rank(text: string): Array<readonly [language: string, score: number]>;
}

/**
 * franc's individual-language codes that `Intl.Locale` doesn't fold into the macrolanguage the
 * page's `lang` uses (Standard Malay is written `ms`, Central Kurdish is one of the `ku` forms).
 */
const MACROLANGUAGE: Record<string, string> = { zlm: 'ms', ckb: 'ku' };

/**
 * Pure: an ISO 639 code (two or three letters, as a detector or a `lang` gives it) in the form the
 * language checks compare: `eng` → `en`, `swh` → `sw`, `nob` → `no`, `tgl` → `tl`. Null for
 * `und` and anything that isn't a language code.
 */
export function canonicalLanguage(code: string | null | undefined): string | null {
  const raw = (code ?? '').trim().toLowerCase();
  if (!/^[a-z]{2,3}$/.test(raw) || raw === 'und') return null;
  let canonical = raw;
  try {
    canonical = new Intl.Locale(raw).language;
  } catch {
    canonical = raw;
  }
  return primaryLanguage(MACROLANGUAGE[canonical] ?? canonical);
}

/**
 * Pure: franc's `[code, score]` list in the form `FallbackDetector.rank` returns: codes made
 * canonical, each language once (its best score), and `und` dropped.
 */
export function rankOf(
  tuples: ReadonlyArray<readonly [string, number]>,
): Array<readonly [string, number]> {
  const out: Array<readonly [string, number]> = [];
  const seen = new Set<string>();
  for (const [code, score] of tuples) {
    const language = canonicalLanguage(code);
    if (!language || seen.has(language) || !Number.isFinite(score)) continue;
    seen.add(language);
    out.push([language, score]);
  }
  return out;
}

let loading: Promise<FallbackDetector> | undefined;

/**
 * The default fallback detector: `franc-min` (MIT), trigram profiles for the 82 languages with 8
 * million speakers or more, fully offline and about 125 kB unpacked. franc reads the first 2,048 characters
 * of what it is given. The smallest franc build was chosen on purpose: the larger ones add small
 * regional languages (Scots, Low German, Venetian) that short pages in English, German or Italian
 * are often read as. Loaded the first time this is called and kept for the life of the process.
 * Rejects if the package can't be loaded; callers go on without the fallback then.
 */
export function loadFallbackDetector(): Promise<FallbackDetector> {
  loading ??= import('franc-min').then(({ francAll }) => ({
    name: 'franc-min',
    rank: (text: string) => rankOf(francAll(text)),
  }));
  loading.catch(() => {
    loading = undefined;
  });
  return loading;
}
