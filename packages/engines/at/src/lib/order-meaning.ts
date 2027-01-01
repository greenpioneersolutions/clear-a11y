/**
 * Pure: whether the order of a reordered group (`findReorderedContainers`) can change what it
 * means, for at/reading-order. [Understanding 1.3.2](https://www.w3.org/WAI/WCAG22/Understanding/meaningful-sequence.html)
 * fails a different reading order only when it changes the meaning, so the rule weighs what the
 * moved items hold before it asks:
 *
 * - `numbered`: numbered items shown in sequence and read out of it. The meaning changes: likely.
 * - `controls`: every item is a control on its own (a button, a link, a form field with its
 *   label). Each says what it is wherever it is read, so the order is a focus order question
 *   (2.4.3, engine-keyboard), not a 1.3.2 one: no finding. When only some children are moved
 *   and their unmoved siblings are compared with them (`sibling`), it is enough that every moved
 *   child is a control: a button drawn ahead of some text moves a control, not the content.
 * - `continuation`: on screen one item's text runs on into the next ("If nobody is home," then
 *   "the parcel goes back…"), and the reader reads them apart. Still a question, asked about
 *   those two items.
 * - `text-among-fields`: text moved among form fields (a hint or an instruction) is read next to
 *   a different field than it is shown with. Still a question, asked about that text.
 * - `unclear`: anything else (independent cards, a price beside a product): a person decides.
 *
 * Phrases are the virtual screen reader's ("button, Continue", "textbox, First name", or a run
 * of text). Everything is parsed by hand from the ends of strings, so no input is slow.
 */
import { inSequence, sequenceBroken } from './sequence.js';
import { spokenText, type ReorderedChild, type ReorderedContainer } from './spoken.js';

export type OrderMeaning =
  | { kind: 'numbered' }
  | { kind: 'controls' }
  | { kind: 'continuation'; from: string; to: string }
  | { kind: 'text-among-fields'; text: string }
  | { kind: 'unclear' };

/** Roles of controls: a control's own name says what it is, wherever it is read. */
const CONTROL_ROLES = new Set([
  'link',
  'button',
  'textbox',
  'searchbox',
  'combobox',
  'listbox',
  'option',
  'checkbox',
  'radio',
  'switch',
  'slider',
  'spinbutton',
  'tab',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'treeitem',
]);

/** Roles of form fields: a control the user fills in or sets, not a button or a link. */
const FIELD_ROLES = new Set([
  'textbox',
  'searchbox',
  'combobox',
  'listbox',
  'checkbox',
  'radio',
  'switch',
  'slider',
  'spinbutton',
]);

/** Roles that carry content of their own, even with no run of text. */
const CONTENT_ROLES = new Set(['image', 'img', 'graphic', 'figure', 'heading', 'math', 'table']);

/** The role a phrase starts with ("button, Continue" -> "button"); undefined for plain text. */
function roleOf(phrase: string): string | undefined {
  const comma = phrase.indexOf(',');
  const first = (comma < 0 ? phrase : phrase.slice(0, comma)).trim().toLowerCase();
  return first.length <= 20 && /^[a-z]+$/.test(first) ? first : undefined;
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * True when a moved child holds only controls: at least one control, and every run of text in it
 * is part of a control's name (the label of a field next to its field, a link's text). A child
 * with a heading, an image or text of its own has content.
 */
export function onlyControls(child: Pick<ReorderedChild, 'stops'>): boolean {
  const controls: string[] = [];
  for (const s of child.stops) {
    if (s.text) continue;
    const role = roleOf(s.phrase);
    if (role && CONTROL_ROLES.has(role)) controls.push(` ${norm(s.phrase)} `);
  }
  if (!controls.length) return false;
  for (const s of child.stops) {
    if (s.text) {
      const words = norm(s.phrase);
      if (words && !controls.some((c) => c.includes(` ${words} `))) return false;
      continue;
    }
    const role = roleOf(s.phrase);
    if (role && CONTENT_ROLES.has(role)) return false;
  }
  return true;
}

/** True when a moved child holds a form field (with or without its label). */
function holdsField(child: Pick<ReorderedChild, 'stops'>): boolean {
  return child.stops.some((s) => {
    if (s.text) return false;
    const role = roleOf(s.phrase);
    return !!role && FIELD_ROLES.has(role);
  });
}

/** Marks that end a sentence: the next item starts a new thought. */
const SENTENCE_END = new Set(['.', '!', '?', '…', '。', '！', '？', '؟', '"', '”', '»', ')']);

/** Marks after which the text runs on into what follows. */
const RUNS_ON = new Set([',', ';', '-', '–', '—', '&']);

/**
 * True when text `a` runs on into text `b` on screen: `a` ends with a colon (it introduces `b`),
 * or `a` ends mid-sentence (a comma, a dash or a word, no full stop) and `b` starts with a
 * lowercase letter. "If nobody is home to sign for it," + "the parcel goes back to the depot".
 */
export function readsOn(a: string, b: string): boolean {
  const x = a.trim();
  const y = b.trim();
  if (!x || !y) return false;
  const last = x.slice(-1);
  if (last === ':') return true;
  if (SENTENCE_END.has(last)) return false;
  if (!RUNS_ON.has(last) && !/[\p{L}\p{N}]/u.test(last)) return false;
  return /^\p{Ll}/u.test(y);
}

/** The last run of text in a child, or its phrase's words when it has none. */
function lastWords(child: ReorderedChild): string {
  for (let i = child.stops.length - 1; i >= 0; i--) {
    const s = child.stops[i]!;
    if (s.text && s.phrase.trim()) return s.phrase;
  }
  return spokenText(child.phrase);
}

/** Characters of page text kept in the evidence for each item named. */
const MAX_EVIDENCE = 200;

/** What a reordered group's order means, from the items it moves (see the module comment). */
export function orderMeaning(c: Pick<ReorderedContainer, 'spoken' | 'visual'>): OrderMeaning {
  if (
    sequenceBroken(c.spoken.map((s) => spokenText(s.phrase))) &&
    inSequence(c.visual.map((s) => spokenText(s.phrase)))
  )
    return { kind: 'numbered' };
  const controls = c.spoken.map(onlyControls);
  if (c.spoken.every((s, i) => controls[i] || s.sibling)) return { kind: 'controls' };

  const spokenAt = new Map(c.spoken.map((s, i) => [s.item, i]));
  const content = (s: ReorderedChild) => !controls[spokenAt.get(s.item) ?? -1];
  for (let i = 1; i < c.visual.length; i++) {
    const a = c.visual[i - 1]!;
    const b = c.visual[i]!;
    if (!content(a) || !content(b)) continue;
    // Shown together and read together: the sentence holds, whatever else moved.
    if (spokenAt.get(b.item) === (spokenAt.get(a.item) ?? -2) + 1) continue;
    const from = lastWords(a);
    const to = spokenText(b.phrase);
    if (readsOn(from, to))
      return {
        kind: 'continuation',
        from: from.trim().slice(0, MAX_EVIDENCE),
        to: to.slice(0, MAX_EVIDENCE),
      };
  }

  if (c.spoken.some((s, i) => controls[i] && holdsField(s))) {
    const moved = c.visual.find((s, i) => content(s) && spokenAt.get(s.item) !== i);
    if (moved)
      return { kind: 'text-among-fields', text: spokenText(moved.phrase).slice(0, MAX_EVIDENCE) };
  }
  return { kind: 'unclear' };
}
