import type { RuleMeta } from '@clear-a11y/core';
import { readsAsError } from './error-names-no-field.js';

export const errorMessageHiddenRule: RuleMeta = {
  id: 'states/error-message-hidden',
  engine: 'engine-states',
  wcag: ['3.3.1'],
  tier: 'likely',
  title: 'Error message is hidden from screen readers',
  description:
    'A form shows an error message on screen, but the message (or a box around it) has aria-hidden="true". Sighted people read it; screen reader users hear nothing about the error, because no field points at the message and its text isn\'t exposed anywhere else on the page.',
  fix: 'Remove aria-hidden="true" from the error message. Link the message to its field with aria-describedby (or aria-errormessage) and set aria-invalid="true" on the field. If the message is hidden to avoid a duplicate announcement, hide the duplicate instead, not the message people see.',
};

/** Longest message text the rule reads. */
export const MAX_HIDDEN_TEXT = 600;

/** One visible box of text under `aria-hidden="true"`, in a form or just before one. */
export interface HiddenTextBox {
  selector: string;
  /** The box's text, spaces collapsed. */
  text: string;
  /**
   * The box, a box inside it, or a box around it (up to the form) is marked as an error message:
   * `role="alert"`, `aria-live="assertive"`, or an id or class with "error", "invalid",
   * "validation" or "problem" in it.
   */
  errorBox: boolean;
  /**
   * A field or other element points at the box, or at an element inside it, with
   * `aria-describedby`, `aria-errormessage`, `aria-labelledby` or `aria-details`. Text reached
   * that way is read even under `aria-hidden`.
   */
  referenced: boolean;
  /**
   * The same text is exposed elsewhere on the page: in text that isn't hidden from assistive
   * technology (a visually hidden copy, a live region), or in an `aria-label` or
   * `aria-description`.
   */
  exposedElsewhere: boolean;
}

/**
 * Pure check for states/error-message-hidden: true when a visible box under `aria-hidden="true"`
 * is an error message (marked as an error box and its text reads as an error, see
 * `readsAsError`), nothing points at it, and its text isn't exposed anywhere else. ACT rule 36b590
 * Failed Example 4. `likely`, not `violation`: a page can tell screen reader users about the error
 * in words this check doesn't compare (a live region that said a shorter sentence and was cleared).
 */
export function detectErrorMessageHidden(box: HiddenTextBox): boolean {
  if (!box.errorBox || box.referenced || box.exposedElsewhere) return false;
  const text = box.text.replace(/\s+/g, ' ').trim();
  return text.length <= MAX_HIDDEN_TEXT && readsAsError(text);
}

/**
 * Pure: `text` in the form the exposed-text check compares: lower case, with anything other than
 * letters and digits turned into single spaces, and spaces at both ends, so "Error: Age" and
 * "error age" compare equal and a match is always on whole words.
 */
export function comparable(text: string): string {
  const t = text
    .slice(0, MAX_HIDDEN_TEXT * 2)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  return ` ${t} `;
}

/** Pure: true when the hidden text appears, as whole words, in the page's exposed text. */
export function exposedIn(hidden: string, exposed: string): boolean {
  const needle = comparable(hidden);
  return needle.trim() !== '' && exposed.includes(needle);
}

/** The finding's message. */
export function describeErrorMessageHidden(text: string): string {
  const quoted = `"${text.replace(/\s+/g, ' ').trim().slice(0, 120)}"`;
  return `The page shows the error message ${quoted}, but it is inside aria-hidden="true", no field points at it, and the text isn't exposed anywhere else. Screen reader users aren't told about the error or what to fix.`;
}
