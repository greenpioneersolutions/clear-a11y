import { stripTrailingHint, stripTrailingShortcut } from '@clear-a11y/browser/page-helpers';
import type { RuleMeta } from '@clear-a11y/core';
import { hasReadableText, nameContainsLabel, normalizeName } from '../lib/normalize-name.js';

export const labelInNameRule: RuleMeta = {
  id: 'at/label-in-name',
  engine: 'engine-at',
  wcag: ['2.5.3'],
  tier: 'likely',
  title: 'Visible label not in accessible name',
  description:
    'A control shows one label on screen, but its accessible name does not contain it: aria-label or aria-labelledby gives it a different name, or visually hidden words inside its text split the visible words apart. Speech-input users say what they see ("click Search") and nothing happens; screen reader users hear words that do not match the screen.',
  fix: 'Make the accessible name start with (or at least contain) the visible text, or remove the aria-label so the visible text becomes the name. Move visually hidden words to the end of the text. Example: visible "Search" with aria-label="Search products".',
};

/** Roles that take their name from their content when no label is given. */
export const CONTENT_NAMED_ROLES: ReadonlySet<string> = new Set([
  'button',
  'link',
  'checkbox',
  'radio',
  'switch',
  'tab',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
]);

/** Roles whose visible label speech-input users would say. */
const LABELLED_ROLES = new Set([
  'button',
  'link',
  'checkbox',
  'radio',
  'switch',
  'tab',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'textbox',
  'searchbox',
  'combobox',
  'spinbutton',
  'slider',
]);

export interface LabelInNameInput {
  role: string;
  /** Computed accessible name. */
  name: string;
  /** Where the name came from (see `nameSourceOf`). */
  nameSource: string;
  /**
   * The text a sighted user sees as the label (the control's rendered text, or its <label>), from
   * `renderedLabelText`: text clipped away and icon-font words are already left out.
   */
  visibleLabel: string;
  /** The control holds text that is in the DOM but not on screen (clipped, off the page). */
  hiddenText?: boolean;
  /** `visibleLabel` is the control's own text (it has no <label>), not a separate label. */
  labelFromContent?: boolean;
  /** The control's language (the nearest `lang`), for splitting words of scripts without spaces. */
  lang?: string;
}

/** Menu items show their keyboard shortcut after the command ("Rename  F2"). */
const MENU_ITEM_ROLES = new Set(['menuitem', 'menuitemcheckbox', 'menuitemradio']);

/**
 * Pure analysis for at/label-in-name. Author-supplied names (aria-label, aria-labelledby) can
 * drift from the visible text; a name from content can only differ when hidden text sits inside
 * it, so those are checked only when `hiddenText` is set ("Buy <hidden>this tent</hidden> now").
 * A hint in parentheses at the end of the label ("Date (YYYY-MM-DD)") may be left out of the name
 * (Understanding 2.5.3, "Text in parentheses"), and so may the keyboard shortcut a menu item shows
 * after its command ("Save Ctrl+S"). Words are compared in the control's language, so a label in
 * a script written without spaces ("検索") is found inside a longer name ("商品を検索"). The own text of a role that doesn't take its name
 * from content (a select-only combobox showing its value) is not its label. Icon-only controls
 * and one-character symbols ("X", "+") are skipped: Understanding 2.5.3 does not count text used
 * as a symbol as a label.
 */
export function detectLabelInName(input: LabelInNameInput): boolean {
  if (!LABELLED_ROLES.has(input.role)) return false;
  // A combobox, slider or text box shows its value, not its label ("All regions" in a Region
  // combobox): only roles that take their name from content have a label in their own text
  // (ACT 2ee8b8 applies to widgets that support name from content).
  if (input.labelFromContent && !CONTENT_NAMED_ROLES.has(input.role)) return false;
  const authored = input.nameSource === 'aria-label' || input.nameSource === 'aria-labelledby';
  const fromContents =
    input.nameSource === 'contents' && CONTENT_NAMED_ROLES.has(input.role) && !!input.hiddenText;
  if (!authored && !fromContents) return false;
  const label = input.visibleLabel.replace(/\s+/g, ' ').trim();
  if (label.length < 2 || label.length > 120 || !hasReadableText(label)) return false;
  const compact = normalizeName(label).replace(/\s/g, '');
  if (compact.length < 2 && !/\p{N}/u.test(compact)) return false;
  if (nameContainsLabel(input.name, label, input.lang)) return false;
  const cores = new Set([stripTrailingHint(label)]);
  if (MENU_ITEM_ROLES.has(input.role)) {
    cores.add(stripTrailingShortcut(label));
    cores.add(stripTrailingShortcut(stripTrailingHint(label)));
  }
  cores.delete(label);
  return ![...cores].some((core) => nameContainsLabel(input.name, core, input.lang));
}
