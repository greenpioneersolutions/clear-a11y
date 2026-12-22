import type { Announcement, ChangedElement, FocusInfo, ProbeReport } from './recorder.js';

/**
 * Pure reducer over the recorded announcement queue: drops consecutive duplicates (a region
 * updated twice with the same text is spoken once) and empty entries.
 */
export function reduceAnnouncements(queue: readonly Announcement[]): Announcement[] {
  const out: Announcement[] = [];
  for (const a of queue) {
    const text = a.text.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const prev = out[out.length - 1];
    if (prev && prev.text === text && prev.politeness === a.politeness) continue;
    out.push({ ...a, text });
  }
  return out;
}

/** Evidence text for `evidence.announcement`, e.g. `assertive: "Email is required"`. */
export function formatAnnouncements(queue: readonly Announcement[]): string {
  const reduced = reduceAnnouncements(queue);
  if (reduced.length === 0) return 'nothing announced';
  return reduced.map((a) => `${a.politeness}: "${a.text}"`).join('\n');
}

/** Human-readable: at least one letter or digit (not just punctuation, symbols or spaces). */
export const isReadableText = (text: string): boolean => /[\p{L}\p{N}]/u.test(text);

/**
 * Candidate messages: visible, human-readable text that appeared outside live regions and is not
 * new UI (dialogs, menus, blocks with controls) or the activated control's own label.
 */
export function silentMessages(
  report: Pick<ProbeReport, 'changedText' | 'shown'>,
  maxLength = 200,
): ChangedElement[] {
  const seen = new Set<string>();
  return [...report.changedText, ...report.shown].filter((c) => {
    if (!c.selector || seen.has(c.selector)) return false;
    seen.add(c.selector);
    return (
      !c.inLiveRegion &&
      !c.isPopup &&
      !c.hasFocusable &&
      !c.insideTrigger &&
      isReadableText(c.text) &&
      c.text.length <= maxLength
    );
  });
}

/**
 * True when focus moved somewhere that tells a screen reader user something changed: away from
 * the activated control (or the page body) to a field, the message itself or another element.
 * Focus landing on another button or link is not counted when we don't know the trigger.
 */
export function focusMoved(focus: FocusInfo, knownTrigger: boolean): boolean {
  if (focus.after === null || focus.after === focus.before) return false;
  if (focus.kind === 'body' || focus.kind === 'trigger') return false;
  if (!knownTrigger && focus.kind === 'control') return false;
  return true;
}

/** Filler words left out when comparing a message with what was announced. */
const FILLER = new Set([
  'a',
  'an',
  'the',
  'to',
  'of',
  'in',
  'on',
  'for',
  'and',
  'or',
  'is',
  'are',
  'was',
  'be',
  'been',
  'has',
  'it',
  'this',
  'that',
  'with',
  'at',
  'by',
  'you',
  'your',
]);

/**
 * Pure: the words of a message for comparison: lowercased letters and digits in any script, with
 * filler words left out (unless the message is only filler).
 */
export function messageWords(text: string): string[] {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const content = words.filter((w) => !FILLER.has(w));
  return content.length ? content : words;
}

/** Share of `words` that are in `other`. */
const coverage = (words: readonly string[], other: ReadonlySet<string>): number =>
  words.length ? words.filter((w) => other.has(w)).length / words.length : 0;

/**
 * Pure: does an announcement say this message? True when at least half the message's words are
 * in the announcement, or at least half the announcement's words are in the message, so a
 * reworded announcement ("Blue shirt added to your basket" for "Added to basket") still counts.
 */
export function textsMatch(message: string, announced: string): boolean {
  const m = messageWords(message);
  const a = messageWords(announced);
  if (!m.length || !a.length) return false;
  return coverage(m, new Set(a)) >= 0.5 || coverage(a, new Set(m)) >= 0.5;
}

/**
 * Pure: a rough English stem, so a control's verb matches its past tense in an announcement
 * ("Skip" and "Skipped", "Remove" and "Removed", "Copy" and "Copied", "Add" and "Added"). Only
 * used to compare whole words; it never needs to be a real word.
 */
export function stem(word: string): string {
  let w = word;
  if (w.length > 4 && w.endsWith('ied')) w = `${w.slice(0, -3)}y`;
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  else if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  const last = w.charAt(w.length - 1);
  if (w.length > 2 && /[b-df-hj-np-tv-z]/.test(last) && w.charAt(w.length - 2) === last)
    w = w.slice(0, -1);
  else if (w.length > 3 && last === 'e') w = w.slice(0, -1);
  return w;
}

/**
 * Pure: does an announcement speak about the control that was acted on? True when at least half
 * the words of the control's name (leaving out filler words, compared by `stem`) are in the
 * announcement, as in "Removed report.html" after pressing "Remove report.html", or "Saved:
 * Skipped. Next question." after pressing "Skip". Such an announcement is the action's own
 * feedback even when no visible text says the same thing (it came from a visually hidden status
 * region).
 */
export function announcesTrigger(triggerName: string, announced: string): boolean {
  const t = messageWords(triggerName).map(stem);
  if (!t.length) return false;
  return coverage(t, new Set(messageWords(announced).map(stem))) >= 0.5;
}

/**
 * Pure: what a screen reader heard, as a reduced queue: announcements from rendered regions only,
 * each with the text it would read (`spoken`: only the changed part of a non-atomic region).
 */
export function heardAnnouncements(queue: readonly Announcement[]): Announcement[] {
  return reduceAnnouncements(
    queue.filter((a) => !a.hidden).map((a) => ({ ...a, text: a.spoken ?? a.text })),
  );
}

/**
 * Pure: was this visible message told to a screen reader user? Yes when focus is on it, or when
 * something they heard (`heardAnnouncements`) says it (`textsMatch`).
 */
export function messageAnnounced(
  message: Pick<ChangedElement, 'text' | 'hasFocus'>,
  heard: readonly Announcement[],
): boolean {
  if (message.hasFocus) return true;
  return heard.some((a) => textsMatch(message.text, a.text));
}

/** Lowercased words (letters and digits in any script), filler words kept, joined by spaces. */
const wordLine = (text: string): string =>
  (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(' ');

/**
 * Pure: is this message the accessible description of the control acted on (or of the element
 * focused after the action)? That is text an `aria-describedby` element held before the action, or
 * an `aria-description`, which a screen reader reads with the control, so the message was told to
 * the user, as with a hint shown while its button has focus. True when the message's words are a
 * run of words inside one description. A message of one or two words must be a whole description,
 * so a bare count ("3") is not taken as part of a longer hint.
 */
export function inControlDescription(text: string, descriptions: readonly string[] = []): boolean {
  const m = wordLine(text);
  if (!m) return false;
  const short = m.split(' ').length < 3;
  return descriptions.some((d) => {
    const line = wordLine(d);
    return short ? line === m : ` ${line} `.includes(` ${m} `);
  });
}

/**
 * Pure: an announcement where a screen reader reads only a piece of the region's text: the
 * region is not atomic, the changed piece sits inside a sentence (`inSentence`, "You have
 * <span>3</span> items in your basket"), and the piece leaves out at least two words and more
 * than half of the region's words. Entries appended to a log are whole and not reported.
 */
export function partialRead(a: Announcement): boolean {
  if (a.hidden || !a.inSentence || a.spoken === undefined) return false;
  const spoken = messageWords(a.spoken);
  const whole = messageWords(a.text);
  if (!spoken.length || whole.length < spoken.length + 2) return false;
  return coverage(whole, new Set(spoken)) < 0.5;
}

/**
 * Words that mark a status message after typing, choosing or ticking something (results,
 * counts, progress, outcomes), as in the Understanding 4.1.3 examples.
 */
const STATUS_WORDS =
  /\b(results?|found|matches|matching|showing|items?|products?|characters?|loaded|loading|saved|saving|updated|added|removed|sorted|filtered|selected|applied|errors?|invalid|success|successful|done|complete|completed|sent|copied|available|unavailable|out of stock|in stock)\b/i;

/**
 * Pure: after typing into a field or changing a select, checkbox or radio, only text that reads
 * like a status message counts (it has a number, or a status word such as "results", "found" or
 * "updated"). Content the change reveals (more options, a fieldset, a description) does not.
 */
export function looksLikeStatusText(text: string): boolean {
  return /\p{N}/u.test(text) || STATUS_WORDS.test(text);
}
