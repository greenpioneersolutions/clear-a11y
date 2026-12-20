import {
  activationVerdict,
  CUSTOM_CONTROL_ROLES,
  customControlKeyboardRule,
} from '../../rules/custom-control-keyboard.js';
import type { Driver } from '../driver.js';
import { isDestructiveName, PressGuard } from '../safety.js';
import type { KeyboardContract, Problem, Widget } from '../types.js';

/** What the page tells us about one focusable element that may be a custom control. */
export interface RawControl {
  selector: string;
  tag: string;
  /** First token of the explicit `role` attribute, lower case. */
  role: string | null;
  /** An `<a>` or `<area>` with an `href`. */
  href: boolean;
  /** `target` of a link, lower case ("" when absent). */
  linkTarget: string;
  /** In the Tab sequence: `tabIndex >= 0`. */
  tabbable: boolean;
  visible: boolean;
  /** `disabled` or `aria-disabled="true"`. */
  disabled: boolean;
  /** Inside a composite widget (tablist, menu, listbox, grid, tree...), which has its own contract. */
  inComposite: boolean;
  /** Has `aria-expanded` (a disclosure) or a popup other than a dialog (a menu button). */
  ownContract: boolean;
  /** Computed `cursor: pointer`. */
  pointer: boolean;
  /** Has an inline `onclick` attribute. */
  onclick: boolean;
  /** Inside an editable region or hidden from assistive technology. */
  excluded: boolean;
  /**
   * Holds a link, button or other focusable element: a click may land on that instead, which the
   * keyboard reaches on its own.
   */
  nested: boolean;
  name: string;
}

/** Native controls already handle Enter and Space (an `<a href>` only counts with a widget role). */
const NATIVE = new Set(['button', 'input', 'select', 'textarea', 'summary', 'option', 'iframe']);

/**
 * Pure: which focusable elements to test as custom controls. A non-native element with a control
 * role (button, link, checkbox, switch, tab, menu item), a link given `role="button"` (or another
 * control role), or a focusable element with no role that looks clickable (pointer cursor or an
 * `onclick` attribute). Elements other contracts drive (inside composite widgets, with
 * `aria-expanded` or a menu popup), disabled ones, and ones with destructive names are left out.
 * Elements with a role come first.
 */
export function classifyCustomControls(raw: readonly RawControl[]): Widget[] {
  const out: Array<Widget & { rank: number }> = [];
  for (const e of raw) {
    if (
      !e.visible ||
      !e.tabbable ||
      e.disabled ||
      e.inComposite ||
      e.ownContract ||
      e.excluded ||
      e.nested
    )
      continue;
    if (NATIVE.has(e.tag)) continue;
    if (isDestructiveName(e.name)) continue;
    const link = e.href;
    // A link opening another window or frame: the click would leave this page's context.
    if (link && e.linkTarget !== '' && e.linkTarget !== '_self') continue;
    if (e.role !== null) {
      if (!CUSTOM_CONTROL_ROLES.has(e.role)) continue;
      // A link with role="link" is just a link.
      if (link && e.role === 'link') continue;
      out.push({
        kind: 'custom-control',
        selector: e.selector,
        role: e.role,
        ...(link ? { link: true } : {}),
        rank: 0,
      });
    } else if (!link && (e.pointer || e.onclick)) {
      out.push({ kind: 'custom-control', selector: e.selector, rank: 1 });
    }
  }
  return out.sort((a, b) => a.rank - b.rank).map(({ rank: _rank, ...w }) => w);
}

/** Runs in the page (needs `window.__clearA11y`). Self-contained: no closures over module scope. */
export function collectCustomControls(): RawControl[] {
  const h = window.__clearA11y!;
  const COMPOSITE =
    '[role~="tablist"], [role~="menu"], [role~="menubar"], [role~="listbox"], [role~="grid"], [role~="treegrid"], [role~="tree"], [role~="radiogroup"], [role~="combobox"], [role~="toolbar"]';
  const out: RawControl[] = [];
  for (const el of Array.from(document.querySelectorAll('[role], [tabindex], [onclick]'))) {
    if (!(el instanceof HTMLElement) || out.length >= 300) continue;
    const role = el.getAttribute('role')?.trim().split(/\s+/)[0]?.toLowerCase() || null;
    const popup = (el.getAttribute('aria-haspopup') ?? '').trim().toLowerCase();
    const tag = el.tagName.toLowerCase();
    out.push({
      selector: h.selector(el),
      tag,
      role,
      href: (tag === 'a' || tag === 'area') && el.hasAttribute('href'),
      linkTarget: (el.getAttribute('target') ?? '').trim().toLowerCase(),
      tabbable: el.tabIndex >= 0,
      visible: h.isVisible(el),
      disabled:
        (el as HTMLButtonElement).disabled === true ||
        !!el.closest('[aria-disabled="true"], fieldset[disabled]'),
      inComposite: !!el.parentElement?.closest(COMPOSITE),
      ownContract:
        el.hasAttribute('aria-expanded') ||
        (popup !== '' && popup !== 'false' && popup !== 'dialog'),
      pointer: getComputedStyle(el).cursor === 'pointer',
      onclick: el.hasAttribute('onclick'),
      excluded: el.isContentEditable || !!el.closest('[aria-hidden="true"], [inert]'),
      nested: Array.from(
        el.querySelectorAll(
          'a[href], button, input, select, textarea, summary, iframe, [tabindex], [contenteditable]',
        ),
      ).some((n) => n instanceof HTMLElement && n.tabIndex >= 0),
      name: (el.getAttribute('aria-label') || el.innerText || el.getAttribute('title') || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 120),
    });
  }
  return out;
}

/** A picture of what a user could notice, read before and after an action. */
interface Snapshot {
  /** Hash and length of the page's rendered text. */
  text: string;
  /** Rendered elements outside the control (a ripple inside it is not a change). */
  rendered: number;
  /** The control's ARIA state and its own rendered text. */
  state: string;
  url: string;
  focus: string | null;
  opened: number;
}

/** Runs in the page. */
function readSnapshot(selector: string): Snapshot | null {
  const h = window.__clearA11y!;
  const el = h.query(selector);
  if (!el || !document.body) return null;
  const text = document.body.innerText;
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) | 0;
  let rendered = 0;
  for (const n of Array.from(document.body.querySelectorAll('*'))) {
    if (!el.contains(n) && n.getClientRects().length > 0) rendered++;
  }
  const state = [
    'aria-pressed',
    'aria-checked',
    'aria-selected',
    'aria-current',
    'aria-valuenow',
    'value',
  ]
    .map((a) => `${a}=${el.getAttribute(a) ?? ''}`)
    .join(';');
  const active = h.deepActive();
  return {
    text: `${hash}:${text.length}`,
    rendered,
    state: `${state};${(el as HTMLElement).innerText ?? ''}`,
    url: location.href,
    focus: active ? h.selector(active) : null,
    opened: window.__ca11yWidgetsOpened ?? 0,
  };
}

const same = (a: Snapshot, b: Snapshot) =>
  a.text === b.text &&
  a.rendered === b.rendered &&
  a.state === b.state &&
  a.url === b.url &&
  a.focus === b.focus &&
  a.opened === b.opened;

/** Extra wait after each action, on top of the driver's settle time, for scripts that render late. */
const AFTER_MS = 150;

type Action = 'click' | 'Enter' | 'Space';

/**
 * One action on a fresh load: focus the control and put the mouse over it (so focus and hover
 * effects happen before the first reading), read the page, act, read it again. Returns whether
 * anything changed, or null when the page changes on its own (a carousel, a clock) or the
 * control went away, so the comparison would mean nothing.
 */
async function tryAction(
  drv: Driver,
  guard: PressGuard,
  selector: string,
  action: Action,
): Promise<boolean | null> {
  await guard.fresh();
  await drv.focus(selector);
  await drv.hover(selector);
  const before = await drv.evaluate(readSnapshot, selector);
  await drv.page.waitForTimeout(AFTER_MS);
  const still = await drv.evaluate(readSnapshot, selector);
  if (!before || !still || !same(before, still)) return null;
  // A key press only means something when it goes to the control.
  if (action !== 'click' && before.focus !== selector) return null;
  const navigations = guard.navigations;
  try {
    if (action === 'click') {
      if (!(await drv.click(selector))) return null;
    } else {
      await drv.press(action);
    }
  } catch {
    // The driver saw the address change (history.pushState to another path): that is a change.
    return true;
  }
  await drv.page.waitForTimeout(AFTER_MS);
  if (guard.navigations > navigations) return true;
  const after = await drv.evaluate(readSnapshot, selector);
  // The control is gone after the action (a dismiss button that removes its banner): a change.
  if (!after) return true;
  return !same(before, after);
}

/**
 * APG button (and link, checkbox, switch) keyboard contract for custom controls: click, Enter and
 * Space, each on a fresh page under the press guard, then `activationVerdict`. Enter and Space are
 * skipped when the click changes nothing, since there is nothing to compare.
 */
export async function runCustomControl(drv: Driver, widget: Widget): Promise<Problem[]> {
  const guard = await PressGuard.install(drv);
  try {
    const click = await tryAction(drv, guard, widget.selector, 'click');
    if (!click) return [];
    const enter = await tryAction(drv, guard, widget.selector, 'Enter');
    const space = await tryAction(drv, guard, widget.selector, 'Space');
    if (enter === null || space === null) return [];
    return activationVerdict({
      selector: widget.selector,
      role: widget.role ?? null,
      ...(widget.link ? { link: true } : {}),
      click,
      enter,
      space,
    });
  } finally {
    await guard.dispose();
  }
}

export const CUSTOM_CONTROL_CONTRACT: KeyboardContract = {
  kind: 'custom-control',
  title: 'Custom control (button, link, checkbox or switch built from other elements)',
  roles: [
    '[role="button"]',
    '[role="link"]',
    '[role="checkbox"]',
    '[role="switch"]',
    '[role="tab"] (outside a tablist)',
    '[role="menuitem"] (outside a menu)',
    'a[href][role="button"]',
    '[tabindex="0"] with a pointer cursor and no role',
  ],
  apg: 'https://www.w3.org/WAI/ARIA/apg/patterns/button/',
  ruleIds: [customControlKeyboardRule.id],
  checks: [
    {
      keys: ['click', 'Enter', 'Space'],
      expect:
        'If a click changes the page (content, ARIA state, the address or focus), Enter or Space changes it too. Each action runs on a fresh page; requests other than GET are blocked and navigations are stopped.',
    },
    {
      keys: ['Enter', 'Space'],
      expect:
        'A custom button, tab or menu item works with both Enter and Space, a custom link with Enter, a custom checkbox or switch with Space (a missing key is reported for review).',
    },
  ],
};
