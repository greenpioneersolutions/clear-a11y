import type { RuleMeta } from '@clear-a11y/core';
import type { Problem } from '../lib/types.js';

export const dialogControlsKeyboardRule: RuleMeta = {
  id: 'widgets/dialog-controls-keyboard',
  engine: 'engine-widgets',
  wcag: ['2.1.1'],
  tier: 'violation',
  title: 'Every control in an open dialog or lightbox can be reached with the keyboard',
  description:
    'Opens each dialog and lightbox, then presses Tab and Shift+Tab and records which of its buttons, links and fields take focus. A control that is shown in the open dialog but that neither key ever reaches (a close button with tabindex="-1", or one a focus trap skips) can only be used with a mouse (2.1.1). A close button Tab skips while Escape still closes the dialog, and previous/next buttons whose job the arrow keys do, are not blocking: the first is reported for review, the second not at all.',
  fix: 'Keep every control of the dialog in the Tab order (no tabindex="-1" on its buttons and links), and make a custom focus trap cycle through all of them, from the first to the last. A native <dialog> opened with showModal() does both for you. In a lightbox, make the close, previous and next controls real <button> elements.',
};

/** What a control does, guessed from its name, to decide whether another key can replace it. */
export type DialogControlRole = 'close' | 'previous' | 'next' | 'other';

export interface DialogControl {
  selector: string;
  /** Accessible name, or text (trimmed, at most 80 characters). */
  name: string;
  role: DialogControlRole;
}

export interface DialogControlsObservation {
  /** The dialog or lightbox container. */
  dialog: string;
  /** What opened it (shown in the message). */
  trigger: string;
  /** Shown controls of the open dialog. */
  controls: DialogControl[];
  /** Controls that took focus during the Tab and Shift+Tab walks. */
  reached: string[];
  /** Escape closed the dialog (null when not tried: no close control was missed). */
  escapeCloses: boolean | null;
  /** Left and Right Arrow changed the shown item (null when not tried). */
  arrowsMove: boolean | null;
}

/** Close and dismiss buttons, in English and by symbol. */
const CLOSE = /^(?:close|dismiss|cancel|×|✕|✖|x)(?![a-z])|\bclose\b/i;
const PREVIOUS = /\b(?:prev|previous|back)\b|^[‹«←<]$/i;
const NEXT = /\b(?:next|forward)\b|^[›»→>]$/i;

/** Pure: what a control does, from its name. */
export function controlRole(name: string): DialogControlRole {
  const n = name.trim().slice(0, 80);
  if (CLOSE.test(n)) return 'close';
  if (PREVIOUS.test(n)) return 'previous';
  if (NEXT.test(n)) return 'next';
  return 'other';
}

const base = { ruleId: dialogControlsKeyboardRule.id };
const quote = (c: DialogControl) => (c.name ? `"${c.name}" (${c.selector})` : c.selector);

/**
 * Pure: judges the controls of one open dialog from the Tab and Shift+Tab walks.
 *
 * - `violation` (2.1.1): a shown control that neither walk reached, with no other key doing its
 *   job: any control, a close control when Escape doesn't close the dialog either, and previous
 *   or next controls when the arrow keys don't change the item.
 * - `needs-review` (2.1.1): a close control the walks skipped while Escape closes the dialog.
 *
 * One finding per missed control, on the control. Controls nothing can focus at all (a `<div>`
 * with a click handler) are keyboard/click-not-focusable's; the engine doesn't collect them.
 */
export function evaluateDialogControls(obs: DialogControlsObservation): Problem[] {
  const reached = new Set(obs.reached);
  // No control took focus at all: focus never entered the dialog, which
  // widgets/dialog-initial-focus and the keyboard overlay rules report.
  if (reached.size === 0) return [];
  const problems: Problem[] = [];
  for (const c of obs.controls) {
    if (reached.has(c.selector)) continue;
    if (c.role === 'close' && obs.escapeCloses) {
      problems.push({
        ...base,
        wcag: ['2.1.1'],
        tier: 'needs-review',
        confidence: 0.5,
        selector: c.selector,
        message: `In the dialog opened from "${obs.trigger}", Tab and Shift+Tab never reach the close control ${quote(c)}. Escape still closes the dialog, but keyboard users who don't know that see a close button they can't use.`,
        question: `The close control can't be reached with Tab, but Escape closes the dialog. Is there a visible way for keyboard users to learn that, or another control that closes it?`,
        data: { dialog: obs.dialog, control: c },
      });
      continue;
    }
    if ((c.role === 'previous' || c.role === 'next') && obs.arrowsMove) continue;
    const alone =
      c.role === 'close'
        ? ' and Escape does not close the dialog either, so keyboard users cannot close it'
        : c.role === 'other'
          ? ', so keyboard users cannot use it'
          : ' and the arrow keys do not change the item either, so keyboard users cannot move through the set';
    problems.push({
      ...base,
      wcag: ['2.1.1'],
      tier: 'violation',
      confidence: 0.9,
      selector: c.selector,
      message: `In the dialog opened from "${obs.trigger}", Tab and Shift+Tab never reach ${quote(c)}${alone}.`,
      data: { dialog: obs.dialog, control: c, escapeCloses: obs.escapeCloses },
    });
  }
  return problems;
}
