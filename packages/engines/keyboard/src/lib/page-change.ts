/**
 * What a pointer or key action changed on the page, measured by comparing two in-page snapshots
 * (`pageSignature` in pointer-probe.ts). Pure, so the comparison is unit-tested without a browser.
 */
export interface PageSignature {
  /** `location.href`, fragment included. */
  url: string;
  /** Hash of the page's drawn text (`document.body.innerText`, first 200,000 characters). */
  text: string;
  /** Number of rendered elements (with at least one layout box). */
  shown: number;
  /** The acted-on element's own state: ARIA states, `class`, `hidden`, `contenteditable`. Null when it is gone. */
  target: string | null;
  /** Calls to `window.open` so far (the probe makes it do nothing). */
  opened: number;
}

/** What changed between two signatures, for evidence. */
export interface PageChange {
  url: boolean;
  text: boolean;
  shown: number;
  target: boolean;
  opened: boolean;
  /** Navigations to another document the probe stopped (answered with an empty `204`). */
  navigations: number;
}

/** What changed from `before` to `after`, or null when nothing did. Pure. */
export function pageChange(
  before: PageSignature,
  after: PageSignature,
  navigations = 0,
): PageChange | null {
  const change: PageChange = {
    url: before.url !== after.url,
    text: before.text !== after.text,
    shown: after.shown - before.shown,
    target: before.target !== after.target,
    opened: after.opened > before.opened,
    navigations,
  };
  const changed =
    change.url ||
    change.text ||
    change.shown !== 0 ||
    change.target ||
    change.opened ||
    navigations > 0;
  return changed ? change : null;
}

/**
 * True when two actions left the page in the same state: same address, same drawn text and the
 * same number of rendered elements. Used to tell whether a key did what a double-click did. Pure.
 */
export function sameResult(a: PageSignature, b: PageSignature): boolean {
  return a.url === b.url && a.text === b.text && a.shown === b.shown;
}

/** A short phrase saying what changed, for messages. Pure. */
export function describeChange(change: PageChange): string {
  if (change.navigations > 0 || change.url) return 'goes to another address';
  if (change.opened) return 'opens a new window';
  if (change.shown > 0) return 'shows new content';
  if (change.shown < 0) return 'hides content';
  if (change.text) return 'changes the text on the page';
  return 'changes its state';
}

/**
 * FNV-1a hash of a string, as 8 hex digits. Used for page text in signatures so they stay small.
 * The in-page copy in pointer-probe.ts must stay in step. Pure.
 */
export function textHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
