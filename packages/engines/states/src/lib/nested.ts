import {
  deadlineIn,
  ensureHelpers,
  pastDeadline,
  type Page,
  type PageContext,
  type PageHelpers,
} from '@clear-a11y/browser';
import { describe, reload, snapshot } from './actions.js';
import { classifyState, significant, type Candidate, type Revealed } from './classify.js';
import type { StateAction, StateDescriptor, StateKind } from './descriptor.js';
import { anyVisible, candidateStillSafe, KIND_LABEL, recheckPicked } from './discover.js';
import { collectCandidates, readCandidateNow } from './in-page.js';
import { resolveStatesOptions, type StatesOptions, type StatesOptionsInput } from './options.js';
import { captchaGuard, DESTRUCTIVE_NAME, installRouteGuard, sameDocument } from './safety.js';
import { stateId, uniqueId } from './state-id.js';
import { visibleSetDiff } from './visible-set-diff.js';

/** A click or a hover on one control. */
export interface PointerStepAction {
  type: 'click' | 'hover';
  selector: string;
}

/** A state the pointer already reached, to look inside for controls that open more. */
export interface NestedSeed {
  id: string;
  kind: string;
  label: string;
  /** The clicks and hovers that open it from a fresh load, in order. */
  steps: readonly PointerStepAction[];
  /** Selectors of the content it shows. */
  content: readonly string[];
}

export interface NestedOptions {
  /** Most steps in a path, the first one included. Below 2 nothing is explored. */
  maxDepth: number;
  /** Most new states kept. `0` explores nothing. */
  maxPaths: number;
  /** Time allowed, in ms. */
  budgetMs: number;
  /** Most controls tried inside one opened state. Default `MAX_TRIES_PER_STATE`. */
  maxTriesPerState?: number;
}

export interface NestedResult {
  /** The states found past the first step, each with its whole path as a `sequence` action. */
  states: StateDescriptor[];
  /** The time budget ran out with states still to look inside. */
  cut: boolean;
}

/** Controls tried inside one opened state, at most. */
export const MAX_TRIES_PER_STATE = 4;

/**
 * Names of controls that close what they sit in rather than open something (page text: untrusted,
 * compared whole). Anchored alternation with no nested quantifiers: linear on any input.
 */
const DISMISS_NAME = /^(close|cancel|dismiss|done|ok|back|x|×|✕)$/i;

/** True when a control's name says it closes or dismisses what it sits in. Pure. */
export function isDismissName(name: string): boolean {
  return DISMISS_NAME.test(name.replace(/\s+/g, ' ').trim().slice(0, 40));
}

/**
 * The controls worth trying inside an opened state: new since the page loaded (not among
 * `atRest`), inside the state's content (`inside`, parallel to `now`), not a tooltip (those reveal
 * text, not a path), and not named like a close button. At most `max`, in the explorer's order.
 * Pure.
 */
export function nestedCandidates(
  now: readonly Candidate[],
  inside: readonly boolean[],
  atRest: ReadonlySet<string>,
  max: number,
): Candidate[] {
  const out: Candidate[] = [];
  for (const [i, c] of now.entries()) {
    if (out.length >= max) break;
    if (!inside[i] || atRest.has(c.selector)) continue;
    if (c.reason === 'tooltip' || isDismissName(c.name)) continue;
    out.push(c);
  }
  return out;
}

/** The keys a state is told apart by: its content's selectors, sorted. Pure. */
export const contentSignature = (content: readonly string[]): string =>
  [...content].sort().join(',');

/** The label of a state reached in several steps. Page text is quoted as data. Pure. */
export function nestedLabel(
  kind: StateKind,
  action: PointerStepAction['type'],
  name: string,
  after: string,
): string {
  return `${KIND_LABEL[kind]} opened by ${action} on "${name}", after: ${after}`;
}

/**
 * Runs in the page (self-contained; needs `ensureHelpers`). For each state, how many controls sit
 * inside its content: buttons, summaries, tabs, toggles and controls that name a popup or the
 * content they control. Read on the page as loaded, so only states that could lead deeper get
 * opened.
 */
export function controlsInside(contents: string[][]): number[] {
  const H = window.__clearA11y as PageHelpers;
  const sel =
    'summary, button, [role="button"], [role="tab"], [aria-expanded], [aria-haspopup], [aria-controls], [popovertarget]';
  return contents.map((list) => {
    let n = 0;
    for (const s of list.slice(0, 10)) {
      const root = H.query(s);
      if (!root) continue;
      n += root.querySelectorAll(sel).length;
      const all = root.querySelectorAll('*');
      const max = Math.min(all.length, 2_000);
      for (let i = 0; i < max; i++) {
        const el = all.item(i);
        if (el?.getAttributeNames().some((a) => a.startsWith('data-') && a.includes('toggle'))) n++;
      }
    }
    return n;
  });
}

/**
 * Runs in the page (self-contained; needs `ensureHelpers`). For each selector in `items`, whether
 * its element sits inside (or is) one of the `roots`.
 */
export function withinRoots(args: { items: string[]; roots: string[] }): boolean[] {
  const H = window.__clearA11y as PageHelpers;
  const roots = args.roots
    .slice(0, 10)
    .map((s) => H.query(s))
    .filter((r): r is Element => !!r);
  return args.items.map((s) => {
    const el = H.query(s);
    return !!el && roots.some((r) => r === el || r.contains(el));
  });
}

/**
 * Does one pointer step of a path. The first step of a hover starts from the pointer moved away;
 * later steps don't move it away, so a menu a hover opened stays open while the pointer goes to a
 * control inside it.
 */
async function pointerStep(
  page: Page,
  step: PointerStepAction,
  first: boolean,
  opts: Pick<StatesOptions, 'candidateTimeoutMs' | 'settleMs'>,
): Promise<void> {
  const timeout = opts.candidateTimeoutMs;
  const target = page.locator(step.selector).first();
  if (step.type === 'hover') {
    if (first) await page.mouse.move(0, 0);
    await target.hover({ timeout });
  } else {
    await target.click({ timeout });
  }
  if (opts.settleMs > 0) await page.waitForTimeout(opts.settleMs);
}

async function replaySteps(
  page: Page,
  steps: readonly PointerStepAction[],
  opts: Pick<StatesOptions, 'candidateTimeoutMs' | 'settleMs'>,
): Promise<void> {
  for (const [i, step] of steps.entries()) await pointerStep(page, step, i === 0, opts);
}

/**
 * Tries one control inside an opened state: a hover first when it says it opens a popup, then a
 * click. Returns the action and what became visible, or undefined when nothing did.
 */
async function tryNested(
  page: Page,
  url: string,
  candidate: Candidate,
  opts: StatesOptions,
): Promise<{ action: PointerStepAction; revealed: Revealed[] } | undefined> {
  // The page was loaded again since the control was chosen: check the element there now.
  const now = await page
    .locator(candidate.selector)
    .first()
    .evaluate(readCandidateNow, undefined, { timeout: opts.candidateTimeoutMs })
    .catch(() => null);
  if (!candidateStillSafe(candidate.name, now)) return undefined;
  const popup = !!candidate.haspopup && candidate.haspopup !== 'false';
  const types: PointerStepAction['type'][] = popup ? ['hover', 'click'] : ['click'];
  for (const type of types) {
    const before = await snapshot(page, opts.maxElements);
    const action: PointerStepAction = { type, selector: candidate.selector };
    try {
      await pointerStep(page, action, false, opts);
    } catch {
      continue;
    }
    if (!sameDocument(page.url(), url)) return undefined;
    const after = await snapshot(page, opts.maxElements);
    const diff = visibleSetDiff(before.visible, after.visible);
    const revealed = significant(await describe(page, diff.roots.slice(0, 20)));
    if (revealed.length) return { action, revealed };
  }
  return undefined;
}

/**
 * Looks inside states the pointer already opened for controls that open more, so the keyboard
 * parity check (#193) can replay paths several steps deep, such as a menu inside a tab panel.
 *
 * For each seed whose content holds a control (read on the page as loaded, without clicking): on a
 * fresh load its steps are replayed, the controls that appeared inside its content are tried (a
 * click, or a hover then a click when they name a popup), and whatever they reveal becomes a state
 * whose action is the whole path as a `sequence`. States found this way are looked inside in turn,
 * breadth first, up to `maxDepth` steps. At most `maxPaths` new states and `maxTriesPerState`
 * controls per opened state are tried, within `budgetMs` (`cut` when it ran out first). The route
 * guard and the destructive-name checks of `discoverStates` apply, and close buttons are skipped.
 * Content already kept (by a seed or an earlier path) is not kept again.
 *
 * These states are for the parity check only: no engine scans them. Leaves `ctx.page` as a fresh
 * load of its URL.
 */
export async function discoverNestedStates(
  ctx: PageContext,
  seeds: readonly NestedSeed[],
  options: NestedOptions,
  overrides: StatesOptionsInput = {},
): Promise<NestedResult> {
  const out: NestedResult = { states: [], cut: false };
  if (ctx.flowStep || options.maxPaths <= 0 || options.maxDepth < 2 || !seeds.length) return out;
  const opts = resolveStatesOptions(ctx.config, overrides);
  const maxTries = options.maxTriesPerState ?? MAX_TRIES_PER_STATE;
  const page = ctx.page;
  const url = page.url();
  const deadline = deadlineIn(ctx, options.budgetMs);
  await installRouteGuard(page, url);
  await ensureHelpers(page);
  const destructive = DESTRUCTIVE_NAME.source;

  // Read on the page as loaded: which seeds hold a control, and the controls already showing.
  const counts = await page
    .evaluate(
      controlsInside,
      seeds.map((s) => [...s.content]),
    )
    .catch(() => seeds.map(() => 0));
  const queue: NestedSeed[] = seeds.filter(
    (s, i) => (counts[i] ?? 0) > 0 && s.steps.length > 0 && s.steps.length < options.maxDepth,
  );
  if (!queue.length) return out;
  const rest = await page
    .evaluate(collectCandidates, { max: 500, destructive, captcha: await captchaGuard(page) })
    .catch(() => ({ candidates: [] as Candidate[], skipped: [] }));
  const atRest = new Set(rest.candidates.map((c) => c.selector));

  const signatures = new Set(seeds.map((s) => contentSignature(s.content)));
  const ids = new Set(seeds.map((s) => s.id));
  let dirty = false;
  /** A fresh load with the seed's steps replayed; false when it didn't open as before. */
  const openSeed = async (seed: NestedSeed): Promise<boolean> => {
    if (dirty) await reload(page, url, ctx.config.timeoutMs);
    dirty = true;
    await replaySteps(page, seed.steps, opts);
    return sameDocument(page.url(), url) && (await anyVisible(page, seed.content));
  };

  try {
    for (let seed = queue.shift(); seed; seed = queue.shift()) {
      if (out.states.length >= options.maxPaths) break;
      if (pastDeadline(ctx, deadline)) {
        out.cut = true;
        break;
      }
      if (!(await openSeed(seed).catch(() => false))) continue;
      const now = await page
        .evaluate(collectCandidates, {
          max: opts.maxCandidates,
          destructive,
          captcha: await captchaGuard(page),
        })
        .catch(() => undefined);
      if (!now) continue;
      // The page's picks, read again in Node: the pattern misses zero-width and full-width tricks.
      const picked = recheckPicked(now.candidates, []).candidates;
      const inside = await page
        .evaluate(withinRoots, {
          items: picked.map((c) => c.selector),
          roots: [...seed.content],
        })
        .catch(() => picked.map(() => false));
      const tries = nestedCandidates(picked, inside, atRest, maxTries);
      for (const [i, candidate] of tries.entries()) {
        if (out.states.length >= options.maxPaths) break;
        if (pastDeadline(ctx, deadline)) {
          out.cut = true;
          break;
        }
        // The first control is tried on the page the seed was just opened on.
        if (i > 0 && !(await openSeed(seed).catch(() => false))) break;
        const found = await tryNested(page, url, candidate, opts).catch(() => undefined);
        if (!found) continue;
        const content = found.revealed.map((r) => r.selector);
        const signature = contentSignature(content);
        if (signatures.has(signature)) continue;
        signatures.add(signature);
        const { kind, target } = classifyState(candidate, found.action.type, found.revealed);
        const steps = [...seed.steps, found.action];
        const id = uniqueId(stateId(kind, target), ids);
        ids.add(id);
        const label = nestedLabel(
          kind,
          found.action.type,
          candidate.name || candidate.selector,
          seed.label,
        );
        const action: StateAction = { type: 'sequence', steps: [...steps] };
        out.states.push({
          id,
          kind,
          trigger: candidate.selector,
          label,
          action,
          content,
          async open(p) {
            await installRouteGuard(p, p.url());
            await replaySteps(p, steps, opts);
          },
          verify: (p) => anyVisible(p, content),
        });
        if (steps.length < options.maxDepth) queue.push({ id, kind, label, steps, content });
      }
    }
  } finally {
    if (dirty) await reload(page, url, ctx.config.timeoutMs).catch(() => undefined);
  }
  return out;
}
