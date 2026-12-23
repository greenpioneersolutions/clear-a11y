import type { RuleMeta } from '@clear-a11y/core';
import { namesField } from './error-color-only.js';

export const errorNamesNoFieldRule: RuleMeta = {
  id: 'states/error-names-no-field',
  engine: 'engine-states',
  wcag: ['3.3.1'],
  tier: 'needs-review',
  title: "Error message doesn't say which field is wrong",
  description:
    'A form with two or more fields shows an error message, such as "Please fill the field correctly", but the message names none of the fields and nothing marks a field as wrong: no aria-invalid, no message next to a field or linked to it, no icon and no change to how a field looks. People have to guess which answer to fix, and screen reader users who move from field to field hear nothing about the error. On a page that loads with its errors shown, it also asks about a message that names a label two fields share ("Please fill in Name" with a Name field under Shipping and another under Billing), and one that names a field but not what is wrong ("Invalid value for age.").',
  fix: 'Say which field is wrong and what is wrong with it. Put a message next to each field in error that says what the form expects ("Enter an age of 1 or more"), link it with aria-describedby and set aria-invalid="true" on the field. In a message at the top of the form, name each field in error, with its section when two fields share a label ("the shipping name"), and link to it.',
};

/** Longest message the rule reads (a short error message, not a block of page text). */
export const MAX_MESSAGE_LENGTH = 300;

/**
 * Words that make a short text read as an error message. Whole words only, so "errorless" or
 * "fixture" don't count. "Required" is here for messages such as "Please complete all required
 * fields"; text inside a field's own label is never read with this list.
 */
const ERROR_WORDS = new Set([
  'error',
  'errors',
  'invalid',
  'incorrect',
  'incorrectly',
  'correctly',
  'wrong',
  'missing',
  'required',
  'problem',
  'problems',
  'fix',
  'failed',
  'cannot',
  "can't",
  'must',
  'fill',
]);

/** Lower-case words of `text`, read from at most `MAX_MESSAGE_LENGTH * 2` characters. */
function words(text: string): string[] {
  return text
    .slice(0, MAX_MESSAGE_LENGTH * 2)
    .toLowerCase()
    .replace(/\u2019/g, "'")
    .split(/[^\p{L}\p{N}']+/u)
    .filter(Boolean);
}

/**
 * Pure: true when `text` reads as an error message: it has at least two words, is at most
 * `MAX_MESSAGE_LENGTH` characters, and has one of the error words ("error", "invalid", "fix",
 * "correctly", "required", "must", "fill" and a few more). Matching is on whole words.
 */
export function readsAsError(text: string): boolean {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length === 0 || t.length > MAX_MESSAGE_LENGTH) return false;
  const w = words(t);
  return w.length >= 2 && w.some((x) => ERROR_WORDS.has(x));
}

/** What the page says about a box of text that may hold an error message. */
export interface BoxAttributes {
  role: string;
  ariaLive: string;
  /** The element's id and class attribute, joined with a space. */
  idClass: string;
}

/**
 * Pure: true when a box shown on page load is marked as an error message: `role="alert"`,
 * `aria-live="assertive"`, or an id or class with "error", "invalid", "validation" or "problem"
 * in it (`.validation-summary`, `#error`, `.form-errors`). A box with only "message" or "notice"
 * in its class is not enough: those hold help and news as often as errors.
 */
export function isErrorBox(box: BoxAttributes): boolean {
  if (box.role.trim().toLowerCase() === 'alert') return true;
  if (box.ariaLive.trim().toLowerCase() === 'assertive') return true;
  return /error|invalid|validation|problem/i.test(box.idClass);
}

/** One field of the form, as the engine saw it after the error message was shown. */
export interface FieldMarks {
  selector: string;
  /**
   * Fields that answer one question share a group (the radio buttons or checkboxes of one name);
   * every other field is its own group. Used to count the questions on the form.
   */
  group: string;
  /** Names a message could use for the field: its label text and the legend of its fieldset. */
  names: string[];
  /** aria-invalid="true". */
  ariaInvalid: boolean;
  /** aria-describedby or aria-errormessage points at visible text. */
  linkedMessage: boolean;
  /** An error message next to the field (after a submit: any text that appeared next to it). */
  nearbyText: boolean;
  /** An icon appeared next to the field. */
  icon: boolean;
  /**
   * The field's look changed after the submit, or (on page load) the field or its wrapper has an
   * error class or id, or shows an error colour. Colour alone is left to states/error-color-only
   * and states/error-not-in-text, so this rule never reports the same form.
   */
  look: boolean;
  /** A link in the message points at the field (`href="#id"`). */
  linkedFromMessage: boolean;
}

export interface ErrorNamesNoFieldInput {
  /**
   * The texts that may hold the error message: after a submit, the new text outside every field's
   * own area; on page load, the error boxes in or just before the form.
   */
  messages: readonly string[];
  fields: readonly FieldMarks[];
}

/** Pure: the fields a text names by label or legend words, or links to. */
export function namedFields(text: string, fields: readonly FieldMarks[]): FieldMarks[] {
  return fields.filter(
    (f) => f.linkedFromMessage || f.names.some((n) => n.trim() !== '' && namesField(n, text)),
  );
}

/** Pure: true when anything other than the message marks the field as wrong. */
export function fieldMarked(f: FieldMarks): boolean {
  return f.ariaInvalid || f.linkedMessage || f.nearbyText || f.icon || f.look;
}

/**
 * Pure: true when text next to a field (on page load) is an error message: it reads as one
 * (`readsAsError`), or it sits in an element whose class or id says error or invalid.
 */
export function nearbyErrorText(texts: readonly { text: string; errorClass: boolean }[]): boolean {
  return texts.some((t) => t.text.trim() !== '' && (t.errorClass || readsAsError(t.text)));
}

/**
 * Pure check for states/error-names-no-field. Returns the index of the error message, or
 * undefined. Reports when the form asks two or more questions, one of the messages reads as an
 * error, no message names any field (by label or legend words, or a link to the field), and
 * nothing else marks any field. `needs-review`: a message can point at a field in words the label
 * match doesn't see ("the date" for "When did it happen?"), and only a person can tell.
 */
export function detectErrorNamesNoField(input: ErrorNamesNoFieldInput): number | undefined {
  const questions = new Set(input.fields.map((f) => f.group));
  if (questions.size < 2) return undefined;
  if (input.fields.some(fieldMarked)) return undefined;
  if (input.messages.some((m) => namedFields(m, input.fields).length > 0)) return undefined;
  const i = input.messages.findIndex(readsAsError);
  return i >= 0 ? i : undefined;
}

/** The labels of the form's fields, quoted and joined, for messages and questions. */
export function fieldList(fields: readonly FieldMarks[], max = 4): string {
  const labels = [
    ...new Set(fields.map((f) => f.names[0]?.trim() ?? '').filter((n) => n !== '')),
  ].map((n) => `"${n.slice(0, 40)}"`);
  if (labels.length === 0) return `${fields.length} fields`;
  const shown = labels.slice(0, max);
  const more = labels.length - shown.length;
  return more > 0 ? `${shown.join(', ')} and ${more} more` : shown.join(', ');
}

/** The finding's message and question. `mode` says when the message was shown. */
export function describeErrorNamesNoField(
  message: string,
  fields: readonly FieldMarks[],
  mode: 'submitted' | 'rendered',
): { message: string; question: string } {
  const quoted = `"${message.replace(/\s+/g, ' ').trim().slice(0, 120)}"`;
  const list = fieldList(fields);
  const when =
    mode === 'submitted'
      ? `After the form is submitted, the message ${quoted} appears`
      : `The page shows the error message ${quoted}`;
  return {
    message: `${when}, but it doesn't name any of the form's fields (${list}), and nothing marks a field as wrong: no aria-invalid, no message next to a field or linked to it, no icon, no change to its look. People have to guess which answer to fix, and screen reader users moving through the fields hear nothing about the error.`,
    question: `The form has the fields ${list}, and the error message reads ${quoted}. No field is marked as wrong. Can someone tell from the page which field is in error and what is wrong with it?`,
  };
}

/**
 * Words that say what is wrong or how to fix it: a constraint ("at least", "between", "too
 * long"), a format ("like", "example", "characters") or an action ("enter", "choose"). Whole words
 * only, and words of the form's own labels and legends don't count, so "Invalid phone number"
 * states no cause even though "number" could be one.
 */
const CAUSE_WORDS = new Set([
  'must',
  'should',
  'need',
  'needs',
  'required',
  'require',
  'requires',
  'empty',
  'blank',
  'missing',
  'enter',
  'fill',
  'complete',
  'choose',
  'select',
  'pick',
  'provide',
  'add',
  'type',
  'use',
  'format',
  'formatted',
  'like',
  'example',
  'correct',
  'characters',
  'character',
  'letters',
  'letter',
  'digits',
  'digit',
  'numbers',
  'numeric',
  'symbols',
  'symbol',
  'spaces',
  'space',
  'uppercase',
  'lowercase',
  'capital',
  'least',
  'most',
  'between',
  'minimum',
  'maximum',
  'min',
  'max',
  'long',
  'longer',
  'short',
  'shorter',
  'only',
  'before',
  'after',
  'past',
  'future',
  'match',
  'matches',
  'same',
  'already',
  'too',
  'exceed',
  'exceeds',
  'allowed',
  'accepted',
  'contain',
  'contains',
  'include',
  'includes',
  'start',
  'starts',
  'begin',
  'begins',
  'end',
  'ends',
  'whole',
  'positive',
  'negative',
  'greater',
  'less',
  'more',
  'fewer',
  'than',
  'under',
  'over',
  'cannot',
  "can't",
  'taken',
  'expired',
  'registered',
  'exist',
  'exists',
  'unavailable',
]);

/** Lower-case words of the form's labels and legends. */
function nameWords(fields: readonly FieldMarks[]): Set<string> {
  return new Set(fields.flatMap((f) => f.names.flatMap(words)));
}

/**
 * Pure: true when `text` says what is wrong or how to fix it: it has a number ("at least 1",
 * "8 characters") or one of the cause words (see `CAUSE_WORDS`) that isn't a word of the form's
 * own labels and legends. "Invalid value for age." states no cause; "Age must be at least 1."
 * does.
 */
export function statesCause(text: string, fields: readonly FieldMarks[]): boolean {
  const own = nameWords(fields);
  return words(text).some((w) => !own.has(w) && (CAUSE_WORDS.has(w) || /^\p{N}/u.test(w)));
}

/**
 * The core of a label: the text before a bracket, an asterisk or a colon, lower case, with
 * anything other than letters and digits turned into single spaces. "Age (years)" is "age",
 * "Email address *" is "email address".
 */
export function labelCore(name: string): string {
  let end = name.length;
  for (const c of ['(', '[', '*', ':']) {
    const i = name.indexOf(c);
    if (i >= 0 && i < end) end = i;
  }
  return name
    .slice(0, Math.min(end, MAX_MESSAGE_LENGTH))
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Pure: true when `text` has `phrase` as whole words. */
function hasPhrase(text: string, phrase: string): boolean {
  if (phrase === '') return false;
  const hay = ` ${text
    .slice(0, MAX_MESSAGE_LENGTH * 2)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()} `;
  return hay.includes(` ${phrase} `);
}

/** Radio buttons and checkboxes: their label names an answer, not the question. */
const isChoice = (f: FieldMarks) => /^(radio|checkbox):/.test(f.group);

/**
 * Pure: the fields a text points at: a link to the field, a word of its label or legend (as
 * `namedFields` reads them), or its whole label core ("age" for "Age (years)", which the
 * four-letter word match leaves out). A radio button or checkbox counts only by its legend: its
 * own label is an answer ("Yes"), not the question.
 */
export function mentionedFields(text: string, fields: readonly FieldMarks[]): FieldMarks[] {
  return fields.filter((f) => {
    if (f.linkedFromMessage) return true;
    const names = isChoice(f) ? f.names.slice(1) : f.names;
    if (names.some((n) => n.trim() !== '' && namesField(n, text))) return true;
    return !isChoice(f) && hasPhrase(text, labelCore(f.names[0] ?? ''));
  });
}

/**
 * Pure: the fields a message names by a label two or more fields share, with nothing in the
 * message to tell them apart: no word of a legend that only some of them have, no link to one of
 * them, and no other mark on any of them. ACT 36b590 Failed Example 5: "Please fill Name" on a
 * form with a Name field under "Shipping" and another under "Billing". Radio buttons and
 * checkboxes are left out (their labels are answers, such as "Yes", shared on purpose). Returns
 * the fields of the first such label, or an empty list.
 */
export function ambiguousFields(text: string, fields: readonly FieldMarks[]): FieldMarks[] {
  const byLabel = new Map<string, FieldMarks[]>();
  for (const f of fields) {
    if (isChoice(f)) continue;
    const core = labelCore(f.names[0] ?? '');
    if (core.length < 2) continue;
    byLabel.set(core, [...(byLabel.get(core) ?? []), f]);
  }
  for (const [core, same] of byLabel) {
    if (same.length < 2) continue;
    const label = same[0]?.names[0] ?? core;
    if (!namesField(label, text) && !hasPhrase(text, core)) continue;
    if (same.some((f) => f.linkedFromMessage || fieldMarked(f))) continue;
    // A legend word in the message picks one of them out ("Please fill the billing name").
    const legends = same.map((f) => f.names[1] ?? '').filter((l) => l.trim() !== '');
    if (legends.some((l) => namesField(l, text))) continue;
    return same;
  }
  return [];
}

/** What is unclear about an error message. */
export type UnclearKind = 'no-field' | 'ambiguous' | 'no-cause';

export interface UnclearMessage {
  /** Index of the message in `messages`. */
  index: number;
  kind: UnclearKind;
  /** The fields the message is about: the ones sharing a label, or the ones it names. */
  fields: FieldMarks[];
}

/**
 * Pure check for every case of states/error-names-no-field:
 *
 * - `no-field`: the message names none of the fields and nothing marks one
 *   (`detectErrorNamesNoField`; forms with two or more questions only).
 * - `ambiguous`: the message names a field by a label two or more fields share and gives nothing
 *   to tell them apart (`ambiguousFields`).
 * - `no-cause`: the message reads as an error and points at a field, but says nothing about what
 *   is wrong or how to fix it (`statesCause`): "Invalid value for age.". Any message on the form
 *   that names the same field and states a cause clears it.
 *
 * With `nameAndCause` false, only `no-field` is checked.
 */
export function detectUnclearErrorMessage(
  input: ErrorNamesNoFieldInput,
  options: { nameAndCause: boolean } = { nameAndCause: true },
): UnclearMessage | undefined {
  const none = detectErrorNamesNoField(input);
  if (none !== undefined) return { index: none, kind: 'no-field', fields: [...input.fields] };
  if (!options.nameAndCause) return undefined;
  for (const [index, text] of input.messages.entries()) {
    if (!readsAsError(text)) continue;
    const same = ambiguousFields(text, input.fields);
    if (same.length > 0) return { index, kind: 'ambiguous', fields: same };
  }
  for (const [index, text] of input.messages.entries()) {
    if (!readsAsError(text) || statesCause(text, input.fields)) continue;
    const about = mentionedFields(text, input.fields);
    if (about.length === 0) continue;
    const explained = input.messages.some(
      (m, j) =>
        j !== index &&
        statesCause(m, input.fields) &&
        mentionedFields(m, input.fields).some((f) => about.includes(f)),
    );
    if (!explained) return { index, kind: 'no-cause', fields: about };
  }
  return undefined;
}

/** The finding's message and question for an `ambiguous` or `no-cause` message. */
export function describeUnclearErrorMessage(
  message: string,
  hit: Pick<UnclearMessage, 'kind' | 'fields'>,
  mode: 'submitted' | 'rendered',
): { message: string; question: string } {
  const quoted = `"${message.replace(/\s+/g, ' ').trim().slice(0, 120)}"`;
  const when =
    mode === 'submitted'
      ? `After the form is submitted, the message ${quoted} appears`
      : `The page shows the error message ${quoted}`;
  if (hit.kind === 'ambiguous') {
    const label = `"${(hit.fields[0]?.names[0] ?? '').trim().slice(0, 40)}"`;
    const legends = [
      ...new Set(hit.fields.map((f) => f.names[1]?.trim() ?? '').filter((l) => l !== '')),
    ]
      .slice(0, 4)
      .map((l) => `"${l.slice(0, 40)}"`);
    const where = legends.length > 0 ? `, under ${legends.join(' and ')}` : '';
    return {
      message: `${when}. It names the field ${label}, but ${hit.fields.length} fields have that label${where}, and nothing in the message or on the fields says which one is wrong. People have to check every field with that label, and screen reader users can't tell which one to fix.`,
      question: `${hit.fields.length} fields are labelled ${label}${where}, and the error message reads ${quoted}. No field is marked as wrong. Can someone tell from the page which of the ${label} fields is in error?`,
    };
  }
  const list = fieldList(hit.fields);
  return {
    message: `${when}. It names ${list} but doesn't say what is wrong with the answer or how to fix it: no rule, format, limit or missing value is given. People have to guess what the form will accept.`,
    question: `The error message ${quoted} is about ${list}. It doesn't say what the form expects. Does the page say, in text, what is wrong with the answer or how to fix it?`,
  };
}
