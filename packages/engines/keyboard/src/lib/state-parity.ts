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
  type ParityMessageInput,
  type ParityTally,
  type ParityVerdict,
} from '../rules/pointer-only-state.js';
import { unsafeToPress } from './behavior-overlay.js';
import { ENGINE_NAME } from './engine.js';
import { pressGuard } from './press-guard.js';
import { guardWindowOpen, stubWindowOpen } from './window-open-guard.js';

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
  /** Each checked state's outcome and path length, in check order (for the runner's metric). */
  outcomes?: ParityOutcome[];
}

/** What the check decided for one state. */
export interface ParityOutcome {
  /** The state's id. */
  state: string;
  /** Pointer steps in its path (1 for a state one step deep). */
  steps: number;
  outcome: ParityVerdict['outcome'];
}

/** One step of a path the keyboard did, for the finding's evidence (#193). */
export interface KeyStep {
  /** The step's number, from 1. */
  step: number;
  /** The pointer step's trigger. */
  trigger: string;
  /** How keyboard users got to it: an entry point, or the arrow keys of its tab list. */
  entry: ParityEntry | 'tablist';
  /** The element that got focus, or null when nothing was needed. */
  entrySelector: string | null;
  /** Focus alone did it, keys did, or its result was already showing. */
  via: 'focus' | 'keys' | 'shown';
  /** Keys pressed, in order ("ArrowRight", "Enter", "Space", "ArrowDown"). */
  keys: string[];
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
 * state's content (`aria-controls`, `href="#id"`, `popovertarget`, `data-target`), other than the
 * `exclude`d ones. Also says whether the trigger belongs to a composite widget or is a field
 * (engine-widgets' contracts).
 */
export function parityEntry(args: {
  trigger: string;
  content: string[];
  widgetRoles: string[];
  containers: string[];
  /** Controls never taken as another way in: the earlier steps' triggers and entry points. */
  exclude?: string[];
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
    // An earlier step's control (a tab naming the panel the content sits in) already did its job.
    const excluded = (args.exclude ?? []).map((sel) => H.query(sel)).filter(Boolean);
    for (const c of Array.from(document.querySelectorAll(controls))) {
      if (alternatives.length >= 2) break;
      if (c === el || el.contains(c) || excluded.includes(c) || !usable(c)) continue;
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

/** Runs in the page (needs `ensureHelpers`). True when the element at `selector` is showing. */
export function shownNow(selector: string): boolean {
  const H = window.__clearA11y as PageHelpers;
  const el = H.query(selector);
  return !!el && H.isVisible(el);
}

/** Runs in the page (needs `ensureHelpers`). True when the element at `selector` has focus. */
export function focusedNow(selector: string): boolean {
  const H = window.__clearA11y as PageHelpers;
  const el = H.query(selector);
  return !!el && H.deepActive() === el;
}

/**
 * Runs in the page (self-contained; needs `ensureHelpers`). For a `tab` trigger in a `tablist`:
 * the tab Tab stops on (roving `tabindex`), how many tabs are showing, and whether the list is
 * vertical. `entry` is null when the trigger isn't a tab in a list or no tab takes focus.
 */
export function tabListEntry(trigger: string): {
  entry: string | null;
  tabs: number;
  vertical: boolean;
  /** Enter or Space on the trigger could submit a form (a `<button role="tab">` in a form). */
  submits: boolean;
  /** The trigger's name, to keep away from destructive names (page text: untrusted). */
  name: string;
} {
  const H = window.__clearA11y as PageHelpers;
  const none = { entry: null, tabs: 0, vertical: false, submits: false, name: '' };
  const el = H.query(trigger);
  if (!(el instanceof HTMLElement)) return none;
  if ((el.getAttribute('role') ?? '').trim().toLowerCase() !== 'tab') return none;
  const list = el.closest('[role="tablist"]');
  if (!list) return none;
  const tabs = Array.from(list.querySelectorAll('[role="tab"]')).filter(
    (t): t is HTMLElement => t instanceof HTMLElement && H.isVisible(t),
  );
  const usable = (t: HTMLElement) =>
    t.tabIndex >= 0 && !(t as HTMLButtonElement).disabled && !t.closest('[inert]');
  // The trigger itself when Tab stops on it, else the tab the list's roving tabindex leaves in.
  const entry = tabs.includes(el) && usable(el) ? el : (tabs.find(usable) ?? null);
  const form = (el as HTMLButtonElement).form ?? null;
  return {
    entry: entry ? H.selector(entry) : null,
    tabs: tabs.length,
    vertical: (list.getAttribute('aria-orientation') ?? '').trim().toLowerCase() === 'vertical',
    submits:
      !!form &&
      ((el instanceof HTMLButtonElement && el.type === 'submit') ||
        (el instanceof HTMLInputElement && (el.type === 'submit' || el.type === 'image'))),
    name: (el.getAttribute('aria-label') ?? el.textContent ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80),
  };
}

/** The key Playwright presses for a key name of the evidence. */
const keyName = (k: string): string => (k === 'Space' ? ' ' : k);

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
  // A page that declares its own global `open` (a menu's `function open(index)`) keeps it.
  await guardWindowOpen(page);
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
  /** Its index in the state's steps. */
  stepIndex: number;
  info: EntryInfo;
  facts: ParityFacts;
  /** The steps before it that the keyboard did, in order. */
  path: DoneStep[];
  /**
   * What the shared Tab walk looks for when the step has no way in: the state's content on its
   * last step, or the next step's trigger on an earlier one.
   */
  walkContent: string[];
}

/** One finding per trigger: later states stuck on the same trigger are listed in its evidence. */
interface FindingGroup {
  c: Checked;
  v: Extract<ParityVerdict, { outcome: 'pointer-only' }>;
  also: string[];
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

  // Steps with no way in share one Tab walk over the whole page, from a fresh load. Only first
  // steps take it: a later step's trigger needs the earlier steps done first, which a walk from a
  // fresh load doesn't do, so those stay `not-run` (never `proven`).
  const walkers = checked.filter(
    (c) =>
      !c.facts.missing &&
      !c.facts.shownAtRest &&
      !c.facts.widget &&
      c.facts.entry === 'none' &&
      c.stepIndex === 0,
  );
  if (walkers.length) {
    if (dirty || !isSameDocument(page.url(), run.url)) await fresh(page, run, ctx);
    const walk = await tabWalk(
      ctx,
      walkers.map((c) => c.walkContent),
      run,
    ).catch(() => undefined);
    walkers.forEach((c, i) => {
      c.facts.walk = walk ? (walk.revealed[i] ? 'revealed' : walk.end) : 'capped';
    });
  }

  const verdicts: ParityVerdict[] = checked.map((c) => parityVerdict(c.facts));
  const tally = parityTally(verdicts);
  const outcomes: ParityOutcome[] = checked.map((c, i) => ({
    state: c.state.id,
    steps: c.state.steps.length,
    outcome: verdicts[i]?.outcome ?? 'unjudged',
  }));
  // One finding per trigger: a path stuck on a trigger another state is already stuck on (its
  // one-step state, or a shorter path) adds its state to that finding instead of a second one.
  const groups = new Map<string, FindingGroup>();
  checked.forEach((c, i) => {
    const v = verdicts[i];
    if (v?.outcome !== 'pointer-only') return;
    const group = groups.get(c.step.selector);
    if (group) group.also.push(c.state.id);
    else groups.set(c.step.selector, { c, v, also: [] });
  });
  const findings: Finding[] = [...groups.values()].map(({ c, v, also }) => {
    const multi = c.state.steps.length > 1;
    const message: ParityMessageInput = {
      kind: c.state.kind,
      pointer: c.step.action,
      triggerName: c.info.triggerName,
      trigger: c.step.selector,
      reason: v.reason,
      entry: c.facts.entry,
      keysTried: c.facts.keysTried,
      changedBy: c.facts.changedBy,
      ...(multi
        ? {
            path: {
              earlier: c.state.steps.slice(0, c.stepIndex).map((s, j) => ({
                pointer: s.action,
                who: c.path[j]?.triggerName ? `"${c.path[j]?.triggerName}"` : s.selector,
              })),
              step: c.stepIndex + 1,
              steps: c.state.steps.length,
            },
          }
        : {}),
    };
    return createFinding({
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
          // Both paths: what the pointer did, and what the keyboard did up to the step it got
          // stuck on (`stuckAtStep`, from 1; `stepsDone` are the steps before it).
          pointerPath: c.state.steps.map((s) => ({ action: s.action, selector: s.selector })),
          keyboardPath: {
            stuckAtStep: c.stepIndex + 1,
            stepsDone: c.path.map(({ triggerName: _name, ...step }) => step),
            entry: c.facts.entry,
            entrySelector: c.info.selector,
            focusShowedIt: c.facts.shownOnFocus,
            keysTried: c.facts.keysTried,
            keysSkipped: c.facts.keysSkipped,
            changedBy: c.facts.changedBy,
            tabWalk: c.facts.walk,
          },
          // Other states whose path got stuck on the same trigger.
          ...(also.length ? { alsoBlocks: also } : {}),
          // "N of M" for the page: pointer-opened states the keyboard reached.
          parity: { reached: tally.reached, checked: tally.checked },
        },
      },
    });
  });
  return { findings, tally, outcomes };
}

async function fresh(page: Page, run: Run, ctx: PageContext): Promise<void> {
  await gotoAndSettle(page, run.url, ctx.config.timeoutMs);
  await stubWindowOpen(page);
}

/** Pointer away and focus cleared, so the next try starts clean. */
async function settleClean(page: Page, settleMs: number): Promise<void> {
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  if (settleMs > 0) await page.waitForTimeout(settleMs);
}

/** Polls `check` until it holds or `waitMs` passes. */
async function holdsWithin(check: () => Promise<boolean>, page: Page, waitMs: number) {
  const until = Date.now() + waitMs;
  for (;;) {
    if (await check().catch(() => false)) return true;
    if (Date.now() >= until) return false;
    await page.waitForTimeout(100);
  }
}

const blankFacts = (kind: string, lastStep: boolean): ParityFacts => ({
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
  lastStep,
});

/** A step the keyboard did, with the trigger's name for the message (page text: untrusted). */
type DoneStep = KeyStep & { triggerName: string };

/**
 * A step whose trigger is a tab in a tab list, done the way the ARIA Authoring Practices tab
 * pattern expects: focus the tab Tab stops on, then the arrow key along the list until the trigger
 * has focus, then Enter and Space when moving focus didn't already show the step's result
 * (manual activation). Returns the keys and what did it, or null when the list doesn't work that
 * way (engine-widgets checks the tab contract, so the step is left unjudged).
 */
async function tabListStep(
  ctx: PageContext,
  trigger: string,
  done: () => Promise<boolean>,
  run: Run,
): Promise<{ entry: string; keys: string[]; by: 'focus' | ParityKey } | null> {
  const page = ctx.page;
  const list = await page.evaluate(tabListEntry, trigger);
  if (!list.entry || !list.tabs) return null;
  if (!(await page.evaluate(focusOn, list.entry))) return null;
  if (run.settleMs > 0) await page.waitForTimeout(run.settleMs);
  const arrow = list.vertical ? 'ArrowDown' : 'ArrowRight';
  const keys: string[] = [];
  for (let i = 0; i <= list.tabs; i++) {
    if (pastDeadline(ctx, run.deadline)) throw new ParityCut();
    if (await page.evaluate(focusedNow, trigger)) {
      if (await holdsWithin(done, page, run.openWaitMs))
        return { entry: list.entry, keys, by: 'focus' };
      // Manual activation, unless pressing could submit a form or the name says it isn't safe.
      if (list.submits || unsafeToPress(list.name)) return null;
      for (const key of ['Enter', 'Space'] as const) {
        await page.keyboard.press(keyName(key));
        keys.push(key);
        if (run.settleMs > 0) await page.waitForTimeout(run.settleMs);
        if (!isSameDocument(page.url(), run.url)) return null;
        if (await holdsWithin(done, page, run.openWaitMs))
          return { entry: list.entry, keys, by: key };
      }
      return null;
    }
    await page.keyboard.press(arrow);
    keys.push(arrow);
    if (run.settleMs > 0) await page.waitForTimeout(run.settleMs);
    if (!isSameDocument(page.url(), run.url)) return null;
  }
  return null;
}

/**
 * One state: each pointer step replayed with keys only (#193). An earlier step counts as done
 * when its result shows the next step's trigger; the last when the state opened as engine-states'
 * own check sees it. A tab in a tab list is reached with its arrow keys; any other trigger through
 * its keyboard entry point (or, with none, a control that names what the step shows). Stops at the
 * first step the keyboard can't do and returns that step's facts, with the steps done before it.
 */
async function checkState(ctx: PageContext, state: PointerState, run: Run): Promise<Checked> {
  const page = ctx.page;
  const last = state.steps.length - 1;
  const lastStep = state.steps[last];
  if (!lastStep) throw new Error(`state ${state.id} has no steps`);
  /** Focus and keys that did the earlier steps, replayed after each reload. */
  const replays: { selector: string; keys: string[] }[] = [];
  const path: DoneStep[] = [];
  const replayDone = async (): Promise<void> => {
    await fresh(page, run, ctx);
    await ensureHelpers(page);
    await settleClean(page, 0);
    for (const r of replays) {
      await page.evaluate(focusOn, r.selector);
      if (run.settleMs > 0) await page.waitForTimeout(run.settleMs);
      for (const key of r.keys) {
        await page.keyboard.press(keyName(key));
        if (run.settleMs > 0) await page.waitForTimeout(run.settleMs);
      }
    }
  };
  await ensureHelpers(page);
  await settleClean(page, run.settleMs);
  const facts = blankFacts(state.kind, last === 0);
  const stuck = (i: number, step: PointerStep, info: EntryInfo, walkContent: string[]) => ({
    state,
    step,
    stepIndex: i,
    info,
    facts,
    path: [...path],
    walkContent,
  });
  if (await state.verify(page).catch(() => false)) {
    facts.shownAtRest = true;
    facts.lastStep = true;
    return stuck(last, lastStep, emptyInfo(), []);
  }

  for (const [i, step] of state.steps.entries()) {
    const isLast = i === last;
    const next = state.steps[i + 1];
    Object.assign(facts, blankFacts(state.kind, isLast));
    /** This step's result: the state open (last step), else the next step's trigger showing. */
    const doneNow = (): Promise<boolean> =>
      isLast || !next
        ? state.verify(page).catch(() => false)
        : page.evaluate(shownNow, next.selector).catch(() => false);
    const done = (): Promise<boolean> => holdsWithin(doneNow, page, run.openWaitMs);
    const walkContent = isLast || !next ? [...state.content] : [next.selector];
    // An earlier step whose result already shows isn't needed.
    if (!isLast && (await doneNow())) {
      path.push({
        step: i + 1,
        trigger: step.selector,
        triggerName: '',
        entry: 'none',
        entrySelector: null,
        via: 'shown',
        keys: [],
      });
      continue;
    }
    const info = await page.evaluate(parityEntry, {
      trigger: step.selector,
      content: walkContent,
      widgetRoles: WIDGET_ROLES,
      containers: COMPOSITE_CONTAINERS,
      exclude: [
        ...state.steps.slice(0, i).map((s) => s.selector),
        ...replays.map((r) => r.selector),
      ],
    });
    if (!info.found) {
      facts.missing = true;
      return stuck(i, step, info, walkContent);
    }
    if (info.widget) {
      // A tab in a tab list: its arrow keys, as the tab pattern expects. Other widgets' keyboard
      // contracts belong to engine-widgets, so the state is left unjudged.
      const tab = await tabListStep(ctx, step.selector, doneNow, run);
      if (!tab) {
        facts.widget = true;
        return stuck(i, step, info, walkContent);
      }
      replays.push({ selector: tab.entry, keys: tab.keys });
      if (isLast) {
        if (tab.by === 'focus') facts.shownOnFocus = true;
        else facts.openedBy = tab.by;
        facts.keysTried = tab.by === 'focus' ? [] : [tab.by];
        return stuck(i, step, info, walkContent);
      }
      path.push({
        step: i + 1,
        trigger: step.selector,
        triggerName: info.triggerName,
        entry: 'tablist',
        entrySelector: tab.entry,
        via: 'keys',
        keys: tab.keys,
      });
      continue;
    }
    facts.entry = info.entry;

    // The ways in, in order: the entry point, else controls naming what the step shows.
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
    } else {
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
    // No way in at all: the Tab walk decides (first steps only), or the state can't be reached.
    if (!ways.length) return stuck(i, step, info, walkContent);

    let reached: ParityKey | 'focus' | null = null;
    let reachedWay: string | null = null;
    const tried: ParityKey[] = [];
    const skipped: ParityKey[] = [];
    for (const way of ways) {
      if (reached) break;
      facts.entry = way.entry;
      // Focus alone (a `:focus-within` rule or a focus listener) may show it.
      if (!(await page.evaluate(focusOn, way.selector))) continue;
      if (run.settleMs > 0) await page.waitForTimeout(run.settleMs);
      if (await doneNow()) {
        facts.shownOnFocus = true;
        reached = 'focus';
        reachedWay = way.selector;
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
        if (await done()) {
          reached = key;
          reachedWay = way.selector;
          break;
        }
        const now = await page.evaluate(drawnSignature).catch(() => sig);
        if (now !== sig) {
          // The key changed the page, but not as the pointer did: a partial match.
          pageDirty = true;
          facts.changedBy ??= key;
        }
      }
    }
    facts.keysTried = tried;
    facts.keysSkipped = skipped;
    if (reached && reached !== 'focus') facts.openedBy = reached;
    // The keyboard got stuck here, or this was the last step: this step's facts decide.
    if (!reached || !reachedWay || isLast) return stuck(i, step, info, walkContent);
    replays.push({ selector: reachedWay, keys: reached === 'focus' ? [] : [reached] });
    path.push({
      step: i + 1,
      trigger: step.selector,
      triggerName: info.triggerName,
      entry: facts.entry,
      entrySelector: reachedWay,
      via: reached === 'focus' ? 'focus' : 'keys',
      keys: reached === 'focus' ? [] : [reached],
    });
  }
  // Unreachable: the loop returns on the last step.
  return stuck(last, lastStep, emptyInfo(), []);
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
  contents: readonly string[][],
  run: Run,
): Promise<{ end: 'complete' | 'capped'; revealed: boolean[] }> {
  const page = ctx.page;
  await ensureHelpers(page);
  await settleClean(page, run.settleMs);
  const revealed = contents.map(() => false);
  let first = '';
  for (let i = 0; i < run.maxWalkStops; i++) {
    if (pastDeadline(ctx, run.deadline)) return { end: 'capped', revealed };
    await page.keyboard.press('Tab');
    if (!isSameDocument(page.url(), run.url)) return { end: 'capped', revealed };
    const probe = await page.evaluate(
      walkProbe,
      contents.map((c) => [...c]),
    );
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
