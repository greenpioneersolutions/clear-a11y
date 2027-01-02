import type { RuleMeta } from '@clear-a11y/core';
import { navMenuKeyboardRule } from './nav-menu-keyboard.js';
import { dialogControlsKeyboardRule } from './dialog-controls-keyboard.js';
import { carouselKeyboardRule } from './carousel-keyboard.js';
import { consentBannerKeyboardRule } from './consent-banner-keyboard.js';
import { treegridKeyboardRule } from './treegrid-keyboard.js';
import { feedKeyboardRule } from './feed-keyboard.js';
import { dragKeyboardRule } from './drag-keyboard.js';
import { widgetRelationshipsRule } from './widget-relationships.js';
import { unmarkedWidgetKeyboardRule } from './unmarked-widget-keyboard.js';
import { customControlKeyboardRule } from './custom-control-keyboard.js';
import { treeKeyboardRule } from './tree-keyboard.js';
import { radioGroupKeyboardRule } from './radio-group-keyboard.js';
import { sliderKeyboardRule } from './slider-keyboard.js';
import { gridKeyboardRule } from './grid-keyboard.js';
import { disclosureKeyboardRule } from './disclosure-keyboard.js';
import { dialogInitialFocusRule } from './dialog-initial-focus.js';
import { listboxKeyboardRule } from './listbox-keyboard.js';
import { comboboxKeyboardRule } from './combobox-keyboard.js';
import { menuKeyboardRule } from './menu-keyboard.js';
import { tabsSelectedStateRule } from './tabs-selected-state.js';
import { tabsKeyboardRule } from './tabs-keyboard.js';

// `nx g @clear-a11y/workspace-plugin:rule` adds imports above and entries below.
export const rules: RuleMeta[] = [
  navMenuKeyboardRule,
  dialogControlsKeyboardRule,
  carouselKeyboardRule,
  consentBannerKeyboardRule,
  treegridKeyboardRule,
  feedKeyboardRule,
  dragKeyboardRule,
  widgetRelationshipsRule,
  unmarkedWidgetKeyboardRule,
  customControlKeyboardRule,
  treeKeyboardRule,
  radioGroupKeyboardRule,
  sliderKeyboardRule,
  gridKeyboardRule,
  disclosureKeyboardRule,
  dialogInitialFocusRule,
  listboxKeyboardRule,
  comboboxKeyboardRule,
  menuKeyboardRule,
  tabsSelectedStateRule,
  tabsKeyboardRule,
];
