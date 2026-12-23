import { findingId, type Finding } from '@clear-a11y/core';

/**
 * Rewrites axe's selectors (`p:nth-child(3)`) to the shared selector convention using a map built
 * in the page (see `collectSharedSelectors` and, for targets inside frames,
 * `collectFrameSelectors`). Findings whose selector is not in the map, or maps to itself, are
 * returned unchanged (same object). The original is kept in `evidence.data.axeSelector`.
 */
export function applySharedSelectors(
  findings: Finding[],
  shared: Record<string, string>,
): Finding[] {
  return findings.map((f) => {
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

/**
 * Runs inside the page. Must be self-contained: no imports, no closures over module scope.
 * Requires `window.__clearA11y` in the top document and in every frame the selectors pass through.
 *
 * Maps each axe target that passes through a frame (`#map-frame >>> img`: ` >>> ` steps into a
 * frame's document or into a shadow root) to the notation engine-visual uses for frame content:
 * the shared `deepSelector` of each frame element in its own document, then of the element in the
 * frame, joined with ` >>> ` (`#map-frame >>> body > p > img`). Every step must name exactly one
 * element. Targets that cross no frame (shadow roots only), steps through frames that can't be
 * read (cross-origin, sandboxed) and documents without the helpers are left out: they keep axe's
 * form.
 */
export function collectFrameSelectors(selectors: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const s of selectors) {
    const parts = s.split(' >>> ');
    let root: Document | ShadowRoot = document;
    let el: Element | null = null;
    const path: string[] = [];
    for (let i = 0; i < parts.length; i++) {
      try {
        const els: NodeListOf<Element> = root.querySelectorAll(parts[i]!);
        el = els.length === 1 ? els.item(0) : null;
      } catch {
        el = null;
      }
      if (!el || i === parts.length - 1) break;
      if (el.shadowRoot) {
        root = el.shadowRoot;
        continue;
      }
      // An element of another realm: compare tag names, not `instanceof`.
      let doc: Document | null = null;
      if (el.localName === 'iframe' || el.localName === 'frame') {
        try {
          doc = (el as HTMLIFrameElement).contentDocument;
        } catch {
          doc = null;
        }
      }
      const helpers = el.ownerDocument.defaultView?.__clearA11y;
      if (!doc || !helpers) {
        el = null;
        break;
      }
      path.push(helpers.deepSelector(el));
      root = doc;
    }
    const helpers = el?.ownerDocument.defaultView?.__clearA11y;
    if (el && helpers && path.length) out[s] = [...path, helpers.deepSelector(el)].join(' >>> ');
  }
  return out;
}
