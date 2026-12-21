import type { KeyboardContract, WidgetKind } from '../types.js';
import { COMBOBOX_CONTRACT } from './combobox.js';
import { CUSTOM_CONTROL_CONTRACT } from './custom-control.js';
import { DIALOG_CONTRACT } from './dialog.js';
import { DISCLOSURE_CONTRACT } from './disclosure.js';
import { DRAG_CONTRACT } from './drag.js';
import { GRID_CONTRACT } from './grid.js';
import { LISTBOX_CONTRACT } from './listbox.js';
import { MENUBAR_CONTRACT, MENU_BUTTON_CONTRACT } from './menu.js';
import { RADIO_GROUP_CONTRACT } from './radio-group.js';
import { SLIDER_CONTRACT } from './slider.js';
import { TABS_CONTRACT } from './tabs.js';
import { TREE_CONTRACT } from './tree.js';
import {
  UNMARKED_ACCORDION_CONTRACT,
  UNMARKED_MENU_CONTRACT,
  UNMARKED_TABS_CONTRACT,
} from './unmarked.js';

/**
 * What the widgets engine tests for each widget kind, as plain data (keys pressed and what is
 * expected). Used by @clear-a11y/knowledge to answer "what keyboard behaviour does X need?".
 */
export const KEYBOARD_CONTRACTS: Readonly<Record<WidgetKind, KeyboardContract>> = Object.freeze({
  tabs: TABS_CONTRACT,
  'menu-button': MENU_BUTTON_CONTRACT,
  menubar: MENUBAR_CONTRACT,
  combobox: COMBOBOX_CONTRACT,
  listbox: LISTBOX_CONTRACT,
  dialog: DIALOG_CONTRACT,
  disclosure: DISCLOSURE_CONTRACT,
  grid: GRID_CONTRACT,
  slider: SLIDER_CONTRACT,
  radiogroup: RADIO_GROUP_CONTRACT,
  tree: TREE_CONTRACT,
  'custom-control': CUSTOM_CONTROL_CONTRACT,
  'unmarked-tabs': UNMARKED_TABS_CONTRACT,
  'unmarked-accordion': UNMARKED_ACCORDION_CONTRACT,
  'unmarked-menu': UNMARKED_MENU_CONTRACT,
  drag: DRAG_CONTRACT,
});
