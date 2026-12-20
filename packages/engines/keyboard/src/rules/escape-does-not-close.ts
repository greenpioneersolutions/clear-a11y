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
