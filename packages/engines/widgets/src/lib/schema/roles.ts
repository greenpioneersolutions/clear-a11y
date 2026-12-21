import type { SchemaNode } from './types.js';

/** WAI-ARIA 1.2 roles (plus the DPUB/graphics roles browsers map), used to honor role fallback lists. */
const ARIA_ROLES = new Set(
  (
    'alert alertdialog application article banner blockquote button caption cell checkbox code ' +
    'columnheader combobox comment complementary contentinfo definition deletion dialog directory ' +
    'document emphasis feed figure form generic grid gridcell group heading img insertion link ' +
    'list listbox listitem log main mark marquee math menu menubar menuitem menuitemcheckbox ' +
    'menuitemradio meter navigation none note option paragraph presentation progressbar radio ' +
    'radiogroup region row rowgroup rowheader scrollbar search searchbox separator slider ' +
    'spinbutton status strong subscript suggestion superscript switch tab table tablist tabpanel ' +
    'term textbox time timer toolbar tooltip tree treegrid treeitem graphics-document ' +
    'graphics-object graphics-symbol doc-abstract doc-backlink doc-biblioentry doc-bibliography ' +
    'doc-biblioref doc-chapter doc-colophon doc-conclusion doc-cover doc-credit doc-credits ' +
    'doc-dedication doc-endnote doc-endnotes doc-epigraph doc-epilogue doc-errata doc-example ' +
    'doc-footnote doc-foreword doc-glossary doc-glossref doc-index doc-introduction doc-noteref ' +
    'doc-notice doc-pagebreak doc-pagelist doc-part doc-preface doc-prologue doc-pullquote doc-qna ' +
    'doc-subtitle doc-tip doc-toc'
  ).split(' '),
);

/** Splits an attribute value on ASCII whitespace without a regex. */
export function tokens(value: string | undefined): string[] {
  if (!value) return [];
  const out: string[] = [];
  let start = -1;
  for (let i = 0; i <= value.length; i++) {
    const c = i < value.length ? value.charCodeAt(i) : 32;
    const space = c === 32 || c === 9 || c === 10 || c === 12 || c === 13;
    if (space) {
      if (start >= 0) out.push(value.slice(start, i));
      start = -1;
    } else if (start < 0) start = i;
  }
  return out;
}

/** The first valid token of the `role` attribute (ARIA role fallback), or null. */
export function explicitRole(node: Pick<SchemaNode, 'attrs'>): string | null {
  for (const t of tokens(node.attrs['role'])) {
    const role = t.toLowerCase();
    if (ARIA_ROLES.has(role)) return role;
  }
  return null;
}

const TEXT_INPUTS = new Set(['', 'text', 'email', 'tel', 'url']);
const BUTTON_INPUTS = new Set(['button', 'submit', 'reset', 'image']);

/**
 * The role an element exposes: its explicit role, or the implicit role of the HTML element
 * (HTML-AAM) for the elements that matter to widget relationships. Other elements give null.
 */
export function roleOf(node: Pick<SchemaNode, 'tag' | 'attrs'>): string | null {
  const explicit = explicitRole(node);
  if (explicit) return explicit;
  const a = node.attrs;
  switch (node.tag) {
    case 'a':
    case 'area':
      return 'href' in a ? 'link' : null;
    case 'button':
      return 'button';
    case 'dialog':
      return 'dialog';
    case 'select': {
      const size = Number(a['size'] ?? '0');
      return 'multiple' in a || size > 1 ? 'listbox' : 'combobox';
    }
    case 'datalist':
      return 'listbox';
    case 'option':
      return 'option';
    case 'ul':
    case 'ol':
    case 'menu':
      return 'list';
    case 'li':
      return 'listitem';
    case 'nav':
      return 'navigation';
    case 'textarea':
      return 'textbox';
    case 'table':
      return 'table';
    case 'tr':
      return 'row';
    case 'td':
      return 'cell';
    case 'th':
      return 'columnheader';
    case 'input': {
      const type = (a['type'] ?? '').toLowerCase();
      if (TEXT_INPUTS.has(type)) return 'list' in a ? 'combobox' : 'textbox';
      if (type === 'search') return 'list' in a ? 'combobox' : 'searchbox';
      if (type === 'checkbox') return 'checkbox';
      if (type === 'radio') return 'radio';
      if (type === 'range') return 'slider';
      if (type === 'number') return 'spinbutton';
      if (BUTTON_INPUTS.has(type)) return 'button';
      return null;
    }
    default:
      return null;
  }
}

/** Popup roles and the aria-haspopup value each one matches (ARIA 1.2, aria-haspopup). */
export const POPUP_ROLES: Readonly<Record<string, string>> = {
  menu: 'menu',
  listbox: 'listbox',
  tree: 'tree',
  grid: 'grid',
  dialog: 'dialog',
  alertdialog: 'dialog',
};

/**
 * The popup an aria-haspopup value announces ("true" means a menu), null for "false" or no
 * popup, and undefined for a value that isn't valid (axe-core reports those).
 */
export function popupOf(value: string | undefined): string | null | undefined {
  if (value === undefined) return null;
  const v = value.trim().toLowerCase();
  if (v === '' || v === 'false') return null;
  if (v === 'true') return 'menu';
  if (v === 'menu' || v === 'listbox' || v === 'tree' || v === 'grid' || v === 'dialog') return v;
  return undefined;
}

/**
 * The roles an active descendant should have inside each composite widget (the widget's items).
 * From the ARIA 1.2 "required owned elements" of each role.
 */
export const ITEM_ROLES: Readonly<Record<string, readonly string[]>> = {
  listbox: ['option'],
  tree: ['treeitem'],
  grid: ['gridcell', 'row', 'columnheader', 'rowheader'],
  treegrid: ['gridcell', 'row', 'columnheader', 'rowheader'],
  menu: ['menuitem', 'menuitemcheckbox', 'menuitemradio'],
  menubar: ['menuitem', 'menuitemcheckbox', 'menuitemradio'],
  tablist: ['tab'],
  radiogroup: ['radio'],
};

/** The roles a combobox popup may have (ARIA 1.2 combobox: listbox, tree, grid or dialog). */
export const COMBOBOX_POPUP_ROLES: readonly string[] = ['listbox', 'tree', 'grid', 'dialog'];

/** The role a tab's aria-controls should point at (ARIA 1.2 tab and tabpanel). */
export const TAB_PANEL_ROLE = 'tabpanel';

/** The popup roles an aria-haspopup value announces ("menu" -> menu; "dialog" -> dialog, alertdialog). */
export function popupRolesFor(value: string): string[] {
  return Object.keys(POPUP_ROLES).filter((role) => POPUP_ROLES[role] === value);
}

/** Roles that may point aria-activedescendant into a popup they control (ARIA 1.2). */
export const CONTROLLING_ROLES: ReadonlySet<string> = new Set(['combobox', 'textbox', 'searchbox']);
