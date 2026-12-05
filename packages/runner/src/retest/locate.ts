import { ensureHelpers, type Page } from '@clear-a11y/browser';
import type { Finding, LocateMethod } from '@clear-a11y/core';
import { SOURCE_ATTRIBUTE_NAMES, sourceRefFromAttributes } from '@clear-a11y/repo';

/** Where a previous finding's element is now, and how it was found. */
export interface Location {
  method: Exclude<LocateMethod, 'none'>;
  selector: string;
}

/** Collapses whitespace and case, so "Save  to\nwishlist" and "save to wishlist" compare equal. */
export function normalizeName(value: string | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * True when a selector names one element by id (`#save`), which survives a tag change. Positional
 * paths (`body > div:nth-of-type(2)`) can point at a different element after an edit, so they are
 * only trusted when the element's text still carries the old accessible name.
 */
export function isIdSelector(selector: string): boolean {
  return /^#[^\s>+~,:[\]]+$/.test(selector);
}

interface SelectorProbe {
  count: number;
  /** Accessible-name-like text of the single match: aria-label, alt, title, value or text. */
  text?: string;
  selector?: string;
}

/** Runs in the page: how many elements `sel` matches, and the text and stable selector of one. */
function probeSelector(sel: string): SelectorProbe {
  let els: NodeListOf<Element>;
  try {
    els = document.querySelectorAll(sel);
  } catch {
    return { count: 0 };
  }
  const el = els[0];
  const helpers = window.__clearA11y;
  if (els.length !== 1 || !el || !helpers) return { count: els.length };
  const text =
    el.getAttribute('aria-label') ??
    el.getAttribute('alt') ??
    el.getAttribute('title') ??
    (el as HTMLInputElement).value ??
    el.textContent ??
    '';
  return { count: 1, text: String(text), selector: helpers.selector(el) };
}

/** Runs in the page: elements whose own name or text equals `name`, deepest matches only. */
function findByText(name: string): string[] {
  const norm = (s: string | null | undefined) =>
    (s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  const own = (el: Element) =>
    [
      el.getAttribute('aria-label'),
      el.getAttribute('alt'),
      el.getAttribute('title'),
      (el as HTMLInputElement).value,
      el.textContent,
    ].map(norm);
  const hits = Array.from(document.body.querySelectorAll('*')).filter(
    (el) => !['SCRIPT', 'STYLE', 'TEMPLATE'].includes(el.tagName) && own(el).includes(name),
  );
  // Keep the innermost: an ancestor whose text equals the name only because of this child is not it.
  const deepest = hits.filter((el) => !hits.some((h) => h !== el && el.contains(h)));
  const helpers = window.__clearA11y;
  return helpers ? deepest.slice(0, 5).map((el) => helpers.selector(el)) : [];
}

/** Runs in the page: source attributes of tagged elements (capped), with their selectors. */
function sourceTagged(names: string[]): Array<{ selector: string; attrs: Record<string, string> }> {
  const query = names.map((n) => `[${n}]`).join(',');
  const helpers = window.__clearA11y;
  if (!helpers) return [];
  return Array.from(document.querySelectorAll(query))
    .slice(0, 2000)
    .map((el) => ({
      selector: helpers.selector(el),
      attrs: Object.fromEntries(
        names.filter((n) => el.hasAttribute(n)).map((n) => [n, el.getAttribute(n) ?? '']),
      ),
    }));
}

const sameFile = (a: string, b: string) => a === b || a.endsWith(`/${b}`) || b.endsWith(`/${a}`);

/**
 * Finds the element of a previous finding on a live page, trying in order: the old selector, the
 * source file and line (elements tagged with source attributes), role plus accessible name, then
 * the accessible name or text. Returns undefined when none finds exactly one element.
 */
export async function locateElement(page: Page, previous: Finding): Promise<Location | undefined> {
  await ensureHelpers(page);
  const { selector, name, role } = previous.target;
  const wanted = normalizeName(name);

  const bySelector = await page.evaluate(probeSelector, selector).catch(() => undefined);
  if (bySelector?.count === 1 && bySelector.selector) {
    const textOk = !wanted || normalizeName(bySelector.text).includes(wanted);
    if (isIdSelector(selector) || textOk)
      return { method: 'selector', selector: bySelector.selector };
  }

  if (previous.source) {
    const src = previous.source;
    const tagged = await page
      .evaluate(sourceTagged, [...SOURCE_ATTRIBUTE_NAMES])
      .catch(() => [] as Array<{ selector: string; attrs: Record<string, string> }>);
    const hits = tagged.filter((t) => {
      const ref = sourceRefFromAttributes(t.attrs);
      return ref && sameFile(ref.file, src.file) && ref.line === src.line;
    });
    if (hits.length === 1 && hits[0]) return { method: 'source', selector: hits[0].selector };
  }

  if (role && name) {
    const loc = page.getByRole(role as Parameters<Page['getByRole']>[0], { name, exact: true });
    if ((await loc.count().catch(() => 0)) === 1) {
      const sel = await loc
        .evaluate((el) => window.__clearA11y?.selector(el))
        .catch(() => undefined);
      if (sel) return { method: 'role-name', selector: sel };
    }
  }

  if (wanted) {
    const found = await page.evaluate(findByText, wanted).catch(() => [] as string[]);
    if (found.length === 1 && found[0]) return { method: 'text', selector: found[0] };
  }
  return undefined;
}
