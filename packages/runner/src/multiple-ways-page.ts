import type { PageWayMarkers } from './multiple-ways.js';

/**
 * Runs in the page (self-contained; uses `window.__clearA11y` for selectors when present). Reads
 * what the 2.4.5 pass needs beyond links: a search landmark or field, and whether the page marks
 * itself as a step in a process (`aria-current="step"`, a list or navigation labelled as steps or
 * progress, or "Step 2 of 3" in its text), with its title and main heading. Hidden search fields
 * count: a collapsed search is still a search. Only reads.
 */
export function readWayMarkers(): PageWayMarkers {
  const helpers = window.__clearA11y;
  const selectorOf = (el: Element): string => helpers?.selector(el) ?? el.localName;
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const SEARCH_NAME = /^(?:q|s|query|search|keywords?|term|searchterm|search_query)$/i;

  let search: string | undefined;
  const landmark = document.querySelector('[role="search"], search');
  if (landmark) search = selectorOf(landmark);
  if (!search) {
    for (const input of Array.from(document.querySelectorAll('input')).slice(0, 300)) {
      const type = (input.getAttribute('type') ?? 'text').toLowerCase();
      if (type !== 'search' && type !== 'text') continue;
      const words = [
        input.getAttribute('aria-label'),
        input.getAttribute('placeholder'),
        input.id,
        input.labels?.[0]?.textContent,
      ]
        .map((s) => clean(s).toLowerCase().slice(0, 200))
        .join(' ');
      if (type === 'search' || SEARCH_NAME.test(input.name) || /\bsearch\b/.test(words)) {
        search = selectorOf(input);
        break;
      }
    }
  }

  let step: string | undefined;
  if (document.querySelector('[aria-current="step"]')) step = 'aria-current="step"';
  if (!step) {
    for (const el of Array.from(
      document.querySelectorAll('nav[aria-label], ol[aria-label], ul[aria-label], [role="list"]'),
    ).slice(0, 50)) {
      const label = clean(el.getAttribute('aria-label')).toLowerCase().slice(0, 200);
      if (/\b(?:steps?|progress)\b/.test(label)) {
        step = `a list labelled "${label}"`;
        break;
      }
    }
  }
  if (!step) {
    // Bounded text and quantifiers: no overlapping repeats (ReDoS).
    const text = (document.body?.innerText ?? '').slice(0, 20000);
    const match = /\bstep\s{0,3}\d{1,3}\s{0,3}(?:of|\/)\s{0,3}\d{1,3}\b/i.exec(text);
    if (match) step = `"${clean(match[0])}"`;
  }

  const main = document.querySelector('main, [role="main"]');
  const h1 = main?.querySelector('h1') ?? document.querySelector('h1');
  return {
    ...(search ? { search } : {}),
    ...(step ? { step } : {}),
    title: clean(document.title).slice(0, 200),
    heading: clean(h1?.textContent).slice(0, 200),
  };
}
