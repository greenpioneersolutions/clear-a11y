import type { RuleMeta, Tier } from '@clear-a11y/core';
import type { TextGap } from '../lib/media-text-coverage.js';
import { isSilentBackground, type MediaInfo } from './media-captions-missing.js';

export const mediaAlternativeMissingRule: RuleMeta = {
  id: 'at/media-alternative-missing',
  engine: 'engine-at',
  wcag: ['1.2.1', '1.2.3', '1.2.5'],
  tier: 'needs-review',
  title: 'Media without a transcript or audio description',
  description:
    'Audio has no transcript next to it, or a video has neither an audio description nor a text alternative for what is shown. Deaf people miss audio-only content; blind people miss visual information that the soundtrack never mentions. Whether the visuals carry information the audio does not is a human judgment, so this is a question.',
  fix: 'Link a full transcript next to the player (speech, relevant sounds and, for video, what is shown). For video, also provide an audio description: a described version, or <track kind="descriptions">.',
};

export interface MediaAlternativeResult {
  wcag: string[];
  question: string;
  /** `likely` for a strong gap between the text next to the media and its own track; else the rule's tier. */
  tier?: Tier;
}

/** What a reference is called in the question. */
const SOURCE_NAME: Record<TextGap['source'], string> = {
  captions: 'captions track',
  subtitles: 'subtitles track',
  descriptions: 'descriptions track',
  transcript: 'linked transcript',
};

/** Pure: the reference sentence quoted in a gap question (bounded, untrusted page text). */
const quoted = (s: string, max = 120): string => {
  const t = s.replace(/\s+/g, ' ').trim();
  return `"${t.length > max ? `${t.slice(0, max - 1)}…` : t}"`;
};

/**
 * Pure: the question for media whose text next to it leaves out part of what its own track or
 * linked transcript says: context first (what the measurement found), the question last.
 */
export function textGapQuestion(kind: MediaInfo['kind'], gap: TextGap): string {
  const what = kind === 'audio' ? 'audio' : 'video';
  const percent = Math.round(gap.coverage * 100);
  const covers =
    kind === 'audio'
      ? "all of the audio's speech and meaningful sounds"
      : 'everything the video says and shows, or is there an audio description or a full text alternative elsewhere';
  return `The text next to this ${what} is offered as its alternative, but it has only ${percent}% of the distinct words in the ${what}'s ${SOURCE_NAME[gap.source]}, and leaves out, for example, ${quoted(gap.missingSentence)}. Does the text next to the ${what} give ${covers}?`;
}

/**
 * Pure analysis for at/media-alternative-missing.
 * - audio without a transcript: 1.2.1;
 * - video without an audio description or a transcript: 1.2.3 (and 1.2.5, and 1.2.1 if silent);
 * - video with a transcript but no audio description: 1.2.5 only (a transcript meets 1.2.3).
 */
export function detectMediaAlternativeMissing(m: MediaInfo): MediaAlternativeResult | undefined {
  const result = detectWithoutGap(m);
  if (!result || !m.textGap) return result;
  // The text next to the player was its alternative, but the media's own words say more.
  return {
    ...result,
    question: textGapQuestion(m.kind, m.textGap),
    ...(m.textGap.strong ? { tier: 'likely' as const } : {}),
  };
}

function detectWithoutGap(m: MediaInfo): MediaAlternativeResult | undefined {
  // A media alternative for text, labelled as such, is exempt from 1.2.1 and is not
  // synchronized media (so not in scope of 1.2.3 and 1.2.5): the text is the content.
  if (m.alternativeForText) return undefined;
  if (m.kind === 'audio' && !m.live) {
    return m.transcript
      ? undefined
      : {
          wcag: ['1.2.1'],
          question:
            'Is there a text transcript of this audio (all speech and meaningful sounds) on the page or linked next to it?',
        };
  }
  // 1.2.1, 1.2.3 and 1.2.5 are about prerecorded media; live streams only need live captions.
  if (isSilentBackground(m) || m.live) return undefined;
  const described = m.tracks.includes('descriptions') || m.audioDescribed;
  if (described) return undefined;
  if (!m.transcript) {
    return {
      wcag: ['1.2.3', '1.2.5', '1.2.1'],
      question:
        'Is everything this video shows (on-screen text, actions, scene changes) either spoken in its soundtrack or covered by an audio description or a full text alternative?',
    };
  }
  return {
    wcag: ['1.2.5'],
    question:
      'Is everything this video shows (on-screen text, actions, scene changes) spoken in its soundtrack or in an audio-described version?',
  };
}

/** Each text block is read up to this many characters (page text is untrusted input). */
export const MAX_BLOCK_TEXT = 2_000;
/** A text alternative has at least this many characters besides its label. */
const MIN_ALTERNATIVE_TEXT = 150;
/** A block that describes the media in words ("The above video shows ...") is at least this long. */
const MIN_DESCRIPTION_TEXT = 100;

const MEDIA_WORDS = new Set([
  'video',
  'videos',
  'audio',
  'recording',
  'clip',
  'podcast',
  'animation',
  'film',
  'movie',
  'soundtrack',
]);
const SAME_WHAT = new Set(['information', 'content', 'text', 'words', 'material']);
const BEFORE_TEXT = new Set(['above', 'preceding', 'previous']);

/** Lower-case words of a sentence (letters, digits and apostrophes). */
const wordsOf = (s: string): string[] =>
  s
    .toLowerCase()
    .split(/[^a-z0-9']/)
    .filter(Boolean);

/** Sentences of a text block: split after ".", "!", "?" or ":" followed by a space. */
const sentencesOf = (s: string): string[] =>
  s
    .slice(0, MAX_BLOCK_TEXT)
    .split(/[.!?:]\s/)
    .map((x) => x.trim())
    .filter(Boolean);

/**
 * Pure: true when a sentence labels the media next to it as a media alternative for text
 * (WCAG's definition: media that presents no more information than text on the page, "clearly
 * labeled as such"). It names the media and says it repeats the text: "See the video below to
 * watch the same information again in video form", "You can also listen to the audio file below
 * to hear the above part of the speech", "The recording repeats the text above".
 */
export function isAlternativeForTextLabel(sentence: string): boolean {
  const w = wordsOf(sentence);
  if (!w.some((x) => MEDIA_WORDS.has(x))) return false;
  for (let i = 0; i < w.length; i++) {
    const next = w[i + 1] ?? '';
    // "the same information", "the same content"
    if (w[i] === 'same' && SAME_WHAT.has(next)) return true;
    // "the text above", "the text below"
    if (w[i] === 'text' && (next === 'above' || next === 'below')) return true;
    // "hear the above part": "the above" that points at text, not at the media ("the above audio").
    const after = w[i + 2];
    if (w[i] === 'the' && next === 'above' && after !== undefined && !MEDIA_WORDS.has(after))
      return true;
  }
  return false;
}

/**
 * Pure: true when a sentence on one side of the media refers to it from there ("The above audio
 * contains the following speech", "The video below shows ..."): text after the media says
 * "above" or "preceding", text before it says "below" or "following".
 */
export function refersToMedia(sentence: string, side: 'before' | 'after'): boolean {
  const toward = side === 'after' ? BEFORE_TEXT : new Set(['below', 'following']);
  const w = wordsOf(sentence);
  for (let i = 0; i + 2 < w.length; i++) {
    if (w[i] !== 'the') continue;
    const [a, b] = [w[i + 1] as string, w[i + 2] as string];
    if ((toward.has(a) && MEDIA_WORDS.has(b)) || (MEDIA_WORDS.has(a) && toward.has(b))) return true;
  }
  return false;
}

/** Visible text of the blocks around a media element, nearest first, as the page shows it. */
export interface TextAroundMedia {
  before: string[];
  after: string[];
}

/**
 * Pure: what the visible text next to a media element says about it.
 * - `alternativeForText`: a sentence labels the media as a media alternative for text, and the
 *   blocks around it hold a real text alternative besides the label (at least 150 characters).
 *   Hidden text is not read, so a label pointing at hidden text does not count.
 * - `described`: a block of at least 100 characters refers to the media from its side ("The above
 *   audio contains the following speech: ..."), a text transcript or description in place.
 * Whether that text says everything the media does is still a person's call; the rule stops
 * asking only because WCAG's own wording (a labelled alternative, a transcript) is there.
 */
export function readTextAroundMedia(around: TextAroundMedia): {
  alternativeForText: boolean;
  described: boolean;
} {
  let labelled = false;
  let described = false;
  let rest = 0;
  for (const side of ['before', 'after'] as const) {
    for (const raw of around[side]) {
      const block = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_BLOCK_TEXT);
      const sentences = sentencesOf(block);
      const labels = sentences.filter(isAlternativeForTextLabel);
      if (labels.length) labelled = true;
      rest += Math.max(0, block.length - labels.reduce((n, l) => n + l.length + 1, 0));
      if (block.length >= MIN_DESCRIPTION_TEXT && sentences.some((x) => refersToMedia(x, side)))
        described = true;
    }
  }
  return { alternativeForText: labelled && rest >= MIN_ALTERNATIVE_TEXT, described };
}
