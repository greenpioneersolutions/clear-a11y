import {
  consentBannerKeyboardRule,
  evaluateConsentBanner,
} from '../../rules/consent-banner-keyboard.js';
import type { Driver } from '../driver.js';
import type { KeyboardContract, Problem, Step, Widget } from '../types.js';

/** Tab presses from the top of the page before the walk gives up. */
const MAX_TABS = 40;
/** Shift+Tab presses tried: a banner at the end of the page comes first backwards. */
const MAX_SHIFT_TABS = 3;

/** A cookie or consent banner shown at load, as its words and position suggest. */
export interface RawConsentBanner {
  root: string;
  visible: boolean;
  /** Fixed or sticky (it or an ancestor): it stays over the page. */
  pinned: boolean;
  /** Its text names cookies, consent, tracking or privacy choices. */
  consentWords: boolean;
  /** Controls with consent names (accept, reject, settings...). */
  choices: number;
  blocking: boolean;
}

/** Pure: banners that look like a consent prompt over the page (at most one per page is tested). */
export function classifyConsentBanners(raw: readonly RawConsentBanner[]): Widget[] {
  const banner = raw.find((b) => b.visible && b.pinned && b.consentWords && b.choices >= 1);
  return banner
    ? [{ kind: 'consent-banner', selector: banner.root, blocking: banner.blocking }]
    : [];
}

/** Runs in the page (needs `window.__clearA11y`). Self-contained: no closures over module scope. */
export function collectConsentBanners(): RawConsentBanner[] {
  const h = window.__clearA11y!;
  const MAX_ELEMENTS = 4_000;
  const MAX_TEXT = 3_000;
  const WORDS = /\b(?:cookies?|consent|gdpr|tracking|privacy (?:choices|settings|preferences))\b/i;
  const CHOICE =
    /^(?:accept|agree|allow|reject|decline|deny|refuse|ok|okay|got it|i understand|manage|customi[sz]e|settings|preferences|close)\b|\b(?:accept|reject|allow|decline|cookie settings|manage (?:cookies|preferences|choices))\b/i;
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  const pinnedOf = (el: Element): Element | null => {
    let top: Element | null = null;
    for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) {
      const pos = getComputedStyle(e).position;
      if (pos === 'fixed' || pos === 'sticky') top = e;
    }
    return top;
  };
  const roots = new Set<Element>();
  const all = document.body ? document.body.querySelectorAll('*') : [];
  for (let i = 0; i < all.length && i < MAX_ELEMENTS; i++) {
    const el = all[i]!;
    const pos = getComputedStyle(el).position;
    const dialog = /^(?:dialog|alertdialog|region)$/.test(
      (el.getAttribute('role') ?? '').trim().toLowerCase(),
    );
    if (pos !== 'fixed' && pos !== 'sticky' && !dialog) continue;
    const root = pinnedOf(el) ?? el;
    if (!Array.from(roots).some((r) => r.contains(root))) roots.add(root);
  }
  const out: RawConsentBanner[] = [];
  for (const root of roots) {
    const text = (root.textContent ?? '').slice(0, MAX_TEXT);
    if (!WORDS.test(text)) continue;
    const controls = Array.from(
      root.querySelectorAll(
        'button, a[href], [role~="button"], input[type="button"], input[type="submit"]',
      ),
    );
    const nameOf = (c: Element) =>
      (c.getAttribute('aria-label') || (c as HTMLInputElement).value || c.textContent || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80);
    const choices = controls.filter((c) => CHOICE.test(nameOf(c))).length;
    const r = root.getBoundingClientRect();
    const covers = (el: Element) => {
      const b = el.getBoundingClientRect();
      const w = Math.min(b.right, vw) - Math.max(b.left, 0);
      const hgt = Math.min(b.bottom, vh) - Math.max(b.top, 0);
      return w > 0 && hgt > 0 && w * hgt >= 0.9 * vw * vh;
    };
    // A backdrop: the banner itself, or a fixed sibling layer, covering the viewport.
    const backdrop =
      covers(root) ||
      Array.from(root.parentElement?.children ?? []).some(
        (s) =>
          s !== root && getComputedStyle(s).position === 'fixed' && h.isVisible(s) && covers(s),
      );
    const modal =
      root.getAttribute('aria-modal') === 'true' ||
      !!root.querySelector('[aria-modal="true"]') ||
      (root.tagName.toLowerCase() === 'dialog' &&
        (root as HTMLDialogElement).open &&
        root.matches(':modal'));
    out.push({
      root: h.selector(root),
      visible: h.isVisible(root) && r.width > 0 && r.height > 0,
      pinned:
        getComputedStyle(root).position === 'fixed' || getComputedStyle(root).position === 'sticky',
      consentWords: true,
      choices,
      blocking: backdrop || modal,
    });
  }
  return out;
}

/** Runs in the page: is focus in the banner, and is the banner still shown. */
function readFocusIn(banner: string): { inside: boolean; shown: boolean } {
  const h = window.__clearA11y!;
  const root = document.querySelector(banner);
  const active = document.activeElement;
  return {
    inside: !!root && !!active && active !== document.body && root.contains(active),
    shown: !!root && h.isVisible(root),
  };
}

/** Runs in the page: drops focus back to the start of the document. */
function toStart(): void {
  const active = document.activeElement as HTMLElement | null;
  if (active && active !== document.body) active.blur();
}

/**
 * Cookie or consent banner: from a fresh load with focus at the top, Tab (up to `MAX_TABS`) and,
 * on another fresh load, Shift+Tab (up to `MAX_SHIFT_TABS`), counting the presses until focus is
 * in the banner. Nothing is activated.
 */
export async function runConsentBanner(drv: Driver, widget: Widget): Promise<Problem[]> {
  const banner = widget.selector;
  const walk = async (key: 'Tab' | 'Shift+Tab', max: number) => {
    await drv.fresh();
    const start = await drv.evaluate(readFocusIn, banner);
    if (!start.shown) return { stops: null, steps: [] as Step[], shown: false };
    if (start.inside) return { stops: 0, steps: [] as Step[], shown: true };
    await drv.evaluate(toStart, undefined);
    const steps: Step[] = [];
    for (let i = 1; i <= max; i++) {
      steps.push({ key, focused: await drv.press(key) });
      const r = await drv.evaluate(readFocusIn, banner);
      if (!r.shown) return { stops: null, steps, shown: false };
      if (r.inside) return { stops: i, steps, shown: true };
    }
    return { stops: null, steps, shown: true };
  };
  const tab = await walk('Tab', MAX_TABS);
  // A banner that went away by itself (or on focus) can't be judged.
  if (!tab.shown) return [];
  const shift =
    tab.stops !== null && tab.stops <= 1 ? null : await walk('Shift+Tab', MAX_SHIFT_TABS);
  return evaluateConsentBanner({
    banner,
    blocking: widget.blocking ?? false,
    tabStops: tab.stops,
    shiftTabStops: shift?.stops ?? null,
    walked: MAX_TABS,
    steps: tab.steps,
  });
}

export const CONSENT_BANNER_CONTRACT: KeyboardContract = {
  kind: 'consent-banner',
  title: 'Cookie or consent banner',
  roles: [
    'a fixed or sticky element shown at load whose text names cookies, consent or tracking, with an Accept, Reject, Settings or similar control',
  ],
  apg: 'https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/',
  ruleIds: [consentBannerKeyboardRule.id, 'keyboard/focus-obscured'],
  checks: [
    {
      keys: ['Tab'],
      expect:
        'From the top of the page, Tab reaches the banner: first if it blocks the page (or focus starts in it), within a few stops otherwise.',
    },
    {
      keys: ['Shift+Tab'],
      expect:
        'A banner that does not block the page may sit at the end of it, where Shift+Tab from the top reaches it at once.',
    },
    {
      keys: [],
      expect:
        'A focused element the banner covers completely is reported by keyboard/focus-obscured (2.4.11).',
    },
  ],
};
