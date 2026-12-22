import type { Finding } from '@clear-a11y/core';

const ARIA_HIDDEN_FOCUS = 'static/aria-hidden-focus';

/** Most `aria-hidden` containers tried per page (and, in the page, focusable elements in each). */
const MAX_CONTAINERS = 10;

/** What happened when each focusable element inside one `aria-hidden` container got focus. */
export interface SentinelRead {
  /** Focusable elements found in the container (the container itself included), at most 10. */
  focusable: number;
  /**
   * How many of them sent focus straight on to an element outside every `aria-hidden` subtree
   * (a focus-trap sentinel: ACT rule 6cfa84 counts such an element as having no content in
   * sequential focus navigation).
   */
  forwarded: number;
}

/**
 * Selectors of axe's `aria-hidden-focus` questions (`needs-review`; axe asks when a modal dialog is
 * open, because the focusable element may be a focus-trap sentinel). Violations are left alone.
 * Targets in shadow roots or frames are left alone.
 */
export function focusSentinelSelectors(findings: readonly Finding[]): string[] {
  return [
    ...new Set(
      findings
        .filter(
          (f) =>
            f.ruleId === ARIA_HIDDEN_FOCUS &&
            f.tier === 'needs-review' &&
            !f.target.selector.includes('>>>'),
        )
        .map((f) => f.target.selector),
    ),
  ].slice(0, MAX_CONTAINERS);
}

/**
 * Pure: the `aria-hidden` container holds only focus-trap sentinels. It has at least one
 * focusable element, and every one of them, on getting focus, sent focus on to an element outside
 * every `aria-hidden` subtree. Then nobody using a keyboard ever stops on hidden content.
 */
export function onlySentinels(read: SentinelRead | null | undefined): boolean {
  return !!read && read.focusable > 0 && read.forwarded === read.focusable;
}

/**
 * Drops axe's `aria-hidden-focus` question about a container whose focusable elements are all
 * focus-trap sentinels (ACT 6cfa84, Passed Example 4). A container with any focusable element that
 * keeps focus stays a question, and so does one the page couldn't be read for.
 */
export function settleFocusSentinels(
  findings: readonly Finding[],
  reads: ReadonlyMap<string, SentinelRead | null>,
): Finding[] {
  return findings.filter(
    (f) =>
      f.ruleId !== ARIA_HIDDEN_FOCUS ||
      f.tier !== 'needs-review' ||
      !onlySentinels(reads.get(f.target.selector)),
  );
}

/**
 * Runs in the page: for each selector naming an `aria-hidden` container, focuses each focusable
 * element in it (the container included) and waits 50 ms for the page to move focus on, then
 * notes whether focus landed outside every `aria-hidden` subtree. Focus and scroll positions are
 * put back afterwards. Self-contained (serialized into the page); needs the page helpers.
 */
export async function collectFocusSentinels(
  selectors: readonly string[],
): Promise<Array<SentinelRead | null>> {
  const h = window.__clearA11y;
  const FOCUSABLE =
    'a[href], area[href], button, input, select, textarea, iframe, summary, [contenteditable=""], [contenteditable="true"], [tabindex]';
  const MAX = 10;
  const wait = () => new Promise<void>((resolve) => setTimeout(resolve, 50));
  const tabbable = (el: Element): el is HTMLElement => {
    if (!(el instanceof HTMLElement) || !el.matches(FOCUSABLE)) return false;
    if ((el as HTMLButtonElement).disabled || el.tabIndex < 0) return false;
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden';
  };
  const hidden = (el: Element) => !!el.closest('[aria-hidden="true"]');
  const before = document.activeElement;
  const sx = window.scrollX;
  const sy = window.scrollY;
  const out: Array<SentinelRead | null> = [];
  try {
    for (const sel of selectors) {
      const box = h ? h.query(sel) : null;
      if (!box) {
        out.push(null);
        continue;
      }
      const items = [box, ...Array.from(box.querySelectorAll(FOCUSABLE))]
        .filter(tabbable)
        .slice(0, MAX);
      let forwarded = 0;
      for (const el of items) {
        el.focus({ preventScroll: true });
        await wait();
        const now = document.activeElement;
        if (
          now &&
          now !== el &&
          now !== document.body &&
          now !== document.documentElement &&
          !hidden(now)
        )
          forwarded++;
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      }
      out.push({ focusable: items.length, forwarded });
    }
  } finally {
    if (before instanceof HTMLElement && before !== document.body) {
      before.focus({ preventScroll: true });
    } else if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    window.scrollTo(sx, sy);
  }
  return out;
}
