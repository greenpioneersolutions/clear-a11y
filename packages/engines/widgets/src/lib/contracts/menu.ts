import {
  evaluateMenuButton,
  evaluateMenubar,
  MENU_KEYS,
  menuKeyboardRule,
  type MenuButtonObservation,
  type MenuCheckPress,
  type MenuCheckState,
  type MenuKey,
  type MenuOpenResult,
} from '../../rules/menu-keyboard.js';
import type { Driver } from '../driver.js';
import type { RovingItem } from '../roving.js';
import { isDestructiveName, PressGuard } from '../safety.js';
import type { KeyboardContract, Problem, Step, Widget } from '../types.js';
import { HORIZONTAL_KEYS, VERTICAL_KEYS } from './tabs.js';

const MENU_ITEM_KEY = 'ArrowDown';
const MENU_CLOSE_KEY = 'Escape';
/** Keys pressed on a menuitemcheckbox or menuitemradio: Space first, Enter if Space did nothing. */
export const MENU_CHECK_KEYS = ['Space', 'Enter'] as const;

interface MenuRead extends MenuOpenResult {
  items: RovingItem[];
  focusOnButton: boolean;
  tabbable: boolean;
  /** The popup's menuitemcheckbox and menuitemradio items, open or not. */
  checks: Array<MenuCheckState & { name: string }>;
}

/** Runs in the page: the menu button, its popup and the popup's items. */
function readMenu(arg: { button: string; popup: string | null }): MenuRead {
  const h = window.__clearA11y!;
  const button = document.querySelector(arg.button) as HTMLElement | null;
  const empty = {
    open: false,
    expanded: null,
    focusInMenu: false,
    items: [],
    focusOnButton: false,
    tabbable: false,
    checks: [],
  };
  if (!button) return empty;
  const sibling = button.nextElementSibling;
  const popup =
    (arg.popup ? document.querySelector(arg.popup) : null) ??
    (sibling?.matches('[role~="menu"]') ? sibling : null) ??
    button.parentElement?.querySelector('[role~="menu"]') ??
    null;
  const shown = (el: Element) => h.isVisible(el) && !el.closest('[hidden]');
  const open = !!popup && shown(popup);
  const active = document.activeElement;
  const items = open
    ? Array.from(popup!.querySelectorAll('[role^="menuitem"]')).filter(
        (i) =>
          i.closest('[role~="menu"], [role~="menubar"]') === popup &&
          shown(i) &&
          i.getAttribute('aria-disabled') !== 'true',
      )
    : [];
  return {
    open,
    expanded: button.getAttribute('aria-expanded'),
    focusInMenu: !!popup && !!active && popup.contains(active),
    items: items.map((i) => ({
      selector: h.selector(i),
      tabbable: (i as HTMLElement).tabIndex >= 0,
    })),
    focusOnButton: active === button,
    tabbable: button.tabIndex >= 0 && shown(button),
    checks: popup
      ? Array.from(popup.querySelectorAll('[role~="menuitemcheckbox"], [role~="menuitemradio"]'))
          .filter(
            (i) =>
              i.closest('[role~="menu"], [role~="menubar"]') === popup &&
              i.getAttribute('aria-disabled') !== 'true',
          )
          .slice(0, 10)
          .map((i) => ({
            selector: h.selector(i),
            checked: i.getAttribute('aria-checked'),
            look: [i, ...Array.from(i.querySelectorAll('*'))]
              .slice(0, 6)
              .map(
                (n) =>
                  `${n.getAttribute('class') ?? ''}|${n.getAttribute('style') ?? ''}|${n.hasAttribute('hidden')}`,
              )
              .join(';'),
            name: (i.getAttribute('aria-label') ?? i.textContent ?? '').trim().slice(0, 200),
          }))
      : [],
  };
}

const states = (r: MenuRead): MenuCheckState[] =>
  r.checks.map(({ selector, checked, look }) => ({ selector, checked, look }));

/**
 * Opens the menu with `openKey` (unless it is open already), focuses `item` and reads the
 * checkable items, so every read is taken in the same situation: menu open, item focused.
 */
async function openOnItem(
  drv: Driver,
  arg: { button: string; popup: string | null },
  openKey: MenuKey,
  item: string,
): Promise<MenuRead | null> {
  let r = await drv.evaluate(readMenu, arg);
  if (!r.open) {
    await drv.focus(arg.button);
    await drv.press(openKey);
    r = await drv.evaluate(readMenu, arg);
    if (!r.open) return null;
  }
  await drv.focus(item);
  return drv.evaluate(readMenu, arg);
}

/**
 * Presses Space, then (if Space changed nothing) Enter on an unchecked menuitemcheckbox or
 * menuitemradio, each on a fresh page under the press guard, and records the checkable items
 * before and after. Returns the first press that changed anything, or null.
 */
async function pressCheckable(
  drv: Driver,
  arg: { button: string; popup: string | null },
  openKey: MenuKey,
  item: string,
): Promise<MenuCheckPress | null> {
  const guard = await PressGuard.install(drv);
  try {
    for (const key of MENU_CHECK_KEYS) {
      await guard.fresh();
      const before = await openOnItem(drv, arg, openKey, item);
      if (!before) return null;
      const navigations = guard.navigations;
      try {
        await drv.press(key);
      } catch {
        return null;
      }
      if (guard.navigations > navigations) return null;
      const after = await openOnItem(drv, arg, openKey, item);
      if (!after) return null;
      const press = { item, key, before: states(before), after: states(after) };
      const changed = press.before.some(
        (b, i) => b.checked !== press.after[i]?.checked || b.look !== press.after[i]?.look,
      );
      if (changed) return press;
    }
    return null;
  } finally {
    await guard.dispose();
  }
}

const opened = (r: MenuRead): MenuOpenResult => ({
  open: r.open,
  expanded: r.expanded,
  focusInMenu: r.focusInMenu,
});

/** APG menu button: open keys, item navigation, Escape. */
export async function runMenuButton(drv: Driver, widget: Widget): Promise<Problem[]> {
  const arg = { button: widget.selector, popup: widget.related ?? null };
  await drv.fresh();
  const initial = await drv.evaluate(readMenu, arg);
  // A menu that is already open at load (or missing) is not a menu button we can test.
  if (initial.open) return [];

  const open = {} as Record<MenuKey | 'click', MenuOpenResult>;
  let items: RovingItem[] = [];
  for (const key of MENU_KEYS) {
    await drv.fresh();
    await drv.focus(widget.selector);
    await drv.press(key);
    const r = await drv.evaluate(readMenu, arg);
    open[key] = opened(r);
    if (r.open && !items.length) items = r.items;
  }
  await drv.fresh();
  await drv.click(widget.selector);
  const clicked = await drv.evaluate(readMenu, arg);
  open.click = opened(clicked);
  if (!items.length) items = clicked.items;

  const obs: MenuButtonObservation = {
    button: widget.selector,
    buttonTabbable: initial.tabbable,
    open,
    items,
    steps: [],
    escape: null,
  };
  const openKey = MENU_KEYS.find((k) => open[k].open);
  if (openKey) {
    await drv.fresh();
    await drv.focus(widget.selector);
    await drv.press(openKey);
    const steps: Step[] = [{ key: 'start', focused: await drv.focused(true) }];
    for (let i = 0; i <= items.length; i++) {
      steps.push({ key: MENU_ITEM_KEY, focused: await drv.press(MENU_ITEM_KEY) });
    }
    obs.steps = steps;
    await drv.press(MENU_CLOSE_KEY);
    const after = await drv.evaluate(readMenu, arg);
    obs.escape = { closed: !after.open, focusOnButton: after.focusOnButton };
    const target = initial.checks.find((c) => c.checked !== 'true' && !isDestructiveName(c.name));
    if (target) {
      // A failed press (the page went away, the item vanished) leaves the other checks standing.
      obs.check = await pressCheckable(drv, arg, openKey, target.selector).catch(() => null);
    }
  }
  return evaluateMenuButton(obs);
}

/** Runs in the page: top-level items of a menubar. */
function readMenubar(selector: string): { vertical: boolean; items: RovingItem[] } {
  const h = window.__clearA11y!;
  const bar = document.querySelector(selector);
  if (!bar) return { vertical: false, items: [] };
  const items = Array.from(bar.querySelectorAll('[role^="menuitem"]')).filter(
    (i) =>
      i.closest('[role~="menu"], [role~="menubar"]') === bar &&
      h.isVisible(i) &&
      i.getAttribute('aria-disabled') !== 'true',
  );
  return {
    vertical: bar.getAttribute('aria-orientation') === 'vertical',
    items: items.map((i) => ({
      selector: h.selector(i),
      tabbable: (i as HTMLElement).tabIndex >= 0,
    })),
  };
}

/** APG menubar: every top-level item is reachable with Tab or the arrow keys. */
export async function runMenubar(drv: Driver, widget: Widget): Promise<Problem[]> {
  await drv.fresh();
  const info = await drv.evaluate(readMenubar, widget.selector);
  if (info.items.length < 2) return [];
  const steps: Step[] = [];
  const start = info.items.find((i) => i.tabbable);
  if (start) {
    await drv.focus(start.selector);
    steps.push({ key: 'start', focused: await drv.focused(true) });
    const [next, prev] = info.vertical ? VERTICAL_KEYS : HORIZONTAL_KEYS;
    for (const key of [
      ...Array<string>(info.items.length).fill(next),
      ...Array<string>(info.items.length).fill(prev),
    ]) {
      steps.push({ key, focused: await drv.press(key) });
    }
  }
  return evaluateMenubar({ menubar: widget.selector, items: info.items, steps });
}

export const MENU_BUTTON_CONTRACT: KeyboardContract = {
  kind: 'menu-button',
  title: 'Menu button',
  roles: [
    'button[aria-haspopup="menu"]',
    'button[aria-haspopup="true"]',
    'menubar menuitem[aria-haspopup="menu"]',
    'menu',
    'menuitem',
    'menuitemcheckbox',
    'menuitemradio',
  ],
  apg: 'https://www.w3.org/WAI/ARIA/apg/patterns/menu-button/',
  ruleIds: [menuKeyboardRule.id],
  checks: [
    {
      keys: ['Tab'],
      expect: 'The menu button is in the Tab sequence.',
    },
    {
      keys: [...MENU_KEYS, 'click'],
      expect:
        'At least one key opens the menu when the mouse does, and aria-expanded on the button says whether the menu is open.',
    },
    {
      keys: [MENU_ITEM_KEY],
      expect:
        'Once open, Down Arrow moves focus (or aria-activedescendant) through the menu items, so every item can be reached.',
    },
    {
      keys: [MENU_CLOSE_KEY],
      expect: 'Escape closes the menu and puts focus back on the menu button.',
    },
    {
      keys: [...MENU_CHECK_KEYS],
      expect:
        'On an unchecked menuitemcheckbox or menuitemradio, Space (or Enter) changes aria-checked together with the check mark. A mark that changes while aria-checked stays the same is a violation. Menubar items that open a submenu are tested as menu buttons.',
    },
  ],
};

export const MENUBAR_CONTRACT: KeyboardContract = {
  kind: 'menubar',
  title: 'Menu bar',
  roles: ['menubar', 'menuitem'],
  apg: 'https://www.w3.org/WAI/ARIA/apg/patterns/menubar/',
  ruleIds: [menuKeyboardRule.id],
  checks: [
    {
      keys: ['Tab'],
      expect: 'Tab reaches the menu bar.',
    },
    {
      keys: [...HORIZONTAL_KEYS],
      expect:
        'Every top-level item can be reached: either it is in the Tab sequence or the arrow keys move focus to it.',
    },
    {
      keys: [...VERTICAL_KEYS],
      expect: 'Used instead of Right/Left when the menu bar has aria-orientation="vertical".',
    },
  ],
};
