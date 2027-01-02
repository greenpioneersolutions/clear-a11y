import {
  deadlineIn,
  ensureHelpers,
  gotoAndSettle,
  isSameDocument,
  pastDeadline,
  type Page,
  type PageContext,
  type PageHelpers,
} from '@clear-a11y/browser';
import { createFinding, type Finding } from '@clear-a11y/core';
import {
  parityKeys,
  parityMessage,
  parityQuestion,
  parityTally,
  parityVerdict,
  pointerOnlyStateRule,
  type ParityEntry,
  type ParityFacts,
  type ParityKey,
  type ParityTally,
  type ParityVerdict,
} from '../rules/pointer-only-state.js';
import { unsafeToPress } from './behavior-overlay.js';
import { ENGINE_NAME } from './engine.js';
import { pressGuard } from './press-guard.js';

/** One pointer action on the way to a state, from a freshly loaded page. */
export interface PointerStep {
  action: 'click' | 'hover';
  selector: string;
}

/**
 * A state another engine opened with the pointer (engine-states' explorer). The runner hands it
 * over; this engine never imports engine-states.
 */
export interface PointerState {
  /** The state's id, e.g. "menu:open#account". */
  id: string;
  /** menu, dialog, accordion, tab, tooltip, disclosure or popover. */
  kind: string;
  /** Human description, e.g. 'Menu opened by click on "Account"'. */
  label: string;
  /** The pointer actions that open it, in order; the last one shows the content. */
  steps: readonly PointerStep[];
  /** Selectors of the content it shows. */
  content: readonly string[];
  /** True when the state is open on `page` (engine-states' own check). */
  verify(page: Page): Promise<boolean>;
}

export interface StateParityOptions {
  /** Wait after focus or a key press before reading the page, in ms. Default 150. */
  settleMs?: number;
  /** Longest wait for a state to open after a key press, in ms. Default 600. */
  openWaitMs?: number;
  /** Time allowed for every state, in ms. Default: a quarter of `timeoutMs`. */
  budgetMs?: number;
  /** Most states checked; more are reported as a cap for the rule. Default 10. */
  maxStates?: number;
  /** Most Tab presses in the walk that looks for another way in. Default 150. */
  maxWalkStops?: number;
}

export interface StateParityResult {
  findings: Finding[];
  /** "N of M" for the page: how many pointer-opened states the keyboard reached. */
  tally: ParityTally;
}

/** Roles of items in composite widgets, and of fields: engine-widgets checks their contracts. */
const WIDGET_ROLES = [
  'tab',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'treeitem',
  'gridcell',
  'row',
  'radio',
  'combobox',
  'slider',
  'spinbutton',
  'textbox',
  'searchbox',
];

/** Containers whose items move focus with the arrow keys (roving `tabindex`). */
const COMPOSITE_CONTAINERS = [
  'tablist',
  'menubar',
  'menu',
  'tree',
  'grid',
  'treegrid',
  'listbox',
  'radiogroup',
  'toolbar',
];

interface EntryInfo {
  found: boolean;
  widget: boolean;
  entry: ParityEntry;
  /** The element keyboard users would focus, or null. */
  selector: string | null;
  tag: string;
  role: string;
  type: string;
  haspopup: boolean;
  navigates: boolean;
  submits: boolean;
  /** The entry point's name, to keep away from "Sign out" and "Accept" (page text: untrusted). */
  name: string;
  /** The trigger's own accessible name, for the message (page text: untrusted). */
  triggerName: string;
  html: string;
  /** Other focusable controls that name the state's content, when there's no entry point. */
  alternatives: { selector: string; name: string; tag: string; role: string; type: string }[];
}

/**
 * Runs in the page (self-contained; needs `ensureHelpers`). Where keyboard users would start to
 * use the trigger: the trigger when Tab stops on it, the control around it, the first control in
 * it, or the field its `<label>` labels. With none, the focusable controls elsewhere that name the
 * state's content (`aria-controls`, `href="#id"`, `popovertarget`, `data-target`). Also says
 * whether the trigger belongs to a composite widget or is a field (engine-widgets' contracts).
 */
export function parityEntry(args: {
  trigger: string;
  content: string[];
  widgetRoles: string[];
  containers: string[];
}): EntryInfo {
  const H = window.__clearA11y as PageHelpers;
  const empty: EntryInfo = {
    found: false,
    widget: false,
    entry: 'none',
    selector: null,
    tag: '',
    role: '',
    type: '',
    haspopup: false,
    navigates: false,
    submits: false,
    name: '',
    triggerName: '',
    html: '',
    alternatives: [],
  };
  const el = H.query(args.trigger);
  if (!(el instanceof HTMLElement)) return empty;
  const clean = (s: string | null | undefined) =>
    (s ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const nameOf = (e: Element): string =>
    clean(e.getAttribute('aria-label')) ||
    clean((e as HTMLElement).innerText ?? e.textContent) ||
    clean(e.getAttribute('title'));
  const roleOf = (e: Element) => (e.getAttribute('role') ?? '').trim().toLowerCase();
  const typeOf = (e: Element) =>
    e instanceof HTMLInputElement || e instanceof HTMLButtonElement ? e.type.toLowerCase() : '';
  const info: EntryInfo = {
    ...empty,
    found: true,
    triggerName: nameOf(el),
    html: H.snippet(el, 300),
  };
  const editable = (e: Element): boolean => {
    if (e instanceof HTMLSelectElement || e instanceof HTMLTextAreaElement) return true;
    if (e instanceof HTMLElement && e.isContentEditable) return true;
    if (!(e instanceof HTMLInputElement)) return false;
    return !['button', 'submit', 'reset', 'image', 'checkbox', 'radio'].includes(e.type);
  };
  const containers = args.containers.map((r) => `[role="${r}"]`).join(',');
  if (
    args.widgetRoles.includes(roleOf(el)) ||
    editable(el) ||
    (containers && el.closest(containers))
  ) {
    return { ...info, widget: true };
  }
  const controls =
    'a[href], area[href], button, input:not([type="hidden"]), select, textarea, summary, [tabindex]';
  const usable = (c: Element | null): c is HTMLElement =>
    c instanceof HTMLElement &&
    c.tabIndex >= 0 &&
    !(c as HTMLButtonElement).disabled &&
    !c.closest('[inert]') &&
    H.isVisible(c);
  let entry: HTMLElement | null = null;
  let kind: ParityEntry = 'none';
  if (usable(el)) {
    entry = el;
    kind = 'self';
  }
  if (!entry) {
    const around = el.parentElement?.closest(controls) ?? null;
    if (usable(around)) {
      entry = around;
      kind = 'ancestor';
    }
  }
  if (!entry) {
    const inside = Array.from(el.querySelectorAll(controls)).find(usable) ?? null;
    if (inside) {
      entry = inside;
      kind = 'descendant';
    }
  }
  if (!entry) {
    const label = el.closest('label');
    const control = label?.control ?? null;
    if (usable(control)) {
      entry = control;
      kind = 'label-control';
    }
  }
  const sameDoc = (href: string): boolean => {
    try {
      const u = new URL(href, location.href);
      return (
        u.origin === location.origin &&
        u.pathname === location.pathname &&
        u.search === location.search
      );
    } catch {
      return false;
    }
  };
  if (entry) {
    const form = (entry as HTMLButtonElement).form ?? null;
    const type = typeOf(entry);
    return {
      ...info,
      entry: kind,
      selector: H.selector(entry),
      tag: entry.tagName.toLowerCase(),
      role: roleOf(entry),
      type,
      haspopup: (() => {
        const v = (entry.getAttribute('aria-haspopup') ?? el.getAttribute('aria-haspopup') ?? '')
          .trim()
          .toLowerCase();
        return v !== '' && v !== 'false';
      })(),
      navigates:
        (entry instanceof HTMLAnchorElement || entry instanceof HTMLAreaElement) &&
        entry.hasAttribute('href') &&
        !sameDoc(entry.getAttribute('href') ?? ''),
      submits:
        !!form &&
        ((entry instanceof HTMLButtonElement && type === 'submit') ||
          (entry instanceof HTMLInputElement && (type === 'submit' || type === 'image'))),
      name: nameOf(entry),
    };
  }
  // No way in from the trigger: other controls that name the content the state shows.
  const ids = new Set<string>();
  for (const sel of args.content.slice(0, 10)) {
    for (let n: Element | null = H.query(sel); n && n !== document.body; n = n.parentElement) {
      if (n.id) ids.add(n.id);
    }
  }
  const alternatives: EntryInfo['alternatives'] = [];
  if (ids.size) {
    const names = (e: Element): string[] => {
      const out = (e.getAttribute('aria-controls') ?? '').split(/\s+/).filter(Boolean);
      const pop = e.getAttribute('popovertarget');
      if (pop) out.push(pop);
      for (const a of ['href', 'data-target', 'data-bs-target']) {
        const v = e.getAttribute(a) ?? '';
        if (v.startsWith('#') && v.length > 1) out.push(v.slice(1));
      }
      return out;
    };
    for (const c of Array.from(document.querySelectorAll(controls))) {
      if (alternatives.length >= 2) break;
      if (c === el || el.contains(c) || !usable(c)) continue;
      if (!names(c).some((id) => ids.has(id))) continue;
      alternatives.push({
        selector: H.selector(c),
        name: nameOf(c),
        tag: c.tagName.toLowerCase(),
        role: roleOf(c),
        type: typeOf(c),
      });
    }
  }
  return { ...info, alternatives };
}

/** Runs in the page (needs `ensureHelpers`). Moves focus to `selector`; true when it took focus. */
export function focusOn(selector: string): boolean {
  const H = window.__clearA11y as PageHelpers;
  (document.activeElement as HTMLElement | null)?.blur?.();
  const el = H.query(selector) as HTMLElement | null;
  if (!el) return false;
  el.focus();
  return H.deepActive() === el;
}

/**
 * Runs in the page. What is drawn: a hash of the page's text and the number of rendered elements,
 * to tell whether a key press changed anything. Self-contained.
 */
export function drawnSignature(): string {
  const text = (document.body?.innerText ?? '').slice(0, 200_000);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  let shown = 0;
  const all = document.body ? document.body.getElementsByTagName('*') : null;
  if (all) {
    const n = Math.min(all.length, 20_000);
    for (let i = 0; i < n; i++) if ((all.item(i)?.getClientRects().length ?? 0) > 0) shown++;
  }
  return `${hash.toString(16)}:${shown}`;
}

/**
 * Runs in the page (self-contained; needs `ensureHelpers`), once per Tab press of the walk. The
 * focused element's selector ('' when focus is on the page itself or left it) and, for each
 * state, whether its content shows or holds focus.
 */
export function walkProbe(contents: string[][]): { active: string; hits: boolean[] } {
  const H = window.__clearA11y as PageHelpers;
  const active = H.deepActive();
  return {
    active: active ? H.selector(active) : '',
    hits: contents.map((sels) =>
      sels.slice(0, 10).some((s) => {
        const el = H.query(s);
        return !!el && (H.isVisible(el) || (!!active && el.contains(active)));
      }),
    ),
  };
}

const keyName = (k: ParityKey): string => (k === 'Space' ? ' ' : k);

/**
 * Checks from the keyboard the states another engine opened with a click or a hover
 * (keyboard/pointer-only-state, 2.1.1). For each state, on a fresh load of the page in its default
 * state: the keyboard entry point of its trigger (the trigger, the control around or inside it,
 * its label's field, or another control that names the content) gets focus, then the keys its role
 * expects are pressed one at a time (`parityKeys`). A state counts as reached when focus or a key
 * opens it as engine-states' own check sees it. States with no entry point share one Tab walk over
 * the whole page, which counts them reached when a Tab stop shows them or lands in them.
 *
 * Runs only in a page's default state, never on a recorded flow's step. `ctx.page` must be a
 * fresh load; it is loaded again after every key press that changed the page. As in the overlay
 * probe, requests other than GET and HEAD are aborted, navigations to another document get an
 * empty `204`, `window.open` does nothing, and Enter and Space are never pressed on controls with
 * destructive or setting names or on submit buttons.
 */
export async function checkStateParity(
  ctx: PageContext,
  states: readonly PointerState[],
  options: StateParityOptions = {},
): Promise<StateParityResult> {
  const none: StateParityResult = {
    findings: [],
    tally: parityTally([]),
  };
  if (ctx.flowStep || !states.length) return none;
  const maxStates = options.maxStates ?? 10;
  if (maxStates <= 0) return none;
  const page = ctx.page;
  const url = page.url();
  const guard = pressGuard(page, url);
  await page.route('**/*', guard);
  // Before the page's scripts run, `window.open` is always the browser's: a page that declares its
  // own global `open` (a menu's `function open(index)`) replaces the stub, as it should.
  await page.addInitScript(() => {
    window.open = () => null;
  });
  await stubWindowOpen(page);
  try {
    return await checkStates(ctx, states, {
      url,
      maxStates,
      settleMs: options.settleMs ?? 150,
      openWaitMs: options.openWaitMs ?? 600,
      maxWalkStops: options.maxWalkStops ?? 150,
      deadline: deadlineIn(ctx, options.budgetMs ?? Math.floor(ctx.config.timeoutMs * 0.25)),
    });
  } finally {
    await page.unroute('**/*', guard).catch(() => undefined);
  }
}

/** Thrown when the time budget ran out before every key of a state was pressed. */
class ParityCut extends Error {
  constructor() {
    super('keyboard parity: time budget ran out');
  }
}

interface Run {
  url: string;
  maxStates: number;
  settleMs: number;
  openWaitMs: number;
  maxWalkStops: number;
  deadline: number;
}

interface Checked {
  state: PointerState;
  /** The step the keyboard got stuck on (or the last one). */
  step: PointerStep;
  info: EntryInfo;
  facts: ParityFacts;
}

async function checkStates(
  ctx: PageContext,
  states: readonly PointerState[],
  run: Run,
): Promise<StateParityResult> {
  const page = ctx.page;
  const ruleId = pointerOnlyStateRule.id;
  const todo = states.slice(0, run.maxStates);
  // A read cap: the states past it go unchecked, so their findings can't look fixed.
  if (states.length > todo.length) ctx.reportIncomplete?.('cap', { ruleId });
  const checked: Checked[] = [];
  let dirty = false;
  let failed = false;
  for (const state of todo) {
    if (pastDeadline(ctx, run.deadline)) {
      ctx.reportIncomplete?.('time-budget', { ruleId });
      break;
    }
    if (dirty || !isSameDocument(page.url(), run.url)) await fresh(page, run, ctx);
    dirty = false;
    let cut = false;
    const result = await checkState(ctx, state, run).catch((err: unknown) => {
      cut = err instanceof ParityCut;
      return undefined;
    });
    dirty = true;
    if (result) checked.push(result);
    else if (cut) {
      // Out of time between keys: the state is unproven, not pointer-only.
      ctx.reportIncomplete?.('time-budget', { ruleId });
      break;
    } else if (!failed) {
      // A state the check couldn't finish: its finding, if any, mustn't look fixed.
      failed = true;
      ctx.reportIncomplete?.('incomplete', { ruleId });
    }
  }

  // States with no way in from their trigger share one Tab walk over the whole page.
  const walkers = checked.filter(
    (c) => !c.facts.missing && !c.facts.shownAtRest && !c.facts.widget && c.facts.entry === 'none',
  );
  if (walkers.length) {
    if (dirty || !isSameDocument(page.url(), run.url)) await fresh(page, run, ctx);
    const walk = await tabWalk(ctx, walkers, run).catch(() => undefined);
    walkers.forEach((c, i) => {
      c.facts.walk = walk ? (walk.revealed[i] ? 'revealed' : walk.end) : 'capped';
    });
  }

  const verdicts: ParityVerdict[] = checked.map((c) => parityVerdict(c.facts));
  const tally = parityTally(verdicts);
  const findings: Finding[] = [];
  checked.forEach((c, i) => {
    const v = verdicts[i];
    if (v?.outcome !== 'pointer-only') return;
    const message = {
      kind: c.state.kind,
      pointer: c.step.action,
      triggerName: c.info.triggerName,
      trigger: c.step.selector,
      reason: v.reason,
      entry: c.facts.entry,
      keysTried: c.facts.keysTried,
      changedBy: c.facts.changedBy,
    };
    findings.push(
      createFinding({
        ruleId,
        wcag: pointerOnlyStateRule.wcag,
        tier: v.tier,
        // Just under the rules it overlaps with, so theirs is kept on an equal tier (dedupe.ts).
        confidence: v.tier === 'likely' ? (v.proven ? 0.75 : 0.7) : 0.5,
        engine: ENGINE_NAME,
        page: { url: ctx.url, state: ctx.state, viewport: ctx.viewport.name },
        target: {
          selector: c.step.selector,
          ...(c.info.triggerName ? { name: c.info.triggerName } : {}),
        },
        message: parityMessage(message),
        ...(v.tier === 'needs-review' ? { question: parityQuestion(message) } : {}),
        fix: pointerOnlyStateRule.fix,
        evidence: {
          ...(c.info.html ? { html: c.info.html } : {}),
          data: {
            reason: v.reason,
            // A deterministic case, measured before any promotion to `violation` (#193).
            proven: v.proven,
            state: c.state.id,
            stateLabel: c.state.label,
            kind: c.state.kind,
            // Both paths: what the pointer did, and what the keyboard tried.
            pointerPath: c.state.steps.map((s) => ({ action: s.action, selector: s.selector })),
            keyboardPath: {
              entry: c.facts.entry,
              entrySelector: c.info.selector,
              focusShowedIt: c.facts.shownOnFocus,
              keysTried: c.facts.keysTried,
              keysSkipped: c.facts.keysSkipped,
              changedBy: c.facts.changedBy,
              tabWalk: c.facts.walk,
            },
            // "N of M" for the page: pointer-opened states the keyboard reached.
            parity: { reached: tally.reached, checked: tally.checked },
          },
        },
      }),
    );
  });
  return { findings, tally };
}

async function fresh(page: Page, run: Run, ctx: PageContext): Promise<void> {
  await gotoAndSettle(page, run.url, ctx.config.timeoutMs);
  await stubWindowOpen(page);
}

/**
 * True when a function's source (its last 200 characters) is the browser's own, as
 * `Function.prototype.toString` prints it: `function open() { [native code] }`. Pure.
 */
export function isNativeCode(source: string): boolean {
  return /\{\s*\[native code\]\s*\}$/.test(source.slice(-200).trim());
}

/**
 * Makes `window.open` do nothing on a loaded page, only while it is still the browser's own. A
 * page whose script declares a global `function open(...)` owns that name: replacing it would
 * break the page's own handlers (an APG menu button whose click calls `open(0)`), and keys would
 * look like they do nothing.
 */
async function stubWindowOpen(page: Page): Promise<void> {
  const source = await page
    .evaluate(() =>
      typeof window.open === 'function' ? Function.prototype.toString.call(window.open) : '',
    )
    .catch(() => '');
  if (!isNativeCode(source)) return;
  await page.evaluate(() => {
    window.open = () => null;
  });
}

/** Pointer away and focus cleared, so the next try starts clean. */
async function settleClean(page: Page, settleMs: number): Promise<void> {
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  if (settleMs > 0) await page.waitForTimeout(settleMs);
}

/** Polls `verify` until it holds or `waitMs` passes. */
async function opensWithin(page: Page, state: PointerState, waitMs: number): Promise<boolean> {
  const until = Date.now() + waitMs;
  for (;;) {
    if (await state.verify(page).catch(() => false)) return true;
    if (Date.now() >= until) return false;
    await page.waitForTimeout(100);
  }
}

const blankFacts = (kind: string): ParityFacts => ({
  kind,
  missing: false,
  shownAtRest: false,
  widget: false,
  entry: 'none',
  shownOnFocus: false,
  keysTried: [],
  keysSkipped: [],
  openedBy: null,
  changedBy: null,
  walk: 'not-run',
});

/**
 * One state: each pointer step replayed with keys only. An earlier step counts as done when a
 * key changed the page; the last when the state opened. Stops at the first step the keyboard
 * can't do and returns that step's facts.
 */
async function checkState(ctx: PageContext, state: PointerState, run: Run): Promise<Checked> {
  const page = ctx.page;
  const last = state.steps.length - 1;
  const lastStep = state.steps[last];
  if (!lastStep) throw new Error(`state ${state.id} has no steps`);
  /** Keys that did the earlier steps, replayed after each reload. */
  const done: { selector: string; key: ParityKey | 'focus' }[] = [];
  const replayDone = async (): Promise<void> => {
    await fresh(page, run, ctx);
    await ensureHelpers(page);
    await settleClean(page, 0);
    for (const d of done) {
      await page.evaluate(focusOn, d.selector);
      if (d.key !== 'focus') await page.keyboard.press(keyName(d.key));
      if (run.settleMs > 0) await page.waitForTimeout(run.settleMs);
    }
  };
  await ensureHelpers(page);
  await settleClean(page, run.settleMs);
  const facts = blankFacts(state.kind);
  if (await state.verify(page).catch(() => false)) {
    facts.shownAtRest = true;
    return { state, step: lastStep, info: emptyInfo(), facts };
  }

  for (const [i, step] of state.steps.entries()) {
    const isLast = i === last;
    Object.assign(facts, blankFacts(state.kind));
    const info = await page.evaluate(parityEntry, {
      trigger: step.selector,
      content: isLast ? [...state.content] : [],
      widgetRoles: WIDGET_ROLES,
      containers: COMPOSITE_CONTAINERS,
    });
    if (!info.found) return { state, step, info, facts: { ...facts, missing: true } };
    if (info.widget) return { state, step, info, facts: { ...facts, widget: true } };
    facts.entry = info.entry;

    // The ways in, in order: the entry point, else (last step only) controls naming the content.
    const ways: { selector: string; role: Parameters<typeof parityKeys>[0]; entry: ParityEntry }[] =
      [];
    if (info.selector) {
      ways.push({
        selector: info.selector,
        entry: info.entry,
        role: {
          tag: info.tag,
          role: info.role,
          type: info.type,
          haspopup: info.haspopup,
          navigates: info.navigates,
          submits: info.submits,
          unsafe: unsafeToPress(info.name),
        },
      });
    } else if (isLast) {
      for (const alt of info.alternatives) {
        ways.push({
          selector: alt.selector,
          entry: 'alternative',
          role: {
            tag: alt.tag,
            role: alt.role,
            type: alt.type,
            haspopup: false,
            navigates: false,
            submits: alt.type === 'submit',
            unsafe: unsafeToPress(alt.name),
          },
        });
      }
    }
    // No way in at all: the Tab walk decides (last step), or the state can't be reached.
    if (!ways.length) return { state, step, info, facts };

    let reached: ParityKey | 'focus' | null = null;
    const tried: ParityKey[] = [];
    const skipped: ParityKey[] = [];
    for (const way of ways) {
      if (reached) break;
      facts.entry = way.entry;
      const opened = async (): Promise<boolean> =>
        isLast ? opensWithin(page, state, run.openWaitMs) : false;
      // Focus alone (a `:focus-within` rule or a focus listener) may show it.
      const before = await page.evaluate(drawnSignature);
      if (!(await page.evaluate(focusOn, way.selector))) continue;
      if (run.settleMs > 0) await page.waitForTimeout(run.settleMs);
      const afterFocus = await page.evaluate(drawnSignature);
      if (isLast ? await state.verify(page).catch(() => false) : afterFocus !== before) {
        facts.shownOnFocus = true;
        reached = 'focus';
        done.push({ selector: way.selector, key: 'focus' });
        break;
      }
      const { keys, skipped: notPressed } = parityKeys(way.role);
      skipped.push(...notPressed.filter((k) => !skipped.includes(k)));
      let pageDirty = false;
      for (const key of keys) {
        if (pastDeadline(ctx, run.deadline)) throw new ParityCut();
        if (pageDirty || !isSameDocument(page.url(), run.url)) await replayDone();
        pageDirty = false;
        if (!(await page.evaluate(focusOn, way.selector))) break;
        if (run.settleMs > 0) await page.waitForTimeout(run.settleMs);
        const sig = await page.evaluate(drawnSignature);
        await page.keyboard.press(keyName(key));
        tried.push(key);
        if (run.settleMs > 0) await page.waitForTimeout(run.settleMs);
        if (!isSameDocument(page.url(), run.url)) {
          pageDirty = true;
          facts.changedBy ??= key;
          continue;
        }
        if (await opened()) {
          reached = key;
          done.push({ selector: way.selector, key });
          break;
        }
        const now = await page.evaluate(drawnSignature).catch(() => sig);
        if (now !== sig) {
          pageDirty = true;
          if (isLast) facts.changedBy ??= key;
          else {
            reached = key;
            done.push({ selector: way.selector, key });
            break;
          }
        }
      }
    }
    facts.keysTried = tried;
    facts.keysSkipped = skipped;
    if (reached && reached !== 'focus') facts.openedBy = reached;
    // The keyboard got stuck here: this step's facts decide.
    if (!reached) return { state, step, info, facts };
    if (isLast) return { state, step, info, facts };
    facts.changedBy = null;
  }
  // Unreachable: the loop returns on the last step.
  return { state, step: lastStep, info: emptyInfo(), facts };
}

function emptyInfo(): EntryInfo {
  return {
    found: true,
    widget: false,
    entry: 'none',
    selector: null,
    tag: '',
    role: '',
    type: '',
    haspopup: false,
    navigates: false,
    submits: false,
    name: '',
    triggerName: '',
    html: '',
    alternatives: [],
  };
}

/**
 * One Tab walk from the top of a fresh page for the states with no entry point. It ends when focus
 * comes back to its first stop or leaves the page (`complete`), or at `maxWalkStops` or the
 * deadline (`capped`). A state is revealed when a stop shows its content or lands in it.
 */
async function tabWalk(
  ctx: PageContext,
  states: readonly Checked[],
  run: Run,
): Promise<{ end: 'complete' | 'capped'; revealed: boolean[] }> {
  const page = ctx.page;
  await ensureHelpers(page);
  await settleClean(page, run.settleMs);
  const contents = states.map((c) => [...c.state.content]);
  const revealed = states.map(() => false);
  let first = '';
  for (let i = 0; i < run.maxWalkStops; i++) {
    if (pastDeadline(ctx, run.deadline)) return { end: 'capped', revealed };
    await page.keyboard.press('Tab');
    if (!isSameDocument(page.url(), run.url)) return { end: 'capped', revealed };
    const probe = await page.evaluate(walkProbe, contents);
    probe.hits.forEach((hit, j) => {
      if (hit) revealed[j] = true;
    });
    if (revealed.every(Boolean)) return { end: 'complete', revealed };
    if (!probe.active) {
      // Focus left the page after the last stop (or the page has none): the whole order was seen.
      if (i > 0) return { end: 'complete', revealed };
      continue;
    }
    if (!first) first = probe.active;
    else if (probe.active === first) return { end: 'complete', revealed };
  }
  return { end: 'capped', revealed };
}
