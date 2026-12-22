import type { RuleMeta } from '@clear-a11y/core';

export const frameNameMismatchRule: RuleMeta = {
  id: 'static/frame-name-mismatch',
  engine: 'engine-static',
  wcag: ['4.1.2'],
  tier: 'needs-review',
  title: 'Frame name that names something else',
  description:
    'A frame (`<iframe>` or `<frame>`) has an accessible name, from `title`, `aria-label` or `aria-labelledby`, that shares no word with the page loaded in it: its document title, its first heading or the start of its text. A frame named "Facebook" that shows a page called "Demo page" is an example. Screen reader users choose frames by name, so a name that points somewhere else sends them into the wrong frame or makes them skip the one they need.',
  fix: 'Name the frame after what it holds, using words from the framed page\'s own title or heading ("Map of our shop", "Newsletter sign-up form"). When a frame is reused on another page, check that its `title` was updated too.',
};

/** What one frame and the page loaded in it say (read in the page by `collectFrames`). */
export interface FrameNameMismatchInput {
  /** The frame's accessible name. */
  name: string;
  /** Drawn on the page and not hidden from assistive technology. */
  rendered: boolean;
  /** Its document could be read (same origin, loaded). */
  readable: boolean;
  /** The framed document's title. */
  title: string;
  /** The framed document's first `<h1>`, else its first heading of any level. */
  heading: string;
  /** The start of the framed document's text. */
  text: string;
}

/** Longest name, title, heading or text read, so long pages stay fast. */
const MAX_NAME = 300;
const MAX_TEXT = 600;

/** Words that say nothing about what a frame holds. */
const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'are',
  'at',
  'be',
  'by',
  'content',
  'contents',
  'embed',
  'embedded',
  'for',
  'frame',
  'from',
  'iframe',
  'in',
  'is',
  'it',
  'its',
  'my',
  'of',
  'on',
  'or',
  'our',
  'page',
  'that',
  'the',
  'this',
  'to',
  'window',
  'with',
  'your',
]);

/** Pure: lower-case words of letters and digits, split on everything else. */
export function frameWords(text: string, max = MAX_TEXT): string[] {
  return text
    .slice(0, max)
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/**
 * Pure: the words of a frame's name that say what it holds: three letters or more, not a stop
 * word ("the", "frame", "embedded") and not only digits. A name made only of short words ("UK
 * map" keeps "map"; "EU" keeps "eu") falls back to its two-letter words.
 */
export function significantNameWords(name: string): string[] {
  const all = frameWords(name, MAX_NAME).filter((w) => !STOP_WORDS.has(w) && !/^\d+$/.test(w));
  const long = all.filter((w) => w.length >= 3);
  return long.length ? long : all.filter((w) => w.length >= 2);
}

/** Pure: the same word, or a plural, or one a longer form of the other ("contributor"). */
export function sameWord(a: string, b: string): boolean {
  if (a === b || a === `${b}s` || b === `${a}s` || a === `${b}es` || b === `${a}es`) return true;
  return Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a));
}

/**
 * Pure analysis for static/frame-name-mismatch (4.1.2). True when a rendered frame whose
 * document could be read has a name and its document has a title or a heading, and no word of
 * the name (three letters or more, not a stop word) appears in the document's title, first
 * heading or the start of its text. Words match as a whole, as a plural, as the start of a longer
 * word, or, for words of three letters or more, anywhere in that text (so names in scripts that
 * don't put spaces between words still match). Frames on another origin or not loaded yet, and
 * documents with neither a title nor a heading, can't be compared and are left alone.
 */
export function detectFrameNameMismatch(input: FrameNameMismatchInput): boolean {
  if (!input.rendered || !input.readable) return false;
  const title = input.title.trim();
  const heading = input.heading.trim();
  if (!title && !heading) return false;
  const name = significantNameWords(input.name);
  if (!name.length) return false;
  const content = [title, heading, input.text.slice(0, MAX_TEXT)].join(' ');
  const words = frameWords(content, MAX_TEXT * 2);
  const joined = words.join(' ');
  return !name.some(
    (w) => (w.length >= 3 && joined.includes(w)) || words.some((c) => sameWord(w, c)),
  );
}
