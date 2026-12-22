import type { RuleMeta } from '@clear-a11y/core';

export const escapeDoesNotCloseRule: RuleMeta = {
  id: 'keyboard/escape-does-not-close',
  engine: 'engine-keyboard',
  wcag: ['2.1.1'],
  tier: 'needs-review',
  title: 'Escape does not close the overlay',
  description:
    'Pressing Escape inside this dialog, menu or popover leaves it open. Keyboard users expect Escape to dismiss overlays; without it they have to hunt for a close button. Not always a WCAG failure when another keyboard way out exists, so a human decides.',
  fix: 'Close the overlay on Escape and return focus to the control that opened it. Native `<dialog>` opened with `showModal()` does this for you.',
};

export interface EscapeInput {
  /** The overlay was visible before Escape was pressed. */
  openBefore: boolean;
  /** The overlay is still visible after Escape. */
  openAfter: boolean;
}

/** Pure analysis for keyboard/escape-does-not-close. */
export function detectEscapeDoesNotClose(input: EscapeInput): boolean {
  return input.openBefore && input.openAfter;
}

/** What closing the overlay without Escape showed (from `closeOverlay`). */
export interface CloseControlFacts {
  /** Selector of a visible control inside the overlay named like a close button, or null. */
  closeControl: string | null;
  /** Tab can reach that control (in the Tab order, not disabled or inert). */
  closeControlTabbable: boolean;
  /** Enter on that control closed the overlay. */
  closedByControl: boolean;
}

/**
 * Pure: the overlay has a keyboard way out besides Escape, a visible close control that Tab
 * reaches and that closes it when pressed. The maintainer's stance (2026-12-21,
 * docs/decisions/2026-12-21-escape-with-close-button-is-a-question.md): 2.1.1 asks that the
 * overlay can be closed from the keyboard, not that Escape does it, so a missing Escape key is then
 * a question, not a missed issue.
 */
export function hasKeyboardCloseControl(f: CloseControlFacts): boolean {
  return f.closeControl !== null && f.closeControlTabbable && f.closedByControl;
}

/** Finding text for keyboard/escape-does-not-close. Context first, question last. */
export interface EscapeFindingText {
  message: string;
  question: string;
}

/**
 * Pure: the message and question for an overlay that Escape leaves open. `what` names the overlay
 * ("this dialog", "the panel ..."), `who` the people affected (capitalized). With a working close
 * control the question asks whether Escape should close it too; without one (Escape would be the
 * only keyboard way out) it asks whether there is another way.
 */
export function escapeFindingText(
  what: string,
  who: string,
  f: CloseControlFacts,
): EscapeFindingText {
  if (hasKeyboardCloseControl(f)) {
    const control = `\`${f.closeControl}\``;
    return {
      message: `Pressing Escape inside ${what} does not close it. ${who} can Tab to its close button (${control}), which closes it, but many expect Escape to work too.`,
      question: `Tab reaches a visible close button (${control}) that closes ${what}, so keyboard users have a way out. Should Escape close it as well here, for example because people use it often or it covers most of the page?`,
    };
  }
  const control = f.closeControl ? `\`${f.closeControl}\`` : null;
  const why = !control
    ? 'and the engine found no close button inside it'
    : !f.closeControlTabbable
      ? `and Tab can't reach its close button (${control})`
      : `and pressing Enter on its close button (${control}) left it open`;
  return {
    message: `Pressing Escape inside ${what} does not close it, ${why}. ${who} may have no way to dismiss it from the keyboard.`,
    question: `Escape leaves ${what} open and no working close button was found. Is there another obvious keyboard way to close it, so Escape is not needed?`,
  };
}

/** Overlay kinds (from `stateMeta.kind`) where Escape is expected to dismiss. */
export const OVERLAY_KINDS = ['modal', 'dialog', 'alertdialog', 'menu', 'popover', 'overlay'];
/** Overlay kinds that are dialogs, where focus is expected to move inside on open. */
export const DIALOG_KINDS = ['modal', 'dialog', 'alertdialog'];

export const isOverlayKind = (kind: string | undefined): boolean =>
  kind !== undefined && OVERLAY_KINDS.includes(kind);
export const isDialogKind = (kind: string | undefined): boolean =>
  kind !== undefined && DIALOG_KINDS.includes(kind);

/**
 * What the page shows about the content an overlay state opened (read in the page by
 * `findOverlay`). The state explorer names a state after what was pressed and revealed, so a
 * button that shows a list of links in the page flow (the APG disclosure navigation pattern)
 * comes in as a `menu` state. Only content drawn over the page is an overlay that Escape should
 * close.
 */
export interface OverlayLayerFacts {
  /** `<dialog>`, `role="dialog"` or `role="alertdialog"`. */
  dialog: boolean;
  /** `aria-modal="true"`. */
  modal: boolean;
  /** `role="menu"` or `role="listbox"`: the APG menu button and combobox popups. */
  popupRole: boolean;
  /** An open `popover`, or anything else in the top layer. */
  popover: boolean;
  /**
   * The content, or a box around it that doesn't also hold the trigger, has computed `position`
   * `absolute` or `fixed`: it is taken out of the page flow and laid over it.
   */
  positioned: boolean;
  /** Some page content that isn't one of its ancestors is painted under it. */
  coversContent: boolean;
}

/**
 * Pure: is the open content an overlay, so Escape is expected to close it? True for declared
 * dialogs, modals, popup menus and listboxes and popovers, and for content positioned or painted
 * over the page. False for content shown in the page flow, such as a disclosure navigation list,
 * where the ARIA Authoring Practices ask for no Escape key.
 */
export function isOverlayLayer(f: OverlayLayerFacts): boolean {
  return f.dialog || f.modal || f.popupRole || f.popover || f.positioned || f.coversContent;
}
