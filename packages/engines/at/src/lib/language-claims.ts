import { closeLanguages, primaryLanguage, type LanguageAssessment } from './content-language.js';

/**
 * The page's other language claims (3.1.1, #209). Besides `<html lang>`, a page often says what
 * language it is in through its metadata and its address. When the text alone can't decide (too
 * short, a language the detector doesn't know, a borderline score), these claims can be enough to
 * ask a person. Pure functions; the page read is in language-checks.ts.
 */

/** Where a language claim comes from. */
export type ClaimSource =
  'content-language' | 'http-header' | 'hreflang' | 'og:locale' | 'url-path';

/**
 * Claims that count on their own when the text can't settle the page's language: the ones an
 * author or server makes about this one page. `<meta http-equiv="content-language">`, the
 * `Content-Language` response header naming one language, and a `<link rel="alternate" hreflang>`
 * that points at the page itself. `og:locale` is often a template default and a path segment such
 * as `/fr/` is only a convention, so each of those needs a second source to count. None of them
 * outweighs `lang` when the text agrees with it: `lang` on `<html>` wins over the header and the
 * meta element (W3C, "HTTP headers, meta elements and language information").
 */
const STRONG: ReadonlySet<ClaimSource> = new Set(['content-language', 'http-header', 'hreflang']);

export interface LanguageClaim {
  source: ClaimSource;
  /** The value as written, for evidence. */
  value: string;
  /** Primary language subtag. */
  lang: string;
}

/** What the page read collects, raw. */
export interface RawClaimSources {
  /** `location.href` of the page. */
  url: string;
  /** `content` of every `<meta http-equiv="content-language">`. */
  contentLanguage: string[];
  /** `content` of every `<meta property="og:locale">`. */
  ogLocale: string[];
  /** Every `<link rel="alternate" hreflang href>`, with `href` resolved to an absolute URL. */
  alternates: Array<{ hreflang: string; href: string }>;
  /**
   * The main document's `Content-Language` response header (`ctx.documentResponse`), when the
   * page was loaded by navigation and is in its default state. Not read in the page.
   */
  httpContentLanguage?: string;
}

/**
 * The claim sources with the response header added (`withResponseHeader`). The header describes
 * the document as the server sent it, so it is only added for the page's default state: after a
 * click or a language switch, script may have changed the page and its `lang`. When the page's own
 * claims couldn't be read, the header still counts, on its own.
 */
export function withResponseHeader(
  sources: RawClaimSources | undefined,
  url: string,
  header: string | undefined,
): RawClaimSources | undefined {
  const value = header?.trim();
  if (!value) return sources;
  return {
    ...(sources ?? { url, contentLanguage: [], ogLocale: [], alternates: [] }),
    httpContentLanguage: value,
  };
}

/**
 * Two-letter path segments that are usually words or abbreviations, not languages: `/it/` (IT),
 * `/my/` (my account), `/id/`, `/no/`, `/hr/` (human resources) and the like.
 */
const NOT_LANGUAGE_SEGMENTS = new Set([
  'ad',
  'ai',
  'am',
  'an',
  'as',
  'at',
  'be',
  'ca',
  'co',
  'do',
  'go',
  'he',
  'hi',
  'hr',
  'id',
  'in',
  'is',
  'it',
  'js',
  'me',
  'ms',
  'my',
  'no',
  'ok',
  'on',
  'or',
  'pr',
  'qa',
  'so',
  'to',
  'tv',
  'ui',
  'up',
  'us',
  'ux',
  'we',
]);

const languageNames = new Intl.DisplayNames(['en'], { type: 'language' });

/** True when the runtime knows `code` as a language (it has a name for it). */
function knownLanguage(code: string): boolean {
  try {
    const name = languageNames.of(code);
    return !!name && name !== code;
  } catch {
    return false;
  }
}

/** A URL without its fragment and without a trailing slash on the path, for comparison. */
export function comparableUrl(url: string): string | null {
  try {
    const u = new URL(url);
    u.hash = '';
    if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, '');
    return u.href;
  } catch {
    return null;
  }
}

/**
 * The language a URL's path names in one of its first two segments (`/fr/`, `/fr-ca/`,
 * `/shop/de-de/`), or null. Common words and abbreviations (`/it/`, `/my/`) don't count.
 */
export function pathLanguage(url: string): { value: string; lang: string } | null {
  let path: string;
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    path = u.pathname;
  } catch {
    return null;
  }
  for (const segment of path.split('/').filter(Boolean).slice(0, 2)) {
    const m = /^([a-z]{2})(?:[-_](?:[a-z]{2}|[a-z]{4}))?$/i.exec(segment);
    const lang = m?.[1]?.toLowerCase();
    if (!lang || NOT_LANGUAGE_SEGMENTS.has(lang) || !knownLanguage(lang)) continue;
    return { value: segment, lang: primaryLanguage(lang) ?? lang };
  }
  return null;
}

/**
 * The page's language claims other than `lang`, at most one per source:
 * - `content-language`: `<meta http-equiv="content-language">` naming one language (a list such as
 *   "en, fr" names the audience, not the page's language, so it is ignored, as browsers do);
 * - `http-header`: the `Content-Language` response header naming one language (a list is the
 *   audience too);
 * - `hreflang`: the `<link rel="alternate">` whose `href` is this page, when they agree;
 * - `og:locale`: the Open Graph locale (`fr_FR`);
 * - `url-path`: a language segment in the path (`/fr/`).
 * Values that aren't language tags, `x-default` and claims that disagree within one source are
 * left out.
 */
export function languageClaims(sources: RawClaimSources): LanguageClaim[] {
  const claims: LanguageClaim[] = [];
  const one = (source: ClaimSource, values: string[]) => {
    const parsed = values
      .map((value) => ({ value: value.trim(), lang: primaryLanguage(value) }))
      .filter((v): v is { value: string; lang: string } => !!v.value && !!v.lang);
    const langs = new Set(parsed.map((v) => v.lang));
    if (langs.size === 1 && parsed[0] && knownLanguage(parsed[0].lang))
      claims.push({ source, value: parsed[0].value, lang: parsed[0].lang });
  };
  one(
    'content-language',
    sources.contentLanguage.filter((v) => !v.includes(',')),
  );
  const header = sources.httpContentLanguage?.trim();
  one('http-header', header && !header.includes(',') ? [header] : []);
  const here = comparableUrl(sources.url);
  one(
    'hreflang',
    here
      ? sources.alternates
          .filter((a) => a.hreflang.trim().toLowerCase() !== 'x-default')
          .filter((a) => comparableUrl(a.href) === here)
          .map((a) => a.hreflang)
      : [],
  );
  one('og:locale', sources.ogLocale);
  const path = pathLanguage(sources.url);
  if (path) claims.push({ source: 'url-path', value: path.value, lang: path.lang });
  return claims;
}

/** The claims that agree with `lang` (its language or a close neighbour). */
export function claimsFor(claims: readonly LanguageClaim[], lang: string): LanguageClaim[] {
  return claims.filter((c) => closeLanguages(c.lang, lang));
}

export interface ClaimsVerdict {
  /** Primary subtag of the page's `lang`. */
  declared: string;
  /** The language the other claims name. */
  claimed: string;
  /** The claims that name it. */
  claims: LanguageClaim[];
  /** The detector's borderline reading, when it agrees with the claims. */
  detected?: string;
  /** The declared language's score as a share of `detected`'s, with `detected`. */
  ratio?: number;
  /** Letters judged, when the text was read at all. */
  letters?: number;
  tier: 'needs-review';
}

/**
 * Do the page's other language claims, together with what the detector made of its text, call
 * `<html lang>` into question? Only when the text itself didn't settle it:
 * - the detector matched `lang` (stale metadata isn't a 3.1.1 problem) or already reported a
 *   mismatch (that finding stands on its own): null;
 * - a borderline result (another language, but too close to report): one claim for that same
 *   language is enough;
 * - otherwise (too little text, a language the detector doesn't know, unsure): a claim that
 *   disagrees with `lang` must come from `content-language` or `hreflang`, or two sources must
 *   name the same language, and more sources must name it than agree with `lang`.
 * Always `needs-review`: metadata is often copied from a template and never updated.
 */
export function combineClaims(
  lang: string | null | undefined,
  claims: readonly LanguageClaim[],
  assessment: LanguageAssessment,
): ClaimsVerdict | null {
  const declared = primaryLanguage(lang);
  if (!declared || !claims.length) return null;
  if (assessment.kind === 'match' || assessment.kind === 'mismatch') return null;
  if (assessment.kind === 'unchecked' && assessment.reason === 'no-lang') return null;
  const letters = assessment.letters;
  if (assessment.kind === 'borderline') {
    const support = claimsFor(claims, assessment.detected);
    if (support.length && !closeLanguages(assessment.detected, declared))
      return {
        declared,
        claimed: assessment.detected,
        claims: support,
        detected: assessment.detected,
        ratio: assessment.ratio,
        ...(letters !== undefined ? { letters } : {}),
        tier: 'needs-review',
      };
  }
  const agreeing = new Set(claimsFor(claims, declared).map((c) => c.source)).size;
  const byLang = new Map<string, LanguageClaim[]>();
  for (const c of claims) {
    if (closeLanguages(c.lang, declared)) continue;
    byLang.set(c.lang, [...(byLang.get(c.lang) ?? []), c]);
  }
  const ranked = [...byLang.entries()]
    .map(([claimed, list]) => ({ claimed, list, sources: new Set(list.map((c) => c.source)).size }))
    .sort((a, b) => b.sources - a.sources);
  const best = ranked[0];
  // Two other languages named equally often: the claims don't agree with each other either.
  if (!best || (ranked[1] && ranked[1].sources === best.sources)) return null;
  const strong = best.list.some((c) => STRONG.has(c.source));
  if (!strong && best.sources < 2) return null;
  if (best.sources <= agreeing) return null;
  return {
    declared,
    claimed: best.claimed,
    claims: best.list,
    ...(letters !== undefined ? { letters } : {}),
    tier: 'needs-review',
  };
}

const SOURCE_LABELS: Record<ClaimSource, string> = {
  'content-language': '<meta http-equiv="content-language">',
  'http-header': 'the Content-Language response header',
  hreflang: 'the page\'s own <link rel="alternate" hreflang>',
  'og:locale': 'og:locale',
  'url-path': 'the address',
};

/** "<meta http-equiv="content-language"> says "fr", og:locale says "fr_FR"" for a message. */
export function describeClaims(claims: readonly LanguageClaim[]): string {
  return claims.map((c) => `${SOURCE_LABELS[c.source]} says "${c.value}"`).join(', ');
}

/** How much the response header moves a page-language finding's confidence, either way. */
export const HEADER_CONFIDENCE_STEP = 0.05;

/**
 * A page-language finding's confidence with the `Content-Language` response header taken into
 * account. The header names one language (`claims` holds at most one `http-header` claim):
 * - the language the finding found (`found`): the server agrees with the text, so confidence goes
 *   up a step;
 * - `lang`'s language (`declared`): the server agrees with `lang`, so confidence that `lang` is
 *   wrong goes down a step.
 * The tier never changes: the header is a weaker signal than `lang` and the text. The result stays
 * between 0.3 and 0.9.
 */
export function confidenceWithHeader(
  confidence: number,
  claims: readonly LanguageClaim[],
  declared: string,
  found: string,
): number {
  const header = claims.find((c) => c.source === 'http-header');
  if (!header) return confidence;
  const step = closeLanguages(header.lang, found)
    ? HEADER_CONFIDENCE_STEP
    : closeLanguages(header.lang, declared)
      ? -HEADER_CONFIDENCE_STEP
      : 0;
  return Math.min(0.9, Math.max(0.3, Math.round((confidence + step) * 100) / 100));
}
