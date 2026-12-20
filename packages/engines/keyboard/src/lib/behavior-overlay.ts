/**
 * Overlays recognized by what they do, not by their markup (#132). A lightbox built from a plain
 * `<div>` has no `role="dialog"`, so neither the state explorer nor `findOverlay` sees it. The
 * keyboard engine presses Enter on likely triggers and looks for content that appears on top of
 * the page. Pure decisions only; the browser side is in `overlay-probe.ts`.
 */

/**
 * Least share of the viewport a `position: fixed` element must cover to count as an overlay.
 * Below it are toasts and snackbars (a 344 x 48 px snackbar is 1.6% of 1280 x 800), back-to-top
 * buttons and chat bubbles. A small lightbox (400 px wide, a few lines of text) is 4 to 6%, so a
 * "most of the viewport" threshold would miss every lightbox that has no backdrop.
 */
export const MIN_FIXED_COVERAGE = 0.03;
/**
 * Least share for a `position: absolute` element. Dropdowns and in-page popups are placed next to
 * their trigger with `absolute`, so only a layer that covers most of the viewport counts.
 */
export const MIN_ABSOLUTE_COVERAGE = 0.5;
/** Wait after the press before reading: overlays often move focus in a timeout or transition. */
export const OVERLAY_OPEN_WAIT_MS = 200;

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Share of the viewport (0..1) that the part of `rect` on screen covers. Pure. */
export function viewportCoverage(rect: Box, viewport: { width: number; height: number }): number {
  const area = viewport.width * viewport.height;
  if (area <= 0) return 0;
  const w = Math.max(0, Math.min(rect.x + rect.width, viewport.width) - Math.max(rect.x, 0));
  const h = Math.max(0, Math.min(rect.y + rect.height, viewport.height) - Math.max(rect.y, 0));
  return (w * h) / area;
}

/** What the page shows after a trigger was pressed: one element that became visible. */
export interface RevealedFacts {
  /** Computed `position` of the element. */
  position: string;
  /** Viewport rect. */
  rect: Box;
  viewport: { width: number; height: number };
  /** The element (or something inside it) is what the page shows at the centre of its visible part. */
  onTop: boolean;
  /** Holds text or a control. */
  hasContent: boolean;
  /**
   * Is, contains or sits inside a declared overlay (`<dialog>`, `role=dialog/alertdialog`,
   * `aria-modal`, `role=menu/listbox`, `[popover]`). The state explorer opens those as their own
   * states and the overlay checks run there: reporting them here too would find them twice.
   */
  declared: boolean;
  /** A live region or tooltip (`role=status/alert/log/tooltip`, `aria-live`): a message, not an overlay. */
  liveRegion: boolean;
  /** Contains the trigger: the page around the control changed (a header that became fixed). */
  containsTrigger: boolean;
}

/** Is this revealed element an overlay that floats over the page? Pure. */
export function isBehaviorOverlay(f: RevealedFacts): boolean {
  if (f.declared || f.liveRegion || f.containsTrigger || !f.hasContent || !f.onTop) return false;
  const coverage = viewportCoverage(f.rect, f.viewport);
  if (f.position === 'fixed') return coverage >= MIN_FIXED_COVERAGE;
  if (f.position === 'absolute') return coverage >= MIN_ABSOLUTE_COVERAGE;
  return false;
}

/** A Tab stop the probe might press, as read from the page. */
export interface TriggerFacts {
  tag: string;
  role: string;
  /** `type` of a button or input ('' otherwise). */
  type: string;
  /** Raw `href` attribute of a link (null when it has none). */
  href: string | null;
  /** Belongs to a form. */
  inForm: boolean;
  disabled: boolean;
  /** Has `aria-expanded` (any value). */
  expanded: boolean;
  /** Has `aria-pressed`. */
  pressed: boolean;
  /** Has `aria-checked`. */
  checked: boolean;
  /** Has `popovertarget`. */
  popovertarget: boolean;
  /** `aria-haspopup` value ('' when absent). */
  haspopup: string;
  /** Accessible name (approximate). */
  name: string;
  /** The link's `#fragment` names a hidden overlay candidate. */
  targetsCandidate: boolean;
}

/**
 * Names of controls the probe never presses: the list engine-states uses for its explorer
 * (`DESTRUCTIVE_NAME`), repeated here because engines don't import each other.
 */
const DESTRUCTIVE_NAME =
  /\b(delete|remove|erase|destroy|deactivate|close\s+account|log\s*-?\s*out|sign\s*-?\s*out|buy|pay|purchase|checkout|check\s+out|place\s+order|order\s+now|subscribe\s+now|unsubscribe|cancel\s+(my\s+)?(account|subscription|order|membership)|reset|transfer|send\s+money|donate)\b/i;

/**
 * Names of controls that record a choice the site keeps (consent banners, theme, language and
 * currency switches, dismissals). Pressing them changes cookies or storage that later pages and
 * states would see, and they don't open overlays.
 */
const SETTING_NAME =
  /\b(accept|reject|agree|consent|allow\s+all|deny|decline|dismiss|got\s+it|dark|light\s+mode|theme|language|currency|region|country)\b/i;

/**
 * True when a control's name says pressing it could change data or a setting the site keeps
 * (`DESTRUCTIVE_NAME`, `SETTING_NAME`). Pure.
 */
export function unsafeToPress(name: string): boolean {
  const n = name.replace(/\s+/g, ' ');
  return DESTRUCTIVE_NAME.test(n) || SETTING_NAME.test(n);
}

/** Roles of controls that toggle or select, where pressing Enter changes a setting. */
const NOT_TRIGGER_ROLES = new Set([
  'switch',
  'checkbox',
  'radio',
  'tab',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'link',
]);

/**
 * May the probe press this Tab stop with Enter? Only controls that run a script in the page and
 * can't submit a form or leave it: links that go nowhere (`#`, empty, `javascript:`) or to the
 * hidden overlay itself, buttons that can't submit, and `role=button`. Disclosure, toggle and
 * popover controls are left out: focus correctly stays on them, and the state explorer opens them.
 * So are destructive names and controls that record a setting (consent, theme, language).
 * Pure.
 */
export function isProbeTrigger(t: TriggerFacts): boolean {
  if (t.disabled || t.expanded || t.pressed || t.checked || t.popovertarget) return false;
  if (t.haspopup !== '' && t.haspopup !== 'false' && t.haspopup !== 'dialog') return false;
  if (NOT_TRIGGER_ROLES.has(t.role)) return false;
  const name = t.name.replace(/\s+/g, ' ');
  if (DESTRUCTIVE_NAME.test(name) || SETTING_NAME.test(name)) return false;
  if (t.tag === 'a') {
    if (t.href === null) return t.role === 'button';
    const href = t.href.trim();
    if (href === '' || href === '#' || href === '#!' || /^javascript:/i.test(href)) return true;
    return href.startsWith('#') && t.targetsCandidate;
  }
  if (t.tag === 'button') return t.type === 'button' || (t.type === 'submit' && !t.inForm);
  if (t.tag === 'input') return t.type === 'button';
  return t.role === 'button';
}

/** Links to a hidden overlay first, then Tab order. Pure. */
export function orderTriggers<T extends { targetsCandidate: boolean }>(list: readonly T[]): T[] {
  return [...list.filter((t) => t.targetsCandidate), ...list.filter((t) => !t.targetsCandidate)];
}
