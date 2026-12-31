import { ensureHelpers, type Page } from '@clear-a11y/browser';
import {
  FORM_LIMITS,
  type FormControl,
  type FormField,
  type PageForm,
  type PageFormView,
} from './form-journey.js';

/** What `readFormJourney` returns: a page view without the runner's address, viewport and state. */
export type RawFormJourneyView = Pick<
  PageFormView,
  'title' | 'heading' | 'forms' | 'controls' | 'text'
>;

/**
 * Runs in the page (self-contained; uses `window.__clearA11y` for selectors and visibility when
 * present). Reads what the journey checks (3.3.7, 3.3.4) compare across steps: each form's address,
 * fields (type, name, autocomplete, label, whether it is shown, editable and holds a value, never
 * the value itself) and controls (submit buttons, links, checkboxes, radio buttons, selects), the
 * fields outside any form as one more form (`body`), the page's links and buttons, title and
 * main heading, and the text of `<main>` cut to 2,000 characters (for a grace period after a
 * deletion; only compared, never reported). It notes a confirm prompt written in the markup
 * (`data-confirm`, `data-turbo-confirm`, `hx-confirm`, `confirm(` in `onclick` or `onsubmit`),
 * never running it. Only reads: nothing is typed, pressed or submitted.
 */
export function readFormJourney(limits: typeof FORM_LIMITS): RawFormJourneyView {
  const helpers = window.__clearA11y;
  const selectorOf = (el: Element): string => helpers?.selector(el) ?? el.localName;
  const shown = (el: Element): boolean =>
    helpers ? helpers.isVisible(el) : (el as HTMLElement).getClientRects().length > 0;
  const clean = (s: string | null | undefined, max = 200) =>
    (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  const textOf = (el: Element | null): string => clean(el?.textContent);
  const here = location.href.split('#')[0];
  const resolve = (href: string | null): string => {
    if (href === null) return '';
    try {
      const u = new URL(href, document.baseURI);
      if (u.protocol !== 'http:' && u.protocol !== 'https:' && u.protocol !== 'file:') return '';
      u.hash = '';
      return u.href;
    } catch {
      return '';
    }
  };

  const labelOf = (el: Element): string => {
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const text = clean(
        by
          .split(/\s+/)
          .slice(0, 10)
          .map((id) => document.getElementById(id)?.textContent ?? '')
          .join(' '),
      );
      if (text) return text;
    }
    const aria = clean(el.getAttribute('aria-label'));
    if (aria) return aria;
    const labels = (el as HTMLInputElement).labels;
    if (labels && labels.length) {
      const text = clean(
        Array.from(labels)
          .map((l) => l.textContent ?? '')
          .join(' '),
      );
      if (text) return text;
    }
    return clean(el.getAttribute('title')) || clean(el.getAttribute('placeholder'));
  };
  const nameOf = (el: Element): string => {
    const aria = clean(el.getAttribute('aria-label'));
    if (aria) return aria;
    if (el instanceof HTMLInputElement) return clean(el.value || el.getAttribute('alt'));
    const img = el.querySelector('img[alt]');
    return textOf(el) || clean(img?.getAttribute('alt')) || clean(el.getAttribute('title'));
  };

  // A confirm prompt written in the markup (Rails, Turbo, htmx, inline handlers). Read, never run.
  const CONFIRM_ATTRS = ['data-confirm', 'data-turbo-confirm', 'hx-confirm'];
  const asksOnPress = (el: Element): boolean =>
    CONFIRM_ATTRS.some((a) => el.hasAttribute(a)) ||
    ['onclick', 'onsubmit'].some((a) =>
      (el.getAttribute(a) ?? '').slice(0, 500).includes('confirm('),
    );

  const fieldOf = (el: Element): FormField => {
    const tag = el.localName;
    const input = el as HTMLInputElement;
    const type = tag === 'input' ? (el.getAttribute('type') ?? 'text').toLowerCase() : 'text';
    const value =
      tag === 'select' ? (el as HTMLSelectElement).value : (input.value ?? '').toString();
    return {
      selector: selectorOf(el),
      tag,
      type,
      name: clean(el.getAttribute('name'), 100),
      autocomplete: clean(el.getAttribute('autocomplete')),
      label: labelOf(el),
      rendered: shown(el),
      editable: !input.disabled && !input.readOnly,
      // Whether it holds a value, only: the value is never read out of the page.
      filled: value.length > 0,
      list: tag === 'input' && input.list !== null,
    };
  };

  const controlOf = (el: Element): FormControl | undefined => {
    const tag = el.localName;
    const selector = selectorOf(el);
    if (tag === 'a') {
      const href = resolve(el.getAttribute('href'));
      return { selector, kind: 'link', name: nameOf(el), ...(href ? { href } : {}) };
    }
    if (tag === 'select') {
      const options = Array.from((el as HTMLSelectElement).options)
        .slice(0, limits.maxOptions)
        .map((o) => clean(o.textContent, 100));
      return { selector, kind: 'select', name: labelOf(el), options };
    }
    if (tag === 'input') {
      const type = (el.getAttribute('type') ?? 'text').toLowerCase();
      if (type === 'checkbox' || type === 'radio')
        return { selector, kind: type, name: labelOf(el) };
      if (type === 'submit' || type === 'image')
        return {
          selector,
          kind: 'submit',
          name: nameOf(el),
          ...(asksOnPress(el) ? { confirms: true } : {}),
        };
      if (type === 'button' || type === 'reset')
        return { selector, kind: 'button', name: nameOf(el) };
      return undefined;
    }
    if (tag === 'button') {
      const type = (el.getAttribute('type') ?? 'submit').toLowerCase();
      const inForm = (el as HTMLButtonElement).form !== null;
      return {
        selector,
        kind: type === 'submit' && inForm ? 'submit' : 'button',
        name: nameOf(el),
        ...(asksOnPress(el) ? { confirms: true } : {}),
      };
    }
    return {
      selector,
      kind: el.getAttribute('role') === 'link' ? 'link' : 'button',
      name: nameOf(el),
    };
  };

  const FIELDS = 'input, select, textarea';
  const CONTROLS = 'a[href], button, input, select, [role="button"], [role="link"]';
  const SEARCH_NAME = /^(?:q|s|query|search|keywords?|searchterm|search_query)$/i;
  const isSearch = (root: Element): boolean =>
    root.getAttribute('role') === 'search' ||
    root.closest('[role="search"], search') !== null ||
    root.querySelector('input[type="search"]') !== null ||
    Array.from(root.querySelectorAll('input'))
      .slice(0, limits.maxFields)
      .some((i) => SEARCH_NAME.test(i.name));

  const readForm = (root: Element, selector: string, own: (el: Element) => boolean): PageForm => {
    const fields = Array.from(root.querySelectorAll(FIELDS))
      .filter(own)
      .slice(0, limits.maxFields)
      .map(fieldOf);
    const controls = Array.from(root.querySelectorAll(CONTROLS))
      .filter(own)
      .slice(0, limits.maxControls * 2)
      .map(controlOf)
      .filter((c): c is FormControl => c !== undefined)
      .slice(0, limits.maxControls);
    let action = '';
    if (root instanceof HTMLFormElement) {
      const resolved = resolve(root.getAttribute('action'));
      action = resolved && resolved.split('?')[0] !== here.split('?')[0] ? resolved : '';
    }
    return {
      selector,
      action,
      search: isSearch(root),
      fields,
      controls,
      text: clean((root as HTMLElement).innerText, 2000),
      ...(asksOnPress(root) ? { confirms: true } : {}),
    };
  };

  const forms: PageForm[] = Array.from(document.querySelectorAll('form'))
    .slice(0, limits.maxForms)
    .map((form) => readForm(form, selectorOf(form), () => true));
  // Fields outside any form (single-page apps), as one more form with no address of its own.
  const loose = Array.from(document.querySelectorAll(FIELDS)).filter(
    (el) => (el as HTMLInputElement).form === null && el.closest('form') === null,
  );
  if (loose.length && document.body) {
    forms.push(
      readForm(
        document.body,
        'body',
        (el) => (el as HTMLInputElement).form === null && el.closest('form') === null,
      ),
    );
  }

  const controls = Array.from(
    document.querySelectorAll(
      'a[href], button, input[type="submit"], input[type="button"], [role="button"], [role="link"]',
    ),
  )
    .slice(0, limits.maxPageControls)
    .map(controlOf)
    .filter((c): c is FormControl => c !== undefined);

  const main = document.querySelector('main, [role="main"]');
  const h1 = main?.querySelector('h1') ?? document.querySelector('h1');
  return {
    title: clean(document.title),
    heading: textOf(h1),
    forms,
    controls,
    // Only compared (a grace period after a deletion), never reported.
    text: clean(((main ?? document.body) as HTMLElement | null)?.innerText, 2000),
  };
}

/** Reads a page's forms and controls for the journey checks (3.3.7, 3.3.4). */
export async function readFormJourneyView(
  page: Page,
  url: string,
  viewport: string,
  state: string,
): Promise<PageFormView> {
  await ensureHelpers(page);
  const raw = await page.evaluate(readFormJourney, FORM_LIMITS);
  return { url, viewport, state, ...raw };
}
