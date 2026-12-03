import type { WidgetKind } from './types.js';

export interface WidgetContractKnowledge {
  name: WidgetKind;
  title: string;
  summary: string;
  interactions: readonly { action: string; expected: string }[];
  relatedRuleIds: readonly string[];
  wcag: readonly string[];
  apgLink: string;
}

/** Repository-authored facts mirrored from the executable probes in lib/contracts. */
export const WIDGET_CONTRACT_KNOWLEDGE: Readonly<Record<WidgetKind, WidgetContractKnowledge>> = {
  tabs: {
    name: 'tabs',
    title: 'Tabs',
    summary: 'Checks keyboard movement, focus reachability, activation, and selected-panel state.',
    interactions: [
      {
        action: 'Arrow keys, Home, and End',
        expected: 'Focus follows the orientation-aware tab sequence.',
      },
      { action: 'Click each tab', expected: 'The selected tab and visible panel agree.' },
    ],
    relatedRuleIds: ['widgets/tabs-keyboard', 'widgets/tabs-selected-state'],
    wcag: ['2.1.1', '4.1.2'],
    apgLink: 'https://www.w3.org/WAI/ARIA/apg/patterns/tabs/',
  },
  'menu-button': {
    name: 'menu-button',
    title: 'Menu button',
    summary: 'Checks opening, item navigation, expanded state, Escape closing, and focus return.',
    interactions: [
      {
        action: 'Enter, Space, ArrowDown, or click',
        expected: 'The menu opens and aria-expanded reflects it.',
      },
      {
        action: 'ArrowDown then Escape',
        expected: 'Items receive focus, the menu closes, and focus returns to the button.',
      },
    ],
    relatedRuleIds: ['widgets/menu-keyboard'],
    wcag: ['2.1.1', '4.1.2'],
    apgLink: 'https://www.w3.org/WAI/ARIA/apg/patterns/menu-button/',
  },
  menubar: {
    name: 'menubar',
    title: 'Menubar',
    summary: 'Checks initial focus and orientation-aware movement among enabled menu items.',
    interactions: [
      { action: 'Arrow keys', expected: 'Focus reaches menu items in the executable sequence.' },
    ],
    relatedRuleIds: ['widgets/menu-keyboard'],
    wcag: ['2.1.1', '4.1.2'],
    apgLink: 'https://www.w3.org/WAI/ARIA/apg/patterns/menubar/',
  },
  combobox: {
    name: 'combobox',
    title: 'Combobox',
    summary:
      'Checks popup opening, option movement, selection, dismissal, focus, and expanded state.',
    interactions: [
      {
        action: 'ArrowDown, Alt+ArrowDown, typing, or click',
        expected: 'The popup opens and exposes its state.',
      },
      {
        action: 'ArrowDown, Enter, and Escape',
        expected: 'The active option moves, selection works, and the popup closes.',
      },
    ],
    relatedRuleIds: ['widgets/combobox-keyboard'],
    wcag: ['2.1.1', '4.1.2'],
    apgLink: 'https://www.w3.org/WAI/ARIA/apg/patterns/combobox/',
  },
  listbox: {
    name: 'listbox',
    title: 'Listbox',
    summary:
      'Checks the focus target, Down Arrow movement, tabbability, and active or selected option exposure.',
    interactions: [
      {
        action: 'Focus then ArrowDown',
        expected: 'The active option changes and remains exposed.',
      },
    ],
    relatedRuleIds: ['widgets/listbox-keyboard'],
    wcag: ['2.1.1', '4.1.2'],
    apgLink: 'https://www.w3.org/WAI/ARIA/apg/patterns/listbox/',
  },
  dialog: {
    name: 'dialog',
    title: 'Dialog',
    summary: 'Checks opening, initial focus containment, and the dialog accessible name.',
    interactions: [
      {
        action: 'Enter or click the trigger',
        expected: 'The dialog opens and focus moves inside it.',
      },
    ],
    relatedRuleIds: ['widgets/dialog-initial-focus'],
    wcag: ['2.4.3', '4.1.2'],
    apgLink: 'https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/',
  },
  disclosure: {
    name: 'disclosure',
    title: 'Disclosure',
    summary: 'Checks keyboard and pointer activation against expanded state and region visibility.',
    interactions: [
      {
        action: 'Enter, Space, and click on fresh states',
        expected: 'aria-expanded and region visibility agree.',
      },
    ],
    relatedRuleIds: ['widgets/disclosure-keyboard'],
    wcag: ['2.1.1', '4.1.2'],
    apgLink: 'https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/',
  },
  grid: {
    name: 'grid',
    title: 'Grid',
    summary: 'Checks starting focus and the executable arrow-key route through grid cells.',
    interactions: [
      {
        action: 'ArrowRight, ArrowDown, ArrowLeft, and ArrowUp',
        expected: 'Focus follows the tested cell sequence.',
      },
    ],
    relatedRuleIds: ['widgets/grid-keyboard'],
    wcag: ['2.1.1'],
    apgLink: 'https://www.w3.org/WAI/ARIA/apg/patterns/grid/',
  },
};
