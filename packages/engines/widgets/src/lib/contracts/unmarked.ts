import {
  evaluateUnmarked,
  unmarkedWidgetKeyboardRule,
  type RevealResult,
  type UnmarkedKind,
} from '../../rules/unmarked-widget-keyboard.js';
import type { Driver } from '../driver.js';
import { PressGuard } from '../safety.js';
import type { KeyboardContract, Problem, RevealPair, Widget } from '../types.js';

/** A control and the hidden content it may show, as the page's structure suggests. */
export interface RawPair {
  trigger: string;
  region: string;
  /**
   * `target`: the control points at the content (`href="#id"`, `data-target`, `data-bs-target`
   * or `aria-controls`). `sibling`: the content is the control's next element.
   */
  relation: 'target' | 'sibling';
  /** For `target` pairs: the control's list (its parent, or the parent of its `<li>`). */
  list: string;
  /** The control's parent and grandparent (null at the top of the body). */
  parent: string;
  grandparent: string | null;
  /** Tag and classes of the control, without state classes: accordion headings share one. */
  signature: string;
  /** The content's parent: tab panels share one. */
  regionParent: string;
  /** The content is not shown at load. */
  regionHidden: boolean;
  /** The content is a list of at least two links (ul, ol, nav or menu, or starts with one). */
  linkList: boolean;
  /** What the keyboard can focus to operate the control (itself or a link inside), or null. */
  focus: string | null;
}

/** Controls tried per tab strip or accordion: enough to tell, and bounded on long FAQs. */
export const MAX_PAIRS = 4;

const toPair = (p: RawPair): RevealPair => ({
  trigger: p.trigger,
  region: p.region,
  focus: p.focus,
});

/** The signature most controls in a group share, with how many share it. */
function commonSignature(pairs: readonly RawPair[]): { signature: string; n: number } {
  const counts = new Map<string, number>();
  for (const p of pairs) counts.set(p.signature, (counts.get(p.signature) ?? 0) + 1);
  let best = { signature: '', n: 0 };
  for (const [signature, n] of counts) if (n > best.n) best = { signature, n };
  return best;
}

function groupBy<T>(items: readonly T[], key: (t: T) => string | null): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    if (k === null) continue;
    out.set(k, [...(out.get(k) ?? []), item]);
  }
  return out;
}

/**
 * Pure: recognizes unmarked components from control/content pairs. Controls in `skip` (custom
 * controls tested on their own) are left out first.
 *
 * - Tabs: at least two controls in one list pointing at different panels that share a parent,
 *   at most one panel shown.
 * - Menu: a control whose hidden content is a list of at least two links.
 * - Accordion: at least two controls with the same tag and classes, each followed by hidden
 *   content, under one parent (or one grandparent, when each heading and panel are wrapped).
 *
 * Only pairs whose content is hidden at load are kept for testing, at most `MAX_PAIRS` per group.
 */
export function classifyUnmarked(
  raw: readonly RawPair[],
  skip: ReadonlySet<string> = new Set(),
): Widget[] {
  const pairs = raw.filter((p) => !skip.has(p.trigger) && !skip.has(p.focus ?? ''));
  const used = new Set<string>();
  const widgets: Widget[] = [];

  for (const [list, group] of groupBy(
    pairs.filter((p) => p.relation === 'target'),
    (p) => p.list,
  )) {
    const regions = new Set(group.map((p) => p.region));
    const parents = new Set(group.map((p) => p.regionParent));
    const hidden = group.filter((p) => p.regionHidden);
    if (
      group.length < 2 ||
      regions.size !== group.length ||
      parents.size !== 1 ||
      hidden.length < group.length - 1 ||
      hidden.length === 0
    )
      continue;
    group.forEach((p) => used.add(p.trigger));
    widgets.push({
      kind: 'unmarked-tabs',
      selector: list,
      pairs: hidden.slice(0, MAX_PAIRS).map(toPair),
    });
  }

  const rest = pairs.filter((p) => !used.has(p.trigger) && p.regionHidden);
  for (const p of rest.filter((q) => q.linkList)) {
    used.add(p.trigger);
    widgets.push({ kind: 'unmarked-menu', selector: p.trigger, pairs: [toPair(p)] });
  }

  const sections = rest.filter((p) => p.relation === 'sibling' && !used.has(p.trigger));
  const accordion = (key: (p: RawPair) => string | null) => {
    for (const [container, group] of groupBy(
      sections.filter((p) => !used.has(p.trigger)),
      key,
    )) {
      const { signature, n } = commonSignature(group);
      if (n < 2) continue;
      const members = group.filter((p) => p.signature === signature);
      members.forEach((p) => used.add(p.trigger));
      widgets.push({
        kind: 'unmarked-accordion',
        selector: container,
        pairs: members.slice(0, MAX_PAIRS).map(toPair),
      });
    }
  };
  accordion((p) => p.parent);
  accordion((p) => p.grandparent);
  return widgets;
}

/** Runs in the page (needs `window.__clearA11y`). Self-contained: no closures over module scope. */
export function collectUnmarked(): RawPair[] {
  const h = window.__clearA11y!;
  const MAX_ELEMENTS = 5_000;
  const MAX_PAIRS_READ = 200;
  const CONTROLS =
    'button, input, select, textarea, summary, option, label, iframe, details, [role], [aria-expanded], [aria-haspopup], [contenteditable]';
  /** Inside a heading, these mean it is already a working or marked control. */
  const INNER_CONTROLS =
    'button, input, select, textarea, summary, [role~="button"], [role~="link"], [role~="tab"], [role~="menuitem"], [role~="switch"], [role~="checkbox"], [aria-expanded], [aria-haspopup]';
  const OUTSIDE =
    'details, [role~="tablist"], [role~="menu"], [role~="menubar"], [role~="listbox"], [role~="grid"], [role~="treegrid"], [role~="tree"], [role~="radiogroup"], [role~="combobox"], [role~="toolbar"], [aria-hidden="true"], [inert], [contenteditable=""], [contenteditable="true"]';
  /** Inside one of these, a click goes to that control, which has its own checks. */
  const IN_CONTROL =
    'button, a[href], summary, label, select, [role~="button"], [role~="link"], [role~="tab"], [role~="menuitem"], [role~="switch"], [role~="checkbox"], [role~="option"]';
  const NOT_CONTENT = new Set([
    'script',
    'style',
    'template',
    'noscript',
    'link',
    'meta',
    'dialog',
    'br',
    'hr',
  ]);
  const NOT_CONTENT_ROLES = /^(dialog|alertdialog|tooltip|status|alert|log|marquee|timer)$/;
  const SIBLING_TRIGGERS = new Set([
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'dt',
    'div',
    'span',
    'p',
    'a',
    'strong',
    'b',
  ]);
  const STATE_CLASS = /^(is-|has-)|active|open|expanded|collapsed|selected|current|show/i;

  const shown = (el: Element) => h.isVisible(el) && !el.closest('[hidden]');
  const textOf = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
  const triggerOk = (el: Element): boolean => {
    if (!(el instanceof HTMLElement) || el.matches(CONTROLS) || el.closest(OUTSIDE)) return false;
    if (el.parentElement?.closest(IN_CONTROL) || el.querySelector(INNER_CONTROLS)) return false;
    const text = textOf(el);
    return text.length > 0 && text.length <= 120 && shown(el);
  };
  const contentOk = (trigger: Element, region: Element): boolean => {
    if (NOT_CONTENT.has(region.tagName.toLowerCase())) return false;
    if (NOT_CONTENT_ROLES.test((region.getAttribute('role') ?? '').trim().toLowerCase()))
      return false;
    if (region.hasAttribute('aria-live') || region.closest('[aria-hidden="true"]')) return false;
    if (region.contains(trigger) || trigger.contains(region)) return false;
    if (getComputedStyle(region).position === 'fixed') return false;
    return textOf(region).length > 0 || !!region.querySelector('img, a[href], input');
  };
  const focusOf = (el: HTMLElement): string | null => {
    if (el.tabIndex >= 0 && el.matches('a[href], [tabindex]')) return h.selector(el);
    const inner = Array.from(el.querySelectorAll('a[href], [tabindex]')).find(
      (n) => n instanceof HTMLElement && n.tabIndex >= 0 && h.isVisible(n),
    );
    return inner ? h.selector(inner) : null;
  };
  const signatureOf = (el: Element) =>
    [
      el.tagName.toLowerCase(),
      ...Array.from(el.classList)
        .filter((c) => !STATE_CLASS.test(c))
        .sort(),
    ].join('.');
  const linkList = (region: Element): boolean => {
    const list = region.matches('ul, ol, nav, menu')
      ? region
      : region.firstElementChild?.matches('ul, ol, nav, menu')
        ? region.firstElementChild
        : null;
    return !!list && region.querySelectorAll('a[href]').length >= 2;
  };
  const byRef = (el: Element): Element | null => {
    for (const attr of ['href', 'data-target', 'data-bs-target']) {
      const v = (el.getAttribute(attr) ?? '').trim();
      if (v.length > 1 && v.startsWith('#')) {
        let id = v.slice(1);
        try {
          id = decodeURIComponent(id);
        } catch {
          // keep the raw fragment
        }
        const t = document.getElementById(id);
        if (t) return t;
      }
    }
    const controls = (el.getAttribute('aria-controls') ?? '').trim().split(/\s+/)[0];
    return controls ? document.getElementById(controls) : null;
  };

  const out: RawPair[] = [];
  const push = (trigger: HTMLElement, region: Element, relation: RawPair['relation']) => {
    const parent = trigger.parentElement;
    if (!parent || !region.parentElement) return;
    const listEl = parent.tagName.toLowerCase() === 'li' ? parent.parentElement : parent;
    const grand = parent.parentElement;
    out.push({
      trigger: h.selector(trigger),
      region: h.selector(region),
      relation,
      list: h.selector(listEl ?? parent),
      parent: h.selector(parent),
      grandparent: grand && grand !== document.documentElement ? h.selector(grand) : null,
      signature: signatureOf(trigger),
      regionParent: h.selector(region.parentElement),
      regionHidden: !shown(region),
      linkList: linkList(region),
      focus: focusOf(trigger),
    });
  };

  const all = Array.from(document.body?.querySelectorAll('*') ?? []).slice(0, MAX_ELEMENTS);
  for (const el of all) {
    if (out.length >= MAX_PAIRS_READ) break;
    if (!(el instanceof HTMLElement)) continue;
    const linked = el.matches('a[href^="#"], [data-target], [data-bs-target], [aria-controls]')
      ? byRef(el)
      : null;
    if (linked) {
      // A link to content that is shown among shown siblings (a skip link, a table of contents)
      // can't be a tab: tab panels other than the current one are hidden.
      const panels = Array.from(linked.parentElement?.children ?? []);
      const tabLike = !shown(linked) || panels.some((c) => c !== linked && !shown(c));
      if (tabLike && triggerOk(el) && contentOk(el, linked)) push(el, linked, 'target');
      continue;
    }
    const next = el.nextElementSibling;
    if (!next || !SIBLING_TRIGGERS.has(el.tagName.toLowerCase())) continue;
    // Cheap test first: most elements are followed by something shown.
    if (shown(next)) continue;
    if (triggerOk(el) && contentOk(el, next)) push(el, next, 'sibling');
  }
  return out;
}

/** Runs in the page: whether the content is shown now, or null when it is gone. */
function regionShown(selector: string): boolean | null {
  const h = window.__clearA11y!;
  const el = h.query(selector);
  if (!el) return null;
  return h.isVisible(el) && !el.closest('[hidden]');
}

/** Extra wait after each action, on top of the driver's settle time, for scripts that render late. */
const AFTER_MS = 150;

const REVEAL_KEYS = ['Enter', 'Space'] as const;

/**
 * One control: from a fresh load, hover it (content that opens on hover is left to
 * engine-keyboard's hover checks), click it and see whether the content shows; then, each on a
 * fresh load, focus it and press Enter, then Space, until the content shows. Null when the pair
 * can't be judged (the content is shown at load or on hover, or the control went away).
 */
async function tryPair(
  drv: Driver,
  guard: PressGuard,
  pair: RevealPair,
): Promise<RevealResult | null> {
  const wait = () => drv.page.waitForTimeout(AFTER_MS);
  await guard.fresh();
  if ((await drv.evaluate(regionShown, pair.region)) !== false) return null;
  if (!(await drv.hover(pair.trigger))) return null;
  await wait();
  if ((await drv.evaluate(regionShown, pair.region)) !== false) return null;
  if (!(await drv.click(pair.trigger))) return null;
  await wait();
  const result = { trigger: pair.trigger, focusable: pair.focus !== null, keys: false };
  if ((await drv.evaluate(regionShown, pair.region)) !== true) return { ...result, click: false };
  if (pair.focus === null) return { ...result, click: true };
  for (const key of REVEAL_KEYS) {
    await guard.fresh();
    await drv.focus(pair.focus);
    if ((await drv.focused()) !== pair.focus) return { ...result, click: true, focusable: false };
    try {
      await drv.press(key);
    } catch {
      // The key went to another address: it did not show the content here.
      continue;
    }
    await wait();
    if ((await drv.evaluate(regionShown, pair.region)) === true)
      return { ...result, click: true, keys: true };
  }
  return { ...result, click: true };
}

/**
 * Keyboard contract for components found by structure (tabs, accordions and menus without ARIA):
 * a click on a control shows its content, so Enter or Space on the focused control must too. Runs
 * under the press guard (no requests other than GET, no navigation, storage put back).
 */
export async function runUnmarked(drv: Driver, widget: Widget): Promise<Problem[]> {
  const pairs = widget.pairs ?? [];
  if (!pairs.length) return [];
  const guard = await PressGuard.install(drv);
  const results: RevealResult[] = [];
  try {
    for (const pair of pairs) {
      const r = await tryPair(drv, guard, pair).catch(() => null);
      if (r) results.push(r);
    }
  } finally {
    await guard.dispose();
  }
  return evaluateUnmarked({
    kind: widget.kind as UnmarkedKind,
    selector: widget.selector,
    results,
  });
}

const REVEAL_CHECKS = (what: string) => [
  {
    keys: ['click'],
    expect: `A click on the ${what} shows its hidden content (content that opens on hover is left to engine-keyboard). Clicks and key presses run on a fresh page; requests other than GET are blocked and navigations are stopped.`,
  },
  {
    keys: ['Tab', ...REVEAL_KEYS],
    expect: `The ${what} (or a link inside it) can take focus, and Enter or Space on it shows the same content. Never a violation: the pattern is inferred from the page's structure.`,
  },
];

export const UNMARKED_TABS_CONTRACT: KeyboardContract = {
  kind: 'unmarked-tabs',
  title: 'Tabs without ARIA roles',
  roles: [
    'a list of two or more links (href="#id", data-target, data-bs-target or aria-controls) to sibling panels, at most one shown, with no role="tablist"',
  ],
  apg: 'https://www.w3.org/WAI/ARIA/apg/patterns/tabs/',
  ruleIds: [unmarkedWidgetKeyboardRule.id],
  checks: REVEAL_CHECKS('tab'),
};

export const UNMARKED_ACCORDION_CONTRACT: KeyboardContract = {
  kind: 'unmarked-accordion',
  title: 'Accordion without ARIA',
  roles: [
    'two or more headings (h1 to h6, dt, div, span, p, a) with the same classes, each followed by hidden content, with no button or aria-expanded',
  ],
  apg: 'https://www.w3.org/WAI/ARIA/apg/patterns/accordion/',
  ruleIds: [unmarkedWidgetKeyboardRule.id],
  checks: REVEAL_CHECKS('heading'),
};

export const UNMARKED_MENU_CONTRACT: KeyboardContract = {
  kind: 'unmarked-menu',
  title: 'Drop-down menu without ARIA',
  roles: [
    'a control followed by (or pointing at) a hidden list of two or more links, with no aria-expanded or aria-haspopup',
  ],
  apg: 'https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/',
  ruleIds: [unmarkedWidgetKeyboardRule.id],
  checks: REVEAL_CHECKS('trigger'),
};
