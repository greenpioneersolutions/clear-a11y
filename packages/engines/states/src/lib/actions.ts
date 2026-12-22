import { ensureHelpers, type Page } from '@clear-a11y/browser';
import type { StateAction } from './descriptor.js';
import { describeKeys, pageSnapshot } from './in-page.js';
import type { Revealed } from './classify.js';
import type { StatesOptions } from './options.js';
import type { Snapshot } from './visible-set-diff.js';

/** Performs one state action on `page`, then waits `settleMs` (after each step of a sequence). */
export async function performAction(
  page: Page,
  action: StateAction,
  opts: Pick<StatesOptions, 'candidateTimeoutMs' | 'settleMs'>,
): Promise<void> {
  const timeout = opts.candidateTimeoutMs;
  switch (action.type) {
    case 'click':
      await page.locator(action.selector).first().click({ timeout });
      break;
    case 'hover':
      await page.mouse.move(0, 0);
      await page.locator(action.selector).first().hover({ timeout });
      break;
    case 'focus':
      await page.locator(action.selector).first().focus({ timeout });
      break;
    case 'select':
      await page
        .locator(action.selector)
        .first()
        .selectOption({ index: action.index }, { timeout });
      break;
    case 'sequence':
      for (const step of action.steps) await performAction(page, step, opts);
      return;
    case 'submit':
      for (const [selector, value] of Object.entries(action.fill)) {
        await page.locator(selector).first().fill(value, { timeout });
      }
      await page.locator(action.submit).first().click({ timeout });
      break;
  }
  if (opts.settleMs > 0) await page.waitForTimeout(opts.settleMs);
}

export async function snapshot(page: Page, maxElements: number): Promise<Snapshot> {
  await ensureHelpers(page);
  return page.evaluate(pageSnapshot, maxElements);
}

export async function describe(page: Page, keys: number[]): Promise<Revealed[]> {
  if (keys.length === 0) return [];
  await ensureHelpers(page);
  return page.evaluate(describeKeys, keys);
}

/** How `reload` gets from the page's current URL back to a fresh copy of `target`. */
export type ReloadStep = 'goto' | 'reload' | 'goto-then-reload';

/**
 * Pure: how to get a fresh document for `target` from the page at `current`. Going to a URL with
 * a `#fragment` that differs from the current URL only by its fragment (or not at all) is a
 * same-document navigation: the browser scrolls and keeps the page as it is, so a dialog a probe
 * opened stays open. Then the page must really reload: at once when it is already at `target`,
 * or after going to the target's fragment first (so a hash route such as `#/settings` is the
 * one that reloads). Any other target loads a new document with a plain `goto`.
 */
export function reloadStep(current: string, target: string): ReloadStep {
  const hash = target.indexOf('#');
  if (hash < 0) return 'goto';
  const base = target.slice(0, hash);
  const at = current.indexOf('#');
  if ((at < 0 ? current : current.slice(0, at)) !== base) return 'goto';
  return current === target ? 'reload' : 'goto-then-reload';
}

/**
 * Loads a fresh copy of the explored URL (fast: no network-idle wait) and reinstalls the helpers.
 * A URL with a fragment is really reloaded, not only scrolled to (see `reloadStep`).
 */
export async function reload(page: Page, url: string, timeoutMs: number): Promise<void> {
  const opts = { waitUntil: 'load' as const, timeout: timeoutMs };
  const step = reloadStep(page.url(), url);
  if (step !== 'reload') await page.goto(url, opts);
  if (step !== 'goto') await page.reload(opts);
  await ensureHelpers(page);
}
