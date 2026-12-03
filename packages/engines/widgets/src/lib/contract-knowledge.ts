import { tabsContract } from './contracts/tabs.js';
import { menuButtonContract, menubarContract } from './contracts/menu.js';
import { comboboxContract } from './contracts/combobox.js';
import { listboxContract } from './contracts/listbox.js';
import { dialogContract } from './contracts/dialog.js';
import { disclosureContract } from './contracts/disclosure.js';
import { gridContract } from './contracts/grid.js';
import type { WidgetContractKnowledge } from './define-contract.js';
import type { WidgetKind } from './types.js';

export type { WidgetContractKnowledge } from './define-contract.js';

export const CONTRACTS = {
  tabs: tabsContract,
  'menu-button': menuButtonContract,
  menubar: menubarContract,
  combobox: comboboxContract,
  listbox: listboxContract,
  dialog: dialogContract,
  disclosure: disclosureContract,
  grid: gridContract,
} satisfies Record<WidgetKind, { knowledge: WidgetContractKnowledge }>;

export const WIDGET_CONTRACT_KNOWLEDGE = Object.freeze(
  Object.fromEntries<WidgetContractKnowledge>(
    Object.entries(CONTRACTS).map(([kind, contract]) => [kind, contract.knowledge]),
  ),
) as Readonly<Record<WidgetKind, WidgetContractKnowledge>>;
