import type { WidgetKind } from '../types.js';
import {
  COMBOBOX_POPUP_ROLES,
  CONTROLLING_ROLES,
  ITEM_ROLES,
  POPUP_ROLES,
  popupRolesFor,
  TAB_PANEL_ROLE,
} from './roles.js';
import type { RelationshipRequirement } from './types.js';

/**
 * What widgets/widget-relationships checks, per widget pattern, as plain data. Every list is built
 * from the role tables the check itself reads (POPUP_ROLES, ITEM_ROLES, COMBOBOX_POPUP_ROLES,
 * CONTROLLING_ROLES, TAB_PANEL_ROLE), and every entry's example and counterexample are run through
 * the check in the tests, so `aria_pattern` can't promise a relationship the engine doesn't check
 * or describe one at the wrong tier.
 */

const article = (word: string) => (/^[aeiou]/.test(word) ? `an ${word}` : `a ${word}`);
const quoted = (roles: readonly string[]) => roles.map((r) => `role="${r}"`);

/** "a, b or c". */
function either(words: readonly string[]): string {
  if (words.length < 2) return words.join('');
  return `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}`;
}

/** Minimal content of a popup or composite with this role: one item, or a heading in a dialog. */
function itemsOf(role: string): string {
  switch (role) {
    case 'menu':
    case 'menubar':
      return '<div role="menuitem">Copy link</div>';
    case 'listbox':
      return '<div role="option">Paris</div>';
    case 'tree':
      return '<div role="treeitem">Documents</div>';
    case 'grid':
    case 'treegrid':
      return '<div role="row"><div role="gridcell">12 May</div></div>';
    case 'tablist':
      return '<div role="tab">Details</div>';
    case 'radiogroup':
      return '<div role="radio">Small</div>';
    default:
      return '<h2>Share</h2>';
  }
}

/** Wraps an item the way its composite holds it (a grid's cells sit in rows). */
function inComposite(container: string, item: string): string {
  return container === 'grid' || container === 'treegrid' ? `<div role="row">${item}</div>` : item;
}

/**
 * aria-activedescendant on a composite widget (ARIA 1.2): it must point inside the widget
 * (`violation`), at one of its items (`likely`).
 */
function activeDescendant(container: string): RelationshipRequirement[] {
  const items = ITEM_ROLES[container];
  if (!items) return [];
  const item = items[0]!;
  const open = `<div role="${container}" tabindex="0" aria-label="Choices" aria-activedescendant="item-1">`;
  const own = inComposite(container, `<div role="${item}" id="item-1">One</div>`);
  const on = `role="${container}"`;
  return [
    {
      kind: 'activedescendant-outside',
      attributes: ['aria-activedescendant'],
      on,
      pointsAt: [],
      expect: `An element inside the ${container} (or inside an element it owns with aria-owns), never an element of another widget or elsewhere on the page.`,
      tier: 'violation',
      example: `${open}${own}</div>`,
      counterexample: `${open.replace('item-1', 'item-2')}${own}</div><div role="${container}" aria-label="Other">${inComposite(container, `<div role="${item}" id="item-2">Two</div>`)}</div>`,
    },
    {
      kind: 'activedescendant-role',
      attributes: ['aria-activedescendant'],
      on,
      pointsAt: items,
      expect: `The active item itself: ${either(quoted(items))}, not an element inside it or around it.`,
      tier: 'likely',
      example: `${open}${own}</div>`,
      counterexample: `${open}${inComposite(container, `<div role="${item}"><span id="item-1">One</span></div>`)}</div>`,
    },
  ];
}

/** An opener for a popup: a button, or a menu item that opens a submenu. */
type Opener = (attrs: string) => string;
const buttonOpener: Opener = (attrs) => `<button type="button" ${attrs}>Open</button>`;
const menuitemOpener: Opener = (attrs) => `<div role="menuitem" ${attrs}>File</div>`;

/**
 * aria-haspopup with aria-controls (ARIA 1.2 aria-haspopup): the controlled popup must have the
 * role the value announces (`violation`), and aria-controls should name the popup itself, not a
 * wrapper around it (`likely`).
 */
function popup(value: string, opener: Opener, on: string): RelationshipRequirement[] {
  const roles = popupRolesFor(value);
  const role = roles[0]!;
  const other = Object.keys(POPUP_ROLES).find((r) => POPUP_ROLES[r] !== value)!;
  const attrs = `aria-haspopup="${value}" aria-expanded="true" aria-controls="popup-1"`;
  const right = `${opener(attrs)}<div role="${role}" id="popup-1" aria-label="Actions">${itemsOf(role)}</div>`;
  return [
    {
      kind: 'popup-role-mismatch',
      attributes: ['aria-haspopup', 'aria-controls'],
      on,
      pointsAt: roles,
      expect: `aria-controls names the popup, and the popup has the role aria-haspopup="${value}" announces: ${either(quoted(roles))}${value === 'menu' ? ' (aria-haspopup="true" also means a menu)' : ''}.`,
      tier: 'violation',
      example: right,
      counterexample: `${opener(attrs)}<div role="${other}" id="popup-1" aria-label="Actions">${itemsOf(other)}</div>`,
    },
    {
      kind: 'popup-not-a-popup',
      attributes: ['aria-controls'],
      on,
      pointsAt: roles,
      expect: `The ${role} itself, not a wrapper element around it, so its role and items are announced.`,
      tier: 'likely',
      example: right,
      counterexample: `${opener(attrs)}<div id="popup-1"><div role="${role}" aria-label="Actions">${itemsOf(role)}</div></div>`,
    },
  ];
}

/** A combobox (ARIA 1.2 combobox): its popup's role, aria-haspopup and active descendant. */
function combobox(): RelationshipRequirement[] {
  const on = 'role="combobox"';
  const input = (attrs: string) =>
    `<input role="combobox" aria-label="City" aria-expanded="true" ${attrs} />`;
  const list = (option: string) => `<ul role="listbox" id="list-1">${option}</ul>`;
  const option = '<li role="option" id="opt-1">Paris</li>';
  const items = [...new Set(COMBOBOX_POPUP_ROLES.flatMap((r) => ITEM_ROLES[r] ?? []))];
  // Other roles the check lets point aria-activedescendant into a popup they control.
  const controlling = quoted([...CONTROLLING_ROLES].filter((r) => r !== 'combobox'));
  return [
    {
      kind: 'combobox-popup-role',
      attributes: ['aria-controls'],
      on,
      pointsAt: COMBOBOX_POPUP_ROLES,
      expect: `The popup with the suggestions, which must have ${either(quoted(COMBOBOX_POPUP_ROLES))}: a plain list or a div of suggestions is not announced as options.`,
      tier: 'violation',
      example: `${input('aria-controls="list-1"')}${list(option)}`,
      counterexample: `${input('aria-controls="list-1"')}<ul id="list-1"><li>Paris</li></ul>`,
    },
    {
      kind: 'popup-role-mismatch',
      attributes: ['aria-haspopup', 'aria-controls'],
      on,
      pointsAt: COMBOBOX_POPUP_ROLES,
      expect:
        'A popup whose role matches aria-haspopup. Without aria-haspopup a combobox announces a listbox, so a tree, grid or dialog popup needs aria-haspopup="tree", "grid" or "dialog".',
      tier: 'violation',
      example: `${input('aria-haspopup="dialog" aria-controls="pick-1"')}<div role="dialog" id="pick-1" aria-label="Pick a date"><h2>May</h2></div>`,
      counterexample: `${input('aria-controls="pick-1"')}<div role="dialog" id="pick-1" aria-label="Pick a date"><h2>May</h2></div>`,
    },
    {
      kind: 'activedescendant-outside',
      attributes: ['aria-activedescendant', 'aria-controls'],
      on,
      pointsAt: [],
      expect: `An item inside the popup the combobox controls (aria-controls) or owns (aria-owns). The same holds for ${article(either(controlling))} that points into a popup it controls.`,
      tier: 'violation',
      example: `${input('aria-controls="list-1" aria-activedescendant="opt-1"')}${list(option)}`,
      counterexample: `${input('aria-controls="list-1" aria-activedescendant="opt-9"')}${list(option)}<ul role="listbox" id="list-2" aria-label="Recent"><li role="option" id="opt-9">Rome</li></ul>`,
    },
    {
      kind: 'activedescendant-role',
      attributes: ['aria-activedescendant'],
      on,
      pointsAt: items,
      expect: `The active item itself (${COMBOBOX_POPUP_ROLES.filter((r) => ITEM_ROLES[r])
        .map((r) => `in ${article(r)}: ${either(quoted(ITEM_ROLES[r]!))}`)
        .join('; ')}), not an element inside it.`,
      tier: 'likely',
      example: `${input('aria-controls="list-1" aria-activedescendant="opt-1"')}${list(option)}`,
      counterexample: `${input('aria-controls="list-1" aria-activedescendant="opt-1"')}${list('<li role="option"><span id="opt-1">Paris</span></li>')}`,
    },
  ];
}

/** A tab's aria-controls (ARIA 1.2 tabpanel: SHOULD). */
function tabControls(): RelationshipRequirement {
  const tab =
    '<div role="tablist" aria-label="Product"><button type="button" role="tab" id="tab-1" aria-selected="true" aria-controls="panel-1">Details</button></div>';
  return {
    kind: 'tab-controls-not-tabpanel',
    attributes: ['aria-controls'],
    on: 'role="tab"',
    pointsAt: [TAB_PANEL_ROLE],
    expect: `The tab's own panel, which has role="${TAB_PANEL_ROLE}" (one finding names every tab of the tablist).`,
    tier: 'likely',
    example: `${tab}<div role="${TAB_PANEL_ROLE}" id="panel-1" aria-labelledby="tab-1"><p>Waterproof.</p></div>`,
    counterexample: `${tab}<div id="panel-1"><p>Waterproof.</p></div>`,
  };
}

/** A disclosure button: aria-haspopup would announce a popup the content isn't. */
function disclosure(): RelationshipRequirement {
  const content = '<div id="more-1"><p>Free returns for 30 days.</p></div>';
  return {
    kind: 'popup-not-a-popup',
    attributes: ['aria-haspopup', 'aria-controls'],
    on: 'a disclosure button (aria-expanded)',
    pointsAt: [],
    expect:
      'The content it shows, with no aria-haspopup on the button. aria-haspopup announces a menu (or the popup it names), and ordinary content has none of that popup’s keys.',
    tier: 'likely',
    example: `<button type="button" aria-expanded="true" aria-controls="more-1">Returns</button>${content}`,
    counterexample: `<button type="button" aria-haspopup="true" aria-expanded="true" aria-controls="more-1">Returns</button>${content}`,
  };
}

/**
 * The relationships widgets/widget-relationships checks for each widget pattern. Patterns whose
 * parts point at nothing (a slider, a custom button, drag and drop, widgets with no ARIA yet) have
 * none.
 */
export const RELATIONSHIP_REQUIREMENTS: Readonly<
  Record<WidgetKind, readonly RelationshipRequirement[]>
> = Object.freeze({
  tabs: [tabControls(), ...activeDescendant('tablist')],
  'menu-button': [
    ...popup('menu', buttonOpener, 'a button with aria-haspopup="menu" (or "true")'),
    ...activeDescendant('menu'),
  ],
  menubar: [
    ...popup('menu', menuitemOpener, 'a menu item with aria-haspopup="menu" (a submenu)'),
    ...activeDescendant('menubar'),
  ],
  combobox: combobox(),
  listbox: activeDescendant('listbox'),
  dialog: popup('dialog', buttonOpener, 'a button with aria-haspopup="dialog"'),
  disclosure: [disclosure()],
  grid: activeDescendant('grid'),
  slider: [],
  radiogroup: activeDescendant('radiogroup'),
  tree: activeDescendant('tree'),
  treegrid: activeDescendant('treegrid'),
  feed: [],
  'custom-control': [],
  'unmarked-tabs': [],
  'unmarked-accordion': [],
  'unmarked-menu': [],
  drag: [],
  'nav-menu': [],
  lightbox: [],
  carousel: [],
  'consent-banner': [],
});
