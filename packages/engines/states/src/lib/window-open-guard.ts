import type { Page } from '@clear-a11y/browser';

/**
 * Replacing `window.open` after load without breaking a page's own global `open` (#583).
 *
 * A page that declares a global `function open(...)` (an APG menu button whose click calls
 * `open(0)`) owns that name: replacing it after load would break the page's own handlers, and
 * its controls would look like they do nothing. So `window.open` is replaced only while it is
 * still the browser's own, or a stub a check put in (marked with `__ca11yOpenStub`).
 *
 * A local copy of engine-keyboard's `window-open-guard.ts` (engines never import each other).
 * Keep the copies in step: they share the `__ca11yOpenStub` mark.
 */

/** What `window.open` is on the page now. */
export interface OpenFacts {
  /** `Function.prototype.toString` of it; empty when it isn't a function or can't be read. */
  source: string;
  /** True when a check put it in (it carries the `__ca11yOpenStub` mark). */
  ours: boolean;
}

/**
 * True when a function's source (its last 200 characters) is the browser's own, as
 * `Function.prototype.toString` prints it: `function open() { [native code] }`. Pure.
 */
export function isNativeCode(source: string): boolean {
  return /\{\s*\[native code\]\s*\}$/.test(source.slice(-200).trim());
}

/** True for a stub that only answers `null`, `() => null` (the flow replay guard's). Pure. */
export function isNullStub(source: string): boolean {
  const s = source.trim();
  return s.length <= 40 && /^\(\)\s?=>\s?null;?$/.test(s.replace(/\s+/g, ' '));
}

/** Whether `window.open` may be replaced after load: never a page's own global `open`. Pure. */
export function mayReplaceOpen(facts: OpenFacts): boolean {
  return facts.ours || isNativeCode(facts.source) || isNullStub(facts.source);
}

/** Runs in the page: what `window.open` is now. Self-contained. */
export function readOpen(): OpenFacts {
  try {
    const open: unknown = window.open;
    if (typeof open !== 'function') return { source: '', ours: false };
    return {
      source: Function.prototype.toString.call(open),
      ours: (open as { __ca11yOpenStub?: unknown }).__ca11yOpenStub === true,
    };
  } catch {
    return { source: '', ours: false };
  }
}

/** Whether `window.open` on the loaded page may be replaced. False when it can't be read. */
export async function openIsReplaceable(page: Page): Promise<boolean> {
  const facts = await page.evaluate(readOpen).catch(() => ({ source: '', ours: false }));
  return mayReplaceOpen(facts);
}
