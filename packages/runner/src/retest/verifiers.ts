import { ensureHelpers, type OpenedPage, type Page } from '@clear-a11y/browser';
import type { FixCheck, FixVerification, Finding } from '@clear-a11y/core';

/**
 * Checks that prove the recommended fix for one rule. A verifier runs only when the rule no longer
 * fires and the element was found again, so it answers "is it really fixed, and how?".
 */
export interface FixVerifier {
  ruleId: string;
  /** The recommended fix in a few words, for notes ("a native <button>"). */
  recommended: string;
  verify(input: VerifyInput): Promise<FixVerification>;
}

export interface VerifyInput {
  previous: Finding;
  /** Selector of the element in the new scan. */
  selector: string;
  /** Opens a fresh copy of the page (default state, same viewport). The caller closes it. */
  open(): Promise<OpenedPage>;
}

/** Roles a keyboard-operable stand-in for a clickable element can expose. */
export const CONTROL_ROLES: ReadonlySet<string> = new Set([
  'button',
  'link',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'tab',
  'checkbox',
  'radio',
  'switch',
  'option',
  'treeitem',
]);

/** What the click-not-focusable fix checks measured. `null`: nothing observable either way. */
export interface ClickFixProbe {
  /** A native control (`button`, `a[href]`, `input[type=button|submit|reset]`, `summary`). */
  native: boolean;
  focusable: boolean;
  /** Role in the accessibility tree ("button", "generic"...). */
  role: string;
  /** Clicking had an observable effect (the baseline: if clicking shows nothing, keys can't either). */
  click: boolean;
  enter: boolean;
  space: boolean;
}

/**
 * Pure decision for `keyboard/click-not-focusable`: the element must be reachable with Tab, expose
 * a control role, and activate with Enter and Space (Space is not expected of links). A native
 * control is the recommended fix; tabindex + role + key handlers that work is a different fix.
 */
export function decideClickFix(p: ClickFixProbe): FixVerification {
  const activates = (key: boolean): boolean | null => (key ? true : p.click ? false : null);
  const keyDetail = (key: boolean) =>
    key
      ? undefined
      : p.click
        ? 'Clicking does something, but this key does nothing.'
        : 'Neither clicking nor the key had a visible effect, so this could not be decided.';
  const checks: FixCheck[] = [
    { id: 'focusable', label: 'Reachable with the Tab key', passed: p.focusable },
    {
      id: 'role',
      label: 'Exposes a control role (such as button)',
      passed: CONTROL_ROLES.has(p.role),
      detail: `Role: ${p.role || 'none'}.`,
    },
    {
      id: 'enter',
      label: 'Enter activates it',
      passed: activates(p.enter),
      ...(keyDetail(p.enter) ? { detail: keyDetail(p.enter) } : {}),
    },
  ];
  if (p.role !== 'link')
    checks.push({
      id: 'space',
      label: 'Space activates it',
      passed: activates(p.space),
      ...(keyDetail(p.space) ? { detail: keyDetail(p.space) } : {}),
    });
  const native: FixCheck = {
    id: 'native',
    label: 'Uses a native control (the recommended fix)',
    passed: p.native,
  };
  if (checks.some((c) => c.passed === false))
    return { outcome: 'unfixed', checks: [...checks, native] };
  if (checks.some((c) => c.passed === null))
    return { outcome: 'inconclusive', checks: [...checks, native] };
  if (p.native) return { outcome: 'recommended', checks: [...checks, native] };
  return {
    outcome: 'alternative',
    checks: [...checks, native],
    note: `Works with the keyboard, but through tabindex, role="${p.role}" and key handlers instead of a native control. A native <button> gets focus, the role and Enter/Space for free.`,
  };
}

/** Runs in the page: native-ness and focusability of the element. */
function inspectControl(sel: string): { native: boolean; focusable: boolean } | null {
  const el = document.querySelector(sel);
  if (!el) return null;
  const native = el.matches(
    'button, a[href], input[type="button"], input[type="submit"], input[type="reset"], summary',
  );
  const focusable =
    el instanceof HTMLElement && el.tabIndex >= 0 && !!window.__clearA11y?.isFocusable(el);
  return { native, focusable };
}

/** Runs in the page: starts counting clicks on the element and DOM changes anywhere. */
function observe(sel: string): void {
  const w = window as unknown as { __retestObs?: { clicks: number; mutations: number } };
  const obs = { clicks: 0, mutations: 0 };
  w.__retestObs = obs;
  document.querySelector(sel)?.addEventListener('click', () => obs.clicks++, true);
  new MutationObserver((records) => (obs.mutations += records.length)).observe(
    document.documentElement,
    { subtree: true, childList: true, attributes: true, characterData: true },
  );
}

/** Runs in the page: what happened since `observe` (or the last reset). Resets the counters. */
function takeObserved(): { clicks: number; mutations: number } {
  const w = window as unknown as { __retestObs?: { clicks: number; mutations: number } };
  const o = w.__retestObs ?? { clicks: 0, mutations: 0 };
  const out = { ...o };
  o.clicks = 0;
  o.mutations = 0;
  return out;
}

const SETTLE_MS = 250;

/** Does `action` on the element of a fresh page have an observable effect? */
async function activates(
  open: () => Promise<OpenedPage>,
  selector: string,
  action: 'click' | 'Enter' | 'Space',
): Promise<boolean> {
  const opened = await open();
  const page: Page = opened.page;
  let dialogs = 0;
  page.on('dialog', (d) => {
    dialogs++;
    void d.dismiss().catch(() => undefined);
  });
  let before = '';
  try {
    before = page.url();
    await page.evaluate(observe, selector);
    const el = page.locator(selector).first();
    if (action === 'click') {
      await takeObserved_(page);
      await el.click({ timeout: 2_000 });
    } else {
      await el.focus({ timeout: 2_000 });
      await takeObserved_(page);
      await page.keyboard.press(action === 'Space' ? ' ' : 'Enter');
    }
    await page.waitForTimeout(SETTLE_MS);
    if (dialogs || page.url() !== before) return true;
    const seen = await page.evaluate(takeObserved).catch(() => ({ clicks: 1, mutations: 0 }));
    return seen.clicks > 0 || seen.mutations > 0;
  } catch {
    // A navigation destroys the page context mid-check: that is an effect too.
    return dialogs > 0 || (before !== '' && page.url() !== before);
  } finally {
    await opened.close().catch(() => undefined);
  }
}

const takeObserved_ = (page: Page) => page.evaluate(takeObserved).catch(() => undefined);

/** Role of the element in the accessibility tree, from Playwright's ARIA snapshot. */
async function roleOf(page: Page, selector: string): Promise<string> {
  const snap = await page
    .locator(selector)
    .first()
    .ariaSnapshot({ timeout: 2_000 })
    .catch(() => '');
  return /^-\s+([a-z]+)/m.exec(snap)?.[1] ?? '';
}

/** `keyboard/click-not-focusable`: the recommended fix is a native button (or link). */
export const clickNotFocusableVerifier: FixVerifier = {
  ruleId: 'keyboard/click-not-focusable',
  recommended: 'a native <button> (or a link for navigation)',
  async verify({ selector, open }) {
    const opened = await open();
    let base: { native: boolean; focusable: boolean } | null;
    let role = '';
    try {
      await ensureHelpers(opened.page);
      base = await opened.page.evaluate(inspectControl, selector);
      role = await roleOf(opened.page, selector);
    } finally {
      await opened.close().catch(() => undefined);
    }
    if (!base)
      return {
        outcome: 'inconclusive',
        checks: [
          {
            id: 'found',
            label: 'Element present in the default state',
            passed: null,
            detail: 'The element was not found on a fresh load of the page.',
          },
        ],
      };
    return decideClickFix({
      ...base,
      role,
      click: await activates(open, selector, 'click'),
      enter: await activates(open, selector, 'Enter'),
      space: await activates(open, selector, 'Space'),
    });
  },
};

/** The fix verifiers retest runs, by rule id. */
export const FIX_VERIFIERS: readonly FixVerifier[] = [clickNotFocusableVerifier];
