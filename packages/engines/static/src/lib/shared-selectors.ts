import { findingId, type Finding } from '@clear-a11y/core';

/**
 * Rewrites axe's selectors (`p:nth-child(3)`) to the shared selector convention using a map built
 * in the page (see `collectSharedSelectors`). Findings whose selector is not in the map, or maps to
 * itself, are returned unchanged (same object). The original is kept in `evidence.data.axeSelector`.
 */
export function applySharedSelectors(
  findings: Finding[],
  shared: Record<string, string>,
): Finding[] {
  return findings.map((f) => {
    if (f.target.selector.includes('>>>')) return f;
    const selector = shared[f.target.selector];
    if (!selector || selector === f.target.selector) return f;
    const moved: Finding = {
      ...f,
      target: { ...f.target, selector },
      evidence: { ...f.evidence, data: { ...f.evidence.data, axeSelector: f.target.selector } },
    };
    return { ...moved, id: findingId(moved) };
  });
}

/**
 * Runs inside the page (Playwright `page.evaluate`, or directly in an extension). Must be
 * self-contained: no imports, no closures over module scope. Requires `window.__clearA11y`.
 * Maps each axe selector that resolves to exactly one element to the shared selector.
 */
export function collectSharedSelectors(selectors: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const s of selectors) {
    try {
      const els = document.querySelectorAll(s);
      const el = els.item(0);
      if (els.length === 1 && el && window.__clearA11y) out[s] = window.__clearA11y.selector(el);
    } catch {
      // Not a valid selector for querySelectorAll: keep axe's.
    }
  }
  return out;
}
