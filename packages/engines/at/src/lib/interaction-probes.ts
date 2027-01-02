import type { Page, PageContext } from '@clear-a11y/browser';
import { CAPTCHA_HINT_SELECTOR, type Finding } from '@clear-a11y/core';
import { authPasteBlockedRule, detectAuthPasteBlocked } from '../rules/auth-paste-blocked.js';
import {
  characterKeyShortcutRule,
  continueTrial,
  detectCharacterKeyShortcut,
  isShortcutSettingsOpener,
  SHORTCUT_KEYS,
  SHORTCUT_TOGGLE_NAME,
  shortcutsLeftOn,
  type ControlTrial,
  type KeyPressEffect,
} from '../rules/character-key-shortcut.js';
import {
  detectDragWithoutAlternative,
  dragWithoutAlternativeRule,
} from '../rules/drag-without-alternative.js';
import {
  changesSameContent,
  detectMotionActuation,
  isMotionControl,
  MOTION_CONTROL_NAME,
  motionActuationOutcome,
  motionActuationRule,
  type MotionProbe,
} from '../rules/motion-actuation.js';
import {
  detectPointerDownAction,
  isPointerDownCandidate,
  pointerDownActionRule,
} from '../rules/pointer-down-action.js';
import { keepAwayFromCaptcha } from './captcha-guard.js';
import { atFinding, quote } from './findings.js';
import type { WatchEffects } from './listener-spy.js';
import { isSafeToProbe } from './safe-controls.js';

/** What the interaction probes need from the Prober. */
export interface ProbeDriver {
  readonly ctx: PageContext;
  readonly page: Page;
  fresh(replay?: boolean): Promise<void>;
  outOfTime(): boolean;
  /** True when the main frame navigated since the last `fresh()`. */
  navigatedSinceFresh(): boolean;
}

/** At most this many pointer-down candidates are pressed per page. */
const MAX_POINTER_TARGETS = 10;
/** How long a probe waits for a handler's effect (ms). */
const EFFECT_WAIT_MS = 60;

interface ReadResult {
  windowListeners: string[];
  drag: Array<{
    selector: string;
    draggable: boolean;
    listeners: string[];
    nativeControl: boolean;
    alternative: boolean;
    name: string;
  }>;
  auth: Array<{
    selector: string;
    pasteBlocked: boolean;
    autocompleteOff: boolean;
    loginPassword: boolean;
    label: string;
  }>;
  pointer: Array<{ selector: string; listeners: string[]; name: string }>;
  documentKeys: boolean;
}

const wait = (page: Page, ms: number) =>
  page.evaluate((t) => new Promise<void>((r) => setTimeout(r, t)), ms);

/**
 * Interaction probes on a fresh load with the listener spy installed:
 * motion listeners and what they change (2.5.4), drag/swipe targets without alternatives (2.5.7, 2.5.1), password and
 * code fields that block paste (3.3.8), actions on pointer down (2.5.2) and single-character
 * shortcuts (2.1.4).
 */
export async function probeInteractions(d: ProbeDriver): Promise<Finding[]> {
  const findings: Finding[] = [];
  await d.fresh();
  const read = await readPage(d.page);
  // Password and one-time-code fields: does a cancelable paste get cancelled? Never tried in a
  // CAPTCHA or a form that holds one (#232).
  const pasteable = await keepAwayFromCaptcha(d.page, read.auth, (f) => f.selector);
  const blocked = await readPasteBlocked(
    d.page,
    pasteable.map((f) => f.selector),
  );
  read.auth = read.auth.map((f) => ({ ...f, pasteBlocked: blocked.has(f.selector) }));

  // at/motion-actuation
  const motion = detectMotionActuation({ windowListeners: read.windowListeners });
  if (motion.length) {
    // If the probe breaks (the page navigates), ask as before: motion was not measured.
    const probe = await probeMotion(d, motion).catch((): MotionProbe => ({ listeners: motion }));
    const outcome = motionActuationOutcome(probe);
    if (outcome) {
      findings.push(
        atFinding(d.ctx, motionActuationRule, {
          selector: 'html',
          confidence: 0.6,
          message: outcome.message,
          question: outcome.question,
          evidence: {
            data: {
              listeners: motion,
              ...(probe.changed ? { changed: probe.changed.slice(0, 10) } : {}),
              ...(probe.alternative ? { alternative: probe.alternative } : {}),
              ...(probe.disable ? { disable: probe.disable } : {}),
              notFound: outcome.missing,
            },
          },
        }),
      );
    }
  }

  // at/drag-without-alternative
  for (const target of read.drag) {
    if (!detectDragWithoutAlternative(target)) continue;
    findings.push(
      atFinding(d.ctx, dragWithoutAlternativeRule, {
        selector: target.selector,
        ...(target.name ? { name: target.name } : {}),
        confidence: 0.6,
        message: `${target.draggable ? 'These items are draggable' : 'This element is operated by dragging or swiping'} (${[target.draggable ? 'draggable="true"' : '', ...target.listeners].filter(Boolean).join(', ')}), and there is no button, menu or field next to it. People who cannot hold a press while moving may have no other way to do the same thing.`,
        question:
          'Can everything done by dragging or swiping here also be done with single taps or clicks (for example Previous/Next or Move up/Move down buttons)?',
        evidence: { data: { draggable: target.draggable, listeners: target.listeners } },
      }),
    );
  }

  // at/auth-paste-blocked
  for (const field of read.auth) {
    const problem = detectAuthPasteBlocked(field);
    if (!problem) continue;
    const label = field.label ? quote(field.label) : field.selector;
    findings.push(
      atFinding(d.ctx, authPasteBlockedRule, {
        selector: field.selector,
        ...(field.label ? { name: field.label } : {}),
        confidence: problem === 'paste-blocked' ? 0.85 : 0.6,
        message:
          problem === 'paste-blocked'
            ? `The ${label} field cancels paste, so people cannot paste a password or code from a password manager or another app and must remember and retype it.`
            : `The login field ${label} sets autocomplete="off", which tells password managers not to fill it, pushing people to remember and retype their password.`,
        evidence: { data: { ...field } },
      }),
    );
  }

  // at/pointer-down-action
  const pointerTargets = read.pointer
    .filter((p) => isPointerDownCandidate(p.listeners))
    .slice(0, MAX_POINTER_TARGETS);
  let dirty = true; // the paste check above may have changed the page
  for (const target of pointerTargets) {
    if (d.outOfTime()) break;
    if (dirty) await d.fresh();
    dirty = false;
    const effects = await pressDown(d, target.selector);
    if (!effects) continue;
    const changedOnDown = effects.domChanged || effects.navigated;
    dirty = changedOnDown || effects.focusMoved || effects.scrolled;
    if (!detectPointerDownAction({ listeners: target.listeners, changedOnDown })) continue;
    findings.push(
      atFinding(d.ctx, pointerDownActionRule, {
        selector: target.selector,
        ...(target.name ? { name: target.name } : {}),
        confidence: 0.75,
        message: `${target.name ? quote(target.name) : target.selector} acts as soon as the pointer goes down (${target.listeners.join(', ')}, no click or up handler): the page ${effects.navigated ? 'navigated' : 'changed'} before the button was released, so moving away to cancel is impossible.`,
        evidence: { data: { listeners: target.listeners, effects } },
      }),
    );
  }

  // at/character-key-shortcut
  if (read.documentKeys && !d.outOfTime()) {
    const probe = await probeShortcutKeys(d);
    const found = probe.hits.map((h) => h.key);
    // If looking for a setting fails (the page broke on reload), report every key.
    const trials = found.length
      ? await probeShortcutControls(d, found, probe.baselineChanges).catch(() => [])
      : [];
    const left = new Set(shortcutsLeftOn(found, trials));
    const hits = probe.hits.filter((h) => left.has(h.key));
    if (hits.length) {
      const keys = hits.map((h) => h.key);
      findings.push(
        atFinding(d.ctx, characterKeyShortcutRule, {
          selector: 'html',
          confidence: 0.6,
          message: `Pressing ${keys.map((k) => `"${k}"`).join(', ')} with nothing focused does something on the page (${describeEffects(hits)})${trials.length ? `; flipping ${trials.length > 1 ? 'the shortcut checkboxes or switches' : 'the shortcut checkbox or switch'} the engine tried on the page did not stop ${keys.length > 1 ? 'them' : 'it'}` : ''}. Speech input users trigger single-key shortcuts by accident when they dictate.`,
          question: `Can the single-key shortcut${keys.length > 1 ? 's' : ''} ${keys.join(', ')} be turned off or remapped to use Ctrl/Alt/Meta, or do ${keys.length > 1 ? 'they' : 'it'} only work while a specific component has focus?`,
          evidence: {
            data: {
              keys: hits,
              ...(trials.length ? { controlsTried: trials.map((t) => t.control) } : {}),
            },
          },
        }),
      );
    }
  }
  return findings;
}

function describeEffects(hits: KeyPressEffect[]): string {
  const kinds = new Set<string>();
  for (const h of hits) {
    if (h.focusMoved) kinds.add('focus moved');
    if (h.domChanged) kinds.add('content changed');
    if (h.scrolled) kinds.add('the page scrolled');
    if (h.navigated) kinds.add('the URL changed');
  }
  return [...kinds].join(', ');
}

function readPage(page: Page): Promise<ReadResult> {
  return page.evaluate((): ReadResult => {
    const h = window.__clearA11y!;
    const spy = window.__clearA11yListeners;
    const types = (t: EventTarget | null) => spy?.types(t) ?? [];
    const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
    const nameOf = (el: Element) =>
      clean(el.getAttribute('aria-label') ?? (el as HTMLElement).innerText).slice(0, 80);
    const live = (el: Element) => !el.closest('[aria-hidden=true], [inert]') && h.isVisible(el);
    const all = Array.from(document.body?.querySelectorAll('*') ?? []).filter(live);

    // Drag and swipe targets, grouped: draggable items by their list, handlers by element.
    const DOWN = ['mousedown', 'pointerdown', 'touchstart'];
    const MOVE = ['mousemove', 'pointermove', 'touchmove'];
    const ALT = 'button, [role=button], select, input:not([type=hidden]), [role=slider]';
    const groups = new Map<Element, { draggable: boolean; listeners: Set<string> }>();
    for (const el of all) {
      const t = types(el);
      const draggable = el.getAttribute('draggable') === 'true';
      const handlers =
        t.includes('dragstart') ||
        t.includes('drop') ||
        (t.some((x) => DOWN.includes(x)) && t.some((x) => MOVE.includes(x)));
      if (!draggable && !handlers) continue;
      // Draggable items are reported once, on their list; handler elements on themselves.
      const container = draggable ? (el.parentElement ?? el) : el;
      const g = groups.get(container) ?? { draggable: false, listeners: new Set<string>() };
      g.draggable ||= draggable;
      for (const x of t) g.listeners.add(x);
      groups.set(container, g);
    }
    const drag = [...groups].map(([container, g]) => {
      const region = container.parentElement ?? container;
      return {
        selector: h.selector(container),
        draggable: g.draggable,
        listeners: [...g.listeners].filter((x) => x !== 'click'),
        // Native controls, and slider widgets (dragging the thumb; the track takes clicks).
        nativeControl: container.matches(
          'input, textarea, select, [contenteditable=true], [role=slider], [role=scrollbar]',
        ),
        alternative: Array.from(region.querySelectorAll(ALT)).some(
          (b) => b !== container && !b.contains(container) && h.isVisible(b),
        ),
        name: nameOf(container).slice(0, 60),
      };
    });

    // Password and one-time-code fields: does a cancelable paste get cancelled?
    const auth = Array.from(
      document.querySelectorAll<HTMLInputElement>(
        'input[type=password], input[autocomplete~="one-time-code" i]',
      ),
    )
      .filter(live)
      .map((el) => {
        // The paste itself is tried later, only on fields away from a CAPTCHA (#232).
        const ac = (
          el.getAttribute('autocomplete') ??
          el.form?.getAttribute('autocomplete') ??
          ''
        ).toLowerCase();
        return {
          selector: h.selector(el),
          pasteBlocked: false,
          autocompleteOff: ac.trim() === 'off',
          loginPassword:
            el.type === 'password' &&
            !!el.form &&
            el.form.querySelectorAll('input[type=password]').length === 1 &&
            !ac.includes('new-password'),
          label: clean(
            Array.from(el.labels ?? [])
              .map((l) => l.textContent)
              .join(' ') || el.getAttribute('aria-label'),
          ),
        };
      });

    const pointer = all
      .map((el) => ({ el, listeners: types(el) }))
      .filter((p) => p.listeners.some((x) => DOWN.includes(x)))
      .map((p) => ({ selector: h.selector(p.el), listeners: p.listeners, name: nameOf(p.el) }));

    return {
      windowListeners: [...types(window), ...types(document)],
      drag,
      auth,
      pointer,
      documentKeys: [window, document, document.documentElement, document.body].some((t) =>
        types(t).some((x) => x.startsWith('key')),
      ),
    };
  });
}

/** Fires a cancelable paste at each field; returns the selectors of the fields that cancelled it. */
async function readPasteBlocked(page: Page, selectors: readonly string[]): Promise<Set<string>> {
  if (selectors.length === 0) return new Set();
  const list = await page
    .evaluate(
      (sels: string[]) => {
        const out: string[] = [];
        for (const sel of sels) {
          const el = document.querySelector(sel);
          if (!el) continue;
          const paste = new ClipboardEvent('paste', {
            bubbles: true,
            cancelable: true,
            clipboardData: new DataTransfer(),
          });
          const notCancelled = el.dispatchEvent(paste);
          if (!notCancelled || paste.defaultPrevented) out.push(sel);
        }
        return out;
      },
      [...selectors],
    )
    .catch(() => [] as string[]);
  return new Set(list);
}

/** True when the control is away from any CAPTCHA (#232), so a probe may press or click it. */
async function awayFromCaptcha(d: ProbeDriver, selector: string): Promise<boolean> {
  return (await keepAwayFromCaptcha(d.page, [selector], (s) => s)).length === 1;
}

/** Presses (without releasing) the centre of the element, then releases far away. */
async function pressDown(d: ProbeDriver, selector: string): Promise<WatchEffects | undefined> {
  if (!(await awayFromCaptcha(d, selector))) return undefined;
  const box = await d.page
    .locator(selector)
    .first()
    .boundingBox({ timeout: 1_000 })
    .catch(() => null);
  if (!box || box.width < 1 || box.height < 1) return undefined;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await d.page.mouse.move(x, y);
  await d.page.evaluate(() => window.__clearA11yListeners?.watch(false));
  await d.page.mouse.down();
  let effects: WatchEffects | undefined;
  try {
    await wait(d.page, EFFECT_WAIT_MS);
    effects = await d.page.evaluate(() => window.__clearA11yListeners?.effects());
  } catch {
    // The press navigated away and destroyed the context.
  }
  if (d.navigatedSinceFresh()) {
    effects = { domChanged: true, focusMoved: false, scrolled: false, navigated: true };
  }
  // Release outside the element (an up there must not trigger anything).
  await d.page.mouse.move(0, 0).catch(() => undefined);
  await d.page.mouse.up().catch(() => undefined);
  return effects;
}

/** Removes focus and selection, then starts watching for side effects. */
const blurAndWatch = (d: ProbeDriver, withStyle: boolean) =>
  d.page.evaluate((s) => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    window.getSelection()?.removeAllRanges();
    window.__clearA11yListeners?.watch(s);
  }, withStyle);

/** Presses one key with nothing focused and returns what it did (undefined if unreadable). */
async function pressAndWatch(d: ProbeDriver, key: string): Promise<KeyPressEffect | undefined> {
  await blurAndWatch(d, true);
  await d.page.keyboard.press(key);
  let effects: WatchEffects | undefined;
  try {
    await wait(d.page, EFFECT_WAIT_MS);
    effects = await d.page.evaluate(() => window.__clearA11yListeners?.effects());
  } catch {
    effects = undefined;
  }
  if (d.navigatedSinceFresh())
    effects = { domChanged: true, focusMoved: false, scrolled: false, navigated: true };
  return effects ? { key, ...effects } : undefined;
}

/** Presses each shortcut key with nothing focused and records what happened. */
async function probeShortcutKeys(d: ProbeDriver): Promise<ShortcutKeyResult> {
  await d.fresh();
  // Baseline: does the page change by itself while nobody presses anything?
  await blurAndWatch(d, true);
  await wait(d.page, EFFECT_WAIT_MS * 2);
  const baseline = await d.page.evaluate(() => window.__clearA11yListeners?.effects());
  const baselineChanges = baseline?.domChanged ?? false;

  // Quick pass: every key in a row under one watch. Most pages (an Escape handler, a Ctrl+K
  // search) react to none of them, and then one pass is enough. Only if something happened is
  // each key pressed on its own to find which ones are shortcuts.
  await blurAndWatch(d, true);
  for (const key of SHORTCUT_KEYS) await d.page.keyboard.press(key);
  let quick: WatchEffects | undefined;
  try {
    await wait(d.page, EFFECT_WAIT_MS);
    quick = await d.page.evaluate(() => window.__clearA11yListeners?.effects());
  } catch {
    quick = undefined;
  }
  const navigated = d.navigatedSinceFresh();
  if (
    quick &&
    !navigated &&
    !detectCharacterKeyShortcut({ baselineChanges, presses: [{ key: '*', ...quick }] }).length
  )
    return { baselineChanges, hits: [] };
  await d.fresh();

  const presses: KeyPressEffect[] = [];
  for (const key of SHORTCUT_KEYS) {
    if (d.outOfTime()) break;
    const press = await pressAndWatch(d, key);
    if (!press) continue;
    presses.push(press);
    // Reload only after a press that did something, so the next key starts from the same page.
    if (detectCharacterKeyShortcut({ baselineChanges, presses: [press] }).length) await d.fresh();
  }
  return { baselineChanges, hits: detectCharacterKeyShortcut({ baselineChanges, presses }) };
}

interface ShortcutKeyResult {
  baselineChanges: boolean;
  hits: KeyPressEffect[];
}

/** At most this many checkboxes and switches are tried as a shortcut setting. */
const MAX_SHORTCUT_TOGGLES = 6;
/** At most this many "Keyboard shortcuts" buttons are opened to look for a setting behind them. */
const MAX_SHORTCUT_OPENERS = 2;

interface PageControl {
  selector: string;
  name: string;
  /** Selector to click: the control, or its label when the native input is visually replaced. */
  click: string;
}

/**
 * Visible, enabled checkboxes and switches whose name is about shortcuts, keys or modifiers
 * (`isShortcutToggle`), leaving out `exclude`. Radios are left out: picking one sets a state
 * (a view, a filter) that can make a key a no-op without being a shortcut setting.
 */
function readToggles(
  page: Page,
  exclude: readonly string[],
  name: RegExp = SHORTCUT_TOGGLE_NAME,
): Promise<PageControl[]> {
  return page.evaluate(
    ({ pattern, max, exclude }) => {
      const h = window.__clearA11y;
      if (!h) return [];
      const re = new RegExp(pattern, 'i');
      const skip = new Set(exclude);
      // checkVisibility also catches content of a closed <details>, which still has a box.
      const shown = (el: Element) => h.isVisible(el) && (el.checkVisibility?.() ?? true);
      const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
      const labelsOf = (el: HTMLElement) => Array.from((el as HTMLInputElement).labels ?? []);
      const nameOf = (el: HTMLElement) =>
        clean(el.getAttribute('aria-label')) ||
        clean(
          labelsOf(el)
            .map((l) => l.innerText)
            .join(' '),
        ) ||
        clean(el.innerText);
      const out: Array<{ selector: string; name: string; click: string }> = [];
      for (const el of Array.from(
        document.querySelectorAll<HTMLElement>(
          'input[type=checkbox], [role=switch], [role=checkbox]',
        ),
      )) {
        if (out.length >= max) break;
        if ((el as HTMLInputElement).disabled || el.getAttribute('aria-disabled') === 'true')
          continue;
        if (el.closest('[aria-hidden=true], [inert]')) continue;
        const selector = h.selector(el);
        const name = nameOf(el).slice(0, 80);
        if (skip.has(selector) || !re.test(name)) continue;
        // A native checkbox may be visually replaced by its styled label: click the label then.
        const label = shown(el) ? undefined : labelsOf(el).find(shown);
        if (!shown(el) && !label) continue;
        out.push({ selector, name, click: label ? h.selector(label) : selector });
      }
      return out;
    },
    { pattern: name.source, max: MAX_SHORTCUT_TOGGLES, exclude },
  );
}

/** Visible buttons and disclosure summaries (not form submit buttons), with their names. */
function readButtons(page: Page): Promise<PageControl[]> {
  return page.evaluate((captcha: string) => {
    const h = window.__clearA11y;
    if (!h) return [];
    // Never a control in a CAPTCHA or in a form that holds one (#232).
    const nearCaptcha = (el: Element) => {
      try {
        return !!el.closest(captcha) || !!el.closest('form')?.querySelector(captcha);
      } catch {
        return true;
      }
    };
    const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
    return Array.from(
      document.querySelectorAll<HTMLElement>(
        'button[type=button], button:not([type]), [role=button], input[type=button], summary',
      ),
    )
      .filter(
        (el) =>
          h.isVisible(el) &&
          !el.closest('[aria-hidden=true], [inert]') &&
          // A button with no type submits its form.
          !(el instanceof HTMLButtonElement && el.type === 'submit' && el.form) &&
          !nearCaptcha(el),
      )
      .map((el) => {
        const selector = h.selector(el);
        const name = (
          clean(el.getAttribute('aria-label')) ||
          clean(el.innerText) ||
          (el instanceof HTMLInputElement ? clean(el.value) : '')
        ).slice(0, 80);
        return { selector, name, click: selector };
      });
  }, CAPTCHA_HINT_SELECTOR);
}

/**
 * Clicks a control, then scrolls everything back to the top-left (where a fresh load starts), so
 * a scroll shortcut isn't judged against a page Playwright scrolled to reach the control. False if
 * it could not be clicked or the click left the page.
 */
async function clickControl(d: ProbeDriver, selector: string): Promise<boolean> {
  if (!(await awayFromCaptcha(d, selector))) return false;
  const ok = await d.page
    .locator(selector)
    .first()
    .click({ timeout: 1_000 })
    .then(() => true)
    .catch(() => false);
  if (!ok || d.navigatedSinceFresh()) return false;
  await d.page
    .evaluate(() => {
      window.scrollTo(0, 0);
      for (const el of Array.from(document.querySelectorAll('*')))
        if (el.scrollTop || el.scrollLeft) el.scrollTo(0, 0);
    })
    .catch(() => undefined);
  return !d.navigatedSinceFresh();
}

/**
 * Looks for a control on the page that turns the shortcuts off or remaps them (2.1.4's
 * exceptions), by trying it: from a fresh load, flip each visible checkbox or switch about
 * shortcuts (and those behind a "Keyboard shortcuts" button), then press the keys again. A key
 * that no longer does anything has a working setting. Controls are not flipped back; the probe
 * reloads before each try.
 */
async function probeShortcutControls(
  d: ProbeDriver,
  keys: readonly string[],
  baselineChanges: boolean,
): Promise<ControlTrial[]> {
  const trials: ControlTrial[] = [];
  const still = () => shortcutsLeftOn(keys, trials);
  // Toggles that were clicked; one that couldn't be (hidden until an opener shows it) may be
  // tried again behind an opener.
  const tried = new Set<string>();
  const tryToggle = async (control: PageControl, opener?: PageControl) => {
    const left = still();
    if (!left.length || d.outOfTime()) return;
    // From a fresh load: open the settings (if any), then flip the control.
    const establish = async () => {
      await d.fresh();
      if (opener && !(await clickControl(d, opener.click))) return false;
      return clickControl(d, control.click);
    };
    if (!(await establish())) return;
    tried.add(control.selector);
    const stopped: string[] = [];
    let pressed = 0;
    for (const key of left) {
      if (d.outOfTime() || !continueTrial({ pressed, stopped: stopped.length })) break;
      const press = await pressAndWatch(d, key);
      if (!press || press.navigated) break;
      pressed++;
      if (!detectCharacterKeyShortcut({ baselineChanges, presses: [press] }).length) {
        stopped.push(key);
        continue;
      }
      // The key changed the page; start the next one from the same state, as the key probe does.
      if (!(await establish())) break;
    }
    trials.push({ control: opener ? `${opener.name} > ${control.name}` : control.name, stopped });
  };

  await d.fresh();
  const visible = await readToggles(d.page, []);
  const openers = (await readButtons(d.page))
    .filter((b) => isShortcutSettingsOpener(b.name))
    .slice(0, MAX_SHORTCUT_OPENERS);
  for (const toggle of visible) await tryToggle(toggle);

  for (const opener of openers) {
    if (!still().length || d.outOfTime()) break;
    await d.fresh();
    if (!(await clickControl(d, opener.click))) continue;
    // Only what the opener revealed: toggles not already tried.
    for (const toggle of await readToggles(d.page, [...tried])) await tryToggle(toggle, opener);
  }
  return trials;
}

/** At most this many controls are clicked looking for a motion alternative or setting. */
const MAX_MOTION_CONTROLS = 8;
/** Shake detectors often ignore a shake within a second of the last one, or of page load. */
const MOTION_RETRY_MS = 1_100;

/** Starts recording which elements change (DOM mutations, and form values and checked states). */
const startChangeWatch = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __clearA11yChanges?: { stop(): string[] } };
    w.__clearA11yChanges?.stop();
    const h = window.__clearA11y!;
    const fields = Array.from(
      document.querySelectorAll<HTMLInputElement>('input, textarea, select'),
    );
    const state = (f: HTMLInputElement) => `${f.value}|${f.checked}`;
    const before = fields.map(state);
    const hit = new Set<Element>();
    const add = (records: MutationRecord[]) => {
      for (const r of records) {
        const el = r.target instanceof Element ? r.target : r.target.parentElement;
        if (el) hit.add(el);
      }
    };
    const observer = new MutationObserver(add);
    observer.observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    w.__clearA11yChanges = {
      stop() {
        add(observer.takeRecords());
        observer.disconnect();
        fields.forEach((f, i) => {
          if (state(f) !== before[i]) hit.add(f);
        });
        delete w.__clearA11yChanges;
        return [...hit].filter((el) => el.isConnected).map((el) => h.selector(el));
      },
    };
  });

/** Stops recording and returns the selectors of the elements that changed. */
const stopChangeWatch = (page: Page): Promise<string[]> =>
  page.evaluate(
    () =>
      (
        window as unknown as { __clearA11yChanges?: { stop(): string[] } }
      ).__clearA11yChanges?.stop() ?? [],
  );

/**
 * Fires simulated motion events of the given types at window and document: four readings that
 * swing one way and back (tilting left and right, a shake), strong enough for usual thresholds.
 */
const dispatchMotion = (page: Page, types: readonly string[]) =>
  page.evaluate(
    (list: string[]) => {
      for (let i = 0; i < 4; i++) {
        const s = i % 2 ? -1 : 1;
        const motion = {
          acceleration: { x: 25 * s, y: 25 * s, z: 25 * s },
          accelerationIncludingGravity: { x: 25 * s, y: 25 * s, z: 9.8 + 25 * s },
          rotationRate: { alpha: 120 * s, beta: 120 * s, gamma: 120 * s },
          interval: 16,
        };
        const orientation = { alpha: s > 0 ? 90 : 270, beta: 45 * s, gamma: 45 * s };
        for (const type of list) {
          const turn = { ...orientation, absolute: type === 'deviceorientationabsolute' };
          const init: Record<string, unknown> = type === 'devicemotion' ? motion : turn;
          for (const target of [window, document] as EventTarget[]) {
            // The constructors exist only in secure contexts (https, localhost). Elsewhere a plain
            // event carries the same readings, so handlers still read them.
            let event: Event;
            if (type === 'devicemotion' && typeof DeviceMotionEvent === 'function')
              event = new DeviceMotionEvent(type, motion);
            else if (type !== 'devicemotion' && typeof DeviceOrientationEvent === 'function')
              event = new DeviceOrientationEvent(type, turn);
            else {
              event = new Event(type);
              for (const [key, value] of Object.entries(init))
                Object.defineProperty(event, key, { value });
            }
            target.dispatchEvent(event);
          }
        }
      }
    },
    [...types],
  );

/**
 * Measures what the page's motion listeners do (2.5.4), without a device: fires simulated motion
 * events and records what they change, leaving out what the page changes by itself. When motion
 * changes something, tries the page's controls from a fresh load each: one that changes the same
 * content is a user interface alternative, and a motion setting after which motion changes nothing
 * turns the response off. Never clicks controls whose name says they delete, buy or send
 * (`isSafeToProbe`), and counts only controls named for motion as an off setting, so a button that
 * happens to leave nothing for motion to change is not taken for one.
 */
async function probeMotion(d: ProbeDriver, listeners: string[]): Promise<MotionProbe> {
  await d.fresh();
  await startChangeWatch(d.page);
  await wait(d.page, EFFECT_WAIT_MS * 2);
  const own = new Set(await stopChangeWatch(d.page));
  const fire = async () => {
    await startChangeWatch(d.page);
    await dispatchMotion(d.page, listeners);
    await wait(d.page, EFFECT_WAIT_MS);
    return (await stopChangeWatch(d.page)).filter((s) => !own.has(s));
  };
  const motionChanges = async () => {
    const first = await fire();
    if (first.length) return first;
    await wait(d.page, MOTION_RETRY_MS);
    return fire();
  };

  const changed = await motionChanges();
  if (!changed.length) return { listeners, changed };
  const probe: MotionProbe = { listeners, changed };

  // An enabled slider, spin button or select among what motion changed is its own alternative.
  const slider = await d.page.evaluate((selectors: string[]) => {
    const h = window.__clearA11y!;
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (
        el?.matches(
          'input[type=range], input[type=number], select, [role=slider], [role=spinbutton]',
        ) &&
        !(el as HTMLInputElement).disabled &&
        el.getAttribute('aria-disabled') !== 'true' &&
        h.isVisible(el)
      )
        return (
          (el as HTMLInputElement).labels?.[0]?.innerText.trim() ||
          el.getAttribute('aria-label') ||
          sel
        );
    }
    return undefined;
  }, changed);
  if (slider) probe.alternative = slider;

  const toggles = await readToggles(d.page, [], MOTION_CONTROL_NAME);
  const buttons = (await readButtons(d.page)).filter((b) => isSafeToProbe(b.name));
  const seen = new Set<string>();
  const controls = [
    ...toggles,
    ...buttons.filter((b) => isMotionControl(b.name)),
    ...buttons.filter((b) => !isMotionControl(b.name)),
  ]
    .filter((c) => !seen.has(c.selector) && seen.add(c.selector))
    .slice(0, MAX_MOTION_CONTROLS);

  for (const control of controls) {
    if ((probe.alternative && probe.disable) || d.outOfTime()) break;
    const setting = isMotionControl(control.name);
    // A plain button is only worth clicking while no alternative has been found.
    if (probe.alternative && !setting) continue;
    await d.fresh();
    await startChangeWatch(d.page);
    if (!(await clickControl(d, control.click))) {
      await stopChangeWatch(d.page).catch(() => []);
      continue;
    }
    await wait(d.page, EFFECT_WAIT_MS);
    const clicked = (await stopChangeWatch(d.page)).filter((s) => !own.has(s));
    if (!probe.alternative && changesSameContent(changed, clicked))
      probe.alternative = control.name;
    if (!probe.disable && setting && !(await motionChanges()).length) probe.disable = control.name;
  }
  return probe;
}
