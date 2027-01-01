import {
  disclosureKeyboardRule,
  evaluateDisclosure,
  type DisclosureState,
} from '../../rules/disclosure-keyboard.js';
import {
  evaluateNavMenu,
  NAV_OPEN_KEYS,
  navMenuKeyboardRule,
  type NavFocusAfter,
  type NavLink,
  type NavOpen,
  type NavWalk,
} from '../../rules/nav-menu-keyboard.js';
import type { Driver } from '../driver.js';
import { PressGuard } from '../safety.js';
import type { KeyboardContract, Problem, Step, Widget } from '../types.js';

/** A navigation trigger and the submenu it opens, as the page's structure suggests. */
export interface RawNavMenu {
  trigger: string;
  submenu: string;
  triggerVisible: boolean;
  /** The submenu is not shown at load. */
  submenuHidden: boolean;
  /** Links (`a[href]`) in the submenu. */
  links: number;
}

/** Submenus driven per page are bounded by `maxPerKind`; links read per submenu by this. */
export const MAX_NAV_LINKS = 8;
/** Tab presses past the submenu's link count before a walk gives up. */
const EXTRA_TABS = 4;

/** Pure: the navigation submenus worth driving (trigger shown, submenu hidden, two links or more). */
export function classifyNavMenus(raw: readonly RawNavMenu[]): Widget[] {
  const seen = new Set<string>();
  const out: Widget[] = [];
  for (const m of raw) {
    if (!m.triggerVisible || !m.submenuHidden || m.links < 2 || seen.has(m.trigger)) continue;
    seen.add(m.trigger);
    out.push({ kind: 'nav-menu', selector: m.trigger, related: m.submenu });
  }
  return out;
}

/** Runs in the page (needs `window.__clearA11y`). Self-contained: no closures over module scope. */
export function collectNavMenus(): RawNavMenu[] {
  const h = window.__clearA11y!;
  const MAX_TRIGGERS = 60;
  const NOT_NAV_POPUPS = new Set(['listbox', 'tree', 'grid', 'dialog']);
  const roleOf = (el: Element | null): string =>
    el?.getAttribute('role')?.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  const shown = (el: Element) => h.isVisible(el) && !el.closest('[hidden]');
  const out: RawNavMenu[] = [];
  const navs = Array.from(document.querySelectorAll('nav, [role~="navigation"]')).slice(0, 20);
  const triggers = new Set<Element>();
  for (const nav of navs) {
    for (const t of Array.from(
      nav.querySelectorAll(
        'button[aria-expanded], a[aria-expanded], [role~="button"][aria-expanded], button[aria-haspopup], a[aria-haspopup]',
      ),
    )) {
      if (triggers.size >= MAX_TRIGGERS) break;
      triggers.add(t);
    }
  }
  for (const t of triggers) {
    // Real menus (role=menu, menubar) keep the menu contracts.
    if (t.closest('[role~="menu"], [role~="menubar"]')) continue;
    const popup = (t.getAttribute('aria-haspopup') ?? '').trim().toLowerCase();
    if (NOT_NAV_POPUPS.has(popup)) continue;
    let submenu: Element | null = null;
    for (const id of (t.getAttribute('aria-controls') ?? '').split(/\s+/).filter(Boolean)) {
      submenu = document.getElementById(id);
      if (submenu) break;
    }
    const hasLinks = (el: Element | null) => !!el && el.querySelectorAll('a[href]').length >= 2;
    if (!submenu && hasLinks(t.nextElementSibling)) submenu = t.nextElementSibling;
    if (!submenu) {
      const item = t.closest('li');
      submenu =
        Array.from(item?.children ?? []).find(
          (c) => c !== t && !c.contains(t) && /^(ul|ol|div|nav)$/i.test(c.tagName) && hasLinks(c),
        ) ?? null;
    }
    if (!submenu || submenu.contains(t) || roleOf(submenu) === 'menu') continue;
    out.push({
      trigger: h.selector(t),
      submenu: h.selector(submenu),
      triggerVisible: shown(t),
      submenuHidden: !shown(submenu),
      links: submenu.querySelectorAll('a[href]').length,
    });
  }
  return out;
}

interface NavRead {
  expanded: string | null;
  open: boolean;
  tabbable: boolean;
  /** The trigger is a link (`<a href>` with no widget role): Enter follows it, Space doesn't. */
  link: boolean;
  /** Shown submenu links, in DOM order. */
  links: NavLink[];
  /** The focused element is a link of the submenu, and is shown. */
  focusedLink: string | null;
  focus: NavFocusAfter;
}

/** Runs in the page: the trigger, its submenu and where focus is. */
function readNav(arg: { trigger: string; submenu: string; max: number }): NavRead | null {
  const h = window.__clearA11y!;
  const trigger = document.querySelector(arg.trigger) as HTMLElement | null;
  const submenu = document.querySelector(arg.submenu);
  if (!trigger || !submenu) return null;
  const shown = (el: Element) => h.isVisible(el) && !el.closest('[hidden]');
  const open = shown(submenu);
  const links = open
    ? Array.from(submenu.querySelectorAll('a[href]'))
        .filter(shown)
        .slice(0, arg.max)
        .map((a) => ({ selector: h.selector(a), tabbable: (a as HTMLElement).tabIndex >= 0 }))
    : [];
  const active = document.activeElement;
  let focus: NavFocusAfter = 'other';
  if (active === trigger) focus = 'trigger';
  else if (!active || active === document.body || active === document.documentElement)
    focus = 'body';
  else if (!shown(active)) focus = 'hidden';
  const focusedLink =
    active &&
    active !== trigger &&
    submenu.contains(active) &&
    active.matches('a[href]') &&
    shown(active)
      ? h.selector(active)
      : null;
  return {
    expanded: trigger.getAttribute('aria-expanded'),
    open,
    tabbable: trigger.tabIndex >= 0 && shown(trigger),
    link: trigger.matches('a[href]') && !trigger.hasAttribute('role'),
    links,
    focusedLink,
    focus,
  };
}

const toState = (r: NavRead): DisclosureState => ({ expanded: r.expanded, regionVisible: r.open });

/**
 * Fly-out navigation submenu (APG disclosure navigation menu). Under the press guard (the
 * trigger is often a link to a section page), each on a fresh page:
 *
 * 1. Enter, Space and a click on the trigger: the disclosure checks (click-only toggle,
 *    aria-expanded against the submenu), reported as widgets/disclosure-keyboard.
 * 2. How the keyboard opens the submenu: focus alone, else Enter, Space or Down Arrow.
 * 3. Opened that way, Tab (then Down Arrow, if Tab missed links) walks into it, recording the
 *    shown links that take focus and whether the submenu closed first.
 * 4. Opened again, focus on the first link reached, Escape: closed, and where focus went.
 */
export async function runNavMenu(drv: Driver, widget: Widget): Promise<Problem[]> {
  if (!widget.related) return [];
  const arg = { trigger: widget.selector, submenu: widget.related, max: MAX_NAV_LINKS };
  const guard = await PressGuard.install(drv);
  try {
    const initial = await drv.evaluate(readNav, arg);
    if (!initial || initial.open) return [];

    let opened: NavOpen | null = null;
    let links: NavLink[] = [];
    const after = {} as Record<'Enter' | 'Space' | 'click', DisclosureState>;
    for (const action of ['Enter', 'Space', 'click'] as const) {
      await guard.fresh();
      if (action === 'click') await drv.click(widget.selector);
      else {
        await drv.focus(widget.selector);
        const focused = await drv.evaluate(readNav, arg);
        if (focused?.open && !opened) {
          opened = 'focus';
          links = focused.links;
        }
        await drv.press(action);
      }
      const r = (await drv.evaluate(readNav, arg)) ?? initial;
      after[action] = toState(r);
      if (action !== 'click' && r.open && !opened) {
        opened = action;
        links = r.links;
      }
      if (!links.length && r.open) links = r.links;
    }
    // Space doesn't follow a link, so a link trigger that opens with Enter only is a link
    // behaving as links do, not a disclosure missing a key.
    const problems = evaluateDisclosure({
      button: widget.selector,
      region: widget.related,
      tabbable: initial.tabbable,
      initial: toState(initial),
      after,
    }).filter((p) => !(initial.link && p.tier === 'needs-review'));
    if (!opened) {
      await guard.fresh();
      await drv.focus(widget.selector);
      await drv.press('ArrowDown');
      const r = await drv.evaluate(readNav, arg);
      if (r?.open) {
        opened = 'ArrowDown';
        links = r.links;
      }
    }

    const openFresh = async (how: NavOpen): Promise<void> => {
      await guard.fresh();
      await drv.focus(widget.selector);
      if (how !== 'focus') await drv.press(how);
    };
    const walks: NavWalk[] = [];
    let escape: { closed: boolean; focus: NavFocusAfter } | null = null;
    if (opened && links.length) {
      const how = opened;
      const walkWith = async (key: 'Tab' | 'ArrowDown'): Promise<NavWalk> => {
        await openFresh(how);
        const steps: Step[] = [{ key: 'start', focused: await drv.focused(true) }];
        const reached: string[] = [];
        let closedEarly = false;
        for (let i = 0; i < links.length + EXTRA_TABS; i++) {
          steps.push({ key, focused: await drv.press(key) });
          const r = await drv.evaluate(readNav, arg);
          if (r?.focusedLink && !reached.includes(r.focusedLink)) reached.push(r.focusedLink);
          if (links.every((l) => reached.includes(l.selector))) break;
          if (!r?.open) {
            closedEarly = true;
            break;
          }
        }
        return { key, steps, reached, closedEarly };
      };
      const tab = await walkWith('Tab');
      walks.push(tab);
      if (links.some((l) => !tab.reached.includes(l.selector)))
        walks.push(await walkWith('ArrowDown'));

      const first = walks.find((w) => w.reached.length);
      if (first) {
        await openFresh(how);
        let before = await drv.evaluate(readNav, arg);
        for (let i = 1; i < first.steps.length && !before?.focusedLink; i++) {
          await drv.press(first.key);
          before = await drv.evaluate(readNav, arg);
        }
        if (before?.open && before.focusedLink) {
          await drv.press('Escape');
          const r = await drv.evaluate(readNav, arg);
          if (r) escape = { closed: !r.open, focus: r.focus };
        }
      }
    }
    problems.push(
      ...evaluateNavMenu({
        trigger: widget.selector,
        submenu: widget.related,
        opened,
        links,
        walks,
        escape,
      }),
    );
    return problems;
  } finally {
    await guard.dispose();
  }
}

export const NAV_MENU_CONTRACT: KeyboardContract = {
  kind: 'nav-menu',
  title: 'Navigation menu (fly-out submenus)',
  roles: [
    'nav button[aria-expanded]',
    'nav a[aria-expanded]',
    'nav a[aria-haspopup]',
    'a submenu of two or more links (aria-controls, the next element or a list in the same li), not role="menu"',
  ],
  apg: 'https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/',
  ruleIds: [navMenuKeyboardRule.id, disclosureKeyboardRule.id],
  checks: [
    {
      keys: ['Enter', 'Space', 'click'],
      expect:
        'If a click opens the submenu, Enter or Space opens it too, and aria-expanded says whether it is shown (the disclosure checks).',
    },
    {
      keys: [...NAV_OPEN_KEYS],
      expect:
        'The keyboard opens the submenu: focus alone (a menu that opens on focus), Enter, Space or Down Arrow. Submenus that open only on hover are left to keyboard/hover-link-unreachable.',
    },
    {
      keys: ['Tab', 'ArrowDown'],
      expect:
        'Once open, Tab (or Down Arrow) moves into the submenu and every shown link takes focus, with the submenu staying open until focus leaves it.',
    },
    {
      keys: ['Escape'],
      expect:
        'With focus on a submenu link, Escape closes the submenu and puts focus back on its button, not on the page or a hidden link (Escape that does nothing is reported by keyboard/escape-does-not-close).',
    },
  ],
};
