import type { Page } from '@clear-a11y/browser';

/**
 * Stubbing `window.open` without breaking a page's own global `open`.
 *
 * Checks that press keys and click controls replace `window.open`, so a pressed control can't
 * open a window. Before the page's scripts run (`addInitScript`) that is always safe: a page that
 * declares its own global `function open(...)` replaces the stub, as it should. After load it is
 * not: an APG menu button whose click calls `open(0)` would call the stub instead, and its keys
 * would look like they do nothing (#580, #583). So after load, `window.open` is replaced only
 * while it is still the browser's own, or a stub a check put in.
 *
 * engine-states, engine-widgets and engine-visual keep their own copy of this guard (engines
 * never import each other). All copies mark their stubs with the same property, so a stub one
 * check put in can be replaced by the next.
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

/**
 * True for a stub that only answers `null`, `() => null`, as the replay guard of a recorded flow
 * puts in (unmarked). Replacing it changes nothing the page relies on. Pure.
 */
export function isNullStub(source: string): boolean {
  const s = source.trim();
  return s.length <= 40 && /^\(\)\s?=>\s?null;?$/.test(s.replace(/\s+/g, ' '));
}

/**
 * Whether a check may replace `window.open` after load: only while it is the browser's own or a
 * stub a check put in. A page's own global `open` stays. Pure.
 */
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

/**
 * Runs in the page: `window.open` answers `null`, marked as a check's stub. Self-contained, so it
 * also works as an init script (`page.addInitScript(installNullOpen)`).
 */
export function installNullOpen(): void {
  const stub = () => null;
  Object.defineProperty(stub, '__ca11yOpenStub', { value: true });
  window.open = stub;
}

/**
 * Whether `window.open` on the loaded page may be replaced (`mayReplaceOpen`). False when it
 * can't be read: the page's own is then left alone.
 */
export async function openIsReplaceable(page: Page): Promise<boolean> {
  const facts = await page.evaluate(readOpen).catch(() => ({ source: '', ours: false }));
  return mayReplaceOpen(facts);
}

/**
 * Runs `install` in the loaded page (a function that replaces `window.open` and marks its stub
 * with `__ca11yOpenStub`), only while `window.open` is the browser's own or a check's stub. True
 * when it ran.
 */
export async function replaceWindowOpen(page: Page, install: () => void): Promise<boolean> {
  if (!(await openIsReplaceable(page))) return false;
  await page.evaluate(install).catch(() => undefined);
  return true;
}

/** Makes `window.open` do nothing on a loaded page, leaving a page's own global `open` alone. */
export async function stubWindowOpen(page: Page): Promise<void> {
  await replaceWindowOpen(page, installNullOpen);
}

/**
 * Makes `window.open` do nothing on `page` now and on every later load, leaving a page's own
 * global `open` alone: the init script runs before the page's scripts, so the page's declaration
 * replaces it, and the stub after load goes in only while `window.open` is the browser's.
 */
export async function guardWindowOpen(page: Page): Promise<void> {
  await page.addInitScript(installNullOpen);
  await stubWindowOpen(page);
}
