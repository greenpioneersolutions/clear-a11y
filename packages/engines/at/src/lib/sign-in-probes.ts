/**
 * The sign-in checks that dispatch events (WCAG 3.3.8, #232 item 4), on a fresh load:
 * - at/split-code-paste: a made-up code is pasted (a synthetic, cancelable ClipboardEvent, as
 *   at/auth-paste-blocked does) into the first of a group of one-character code boxes that has no
 *   autocomplete="one-time-code"; the check reads whether the code reached every box.
 * - at/code-copy-blocked: a cancelable `copy` is dispatched on a sign-in code shown on the page,
 *   and `user-select` is read around it.
 *
 * Safety: nothing in or near a CAPTCHA is touched (`keepAwayFromCaptcha`). Before the paste, the
 * page's forms are kept from submitting (submit events are cancelled, `submit()` and
 * `requestSubmit()` do nothing) and requests that aren't GET are refused (`fetch`, XHR,
 * `sendBeacon`), so a page that sends the code as soon as the last box fills sends nothing. The
 * guards stay until the page is loaded again, which this probe does before it returns.
 */
import type { Page } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import { classifyCharGroup } from '../rules/partial-password.js';
import { detectSplitCodePaste, probeCode, splitCodePasteRule } from '../rules/split-code-paste.js';
import {
  codeCopyBlockedRule,
  detectCodeCopyBlocked,
  isSignInCode,
} from '../rules/code-copy-blocked.js';
import { keepAwayFromCaptcha } from './captcha-guard.js';
import { atFinding, quote } from './findings.js';
import type { ProbeDriver } from './interaction-probes.js';
import { readSignInPage, type RawCharGroup } from './sign-in-checks.js';

/** Most code groups pasted into per page. */
const MAX_PASTE_GROUPS = 3;
/** Most shown codes read per page. */
const MAX_CODES = 30;
/** How long the paste probe waits for the page to spread the code (ms). */
const PASTE_WAIT_MS = 120;

/** A text on the page that may be a code to copy, as read in the page. */
export interface RawShownCode {
  selector: string;
  text: string;
  context: string;
  selectNone: boolean;
  html: string;
}

/**
 * Runs in the page (self-contained): short, code-like texts in elements with no child elements,
 * with the text around them and whether they or an ancestor have `user-select: none`. Reads only.
 */
export function readShownCodes(args: { max: number }): RawShownCode[] {
  const h = window.__clearA11y!;
  const clean = (s: string | null | undefined, max = 300) =>
    (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  const textOf = (el: Element | null | undefined, max = 300) =>
    el ? clean((el as HTMLElement).innerText ?? el.textContent, max) : '';
  const selectNone = (el: Element): boolean => {
    for (let p: Element | null = el; p && p !== document.documentElement; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.userSelect === 'none' || s.getPropertyValue('-webkit-user-select') === 'none')
        return true;
    }
    return false;
  };
  const out: RawShownCode[] = [];
  const all = Array.from(document.body?.querySelectorAll('*') ?? []).slice(0, 5000);
  for (const el of all) {
    if (out.length >= args.max) break;
    if (el.children.length > 0 || el.closest('script, style, template, input, textarea, select'))
      continue;
    const text = clean(el.textContent, 80);
    if (text.length < 4 || text.length > 64 || !/[0-9]/.test(text)) continue;
    if (el.closest('[aria-hidden=true], [inert]') || !h.isVisible(el)) continue;
    const region =
      el.closest(
        'section, article, form, fieldset, dialog, [role=dialog], [role=region], figure',
      ) ??
      el.parentElement?.parentElement ??
      el.parentElement;
    let heading = '';
    for (let p: Element | null = el; p && !heading; p = p.parentElement) {
      let before = p.previousElementSibling;
      while (before && !/^H[1-6]$/.test(before.tagName)) before = before.previousElementSibling;
      if (before) heading = textOf(before, 120);
    }
    out.push({
      selector: h.selector(el),
      text,
      context: clean([el.getAttribute('aria-label'), heading, textOf(region, 600)].join(' '), 800),
      selectNone: selectNone(el),
      html: h.snippet(el),
    });
  }
  return out;
}

/** Runs in the page: dispatches a cancelable copy on each element; the ones whose copy was blocked. */
function copyBlocked(selectors: string[]): string[] {
  const out: string[] = [];
  for (const sel of selectors) {
    const el = document.querySelector(sel);
    if (!el) continue;
    const data = new DataTransfer();
    const copy = new ClipboardEvent('copy', {
      bubbles: true,
      cancelable: true,
      clipboardData: data,
    });
    const notCancelled = el.dispatchEvent(copy);
    // A handler that cancels the copy but puts the code on the clipboard itself is fine.
    if ((!notCancelled || copy.defaultPrevented) && data.getData('text/plain') === '')
      out.push(sel);
  }
  return out;
}

/**
 * Runs in the page: keeps the page from submitting or sending anything, pastes `code` into the
 * first box the way a browser would (paste, then beforeinput and input when the page doesn't
 * cancel it), waits, and counts the boxes that hold a character. Null when a box is missing.
 */
export function pasteIntoBoxes(args: {
  boxes: string[];
  code: string;
  wait: number;
}): Promise<number | null> {
  const boxes = args.boxes.map((s) => document.querySelector(s));
  if (boxes.length === 0 || boxes.some((b) => !(b instanceof HTMLInputElement)))
    return Promise.resolve(null);
  const inputs = boxes as HTMLInputElement[];

  // Never submit and never send: the guards stay until the page is loaded again.
  window.addEventListener(
    'submit',
    (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
  const refuse = (): void => undefined;
  HTMLFormElement.prototype.submit = refuse;
  HTMLFormElement.prototype.requestSubmit = refuse;
  const fetchOriginal = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const method = (
      init?.method ?? (input instanceof Request ? input.method : 'GET')
    ).toUpperCase();
    return method === 'GET' || method === 'HEAD'
      ? fetchOriginal(input, init)
      : Promise.reject(new TypeError('Blocked while Clear A11Y checks the code boxes'));
  };
  const xhr = XMLHttpRequest.prototype;
  const open = xhr.open as (this: XMLHttpRequest, ...a: unknown[]) => void;
  const send = xhr.send;
  const methods = new WeakMap<XMLHttpRequest, string>();
  xhr.open = function (this: XMLHttpRequest, ...a: unknown[]) {
    methods.set(this, String(a[0]).toUpperCase());
    open.apply(this, a);
  } as typeof xhr.open;
  xhr.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
    const m = methods.get(this) ?? 'GET';
    if (m === 'GET' || m === 'HEAD') send.call(this, body);
  };
  if (navigator.sendBeacon) navigator.sendBeacon = () => false;

  const first = inputs[0]!;
  first.focus();
  const data = new DataTransfer();
  data.setData('text/plain', args.code);
  const paste = new ClipboardEvent('paste', {
    bubbles: true,
    cancelable: true,
    clipboardData: data,
  });
  const notCancelled = first.dispatchEvent(paste);
  if (notCancelled && !paste.defaultPrevented) {
    const before = new InputEvent('beforeinput', {
      bubbles: true,
      cancelable: true,
      inputType: 'insertFromPaste',
      dataTransfer: data,
    });
    if (first.dispatchEvent(before) && !before.defaultPrevented) {
      const max = first.maxLength > 0 ? first.maxLength : args.code.length;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      const value = args.code.slice(0, max);
      if (setter) setter.call(first, value);
      else first.value = value;
      first.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          inputType: 'insertFromPaste',
          dataTransfer: data,
        }),
      );
    }
  }
  return new Promise((resolve) => {
    setTimeout(() => {
      requestAnimationFrame(() =>
        resolve(inputs.filter((b) => b.isConnected && b.value.trim() !== '').length),
      );
    }, args.wait);
  });
}

/** Pastes a code into a group's first box; how many boxes filled, or undefined when unknown. */
async function pasteProbe(
  d: ProbeDriver,
  page: Page,
  g: RawCharGroup,
): Promise<number | undefined> {
  const filled = await page
    .evaluate(pasteIntoBoxes, {
      boxes: g.boxes,
      code: probeCode(g.boxes.length),
      wait: PASTE_WAIT_MS,
    })
    .catch(() => null);
  if (d.navigatedSinceFresh() || filled === null) return undefined;
  return filled;
}

/** Split code boxes that ignore a pasted code, and sign-in codes that can't be copied. */
export async function probeSignIn(d: ProbeDriver): Promise<Finding[]> {
  const findings: Finding[] = [];
  await d.fresh();
  const raw = await d.page
    .evaluate(readSignInPage, { maxFields: 100, maxGroups: 20 })
    .catch(() => null);
  const shown = await d.page.evaluate(readShownCodes, { max: MAX_CODES }).catch(() => []);

  // at/code-copy-blocked: the copy is dispatched only on code-like texts next to sign-in words.
  const candidates = await keepAwayFromCaptcha(
    d.page,
    shown.filter((c) => isSignInCode(c.text, c.context)),
    (c) => c.selector,
  );
  const blocked = new Set(
    candidates.length
      ? await d.page
          .evaluate(
            copyBlocked,
            candidates.map((c) => c.selector),
          )
          .catch(() => [])
      : [],
  );
  for (const c of candidates) {
    const problems = detectCodeCopyBlocked({ ...c, copyCancelled: blocked.has(c.selector) });
    if (!problems.length) continue;
    const how = [
      problems.includes('select-none') ? "it can't be selected (user-select: none)" : '',
      problems.includes('copy-cancelled') ? 'the page cancels copying it' : '',
    ]
      .filter(Boolean)
      .join(', and ');
    findings.push(
      atFinding(d.ctx, codeCopyBlockedRule, {
        selector: c.selector,
        confidence: 0.5,
        message: `The sign-in code ${quote(c.text)} is shown on the page, but ${how}. People must read it and retype it, character by character.`,
        question: `The code ${quote(c.text)} can't be copied in the usual way (${how}). Is there another way to copy or send it, such as a Copy button, so people don't have to retype it?`,
        evidence: { html: c.html, data: { problems, context: c.context.slice(0, 200) } },
      }),
    );
  }

  // at/split-code-paste: only groups of code boxes with no one-time-code token.
  const groups = (raw?.groups ?? []).filter(
    (g) => !g.oneTimeCode && classifyCharGroup({ ...g, count: g.boxes.length }) === 'split-code',
  );
  const pasteable = (await keepAwayFromCaptcha(d.page, groups, (g) => g.boxes[0])).slice(
    0,
    MAX_PASTE_GROUPS,
  );
  let dirty = false;
  for (const g of pasteable) {
    if (d.outOfTime()) break;
    if (dirty) await d.fresh();
    dirty = true;
    // Every box, not only the first, must be away from a CAPTCHA.
    if ((await keepAwayFromCaptcha(d.page, g.boxes, (s) => s)).length !== g.boxes.length) continue;
    const filled = await pasteProbe(d, d.page, g);
    if (!detectSplitCodePaste({ oneTimeCode: g.oneTimeCode, boxes: g.boxes.length, filled }))
      continue;
    findings.push(
      atFinding(d.ctx, splitCodePasteRule, {
        selector: g.selector,
        confidence: 0.75,
        message: `This code is split into ${g.boxes.length} boxes with no autocomplete="one-time-code", and a ${g.boxes.length}-character code pasted into the first box filled ${filled} of them. People who copy the code from a message or an app must retype it box by box.`,
        evidence: {
          html: g.html,
          data: { boxes: g.boxes, filled: filled ?? 0, pasted: probeCode(g.boxes.length).length },
        },
      }),
    );
  }
  // The paste guards stay in the page until it is loaded again.
  if (dirty) await d.fresh();
  return findings;
}
