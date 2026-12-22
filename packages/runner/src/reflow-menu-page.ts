import {
  createPageContext,
  ensureHelpers,
  type Logger,
  type OpenedPage,
  type Page,
} from '@clear-a11y/browser';
import type { ClearA11yConfig, Viewport } from '@clear-a11y/core';
import { discoverStates, type StateDescriptor } from '@clear-a11y/engine-states';
import {
  isMenuKind,
  MAX_DISCOVERED_STATES,
  type MenuReplay,
  type MenuStateView,
  type MissingItem,
  type ReflowMenuDeps,
} from './reflow-menu.js';
import { REFLOW_LAYOUT } from './tab-walk-zoom.js';
import { withTimeout } from './timeout.js';

/** Wait after a state opened, for its content to show (transitions, scripts). */
const OPEN_SETTLE_MS = 250;
/** Elements looked at when matching missing items by link target or name. */
const MAX_MATCH_ELEMENTS = 3_000;
/** Extra time discovery gets past its own budget before the pass gives up on it. */
const DISCOVERY_GRACE_MS = 5_000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Runs in the page: the accessible name of the control at `selector`, roughly (its `aria-label`,
 * the text it is labelled by, or its own text), for telling menu buttons apart.
 */
export function triggerNameOf(selector: string): string {
  const h = window.__clearA11y;
  const el = h ? h.query(selector) : document.querySelector(selector);
  if (!el) return '';
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const label = clean(el.getAttribute('aria-label'));
  if (label) return label.slice(0, 200);
  const by = el.getAttribute('aria-labelledby');
  if (by) {
    const text = clean(
      by
        .split(' ')
        .map((id) => (id ? (document.getElementById(id)?.textContent ?? '') : ''))
        .join(' '),
    );
    if (text) return text.slice(0, 200);
  }
  return clean((el as HTMLElement).innerText ?? el.textContent ?? el.getAttribute('title')).slice(
    0,
    200,
  );
}

/**
 * Runs in the page: the selectors of `items` that the page shows now. An item counts as shown when
 * its own element is rendered and visible (not inside `aria-hidden="true"` or `inert`, not moved
 * off the page, larger than a 2 px visually hidden box), or when a shown link goes to the same
 * address, or a shown link, button or field has the same name (a field matches only a field),
 * as engine-visual compares them (`sameFunction`).
 */
export function shownItems([items, maxElements]: [
  { selector: string; kind: string; name: string; href?: string }[],
  number,
]): string[] {
  const h = window.__clearA11y;
  if (!h) return [];
  const ITEMS =
    'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], ' +
    '[role="link"], [role="menuitem"], [role="tab"], [role="checkbox"], [role="radio"], ' +
    '[role="switch"], [role="combobox"], [role="searchbox"], [role="textbox"], [role="slider"]';
  const CONTROL =
    'input, select, textarea, [role="checkbox"], [role="radio"], [role="switch"], ' +
    '[role="combobox"], [role="searchbox"], [role="textbox"], [role="slider"]';
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  // engine-visual lists names cut at 80 characters.
  const key = (s: string | null | undefined) => clean(s).slice(0, 80).toLowerCase();
  const nameOf = (el: Element): string => {
    const label = clean(el.getAttribute('aria-label'));
    if (label) return label;
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const text = clean(
        by
          .split(' ')
          .map((id) => (id ? (document.getElementById(id)?.textContent ?? '') : ''))
          .join(' '),
      );
      if (text) return text;
    }
    const labels = (el as HTMLInputElement).labels;
    if (labels && labels.length) {
      const text = clean(Array.from(labels, (l) => l.textContent).join(' '));
      if (text) return text;
    }
    const text = clean((el as HTMLElement).innerText ?? el.textContent);
    if (text) return text;
    return clean(
      el.getAttribute('title') ??
        el.getAttribute('alt') ??
        el.getAttribute('placeholder') ??
        (el as HTMLInputElement).value,
    );
  };
  const shown = (el: Element | null): el is Element => {
    if (!el || !el.isConnected) return false;
    if (el.closest('[aria-hidden="true"], [inert]')) return false;
    if (!h.isVisible(el)) return false;
    const r = el.getBoundingClientRect();
    if (r.right + window.scrollX <= 0 || r.bottom + window.scrollY <= 0) return false;
    return r.width > 2 || r.height > 2;
  };
  const group = (kind: string, name: string) => `${kind === 'control' ? 'c' : 'a'}:${name}`;
  const out = new Set<string>();
  const byHref = new Map<string, string[]>();
  const byName = new Map<string, string[]>();
  const add = (map: Map<string, string[]>, k: string, selector: string) =>
    map.set(k, [...(map.get(k) ?? []), selector]);
  for (const item of items) {
    if (shown(h.query(item.selector))) {
      out.add(item.selector);
      continue;
    }
    if (item.href) add(byHref, item.href, item.selector);
    const k = key(item.name);
    if (k) add(byName, group(item.kind, k), item.selector);
  }
  if (!byHref.size && !byName.size) return [...out];
  for (const el of Array.from(document.querySelectorAll(ITEMS)).slice(0, maxElements)) {
    if (!shown(el)) continue;
    const raw = el.localName === 'a' ? (el.getAttribute('href') ?? '').trim() : '';
    const href = raw && raw !== '#' ? (el as HTMLAnchorElement).href : '';
    for (const s of (href && byHref.get(href)) || []) out.add(s);
    const k = key(nameOf(el));
    if (!k) continue;
    for (const s of byName.get(group(el.matches(CONTROL) ? 'control' : 'link', k)) ?? [])
      out.add(s);
  }
  return [...out];
}

export interface ReflowMenuPageOptions {
  /**
   * Loads `url` fresh in `viewport`: the scanner's own page loader (egress check, `prepare`), so
   * the pass sees the page the engines saw.
   */
  load(url: string, viewport: Viewport): Promise<OpenedPage>;
  config: ClearA11yConfig;
  log?: Logger;
}

/** The 320 × 256 layout, named after the scan viewport (so `states.viewports` still applies). */
const reflowViewport = (name: string): Viewport => ({ name, ...REFLOW_LAYOUT });

const stateKey = (url: string, viewport: string, id: string) => `${url}\n${viewport}\n${id}`;

/**
 * The browser half of the menu pass: engine-states' `discoverStates` on a fresh load at 320 × 256
 * (no forms submitted, no language switches), and each state's own replay (`open`, `verify`) on
 * another fresh load. Holds the discovered descriptors between `discover` and `replay`.
 */
export function reflowMenuPageDeps(options: ReflowMenuPageOptions): ReflowMenuDeps {
  const { load, config, log } = options;
  const found = new Map<string, StateDescriptor>();
  return {
    async discover(url, viewportName, budgetMs) {
      const viewport = reflowViewport(viewportName);
      const opened = await load(url, viewport);
      try {
        const ctx = createPageContext({
          page: opened.page,
          url,
          viewport,
          config,
          ...(log ? { log } : {}),
        });
        const states = await withTimeout(
          discoverStates(ctx, {
            maxStates: MAX_DISCOVERED_STATES,
            maxForms: 0,
            budgetMs: Math.max(1, budgetMs),
          }),
          budgetMs + DISCOVERY_GRACE_MS,
          'reflow menu discovery',
        );
        const views: MenuStateView[] = [];
        for (const d of states) {
          if (!isMenuKind(d.kind)) continue;
          found.set(stateKey(url, viewportName, d.id), d);
          views.push({ id: d.id, kind: d.kind, label: d.label });
        }
        return views;
      } finally {
        await opened.close().catch(() => undefined);
      }
    },
    async replay(url, viewportName, state, missing: readonly MissingItem[]) {
      const result: MenuReplay = {
        state: state.id,
        label: state.label,
        kind: state.kind,
        triggerName: '',
        opened: false,
        shown: [],
      };
      const d = found.get(stateKey(url, viewportName, state.id));
      if (!d) return result;
      const opened = await load(url, reflowViewport(viewportName));
      try {
        const page: Page = opened.page;
        await ensureHelpers(page);
        result.triggerName = await page.evaluate(triggerNameOf, d.trigger).catch(() => '');
        await d.open(page);
        await sleep(OPEN_SETTLE_MS);
        if (!(await d.verify(page).catch(() => false))) return result;
        await ensureHelpers(page);
        result.opened = true;
        result.shown = await page
          .evaluate(shownItems, [
            missing.map((m) => ({
              selector: m.selector,
              kind: m.kind,
              name: m.name,
              ...(m.href ? { href: m.href } : {}),
            })),
            MAX_MATCH_ELEMENTS,
          ] as [{ selector: string; kind: string; name: string; href?: string }[], number])
          .catch(() => []);
        return result;
      } catch {
        return result;
      } finally {
        await opened.close().catch(() => undefined);
      }
    },
  };
}
