/**
 * Heading-to-section word overlap (#202, lead 2): how many of a heading's content words appear in
 * the section it heads. Pure and deterministic. It is evidence for the 2.4.6 judge only: a low
 * score never creates a finding on its own, because a good heading ("Reviews") can share no
 * words with the reviews under it.
 */

/** Most characters of section text the score reads. Longer sections are cut first. */
export const MAX_SECTION_CHARS = 1000;
/** Most characters of the section's first sentence sent to the judge. */
export const MAX_FIRST_SENTENCE = 160;
/** A section counts as "several sentences" from this many sentences... */
export const MISMATCH_MIN_SENTENCES = 3;
/** ...and at least this many words. */
export const MISMATCH_MIN_WORDS = 20;
/** A one-word heading has "real content" under it from this many section words. */
export const ONE_WORD_MIN_SECTION_WORDS = 6;

/**
 * Words that carry no topic. A heading made only of these ("More", "Section 2", "About us")
 * has no content words, so its score is 0: it says nothing its section could confirm.
 */
const NO_TOPIC = new Set([
  // Function words.
  'a',
  'an',
  'the',
  'and',
  'or',
  'but',
  'nor',
  'of',
  'to',
  'in',
  'on',
  'at',
  'by',
  'for',
  'from',
  'with',
  'without',
  'into',
  'about',
  'as',
  'is',
  'are',
  'was',
  'be',
  'it',
  'its',
  'this',
  'that',
  'these',
  'those',
  'you',
  'your',
  'we',
  'our',
  'us',
  'my',
  'me',
  'i',
  'they',
  'their',
  'how',
  'what',
  'why',
  'when',
  'where',
  'who',
  'which',
  'do',
  'does',
  'can',
  'will',
  'all',
  'some',
  'any',
  'no',
  'not',
  // Words that name a part of a page, not a topic.
  'section',
  'title',
  'heading',
  'header',
  'untitled',
  'label',
  'field',
  'input',
  'text',
  'info',
  'information',
  'details',
  'detail',
  'misc',
  'miscellaneous',
  'other',
  'others',
  'stuff',
  'more',
  'content',
  'item',
  'items',
  'value',
  'data',
  'click',
  'here',
  'new',
  'test',
  'lorem',
  'ipsum',
  'step',
  'part',
  'page',
  'tab',
  'panel',
  'block',
  'box',
  'group',
  'general',
  'overview',
  'introduction',
  'intro',
  'summary',
]);

const isWordChar = (ch: string): boolean => /[\p{L}\p{N}]/u.test(ch);

/** Lower-cased words of letters and digits. Splits on anything else; no regex backtracking. */
export function words(text: string, maxChars = MAX_SECTION_CHARS): string[] {
  const out: string[] = [];
  let cur = '';
  const s = text.slice(0, maxChars).toLowerCase();
  for (const ch of s) {
    if (isWordChar(ch)) cur += ch;
    else if (cur) {
      out.push(cur);
      cur = '';
    }
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * A light English stem so "Returns" matches "return" and "Deliveries" matches "delivery". Not a
 * full stemmer: the score is a hint to the judge, and a missed match only errs toward asking.
 */
export function stem(word: string): string {
  let w = word;
  if (w.length > 4 && w.endsWith('ies')) w = `${w.slice(0, -3)}y`;
  else if (w.length > 4 && /(?:ches|shes|sses|xes|zes)$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  // "shipp" (from "shipping") -> "ship".
  const n = w.length;
  if (n > 3 && w[n - 1] === w[n - 2] && !/[aeiouls]/.test(w[n - 1]!)) w = w.slice(0, -1);
  return w;
}

/** The heading's topic words: no numbers or ordinals, no function words, no page-part words. */
export function contentWords(text: string): string[] {
  const seen = new Set<string>();
  for (const w of words(text, 200)) {
    if (w.length < 2 || NO_TOPIC.has(w) || /^\d+(?:st|nd|rd|th)?$/.test(w)) continue;
    seen.add(w);
  }
  return [...seen];
}

/** Two stems match when equal, or when the shorter (5+ letters) starts the longer ("deliver"). */
export const stemsMatch = (a: string, b: string): boolean => {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= 5 && long.startsWith(short);
};

/**
 * Sentences in the text, split by hand at `.`, `!` or `?` followed by a space or the end. A
 * piece needs at least three words to end a sentence, so "Fig. 2 shows it." stays one sentence
 * and a trailing "Call us." joins nothing. One pass over the text; no regex backtracking.
 */
export function sentences(text: string, maxChars = MAX_SECTION_CHARS): string[] {
  const s = text.slice(0, maxChars);
  const out: string[] = [];
  let start = 0;
  let wordsInPiece = 0;
  let inWord = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    const wordChar = isWordChar(ch);
    if (wordChar && !inWord) wordsInPiece++;
    inWord = wordChar;
    if (ch !== '.' && ch !== '!' && ch !== '?') continue;
    const next = s[i + 1];
    if (next !== undefined && next !== ' ' && next !== '\n' && next !== '\t') continue;
    if (wordsInPiece < 3) continue;
    out.push(s.slice(start, i + 1).trim());
    start = i + 1;
    wordsInPiece = 0;
  }
  if (wordsInPiece >= 3) out.push(s.slice(start).trim());
  return out;
}

export interface SectionOverlap {
  /** Shared content words / heading content words, 0..1 (2 decimals). 0 when the heading has none. */
  score: number;
  /** The heading's content words found in the section (as written in the heading). */
  sharedWords: string[];
  /** How many content words the heading has. */
  headingContentWords: number;
  /** Sentences of three or more words in the section (read up to `MAX_SECTION_CHARS`). */
  sectionSentences: number;
  /** Words in the section (read up to `MAX_SECTION_CHARS`). */
  sectionWords: number;
}

/** How many of the heading's content words appear in the section it heads. */
export function headingSectionOverlap(heading: string, section: string): SectionOverlap {
  const topic = contentWords(heading);
  const sectionStems = words(section).map(stem);
  const sharedWords = topic.filter((w) => {
    const s = stem(w);
    return sectionStems.some((t) => stemsMatch(s, t));
  });
  const score = topic.length ? Math.round((sharedWords.length / topic.length) * 100) / 100 : 0;
  return {
    score,
    sharedWords,
    headingContentWords: topic.length,
    sectionSentences: sentences(section).length,
    sectionWords: words(section).length,
  };
}

/**
 * The lead-2 signal: a heading with topic words shares none of them with a section that runs
 * several sentences. It only decides whether the judge is asked; the judge decides whether
 * anything is wrong. Headings with no topic words ("About us") are left to the vague-word test.
 */
export function isSectionMismatch(o: SectionOverlap): boolean {
  return (
    o.headingContentWords > 0 &&
    o.sharedWords.length === 0 &&
    o.sectionSentences >= MISMATCH_MIN_SENTENCES &&
    o.sectionWords >= MISMATCH_MIN_WORDS
  );
}

/** The section's first sentence, cut to `MAX_FIRST_SENTENCE`, or '' when it has none. */
export function firstSentence(section: string): string {
  const first = sentences(section)[0] ?? '';
  return first.length > MAX_FIRST_SENTENCE ? `${first.slice(0, MAX_FIRST_SENTENCE - 1)}…` : first;
}
