import type { RuleMeta } from '@clear-a11y/core';

export const sensoryReferenceRule: RuleMeta = {
  id: 'at/sensory-reference',
  engine: 'engine-at',
  wcag: ['1.3.3'],
  tier: 'needs-review',
  title: 'Instructions that rely on position, shape or sound',
  description:
    'Text on the page points at something only by where it sits on the screen, by its shape or size, or by a sound, and nothing in the same sentence names it. Screen reader users cannot see where things are or what they look like, the layout changes on a small screen or when zoomed, and people who are deaf or have the sound off do not hear the sound.',
  fix: 'Name the thing as well: use its visible label, its heading or the text of the button or link ("Select Continue, the round button on the right"). Keep the position or shape as an extra hint if it helps, never as the only one.',
};

/** What the reference relies on. Colour is states/color-coded-content. */
export type SensoryKind = 'location' | 'shape' | 'size' | 'sound';

/** A phrase that points at something by a sensory characteristic. */
export interface SensoryReference {
  kind: SensoryKind;
  /** The sensory word: "right", "corner", "sidebar", "round", "large", "beep". */
  cue: string;
  /** The words of the phrase, lower case ("on the right", "the round button"). */
  phrase: string;
  /** The thing the phrase points at, when it says ("menu", "button", "navigation"). */
  noun?: string;
  /** The part of the layout it names ("sidebar", "column", "corner"). */
  place?: string;
  /** The sentence it is in, as written (spaces collapsed, at most 200 characters). */
  sentence: string;
}

/** What the page offers besides the sentence: names of other elements and landmark counts. */
export interface SensoryPage {
  /**
   * Accessible names (or visible text) of headings, controls, images, frames and named landmarks
   * outside the text block the sentence is in.
   */
  names: readonly string[];
  /** How many visible landmarks of each role the page has. */
  landmarks: Partial<Record<'navigation' | 'complementary' | 'search', number>>;
}

/** Most characters of a text block read: bounds the work on huge blocks. */
export const MAX_TEXT = 2000;

/**
 * Lower-case pieces of text the page reads a block for: a block without any of them can't hold a
 * reference, so its text isn't measured. A quick filter only; `findSensoryReferences` decides.
 */
export const SENSORY_HINTS: readonly string[] = [
  'right',
  'left',
  'corner',
  'side',
  'round',
  'circ',
  'square',
  'rectang',
  'triang',
  'oval',
  'diamond',
  'star',
  'arrow',
  'chevron',
  'hexagon',
  'large',
  'big',
  'small',
  'little',
  'tiny',
  'huge',
  'wide',
  'narrow',
  'tall',
  'hear',
  'listen',
  'beep',
  'tone',
  'chime',
  'bell',
  'buzz',
  'ding',
  'alarm',
];

/** Most characters of a sentence kept for the finding. */
const MAX_SENTENCE = 200;

const set = (s: string) => new Set(s.split(' '));

const SIDES = set('right left');

/**
 * Words that may follow "on the right" in an instruction when it still points at a place on the
 * screen: "on the right, for", "on the left of the form", "on the right lists". Another word may
 * make it an idiom ("on the right track"), so then the phrase counts only after a noun it describes
 * ("the artist on the right won").
 */
const SIDE_FOLLOWERS = set(
  'of to for and or is are was were shows show lists list has have holds contains will you there which that where with then when opens',
);

/** Words after "on the right" that make it an idiom, even after a noun: "on the right track". */
const SIDE_IDIOMS = set(
  'track tracks path paths foot way thing things time place answer answers direction lines note terms',
);

/**
 * Verbs that may follow "the artist on the right" when no instruction word comes before it ("The
 * artist on the right won"). "Right" also means correct ("a finding on the right element"), so
 * after a noun, "on the right" before any other word counts only when that word is one of these
 * or ends in "ed". "Left" has no such meaning and needs no verb.
 */
const VERBS_AFTER = set(
  'won wins win lost loses is was has had shows showed says said holds gives takes leads opens appears belongs represents means plays sings wrote writes stands sits looks lists links goes',
);

/** Parts of a page layout: "in the left column", "the right sidebar". */
const LAYOUT_NOUNS = set(
  'column columns panel panels pane sidebar sidebars margin corner edge menu menus bar toolbar navigation nav rail box',
);

/** Words for the far side of the screen: "the top right corner", "the bottom-left". */
const VERTICAL = set('top bottom upper lower');

/** Shapes used to point at a control: "the round button", "the star icon". */
const SHAPES = set(
  'round rounded circular square rectangular triangular triangle oval diamond star arrow circle hexagonal',
);

/** Shapes that are a thing on their own: "underneath the star", "tap the arrow". */
const SHAPE_NOUNS = set('star stars triangle circle arrow arrows diamond chevron');

/** Sizes used to point at a control: "the large button", "the small icon". */
const SIZES = set(
  'large larger largest big bigger biggest small smaller smallest little tiny huge wide narrow tall',
);

/** Things on a page a shape or size word points at. */
const UI_NOUNS = set(
  'button buttons icon icons link links menu image images picture pictures photo photos box symbol shape tab tabs',
);

/** Sounds an instruction can rely on. */
const SOUNDS = set(
  'beep beeps tone tones chime chimes bell bells buzz buzzer ding ping alarm sound sounds click clicks signal',
);

/** Sounds that mean a sound after "after the", "at the" or "until the" ("after the click" doesn't). */
const SOUND_EVENTS = set('beep tone chime bell buzzer ding alarm');

const DETERMINERS = set('the a an this that');

/** A shape or size points at one control only after a definite determiner: "the round button". */
const DEFINITE = set('the this that');

/** Words that make "you hear" an instruction: "when you hear the beep". */
const WHEN = set('when once until till if after as');

/** Prepositions that make a shape noun a place: "underneath the star". */
const SPATIAL = set('underneath beneath under beside inside within behind near by');

/** Words that tell people to do something, or to find something. */
const VERBS = set(
  'click clicking press pressing tap tapping select choose use using find look see enter type hit touch push drag scroll locate listen pick swipe navigate found',
);

/** Actions that can point straight at a shape: "tap the arrow", "press the star". */
const ACTIONS = set('click press tap select choose touch hit push drag pick find locate');

/** How many words before the sensory word an instruction word may come. */
const INSTRUCTION_REACH = 10;

/** Words that are never the thing a phrase points at. */
const FUNCTION_WORDS = set(
  'the a an this that these those it its is are was were be to of in on at by for and or but with from as you your we our they their he she his her him them i me my',
);

interface Token {
  word: string;
  /** Punctuation between this token and the previous one. */
  punctBefore: boolean;
  /** Joined to a word before or after by a hyphen ("multi-select", "top-right"). */
  hyphen: boolean;
  /** Inside double quotation marks: an example being quoted, not an instruction. */
  quoted: boolean;
}

const isWordChar = (c: string) =>
  (c >= 'a' && c <= 'z') ||
  (c >= '0' && c <= '9') ||
  c === "'" ||
  c === '’' ||
  (c > '\u00bf' && c.toLowerCase() !== c.toUpperCase());

/**
 * Splits text into sentences: at ".", "!" or "?" followed by a space or the end, and at line
 * breaks. Reads characters one at a time, so there is no pattern to backtrack on.
 */
export function splitSentences(text: string): string[] {
  const src = text.slice(0, MAX_TEXT);
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    const next = src[i + 1];
    const end =
      c === '\n' ||
      ((c === '.' || c === '!' || c === '?') &&
        (next === undefined || next === ' ' || next === '\n' || next === '\t'));
    if (end) {
      const s = src.slice(start, i + 1).trim();
      if (s) out.push(s);
      start = i + 1;
    }
  }
  const rest = src.slice(start).trim();
  if (rest) out.push(rest);
  return out;
}

/**
 * Lower-case words of a sentence, noting where punctuation came between two words, which words a
 * hyphen joins and which are inside double quotation marks.
 */
export function tokenize(sentence: string): Token[] {
  const src = sentence.slice(0, MAX_TEXT).toLowerCase();
  const out: Token[] = [];
  let word = '';
  let punct = false;
  let hyphenBefore = false;
  let quoted = false;
  let quotedAtStart = false;
  const push = (hyphenAfter: boolean) => {
    out.push({
      word,
      punctBefore: punct,
      hyphen: hyphenBefore || hyphenAfter,
      quoted: quotedAtStart,
    });
    word = '';
    punct = false;
    hyphenBefore = hyphenAfter;
  };
  for (const c of src) {
    if (isWordChar(c)) {
      if (!word) quotedAtStart = quoted;
      word += c;
      continue;
    }
    if (word) push(c === '-');
    else if (c !== '-') hyphenBefore = false;
    if (c === '"') quoted = !quoted;
    else if (c === '“') quoted = true;
    else if (c === '”') quoted = false;
    // Hyphens join "right-hand" and "top-left"; spaces don't count; anything else is punctuation.
    if (c !== ' ' && c !== '-' && c !== '\t' && c !== '\n' && c !== '\u00a0') punct = true;
  }
  if (word) push(false);
  return out;
}

/** Normalized words of a text joined by single spaces, for whole-word comparison. */
export function normalizeWords(text: string): string {
  return tokenize(text)
    .map((t) => t.word)
    .join(' ');
}

const clip = (s: string) => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > MAX_SENTENCE ? `${t.slice(0, MAX_SENTENCE - 1)}…` : t;
};

/** A word, or undefined when punctuation separates it from the token before (`i - 1`). */
const joined = (ts: Token[], i: number): string | undefined =>
  ts[i] && !ts[i]!.punctBefore ? ts[i]!.word : undefined;

/**
 * True when an instruction word or "you" comes at most `INSTRUCTION_REACH` words before word `i`.
 * Words joined by a hyphen don't count ("multi-select" is not "select").
 */
function instructed(ts: Token[], i: number): boolean {
  for (let j = Math.max(0, i - INSTRUCTION_REACH); j < i; j++) {
    const t = ts[j]!;
    if (t.hyphen) continue;
    if (VERBS.has(t.word) || t.word === 'you' || t.word === "you'll" || t.word === 'you’ll') {
      return true;
    }
  }
  return false;
}

/**
 * The noun right before a location phrase starting at `i`, when "the", "this" or "that" comes
 * before it:
 * "the artist on the right", "the menu in the sidebar", "the green arrow on the right".
 */
function nounBefore(ts: Token[], i: number): string | undefined {
  if (ts[i]?.punctBefore) return undefined;
  const noun = ts[i - 1]?.word;
  if (!noun || FUNCTION_WORDS.has(noun) || VERBS.has(noun)) return undefined;
  for (let j = i - 2; j >= Math.max(0, i - 4); j--) {
    if (ts[j + 1]!.punctBefore) return undefined;
    // "The artist on the right" points at one thing; "a grayscale copy on the right" describes.
    if (DETERMINERS.has(ts[j]!.word)) return DEFINITE.has(ts[j]!.word) ? noun : undefined;
    // "the element in colour on the left": the determiner belongs to another phrase.
    if (FUNCTION_WORDS.has(ts[j]!.word)) return undefined;
  }
  return undefined;
}

/** How a location phrase may count: see `findSensoryReferences`. */
type LocationHit = Omit<SensoryReference, 'sentence'> & {
  /** "to the left of", "from the sidebar": counts only in an instruction. */
  relative?: boolean;
  /** The word after "on the right" when it is none of `SIDE_FOLLOWERS`. */
  loose?: string;
};

/** A location phrase starting at `i` ("on the right", "in the top left corner", "in the sidebar"). */
function locationAt(ts: Token[], i: number): LocationHit | undefined {
  const prep = ts[i]!.word;
  if (!['on', 'in', 'to', 'at', 'from'].includes(prep) || joined(ts, i + 1) !== 'the') {
    return undefined;
  }
  let k = i + 2;
  if (joined(ts, k) === 'far') k++;
  const first = joined(ts, k);
  if (!first) return undefined;
  const words = () => ts.slice(i, k + 1).map((t) => t.word);
  // "in the top right corner", "at the bottom-left", "in the top corner" ("to the bottom right"
  // is a direction).
  if (VERTICAL.has(first)) {
    if (!['in', 'at', 'on'].includes(prep)) return undefined;
    const side = joined(ts, k + 1);
    if (side && SIDES.has(side)) {
      k++;
      if (joined(ts, k + 1) === 'hand') k++;
      if (joined(ts, k + 1) === 'corner') k++;
      return { kind: 'location', cue: side, phrase: words().join(' '), place: 'corner' };
    }
    if (side === 'corner') {
      k++;
      return { kind: 'location', cue: 'corner', phrase: words().join(' '), place: 'corner' };
    }
    return undefined;
  }
  // "in the sidebar", "on the side bar". Not "side panel": Chrome's side panel is a product name.
  // "A heading from the sidebar" describes; "choose a link from the sidebar" instructs.
  const relative = prep === 'from' ? { relative: true } : {};
  if (first === 'sidebar' || first === 'sidebars') {
    return {
      kind: 'location',
      cue: 'sidebar',
      phrase: words().join(' '),
      place: 'sidebar',
      ...relative,
    };
  }
  if (first === 'side' && joined(ts, k + 1) === 'bar') {
    k++;
    return {
      kind: 'location',
      cue: 'sidebar',
      phrase: words().join(' '),
      place: 'sidebar',
      ...relative,
    };
  }
  if (!SIDES.has(first) || prep === 'from') return undefined;
  const side = first;
  let next = ts[k + 1];
  const atEnd = !next || next.punctBefore;
  if (prep === 'to') {
    // "to the right of the field"; "swipe to the left" is a direction, not a place.
    if (atEnd || next!.word !== 'of') return undefined;
    k++;
    return { kind: 'location', cue: side, phrase: words().join(' '), relative: true };
  }
  if (!atEnd && next!.word === 'hand') {
    k++;
    next = ts[k + 1];
  }
  const after = next && !next.punctBefore ? next.word : undefined;
  if (after && LAYOUT_NOUNS.has(after)) {
    k++;
    return { kind: 'location', cue: side, phrase: words().join(' '), place: after };
  }
  if (after === 'side') {
    k++;
    return { kind: 'location', cue: side, phrase: words().join(' ') };
  }
  // "in the left" and "at the right" need a layout word after them.
  if (prep !== 'on') return undefined;
  if (after && SIDE_IDIOMS.has(after)) return undefined;
  const loose = after !== undefined && !SIDE_FOLLOWERS.has(after) ? after : undefined;
  return { kind: 'location', cue: side, phrase: words().join(' '), ...(loose ? { loose } : {}) };
}

/** A shape or size phrase at `i`: "the round button", "a large green icon", "the star-shaped key". */
function lookAt(ts: Token[], i: number): Omit<SensoryReference, 'sentence'> | undefined {
  const w = ts[i]!.word;
  const kind: SensoryKind | undefined = SHAPES.has(w) ? 'shape' : SIZES.has(w) ? 'size' : undefined;
  if (!kind) return undefined;
  // A determiner within three words before, with only words between: "the big round button".
  let det = -1;
  for (let j = i - 1; j >= Math.max(0, i - 3); j--) {
    if (ts[j + 1]!.punctBefore) break;
    if (DETERMINERS.has(ts[j]!.word)) {
      if (DEFINITE.has(ts[j]!.word)) det = j;
      break;
    }
    if (FUNCTION_WORDS.has(ts[j]!.word)) break;
  }
  if (det < 0) return undefined;
  for (let k = i + 1; k <= i + 2; k++) {
    const noun = joined(ts, k);
    if (!noun) return undefined;
    if (UI_NOUNS.has(noun)) {
      return {
        kind,
        cue: w,
        phrase: ts
          .slice(det, k + 1)
          .map((t) => t.word)
          .join(' '),
        noun,
      };
    }
    if (FUNCTION_WORDS.has(noun)) return undefined;
  }
  return undefined;
}

/** A shape noun as the place itself: "underneath the star", "tap the arrow". */
function shapeNounAt(ts: Token[], i: number): Omit<SensoryReference, 'sentence'> | undefined {
  const w = ts[i]!.word;
  if (!SHAPE_NOUNS.has(w) || ts[i]!.punctBefore || ts[i - 1]?.word !== 'the') return undefined;
  if (ts[i - 1]!.punctBefore) return undefined;
  const before = ts[i - 2]?.word;
  if (!before || !(SPATIAL.has(before) || ACTIONS.has(before) || before === 'on')) return undefined;
  // "the star rating", "the arrow keys": a modifier, not the thing.
  const after = joined(ts, i + 1);
  if (after && !FUNCTION_WORDS.has(after) && !UI_NOUNS.has(after) && !VERBS.has(after)) {
    return undefined;
  }
  return {
    kind: 'shape',
    cue: w,
    phrase: ts
      .slice(i - 2, i + 1)
      .map((t) => t.word)
      .join(' '),
    noun: w,
  };
}

/** A sound phrase at `i`: "when you hear the beep", "listen for a chime", "after the tone". */
function soundAt(ts: Token[], i: number): Omit<SensoryReference, 'sentence'> | undefined {
  const w = ts[i]!.word;
  // "When you hear", "once you hear", "if you hear": not "people who can't hear the beep".
  const heard =
    w === 'hear' &&
    ts[i - 1]?.word === 'you' &&
    WHEN.has(ts[i - 2]?.word ?? '') &&
    !ts[i]!.punctBefore;
  const hear = heard || (w === 'listen' && joined(ts, i + 1) === 'for');
  const event = ['after', 'at', 'until', 'following'].includes(w);
  if (!hear && !event) return undefined;
  let k = i + 1;
  if (w === 'listen') k++;
  if (!DETERMINERS.has(joined(ts, k) ?? '')) return undefined;
  for (let n = k + 1; n <= k + 2; n++) {
    const noun = joined(ts, n);
    if (!noun) return undefined;
    if (hear ? SOUNDS.has(noun) : SOUND_EVENTS.has(noun)) {
      return {
        kind: 'sound',
        cue: noun,
        phrase: ts
          .slice(i, n + 1)
          .map((t) => t.word)
          .join(' '),
      };
    }
    if (FUNCTION_WORDS.has(noun)) return undefined;
  }
  return undefined;
}

/**
 * Whether a location phrase at `i` counts: in an instruction, or after a noun it describes ("the
 * artist on the right"). "To the left of" counts only in an instruction (it also describes tables
 * and geometry: "the cells to the right of a row header"). "On the right" before a word that
 * doesn't continue the phrase counts only after a noun, and for "right" only when that word is a
 * verb ("the artist on the right won", not "a finding on the right element").
 */
function locationCounts(
  ts: Token[],
  i: number,
  hit: LocationHit,
  noun: string | undefined,
): boolean {
  if (hit.relative) return instructed(ts, i);
  if (hit.loose !== undefined) {
    if (noun === undefined) return false;
    return hit.cue === 'left' || VERBS_AFTER.has(hit.loose) || hit.loose.endsWith('ed');
  }
  return noun !== undefined || instructed(ts, i);
}

/**
 * Pure: phrases in `text` that point at something by where it is on the screen, its shape or
 * size, or a sound (WCAG 1.3.3; F14 and F26). English only; colour is left to
 * states/color-coded-content. Reads the text a character and a word at a time (no regular
 * expressions on page text) and at most `MAX_TEXT` characters, so a long or hostile string can't
 * slow it down.
 *
 * - Position: "on the right/left" (followed by the end of the phrase, a layout word or a word
 *   that continues the sentence, so "on the right track" is skipped), "to the left of", "in the
 *   left column", "in the top right corner", "in the sidebar".
 * - Shape and size: a determiner, then a shape or size word, then a thing on the page within two
 *   words: "the round button", "a large green icon". A shape on its own after a place or an
 *   action: "underneath the star", "tap the arrow".
 * - Sound: "when you hear the beep", "listen for a chime", "after the tone".
 *
 * "Above" and "below" are left out: they also describe reading order, which Understanding 1.3.3
 * accepts. A position, shape or size phrase counts only in an instruction (an action word or
 * "you" before it: "Find the menu on the right", "you can find more within the triangle menu"),
 * or when it names what it points at ("The artist on the right won"). One reference per sentence.
 */
export function findSensoryReferences(text: string): SensoryReference[] {
  const out: SensoryReference[] = [];
  for (const raw of splitSentences(text)) {
    const ts = tokenize(raw);
    for (let i = 0; i < ts.length; i++) {
      if (ts[i]!.quoted) continue;
      const sound = soundAt(ts, i);
      if (sound) {
        out.push({ ...sound, sentence: clip(raw) });
        break;
      }
      const location = locationAt(ts, i);
      if (location) {
        const { loose: _loose, relative: _relative, ...found } = location;
        const noun = nounBefore(ts, i);
        if (locationCounts(ts, i, location, noun)) {
          out.push({ ...found, ...(noun ? { noun } : {}), sentence: clip(raw) });
          break;
        }
        continue;
      }
      const look = lookAt(ts, i) ?? shapeNounAt(ts, i);
      if (look && (instructed(ts, i) || ACTIONS.has(ts[i - 2]?.word ?? ''))) {
        out.push({ ...look, sentence: clip(raw) });
        break;
      }
    }
  }
  return out;
}

/** Names too general to count as naming the thing ("Link", "More"). */
const GENERIC_NAMES = set(
  'the and for you your this that more here link links button buttons image icon menu right left top bottom',
);

/** The landmark role a referenced noun can be found by. */
const LANDMARK_NOUNS: Record<string, 'navigation' | 'complementary' | 'search'> = {
  navigation: 'navigation',
  nav: 'navigation',
  menu: 'navigation',
  menus: 'navigation',
  sidebar: 'complementary',
  search: 'search',
};

/**
 * Pure: true when the sentence works without the sensory cue, because:
 *
 * - it also names something the page names: the text of a heading, control, image or frame
 *   ("Click the button labelled Howdy, on the right" with a Howdy button; "Find the menu on the
 *   right" with a "Menu" heading);
 * - for shape and size, the cue is in the thing's own name ("the round button" with a "Round
 *   button"; "the wide image" with alt "Wide photo of…"), so people who can't see it still get it;
 * - it points at a landmark there is only one of ("the navigation on the right" with one `nav`,
 *   "the sidebar" with one `aside`), which screen reader users can jump to by name.
 *
 * Names shorter than three characters, or made of only a generic word ("Link", "Menu", "Right"),
 * don't count on their own: "Menu" counts only when the sentence says "menu" and that is the
 * heading's whole name, which the first check covers through the whole-word match below.
 */
export function namedInText(ref: SensoryReference, page: SensoryPage): boolean {
  const said = ` ${normalizeWords(ref.sentence)} `;
  const cue = ref.cue;
  for (const raw of page.names) {
    const name = normalizeWords(raw.slice(0, 200));
    if (name.length < 3 || name.length > 80) continue;
    // A control named "Right" names no place; a frame titled "star" does name the star.
    if (name === cue && ref.kind === 'location') continue;
    // A generic word counts only as the referenced noun itself ("the menu" with a "Menu" heading).
    if (GENERIC_NAMES.has(name) && name !== ref.noun) continue;
    if (said.includes(` ${name} `)) return true;
    if ((ref.kind === 'shape' || ref.kind === 'size') && ` ${name} `.includes(` ${cue} `)) {
      return true;
    }
  }
  return [ref.noun, ref.place].some((word) => {
    const role = word ? LANDMARK_NOUNS[word] : undefined;
    return role !== undefined && page.landmarks[role] === 1;
  });
}

/** Pure: the sensory references in a text block that nothing else in their sentence resolves. */
export function detectSensoryReferences(text: string, page: SensoryPage): SensoryReference[] {
  return findSensoryReferences(text).filter((ref) => !namedInText(ref, page));
}

/** How the finding describes what the reference relies on. */
export function cueWords(ref: SensoryReference): { what: string; sense: 'see' | 'hear' } {
  switch (ref.kind) {
    case 'location':
      return { what: 'its position on the screen', sense: 'see' };
    case 'shape':
      return { what: 'its shape', sense: 'see' };
    case 'size':
      return { what: 'its size', sense: 'see' };
    case 'sound':
      return { what: 'a sound', sense: 'hear' };
  }
}
