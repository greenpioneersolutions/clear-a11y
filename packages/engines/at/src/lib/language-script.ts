import {
  capitalisedShare,
  cleanForDetection,
  looksLikeName,
  primaryLanguage,
} from './content-language.js';

/**
 * Script check for at/page-language-mismatch (3.1.1, #209): the script a language is usually
 * written in comes from the language tag itself (`new Intl.Locale(lang).maximize().script`, CLDR's
 * likely subtags, built into Node), and the script of the text comes from its characters. Neither is
 * a guess, so this works on short text and on languages the n-gram detector doesn't know.
 */

/** Fewest letters the script check judges. */
export const MIN_LETTERS_SCRIPT = 5;
/** From this many letters on, a script mismatch is `likely`; shorter text is `needs-review`. */
export const LIKELY_LETTERS_SCRIPT = 10;
/** At most this share of the letters may be in the declared language's script(s). */
export const MAX_EXPECTED_SHARE = 0.2;
/** At least this share of the letters must be in one other script. */
export const MIN_FOREIGN_SHARE = 0.6;
/**
 * Under this many letters, text in a cased script that is all capitalised words reads as a name.
 * Latin text on a page in another script is `likely` only from this many letters: brand and
 * product names are written in Latin everywhere.
 */
const NAME_LETTERS = 60;

/**
 * Languages written in more than one script in everyday use. Their tag says nothing about the
 * script unless it names one (`sr-Latn`, `pa-Arab`), so they are skipped otherwise.
 */
export const MULTI_SCRIPT_LANGUAGES: ReadonlySet<string> = new Set([
  'az', // Latin, Cyrillic, Arabic
  'bs', // Latin, Cyrillic
  'ff', // Latin, Adlam
  'ha', // Latin, Arabic (Ajami)
  'kk', // Cyrillic, Latin
  'ks', // Arabic, Devanagari
  'ku', // Latin, Arabic
  'mn', // Cyrillic, Mongolian
  'ms', // Latin, Arabic (Jawi)
  'pa', // Gurmukhi, Shahmukhi
  'sd', // Arabic, Devanagari
  'sh', // Latin, Cyrillic
  'shi', // Tifinagh, Latin
  'sr', // Cyrillic, Latin
  'tk', // Latin, Cyrillic
  'tzm', // Latin, Tifinagh
  'ug', // Arabic, Cyrillic, Latin
  'uz', // Latin, Cyrillic, Arabic
  'vai', // Vai, Latin
  'zgh', // Tifinagh, Latin
]);

/** Tags that name no particular language: undetermined, multiple, none, uncoded. */
const NO_LANGUAGE = new Set(['und', 'mul', 'zxx', 'mis']);

/**
 * Scripts the check can count, by ISO 15924 code. Letters in any other script count towards
 * neither side.
 */
const SCRIPTS = [
  'Latn',
  'Cyrl',
  'Grek',
  'Armn',
  'Geor',
  'Hebr',
  'Arab',
  'Syrc',
  'Thaa',
  'Ethi',
  'Deva',
  'Beng',
  'Guru',
  'Gujr',
  'Orya',
  'Taml',
  'Telu',
  'Knda',
  'Mlym',
  'Sinh',
  'Thai',
  'Laoo',
  'Khmr',
  'Mymr',
  'Tibt',
  'Mong',
  'Hani',
  'Hira',
  'Kana',
  'Hang',
  'Tfng',
  'Cher',
  'Cans',
  'Nkoo',
  'Adlm',
  'Olck',
  'Vaii',
] as const;
type ScriptCode = (typeof SCRIPTS)[number];
const KNOWN = new Set<string>(SCRIPTS);
const PATTERNS = new Map<ScriptCode, RegExp>(
  SCRIPTS.map((s) => [s, new RegExp(`\\p{Script=${s}}`, 'u')]),
);
/** Scripts with upper and lower case, where capitalised words can be names. */
const CASED = new Set<string>(['Latn', 'Cyrl', 'Grek', 'Armn']);

/**
 * Weight of one letter per script when shares are compared. A Han character or a Hangul or
 * Ethiopic syllable carries about as much as two or three Latin letters, so a Chinese page with an
 * English menu isn't read as mostly Latin. Scripts not listed weigh 1.
 */
const WEIGHT: Partial<Record<ScriptCode, number>> = {
  Hani: 3,
  Hira: 2,
  Kana: 2,
  Hang: 2,
  Ethi: 2,
  Cher: 2,
  Cans: 2,
  Vaii: 2,
};

/** Script tags that stand for several Unicode scripts used together. */
const COMBINED: Record<string, ScriptCode[]> = {
  Hans: ['Hani'],
  Hant: ['Hani'],
  Jpan: ['Hani', 'Hira', 'Kana'],
  Kore: ['Hang', 'Hani'],
  Hanb: ['Hani', 'Hang'],
};

/**
 * The Unicode scripts a language tag is written in, or null when the tag doesn't say: an invalid
 * tag, a tag for no particular language, a private-use language, a language written in several
 * scripts whose tag names none, or a script the check doesn't count.
 */
export function expectedScripts(tag: string | null | undefined): ScriptCode[] | null {
  const raw = (tag ?? '').trim().replace(/_/g, '-');
  if (!raw) return null;
  let locale: Intl.Locale;
  try {
    locale = new Intl.Locale(raw);
  } catch {
    return null;
  }
  const language = (locale.language ?? '').toLowerCase();
  if (!language || NO_LANGUAGE.has(language) || /^q[a-t][a-z]$/.test(language)) return null;
  let script = locale.script;
  if (!script) {
    if (MULTI_SCRIPT_LANGUAGES.has(language)) return null;
    try {
      script = locale.maximize().script;
    } catch {
      return null;
    }
  }
  if (!script) return null;
  if (COMBINED[script]) return COMBINED[script] ?? null;
  return KNOWN.has(script) ? [script as ScriptCode] : null;
}

/** True when `lang`'s language is written in `script` (an ISO 15924 code). */
export function writtenIn(lang: string, script: string): boolean {
  return (expectedScripts(lang) as string[] | null)?.includes(script) ?? false;
}

export interface ScriptTally {
  /** Letters in the text. */
  letters: number;
  /** Weighted letters (see WEIGHT), over which shares are taken. */
  weight: number;
  /** Weighted letters per script, for the scripts the check counts. */
  byScript: Map<ScriptCode, number>;
}

/** Letters per script, weighted. */
export function scriptTally(text: string): ScriptTally {
  const byScript = new Map<ScriptCode, number>();
  let letters = 0;
  let weight = 0;
  for (const ch of text.match(/\p{L}/gu) ?? []) {
    letters++;
    let w = 1;
    for (const [script, re] of PATTERNS)
      if (re.test(ch)) {
        w = WEIGHT[script] ?? 1;
        byScript.set(script, (byScript.get(script) ?? 0) + w);
        break;
      }
    weight += w;
  }
  return { letters, weight, byScript };
}

export interface ScriptVerdict {
  /** Primary subtag of the effective `lang`. */
  declared: string;
  /** The script(s) `lang` is written in (ISO 15924). */
  expectedScripts: string[];
  /** The script most of the letters are in. */
  foundScript: string;
  /** Share of the letters in `foundScript` (weighted, see WEIGHT). */
  foundShare: number;
  /** Share of the letters in `expectedScripts` (weighted). */
  expectedShare: number;
  letters: number;
  tier: 'likely' | 'needs-review';
}

/**
 * Is `text` written in a script that `lang`'s language isn't written in? For example `lang="en"`
 * on Cyrillic, Arabic, Han, Ethiopic or Thai text. Returns null when the tag doesn't say which
 * script to expect, when there are fewer than 5 letters, when the text is mixed (at most 20% of
 * the weighted letters in `lang`'s script and at least 60% in one other), or when short text in a
 * cased script is all capitalised words (a name). `likely` from 10 letters; in a cased script only
 * when fewer than half the words are capitalised, and for Latin text only from 60 letters.
 */
export function judgeScript(text: string, lang: string | null | undefined): ScriptVerdict | null {
  const declared = primaryLanguage(lang);
  const expected = declared ? expectedScripts(lang) : null;
  if (!declared || !expected) return null;
  const clean = cleanForDetection(text);
  const { letters, weight, byScript } = scriptTally(clean);
  if (letters < MIN_LETTERS_SCRIPT) return null;
  const inExpected = expected.reduce((n, s) => n + (byScript.get(s) ?? 0), 0);
  let found: ScriptCode | undefined;
  let foundCount = 0;
  for (const [script, count] of byScript)
    if (!expected.includes(script) && count > foundCount) {
      found = script;
      foundCount = count;
    }
  if (!found) return null;
  const expectedShare = inExpected / weight;
  const foundShare = foundCount / weight;
  if (expectedShare > MAX_EXPECTED_SHARE || foundShare < MIN_FOREIGN_SHARE) return null;
  if (CASED.has(found) && letters < NAME_LETTERS && looksLikeName(clean)) return null;
  return {
    declared,
    expectedScripts: [...expected],
    foundScript: found,
    foundShare: round(foundShare),
    expectedShare: round(expectedShare),
    letters,
    tier: likely(found, letters, clean) ? 'likely' : 'needs-review',
  };
}

/**
 * `likely` from 10 letters. In a cased script, fewer than half the words may be capitalised
 * (names), and Latin text needs 60 letters.
 */
function likely(found: ScriptCode, letters: number, text: string): boolean {
  if (letters < LIKELY_LETTERS_SCRIPT) return false;
  if (!CASED.has(found)) return true;
  if (capitalisedShare(text) >= 0.5) return false;
  return found !== 'Latn' || letters >= NAME_LETTERS;
}

const round = (n: number) => Math.round(n * 100) / 100;

const scriptNames = new Intl.DisplayNames(['en'], { type: 'script' });

/** "Cyrillic" for a script code, or the code when the runtime has no name for it. */
export function scriptName(code: string): string {
  try {
    return scriptNames.of(code) ?? code;
  } catch {
    return code;
  }
}
