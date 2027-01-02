import { widgetRelationshipsRule } from '../../rules/widget-relationships.js';
import { RELATIONSHIP_REQUIREMENTS } from '../schema/requirements.js';
import type { KeyboardContract, WidgetKind } from '../types.js';
import { CAROUSEL_CONTRACT } from './carousel.js';
import { COMBOBOX_CONTRACT } from './combobox.js';
import { CONSENT_BANNER_CONTRACT } from './consent-banner.js';
import { CUSTOM_CONTROL_CONTRACT } from './custom-control.js';
import { DIALOG_CONTRACT } from './dialog.js';
import { LIGHTBOX_CONTRACT } from './dialog-controls.js';
import { DISCLOSURE_CONTRACT } from './disclosure.js';
import { DRAG_CONTRACT } from './drag.js';
import { GRID_CONTRACT } from './grid.js';
import { LISTBOX_CONTRACT } from './listbox.js';
import { MENUBAR_CONTRACT, MENU_BUTTON_CONTRACT } from './menu.js';
import { NAV_MENU_CONTRACT } from './nav-menu.js';
import { RADIO_GROUP_CONTRACT } from './radio-group.js';
import { SLIDER_CONTRACT } from './slider.js';
import { TABS_CONTRACT } from './tabs.js';
import { TREE_CONTRACT } from './tree.js';
import { TREEGRID_CONTRACT } from './treegrid.js';
import { FEED_CONTRACT } from './feed.js';
import {
  UNMARKED_ACCORDION_CONTRACT,
  UNMARKED_MENU_CONTRACT,
  UNMARKED_TABS_CONTRACT,
} from './unmarked.js';

/**
 * Adds the relationships widgets/widget-relationships checks for the contract's widget, and names
 * that rule when there are any.
 */
function withRelationships(contract: KeyboardContract): KeyboardContract {
  const relationships = RELATIONSHIP_REQUIREMENTS[contract.kind];
  const id = widgetRelationshipsRule.id;
  return {
    ...contract,
    ruleIds:
      relationships.length && !contract.ruleIds.includes(id)
        ? [...contract.ruleIds, id]
        : contract.ruleIds,
    relationships,
  };
}

/**
 * What the widgets engine tests for each widget kind, as plain data (keys pressed and what is
 * expected, and what each relationship attribute must point at). Used by @clear-a11y/knowledge to
 * answer "what keyboard behaviour does X need?".
 */
export const KEYBOARD_CONTRACTS: Readonly<Record<WidgetKind, KeyboardContract>> = Object.freeze({
  tabs: withRelationships(TABS_CONTRACT),
  'menu-button': withRelationships(MENU_BUTTON_CONTRACT),
  menubar: withRelationships(MENUBAR_CONTRACT),
  combobox: withRelationships(COMBOBOX_CONTRACT),
  listbox: withRelationships(LISTBOX_CONTRACT),
  dialog: withRelationships(DIALOG_CONTRACT),
  disclosure: withRelationships(DISCLOSURE_CONTRACT),
  grid: withRelationships(GRID_CONTRACT),
  slider: withRelationships(SLIDER_CONTRACT),
  radiogroup: withRelationships(RADIO_GROUP_CONTRACT),
  tree: withRelationships(TREE_CONTRACT),
  treegrid: withRelationships(TREEGRID_CONTRACT),
  feed: withRelationships(FEED_CONTRACT),
  'custom-control': withRelationships(CUSTOM_CONTROL_CONTRACT),
  'unmarked-tabs': withRelationships(UNMARKED_TABS_CONTRACT),
  'unmarked-accordion': withRelationships(UNMARKED_ACCORDION_CONTRACT),
  'unmarked-menu': withRelationships(UNMARKED_MENU_CONTRACT),
  drag: withRelationships(DRAG_CONTRACT),
  'nav-menu': withRelationships(NAV_MENU_CONTRACT),
  lightbox: withRelationships(LIGHTBOX_CONTRACT),
  carousel: withRelationships(CAROUSEL_CONTRACT),
  'consent-banner': withRelationships(CONSENT_BANNER_CONTRACT),
});
