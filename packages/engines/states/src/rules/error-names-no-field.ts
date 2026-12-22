import type { RuleMeta } from '@clear-a11y/core';
import { namesField } from './error-color-only.js';

export const errorNamesNoFieldRule: RuleMeta = {
  id: 'states/error-names-no-field',
  engine: 'engine-states',
  wcag: ['3.3.1'],
  tier: 'needs-review',
  title: "Error message doesn't say which field is wrong",
  description:
    'A form with two or more fields shows an error message, such as "Please fill the field correctly", but the message names none of the fields and nothing marks a field as wrong: no aria-invalid, no message next to a field or linked to it, no icon and no change to how a field looks. People have to guess which answer to fix, and screen reader users who move from field to field hear nothing about the error.',
  fix: 'Say which field is wrong. Put a message next to each field in error that says what is wrong, link it with aria-describedby and set aria-invalid="true" on the field. In a message at the top of the form, name each field in error and link to it.',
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
