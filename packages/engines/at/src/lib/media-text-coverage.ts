/**
 * Pure: compare the text next to a media player with text the media itself carries (a WebVTT
 * captions, subtitles or descriptions track, or a linked transcript), so a transcript in place or
 * a "media alternative for text" that leaves part of the media out can be noticed without AI
 * (#400 item 1). Page text and fetched files are untrusted input: everything is bounded and
 * parsed by hand or with non-overlapping patterns.
 */

/** Reference text (a track or a linked transcript) is read up to this many characters. */
export const MAX_REFERENCE_CHARS = 100_000;
/** Below this many distinct content words the reference is too short to measure (a 4-second clip). */
export const MIN_REFERENCE_WORDS = 12;
/**
 * The text covers less than this share of the reference's distinct content words: it leaves
 * something out. Captions are the words spoken, and a transcript of the same speech repeats
 * nearly all of them; a paraphrase, a dropped "um" or a number written as a word costs a few.
 */
export const GAP_COVERAGE = 0.8;
/** ...and at least this many distinct content words are missing (about one short sentence). */
export const MIN_MISSING_WORDS = 5;
/**
 * A strong gap: less than half of what the track says is in the text, and at least ten distinct
 * words are missing. Below `UNRELATED_COVERAGE` the two texts share almost nothing, which more
 * likely means another language or another recording than a short transcript, so it stays a
 * question.
 */
export const STRONG_GAP_COVERAGE = 0.5;
export const STRONG_MIN_MISSING = 10;
export const UNRELATED_COVERAGE = 0.15;

/** Where the reference text came from. */
export type ReferenceSource = 'captions' | 'subtitles' | 'descriptions' | 'transcript';

/** Short English words that carry no content (articles, pronouns, auxiliaries, prepositions). */
const STOP = new Set(
  (
    'the and for are but not you all any can had her was one our out has him his how its may ' +
    'new now old see two who did get let say she too use yes yet own off per via than that ' +
    'this with from they them then there their these those what when where which while will ' +
    'would could should shall have been being into onto over under also just only very some ' +
    'such each other about after again because before both does doing during here more most ' +
    'much must same so them your yours ours were what whom why upon well'
  ).split(' '),
);

/** Scripts written without spaces between words: word overlap can't be measured on them. */
const NO_SPACES =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

/** A word reduced to a comparable form: lower case, no accents or apostrophes, no plural "s". */
export function stemOf(word: string): string {
  let w = word.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/['’]/g, '');
  if (w.length > 4 && w.endsWith('ies')) w = `${w.slice(0, -3)}y`;
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  return w;
}

/** Words of a text: runs of letters, digits and apostrophes (the input is cut first). */
const wordsOf = (text: string): string[] =>
  text
    .slice(0, MAX_REFERENCE_CHARS)
    .split(/[^\p{L}\p{N}'’]+/u)
    .filter(Boolean);

/** Pure: the distinct content words of a text (3+ characters or a number, not a stop word), stemmed. */
export function contentWords(text: string): Set<string> {
  const out = new Set<string>();
  for (const raw of wordsOf(text)) {
    const w = stemOf(raw);
    if (!w || STOP.has(w)) continue;
    if (w.length >= 3 || /^\p{N}+$/u.test(w)) out.add(w);
  }
  return out;
}

/** Pure: cue text without its tags (`<v Speaker>`, `<i>`, `<00:00:01.000>`), read in one pass. */
export function stripCueTags(cue: string): string {
  let out = '';
  let inTag = false;
  for (const ch of cue) {
    if (inTag) inTag = ch !== '>';
    else if (ch === '<') inTag = true;
    else out += ch;
  }
  return out;
}

/**
 * Pure: the text of a WebVTT file's cues, one cue per line. Returns '' when the file doesn't
 * start with the `WEBVTT` signature (a missing file served as an HTML page, for example). Skips
 * the header, NOTE, STYLE and REGION blocks, cue identifiers and timing lines, and removes cue
 * tags (`<v Speaker>`, `<i>`, `<00:00:01.000>`) and the common character references.
 */
export function readWebVtt(file: string): string {
  const text = file.slice(0, MAX_REFERENCE_CHARS).replace(/^\uFEFF/, '');
  if (!text.startsWith('WEBVTT')) return '';
  const blocks = text.split(/\r\n|\r|\n/);
  const cues: string[] = [];
  let block: string[] = [];
  const flush = () => {
    const timing = block.findIndex((l) => l.includes('-->'));
    if (timing >= 0) {
      const payload = block.slice(timing + 1).join(' ');
      const plain = stripCueTags(payload)
        .replace(/&nbsp;/g, ' ')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .trim();
      if (plain) cues.push(plain);
    }
    block = [];
  };
  for (const line of blocks) {
    if (line.trim() === '') flush();
    else block.push(line);
  }
  flush();
  return cues.join('\n');
}

/** How much of a reference text the text next to the media repeats. */
export interface TextCoverage {
  /** Share of the reference's distinct content words that the text has (0..1). */
  coverage: number;
  /** Distinct content words in the reference. */
  referenceWords: number;
  /** Reference words the text doesn't have (stemmed, in reference order). */
  missingWords: string[];
  /** The reference sentence or cue with the most missing words, for the question. */
  missingSentence: string;
}

/** Sentences or cues of a reference text: split at line breaks and after ".", "!" or "?" + space. */
const sentencesOf = (text: string): string[] =>
  text
    .slice(0, MAX_REFERENCE_CHARS)
    .split(/\n|[.!?]\s/)
    .map((s) => s.trim())
    .filter(Boolean);

/**
 * Pure: how much of `reference` the `nearby` text covers, by distinct content words. Extra words in
 * the nearby text never lower the score: only what the reference says and the text doesn't counts.
 * Returns undefined when the reference is too short to measure, or either text is in a script
 * written without spaces.
 */
export function measureCoverage(nearby: string, reference: string): TextCoverage | undefined {
  if (
    NO_SPACES.test(nearby.slice(0, MAX_REFERENCE_CHARS)) ||
    NO_SPACES.test(reference.slice(0, MAX_REFERENCE_CHARS))
  )
    return undefined;
  const ref = contentWords(reference);
  if (ref.size < MIN_REFERENCE_WORDS) return undefined;
  const have = contentWords(nearby);
  const missing = [...ref].filter((w) => !have.has(w));
  let missingSentence = '';
  let most = 0;
  for (const s of sentencesOf(reference)) {
    const n = [...contentWords(s)].filter((w) => !have.has(w)).length;
    if (n > most) [most, missingSentence] = [n, s];
  }
  return {
    coverage: (ref.size - missing.length) / ref.size,
    referenceWords: ref.size,
    missingWords: missing,
    missingSentence,
  };
}

/** A reference the text next to the media leaves part of. */
export interface TextGap extends TextCoverage {
  source: ReferenceSource;
  url: string;
  /** Strong enough for `likely`: a track (the media's own words) and a large, related gap. */
  strong: boolean;
}

/**
 * Pure: the first reference (in the order given) that the nearby text clearly doesn't cover, or
 * undefined. `strong` only for tracks: a linked transcript page can carry site navigation and
 * other words the text next to the player rightly leaves out.
 */
export function findTextGap(
  nearby: string,
  references: Array<{ source: ReferenceSource; url: string; text: string }>,
): TextGap | undefined {
  let worst: TextGap | undefined;
  for (const r of references) {
    const c = measureCoverage(nearby, r.text);
    if (!c || c.coverage >= GAP_COVERAGE || c.missingWords.length < MIN_MISSING_WORDS) continue;
    const strong =
      r.source !== 'transcript' &&
      c.coverage < STRONG_GAP_COVERAGE &&
      c.coverage >= UNRELATED_COVERAGE &&
      c.missingWords.length >= STRONG_MIN_MISSING;
    if (!worst || c.coverage < worst.coverage)
      worst = { ...c, source: r.source, url: r.url, strong };
  }
  return worst;
}

/** Pure: true when a track in `trackLang` may hold the words of media in `mediaLang` (primary subtags). */
export function sameLanguage(trackLang: string, mediaLang: string): boolean {
  const primary = (l: string) => l.trim().toLowerCase().split('-')[0] ?? '';
  return primary(trackLang) === primary(mediaLang);
}

/**
 * Pure: which tracks to compare. Captions and descriptions in the media's language, or with no
 * `srclang`; subtitles only when `srclang` names the media's language, since subtitles are often a
 * translation.
 */
export function comparableTrack(kind: string, srclang: string, mediaLang: string): boolean {
  if (kind === 'captions' || kind === 'descriptions')
    return !srclang || !mediaLang || sameLanguage(srclang, mediaLang);
  if (kind === 'subtitles') return !!srclang && !!mediaLang && sameLanguage(srclang, mediaLang);
  return false;
}
