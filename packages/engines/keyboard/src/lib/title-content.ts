import { ensureHelpers, type PageContext } from '@clear-a11y/browser';
import {
  classifyTitleOnly,
  groupTitleOnly,
  TITLE_ONLY_QUESTION,
  titleOnlyContentRule,
  titleOnlyMessage,
  type TitleOnlyFacts,
} from '../rules/title-only-content.js';
import type { Draft } from './engine.js';

/** Most elements with a `title` attribute read per page (a fixed read; not reported). */
export const MAX_TITLE_ELEMENTS = 500;

/**
 * Runs in the page (needs `ensureHelpers`). Facts about the first `max` elements with a non-empty
 * `title` attribute, for `classifyTitleOnly`. Reads only: nothing is hovered or focused.
 */
export function readTitleFacts(max: number): (TitleOnlyFacts & { selector: string })[] {
  const h = window.__clearA11y;
  const out: (TitleOnlyFacts & { selector: string })[] = [];
  if (!h || !document.body) return out;
  const FOCUSABLE =
    'a[href], area[href], button, input:not([type=hidden]), select, textarea, iframe, summary, [contenteditable=""], [contenteditable="true"], [tabindex]';
  const tabbable = (c: Element): boolean =>
    c.matches(FOCUSABLE) &&
    (c as HTMLElement).tabIndex >= 0 &&
    !(c as HTMLButtonElement).disabled &&
    !c.closest('[inert]');
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
  let pageText: string | null = null;
  const visibleText = (): string => {
    if (pageText !== null) return pageText;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let seen = '';
    for (let n = walker.nextNode(); n && seen.length < 200_000; n = walker.nextNode()) {
      const parent = n.parentElement;
      if (!parent || !h.isVisible(parent)) continue;
      seen += ` ${n.textContent ?? ''}`;
    }
    pageText = norm(seen);
    return pageText;
  };
  const all = Array.from(document.body.querySelectorAll('[title]')).slice(0, max);
  for (const el of all) {
    const title = (el.getAttribute('title') ?? '').slice(0, 300);
    if (!title.trim()) continue;
    const foreign = !(el instanceof HTMLElement);
    let insideControl = false;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (tabbable(p)) {
        insideControl = true;
        break;
      }
    }
    const t = norm(title);
    out.push({
      selector: h.selector(el),
      tag: foreign ? 'svg' : el.localName,
      role: el.getAttribute('role') ?? '',
      title,
      ownText: ((el as HTMLElement).innerText ?? el.textContent ?? '').slice(0, 300),
      visible: h.isVisible(el),
      focusable: tabbable(el),
      insideControl,
      insideLabel: !!el.closest('label, legend'),
      elsewhere: t.length >= 20 && visibleText().includes(t),
    });
  }
  return out;
}

/**
 * keyboard/title-only-content (2.1.1, `needs-review`), default state only. Reads the elements
 * with a `title` attribute (at most `MAX_TITLE_ELEMENTS`) and reports those the keyboard can't
 * reach whose title words aren't already on screen, one finding per title text, at most `max`.
 */
export async function checkTitleOnlyContent(ctx: PageContext, max: number): Promise<Draft[]> {
  const { page } = ctx;
  await ensureHelpers(page);
  const facts = await page.evaluate(readTitleFacts, MAX_TITLE_ELEMENTS);
  const hits = facts.filter((f) => classifyTitleOnly(f) !== null);
  return groupTitleOnly(hits, max).map((g) => ({
    rule: titleOnlyContentRule,
    selector: g.selector,
    ...(g.ownText.trim() ? { name: g.ownText.replace(/\s+/g, ' ').trim().slice(0, 80) } : {}),
    tier: 'needs-review',
    confidence: 0.4,
    message: titleOnlyMessage(g),
    question: TITLE_ONLY_QUESTION,
    evidence: {
      data: {
        title: g.title,
        sameTitle: g.count,
        ...(g.others.length ? { others: g.others } : {}),
      },
    },
  }));
}
