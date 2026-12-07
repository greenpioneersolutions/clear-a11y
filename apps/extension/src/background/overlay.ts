import type { FocusStop } from '@clear-a11y/core';
import type { ScriptingLike } from './scripting.js';
import { isRecord } from './util.js';

// Overlay plumbing: overlay.js (src/overlay/overlay.ts) installs `globalThis.__clearA11yOverlay` in the
// page's ISOLATED world. These helpers inject it once per document, then call it with chrome.scripting.

type OverlayResult = { ok: true; missing?: number } | { ok: false; message: string };

interface OverlayApi {
  highlight(selector: string, label: string): OverlayResult | Promise<OverlayResult>;
  focusPath(stops: FocusStop[]): OverlayResult | Promise<OverlayResult>;
  clear(): OverlayResult | Promise<OverlayResult>;
}

type OverlayGlobal = typeof globalThis & { __clearA11yOverlay?: OverlayApi };

export const OVERLAY_FALLBACK_MESSAGE =
  'Could not draw on this page. Reload the page and try again.';

// The functions below run in the page (serialized by chrome.scripting): no imports, no closures.

function overlayInstalled(): boolean {
  return typeof (globalThis as OverlayGlobal).__clearA11yOverlay === 'object';
}

function highlightInPage(selector: string, label: string): unknown {
  return (globalThis as OverlayGlobal).__clearA11yOverlay?.highlight(selector, label);
}

function focusPathInPage(stops: FocusStop[]): unknown {
  return (globalThis as OverlayGlobal).__clearA11yOverlay?.focusPath(stops);
}

function clearInPage(): unknown {
  const overlay = (globalThis as OverlayGlobal).__clearA11yOverlay;
  return overlay ? overlay.clear() : { ok: true };
}

/** Says how many focus stops could not be drawn because they are not on the page now. */
export function missingStopsMessage(missing: number): string {
  return missing === 1
    ? '1 focus stop is not on the page now.'
    : `${String(missing)} focus stops are not on the page now.`;
}

/**
 * Throws the overlay's own message when it answered `{ ok: false }`, or a fallback for no answer.
 * On success returns the number of focus stops it could not draw (0 when it did not say).
 */
function check(result: unknown): number {
  if (isRecord(result) && result['ok'] === true) {
    const missing = result['missing'];
    return typeof missing === 'number' && Number.isInteger(missing) && missing > 0 ? missing : 0;
  }
  const message =
    isRecord(result) && typeof result['message'] === 'string' && result['message']
      ? result['message']
      : OVERLAY_FALLBACK_MESSAGE;
  throw new Error(message);
}

async function ensureOverlay(tabId: number, scripting: ScriptingLike): Promise<void> {
  const [probe] = await scripting.executeScript({
    target: { tabId },
    world: 'ISOLATED',
    func: overlayInstalled,
  });
  if (probe?.result === true) return;
  // Injected only once per document: a second copy would lose track of the first one's drawing.
  await scripting.executeScript({ target: { tabId }, world: 'ISOLATED', files: ['overlay.js'] });
}

export async function showHighlight(
  tabId: number,
  selector: string,
  label: string,
  scripting: ScriptingLike,
): Promise<void> {
  await ensureOverlay(tabId, scripting);
  const [first] = await scripting.executeScript({
    target: { tabId },
    world: 'ISOLATED',
    func: highlightInPage,
    args: [selector, label],
  });
  check(first?.result);
}

/** Draws the focus path. Resolves with the number of stops that are not on the page now. */
export async function showFocusPath(
  tabId: number,
  stops: FocusStop[],
  scripting: ScriptingLike,
): Promise<{ missing: number }> {
  await ensureOverlay(tabId, scripting);
  const [first] = await scripting.executeScript({
    target: { tabId },
    world: 'ISOLATED',
    func: focusPathInPage,
    args: [stops],
  });
  return { missing: check(first?.result) };
}

/** Removes the overlay. Nothing to do (and nothing injected) when it was never drawn. */
export async function clearOverlay(tabId: number, scripting: ScriptingLike): Promise<void> {
  const [first] = await scripting.executeScript({
    target: { tabId },
    world: 'ISOLATED',
    func: clearInPage,
  });
  check(first?.result);
}
