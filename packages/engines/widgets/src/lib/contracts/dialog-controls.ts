import {
  controlRole,
  dialogControlsKeyboardRule,
  evaluateDialogControls,
  type DialogControl,
} from '../../rules/dialog-controls-keyboard.js';
import type { Driver } from '../driver.js';
import { PressGuard } from '../safety.js';
import type { KeyboardContract, Problem, Widget } from '../types.js';

/** Dialogs and lightboxes often open after a transition: wait this long before reading them. */
export const OPEN_WAIT_MS = 200;
/** Controls read per dialog: enough for a toolbar and a form, bounded on large dialogs. */
const MAX_CONTROLS = 20;
/** Tab presses per walk: twice round the controls, at most this many. */
const MAX_WALK = 40;

interface ControlsRead {
  open: boolean;
  controls: Array<{ selector: string; name: string }>;
  /** The control focus is on (or inside), if any. */
  focused: string | null;
  /** Images and text shown in the dialog, to tell whether an arrow key changed the item. */
  item: string;
}

/** Runs in the page: the dialog's shown controls and where focus is. Self-contained. */
function readControls(arg: { dialog: string; max: number }): ControlsRead {
  const h = window.__clearA11y!;
  const dialog = document.querySelector(arg.dialog);
  const empty = { open: false, controls: [], focused: null, item: '' };
  if (!dialog) return empty;
  const shown = (el: Element) => h.isVisible(el) && !el.closest('[hidden], [inert]');
  const isDialogEl = dialog.tagName.toLowerCase() === 'dialog';
  const open = (!isDialogEl || (dialog as HTMLDialogElement).open) && shown(dialog);
  if (!open) return empty;
  const NATIVE =
    'button, a[href], input:not([type="hidden"]):not([type="radio"]), select, textarea, summary';
  const ROLES =
    '[role~="button"], [role~="link"], [role~="checkbox"], [role~="switch"], [role~="slider"], [role~="spinbutton"], [role~="combobox"], [role~="textbox"]';
  // Members of these widgets use a roving tabindex: only one of them is in the Tab order.
  const ROVING =
    '[role~="tablist"], [role~="listbox"], [role~="menu"], [role~="menubar"], [role~="radiogroup"], [role~="grid"], [role~="tree"], [role~="treegrid"], [role~="toolbar"]';
  const candidates = Array.from(dialog.querySelectorAll(`${NATIVE}, ${ROLES}`)).filter((el) => {
    if (!shown(el)) return false;
    if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true')
      return false;
    // A role with no tabindex can't take focus at all: keyboard/click-not-focusable's case.
    if (!el.matches(NATIVE) && !el.hasAttribute('tabindex')) return false;
    if ((el as HTMLElement).tabIndex < 0 && el.parentElement?.closest(ROVING)) return false;
    return true;
  });
  const outermost = candidates.filter(
    (el) => !candidates.some((other) => other !== el && other.contains(el)),
  );
  const nameOf = (el: Element): string => {
    const labelledby = (el.getAttribute('aria-labelledby') ?? '')
      .split(/\s+/)
      .filter(Boolean)
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ');
    const img = el.querySelector('img[alt]')?.getAttribute('alt') ?? '';
    return (
      el.getAttribute('aria-label') ||
      labelledby ||
      el.textContent ||
      el.getAttribute('title') ||
      img ||
      (el as HTMLInputElement).value ||
      ''
    )
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
  };
  const controls = outermost.slice(0, arg.max);
  const active = document.activeElement;
  const focusedEl = active ? controls.find((c) => c === active || c.contains(active)) : undefined;
  const item = [
    ...Array.from(dialog.querySelectorAll('img'))
      .filter(shown)
      .map((i) => i.currentSrc || i.getAttribute('src') || ''),
    (dialog.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 300),
  ].join('|');
  return {
    open,
    controls: controls.map((c) => ({ selector: h.selector(c), name: nameOf(c) })),
    focused: focusedEl ? h.selector(focusedEl) : null,
    item,
  };
}

/** Opens the dialog on a fresh page the same way each time; returns its container, or null. */
export type DialogOpener = () => Promise<string | null>;

/**
 * Walks an open dialog with Tab, then (if Tab missed controls) Shift+Tab, each from a fresh
 * opening, and records the controls that took focus. For a missed close control it presses
 * Escape once; for missed previous/next controls, Right and Left Arrow. Returns the problems
 * widgets/dialog-controls-keyboard reports.
 */
export async function checkDialogControls(
  drv: Driver,
  open: DialogOpener,
  trigger: string,
): Promise<Problem[]> {
  const dialog = await open();
  if (!dialog) return [];
  const arg = { dialog, max: MAX_CONTROLS };
  const first = await drv.evaluate(readControls, arg);
  if (!first.open || first.controls.length === 0) return [];
  const controls: DialogControl[] = first.controls.map((c) => ({
    ...c,
    role: controlRole(c.name),
  }));
  const reached = new Set<string>();
  const missing = () => controls.filter((c) => !reached.has(c.selector));
  const presses = Math.min(controls.length * 2 + 2, MAX_WALK);

  const walk = async (key: 'Tab' | 'Shift+Tab', fresh: boolean): Promise<void> => {
    if (fresh && !(await open())) return;
    const start = await drv.evaluate(readControls, arg);
    if (start.focused) reached.add(start.focused);
    for (let i = 0; i < presses && missing().length; i++) {
      await drv.press(key);
      const r = await drv.evaluate(readControls, arg);
      if (!r.open) break;
      if (r.focused) reached.add(r.focused);
    }
  };
  await walk('Tab', false);
  if (missing().length) await walk('Shift+Tab', true);

  const left = missing();
  let escapeCloses: boolean | null = null;
  if (left.some((c) => c.role === 'close') && (await open())) {
    await drv.press('Escape');
    escapeCloses = !(await drv.evaluate(readControls, arg)).open;
  }
  let arrowsMove: boolean | null = null;
  if (left.some((c) => c.role === 'previous' || c.role === 'next') && (await open())) {
    arrowsMove = false;
    for (const key of ['ArrowRight', 'ArrowLeft']) {
      const before = await drv.evaluate(readControls, arg);
      await drv.press(key);
      const after = await drv.evaluate(readControls, arg);
      if (after.open && after.item !== before.item) {
        arrowsMove = true;
        break;
      }
    }
  }
  return evaluateDialogControls({
    dialog,
    trigger,
    controls,
    reached: [...reached],
    escapeCloses,
    arrowsMove,
  });
}

/** Runs in the page: large fixed or absolute layers that are shown (a lightbox and its backdrop). */
function largeLayers(): string[] {
  const h = window.__clearA11y!;
  const MAX_ELEMENTS = 4_000;
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  const out: string[] = [];
  const all = document.body ? document.body.querySelectorAll('*') : [];
  for (let i = 0; i < all.length && i < MAX_ELEMENTS; i++) {
    const el = all[i]!;
    const style = getComputedStyle(el);
    if (style.position !== 'fixed' && style.position !== 'absolute') continue;
    const r = el.getBoundingClientRect();
    const w = Math.min(r.right, vw) - Math.max(r.left, 0);
    const hgt = Math.min(r.bottom, vh) - Math.max(r.top, 0);
    if (w <= 0 || hgt <= 0 || w * hgt < 0.1 * vw * vh) continue;
    if (!h.isVisible(el)) continue;
    out.push(h.selector(el));
  }
  return out;
}

/**
 * Runs in the page: the layer that appeared since `before` and holds the most controls (the
 * smallest such layer, so a lightbox box wins over its backdrop when both hold them).
 */
function findOverlay(before: string[]): string | null {
  const h = window.__clearA11y!;
  const MAX_ELEMENTS = 4_000;
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  const seen = new Set(before);
  const CONTROLS = 'button, a[href], input, select, textarea, [tabindex], [role~="button"]';
  let best: { selector: string; controls: number; area: number } | null = null;
  const all = document.body ? document.body.querySelectorAll('*') : [];
  for (let i = 0; i < all.length && i < MAX_ELEMENTS; i++) {
    const el = all[i]!;
    const style = getComputedStyle(el);
    if (style.position !== 'fixed' && style.position !== 'absolute') continue;
    const r = el.getBoundingClientRect();
    const w = Math.min(r.right, vw) - Math.max(r.left, 0);
    const hgt = Math.min(r.bottom, vh) - Math.max(r.top, 0);
    const area = w * hgt;
    if (w <= 0 || hgt <= 0 || area < 0.1 * vw * vh || !h.isVisible(el)) continue;
    const selector = h.selector(el);
    if (seen.has(selector)) continue;
    const controls = el.querySelectorAll(CONTROLS).length;
    if (
      !best ||
      controls > best.controls ||
      (controls === best.controls && controls > 0 && area < best.area)
    )
      best = { selector, controls, area };
  }
  return best && best.controls > 0 ? best.selector : null;
}

/** A link or button that opens a lightbox, as its markup suggests. */
export interface RawLightbox {
  trigger: string;
  visible: boolean;
  /** Gallery the trigger belongs to (its data attribute value, else its list): one per gallery. */
  group: string;
}

/** Pure: one trigger per gallery, shown ones only. */
export function classifyLightboxes(raw: readonly RawLightbox[]): Widget[] {
  const groups = new Set<string>();
  const out: Widget[] = [];
  for (const l of raw) {
    if (!l.visible || groups.has(l.group)) continue;
    groups.add(l.group);
    out.push({ kind: 'lightbox', selector: l.trigger, trigger: l.trigger });
  }
  return out;
}

/** Runs in the page (needs `window.__clearA11y`). Self-contained: no closures over module scope. */
export function collectLightboxes(): RawLightbox[] {
  const h = window.__clearA11y!;
  const MAX = 30;
  const IMAGE = /\.(?:jpe?g|png|gif|webp|avif)(?:[?#]|$)/i;
  const MARKUP =
    '[data-lightbox], [data-fancybox], [data-glightbox], [data-gallery], [data-toggle="lightbox"], [data-bs-toggle="lightbox"], [data-pswp-width], [data-lg-size], .glightbox, .lightbox, .fancybox';
  const found = new Set<Element>();
  for (const el of Array.from(document.querySelectorAll(`a[href], button`))) {
    if (found.size >= MAX) break;
    const byMarkup = el.matches(MARKUP);
    const byImage =
      el.tagName.toLowerCase() === 'a' &&
      IMAGE.test(el.getAttribute('href') ?? '') &&
      !!el.querySelector('img');
    if (!byMarkup && !byImage) continue;
    // Triggers linked to a declared dialog are tested with the dialog contract.
    if (el.hasAttribute('aria-controls') || el.getAttribute('aria-haspopup') === 'dialog') continue;
    found.add(el);
  }
  return Array.from(found).map((el) => {
    const data =
      el.getAttribute('data-lightbox') ??
      el.getAttribute('data-fancybox') ??
      el.getAttribute('data-gallery') ??
      el.getAttribute('data-glightbox');
    const list = el.closest('ul, ol, figure, section, [class*="gallery"]') ?? el.parentElement;
    return {
      trigger: h.selector(el),
      visible: h.isVisible(el),
      group: data ? `data:${data}` : list ? h.selector(list) : h.selector(el),
    };
  });
}

/**
 * Lightbox: opens it from its trigger with Enter (a click if Enter doesn't), under the press
 * guard (the trigger is usually a link to the full-size image), finds the layer that appeared and
 * checks its controls. Focus moved in, kept in and returned, and Escape, are engine-keyboard's
 * overlay rules; only the controls are checked here.
 */
export async function runLightbox(drv: Driver, widget: Widget): Promise<Problem[]> {
  const guard = await PressGuard.install(drv);
  try {
    const opener =
      (how: 'Enter' | 'click'): DialogOpener =>
      async () => {
        await guard.fresh();
        const before = await drv.evaluate(largeLayers, undefined);
        if (how === 'click') {
          if (!(await drv.click(widget.selector))) return null;
        } else {
          await drv.focus(widget.selector);
          await drv.press('Enter');
        }
        await drv.page.waitForTimeout(OPEN_WAIT_MS);
        return drv.evaluate(findOverlay, before);
      };
    let open = opener('Enter');
    if (!(await open())) {
      open = opener('click');
      if (!(await open())) return [];
    }
    return await checkDialogControls(drv, open, widget.selector);
  } finally {
    await guard.dispose();
  }
}

const WALK_KEYS = ['Tab', 'Shift+Tab'];

export const LIGHTBOX_CONTRACT: KeyboardContract = {
  kind: 'lightbox',
  title: 'Lightbox (image viewer)',
  roles: [
    'a link to an image file that wraps an <img>',
    'data-lightbox, data-fancybox, data-glightbox, data-gallery, data-toggle="lightbox", data-pswp-width or data-lg-size',
    'class glightbox, lightbox or fancybox',
  ],
  apg: 'https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/',
  ruleIds: [dialogControlsKeyboardRule.id, 'keyboard/overlay-focus-not-moved'],
  checks: [
    {
      keys: ['Enter', 'click'],
      expect:
        'Enter on the trigger (a click if Enter does nothing) opens a layer over the page. Requests other than GET are blocked and navigations are stopped while testing.',
    },
    {
      keys: WALK_KEYS,
      expect:
        'Tab or Shift+Tab reaches every button, link and field shown in the open lightbox: close, previous, next and the rest.',
    },
    {
      keys: ['Escape', 'ArrowRight', 'ArrowLeft'],
      expect:
        'A close control Tab skips is reported for review when Escape closes the lightbox; previous and next controls Tab skips are fine when the arrow keys change the image.',
    },
  ],
};

/** The dialog contract's extra check, listed with DIALOG_CONTRACT's. */
export const DIALOG_CONTROLS_CHECK = {
  keys: WALK_KEYS,
  expect:
    'Once the dialog is open, Tab or Shift+Tab reaches every button, link and field shown in it (a close control Tab skips is reported for review when Escape closes the dialog).',
};
