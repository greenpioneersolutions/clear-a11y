import {
  deadlineIn,
  ensureHelpers,
  pastDeadline,
  reloadPageView,
  type Page,
  type PageContext,
  type Snapshot,
  type VisibleSetDiff,
} from '@clear-a11y/browser';
import { describe, performAction, reload, snapshot } from './actions.js';
import {
  classifyState,
  significant,
  type ActionType,
  type Candidate,
  type Revealed,
} from './classify.js';
import type { StateAction, StateDescriptor, StateKind } from './descriptor.js';
import { formAction, submitAndObserve, type FormMode } from './forms.js';
import {
  collectCandidates,
  collectForms,
  hasNativeInvalid,
  readCandidateNow,
  type CandidateNow,
  type FormInfo,
} from './in-page.js';
import {
  ownTextShown,
  readDocumentLang,
  readLanguageSelects,
  readSwitchControlsIn,
  type SelectSwitchControl,
} from './language-in-page.js';
import {
  findLanguageSwitch,
  planSwitches,
  switchAction,
  switchLabel,
  type LanguageTargetOf,
  type MenuControls,
} from './language-switches.js';
import { resolveStatesOptions, type StatesOptions, type StatesOptionsInput } from './options.js';
import {
  captchaGuard,
  DESTRUCTIVE_NAME,
  installRouteGuard,
  isCommitLikeName,
  isDestructiveName,
  isSafeToActivateOnFlow,
  recheckNames,
  sameDocument,
  withoutCaptchaForms,
} from './safety.js';
import { stateId, uniqueId } from './state-id.js';
import { visibleSetDiff } from './visible-set-diff.js';

export const KIND_LABEL: Record<StateKind, string> = {
  menu: 'Menu',
  dialog: 'Dialog',
  accordion: 'Accordion panel',
  tab: 'Tab panel',
  tooltip: 'Tooltip',
  disclosure: 'Disclosed content',
  popover: 'Popover',
  'form-empty': 'Form submitted empty',
  'form-invalid': 'Form submitted with invalid values',
  language: 'Language switched',
};

/** What the caller adds to discovery. */
export interface DiscoverHooks {
  /**
   * Names the language a control switches the page to (#209). When given, discovery also tries
   * language switchers inside the menus it opened and options of `<select>`s, and records the
   * first one that changes the page's text as a `language` state. The runner passes engine-at's.
   */
  languageTarget?: LanguageTargetOf;
  /**
   * Called once with the controls discovery left alone because their name is destructive or, on a
   * flow page (`ctx.flowStep`), commit-like, so the report can list them.
   */
  skippedControls?: (controls: SkippedControl[]) => void;
  /**
   * On a recorded flow's step (`ctx.flowStep`), asked before each reset (a replay of the journey)
   * with the number of states kept so far: false stops exploring, so the replays left can scan
   * those states, and discovery reports `cap` (ADR 0035, Amendment 2). Without it every reset the
   * step's share allows is taken.
   */
  mayReset?: (statesKept: number) => boolean;
}

/** Most states discovery keeps on a recorded flow's step (ADR 0035, Amendment 2). */
export const FLOW_MAX_STATES = 3;

/** The most states discovery keeps: `maxStates`, and at most `FLOW_MAX_STATES` on a flow step. Pure. */
export function statesLimit(maxStates: number, flowStep: boolean | undefined): number {
  return flowStep === true ? Math.min(maxStates, FLOW_MAX_STATES) : maxStates;
}

/**
 * True when the page shows what it showed before a candidate was tried: nothing became visible
 * and nothing went away. On a flow step discovery then goes on without a reset. Pure.
 */
export function undone(diff: Pick<VisibleSetDiff, 'added' | 'removed'>): boolean {
  return diff.added.length === 0 && diff.removed.length === 0;
}

/**
 * On a flow step, tries to undo a candidate without a reset (ADR 0035, Amendment 2): Escape, the
 * pointer moved away, focus cleared, then the visible set compared with `baseline`, the page as it
 * was before anything was tried. True when the page is back as it was.
 */
async function undoCandidate(
  page: Page,
  url: string,
  baseline: Snapshot,
  opts: StatesOptions,
): Promise<boolean> {
  try {
    await page.keyboard.press('Escape');
    await page.mouse.move(0, 0);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
    if (opts.settleMs > 0) await page.waitForTimeout(opts.settleMs);
    if (!sameDocument(page.url(), url)) return false;
    const now = await snapshot(page, opts.maxElements);
    return undone(visibleSetDiff(baseline.visible, now.visible));
  } catch {
    return false;
  }
}

/** A control discovery did not activate, and its accessible name (page text: untrusted). */
export interface SkippedControl {
  selector: string;
  name: string;
}

/** Most skipped controls reported per page and viewport. */
export const MAX_SKIPPED_CONTROLS = 50;

/**
 * Splits controls into those discovery may activate on a flow page and those with a commit-like
 * name (`isCommitLikeName`), which it never activates there. Controls whose name can't be read
 * (empty) are in neither: they aren't activated either (`isSafeToActivateOnFlow`), and the report's
 * list of skipped controls names only commit-like ones. Pure.
 */
export function withoutCommitLike<T extends SkippedControl>(
  controls: readonly T[],
): { kept: T[]; skipped: SkippedControl[] } {
  const kept: T[] = [];
  const skipped: SkippedControl[] = [];
  for (const c of controls) {
    if (isCommitLikeName(c.name)) skipped.push({ selector: c.selector, name: c.name });
    else if (isSafeToActivateOnFlow(c.name)) kept.push(c);
  }
  return { kept, skipped };
}

/**
 * What the page picked with `DESTRUCTIVE_NAME` alone, read again in Node (`recheckNames`):
 * candidates and forms whose names the word reader refuses (a name split by a zero-width
 * character, full-width letters) move to the skipped list and are never activated. Pure.
 */
export function recheckPicked<
  C extends SkippedControl,
  F extends { submit: string; submitName: string },
>(
  candidates: readonly C[],
  forms: readonly F[],
): { candidates: C[]; forms: F[]; skipped: SkippedControl[] } {
  const c = recheckNames(candidates, (x) => [x.name]);
  const f = recheckNames(forms, (x) => [x.submitName]);
  return {
    candidates: c.kept,
    forms: f.kept,
    skipped: [
      ...c.refused.map((x) => ({ selector: x.selector, name: x.name })),
      ...f.refused.map((x) => ({ selector: x.submit, name: x.submitName })),
    ],
  };
}

/** One entry per selector, first name kept, at most `MAX_SKIPPED_CONTROLS`. Pure. */
export function uniqueSkipped(controls: readonly SkippedControl[]): SkippedControl[] {
  const bySelector = new Map<string, SkippedControl>();
  for (const c of controls) if (!bySelector.has(c.selector)) bySelector.set(c.selector, c);
  return [...bySelector.values()].slice(0, MAX_SKIPPED_CONTROLS);
}

/**
 * The controls of a flow page that discovery would never activate (destructive or commit-like
 * names), read without touching the page: no route guard, no clicks. For a flow step where
 * discovery itself can't run yet because the page can't be reloaded (ADR 0035, section 4), so the
 * report still lists what exploring will always leave alone.
 */
export async function surveyFlowControls(
  ctx: PageContext,
  overrides: StatesOptionsInput = {},
): Promise<SkippedControl[]> {
  const opts = resolveStatesOptions(ctx.config, overrides);
  const { page } = ctx;
  await ensureHelpers(page);
  const destructive = DESTRUCTIVE_NAME.source;
  const captcha = await captchaGuard(page);
  const list = await page.evaluate(collectCandidates, {
    max: opts.maxCandidates,
    destructive,
    captcha,
  });
  const forms = await page.evaluate(collectForms, { max: opts.maxForms, destructive, captcha });
  const picked = recheckPicked(list.candidates, withoutCaptchaForms(forms.forms));
  const commit = withoutCommitLike(picked.candidates).skipped;
  const formCommit = withoutCommitLike(
    picked.forms.map((f) => ({ selector: f.submit, name: f.submitName })),
  ).skipped;
  return uniqueSkipped([
    ...list.skipped,
    ...forms.skipped,
    ...picked.skipped,
    ...commit,
    ...formCommit,
  ]);
}

/** Controls read per opened menu, at most. */
const MAX_MENU_CONTROLS = 50;

export interface CandidateResult {
  /** The page changed and must be reloaded before the next candidate. */
  dirty: boolean;
  found?: { action: Extract<StateAction, { type: ActionType }>; revealed: Revealed[] };
}

/**
 * May the explorer press the element now at a candidate's selector? Only when it was found, it is
 * still called what the candidate was called when it was chosen (the page was loaded again since,
 * and the selector may now point at another element), and none of the strings its name could come
 * from is destructive (`isDestructiveName`). Pure.
 */
export function candidateStillSafe(savedName: string, now: CandidateNow | null): boolean {
  if (!now || now.name !== savedName) return false;
  return !now.parts.some((p) => isDestructiveName(p));
}

/** Activates one candidate (hover, focus and/or click) and reports what became visible. */
export async function tryCandidate(
  page: Page,
  url: string,
  candidate: Candidate,
  opts: StatesOptions,
): Promise<CandidateResult> {
  const types: ('hover' | 'focus' | 'click')[] =
    candidate.reason === 'tooltip'
      ? ['hover', 'focus', ...(candidate.clickable ? (['click'] as const) : [])]
      : ['click'];
  let dirty = false;
  // The page was loaded again since the candidate was chosen: check the element there now.
  const now = await page
    .locator(candidate.selector)
    .first()
    .evaluate(readCandidateNow, undefined, { timeout: opts.candidateTimeoutMs })
    .catch(() => null);
  if (!candidateStillSafe(candidate.name, now)) return { dirty };
  await page.mouse.move(0, 0);
  for (const type of types) {
    const before = await snapshot(page, opts.maxElements);
    const action = { type, selector: candidate.selector };
    if (type === 'click') dirty = true;
    try {
      await performAction(page, action, opts);
    } catch {
      continue;
    }
    if (!sameDocument(page.url(), url)) return { dirty: true };
    const after = await snapshot(page, opts.maxElements);
    const diff = visibleSetDiff(before.visible, after.visible);
    const revealed = significant(await describe(page, diff.roots.slice(0, 20)));
    if (revealed.length) return { dirty: true, found: { action, revealed } };
    if (type === 'hover') await page.mouse.move(0, 0);
    if (type === 'focus') {
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
    }
  }
  return { dirty };
}

export const anyVisible = async (page: Page, selectors: readonly string[]): Promise<boolean> => {
  for (const sel of selectors.slice(0, 3)) {
    if (
      await page
        .locator(sel)
        .first()
        .isVisible()
        .catch(() => false)
    )
      return true;
  }
  return false;
};

function descriptor(input: {
  id: string;
  kind: StateKind;
  trigger: string;
  label: string;
  action: StateAction;
  content: string[];
  opts: StatesOptions;
  verify?: (page: Page) => Promise<boolean>;
  language?: StateDescriptor['language'];
}): StateDescriptor {
  const { action, content, opts } = input;
  return {
    id: input.id,
    kind: input.kind,
    trigger: input.trigger,
    label: input.label,
    action,
    content,
    ...(input.language ? { language: input.language } : {}),
    async open(page) {
      await installRouteGuard(page, page.url());
      await performAction(page, action, opts);
    },
    verify: input.verify ?? ((page) => anyVisible(page, content)),
  };
}

/**
 * Finds the hidden states of the page in `ctx` (menus, dialogs, accordions, tabs, tooltips,
 * disclosures, popovers, form error states) and returns them as replayable descriptors. When the
 * time budget (`budgetMs`), not `maxStates`, ends discovery with controls or forms left untried,
 * it calls `ctx.reportIncomplete?.('time-budget')` once.
 *
 * With `hooks.languageTarget` it also records one `language` state (#209): a language switcher in
 * a menu it opened, or an option of a `<select>`, that changes the page's text in place.
 *
 * Discovery interacts with `ctx.page` and reloads it between candidates; reload the page before
 * analyzing its default state again. A route guard blocks non-GET requests and navigations away
 * from the page, and controls with destructive names are never activated.
 */
export async function discoverStates(
  ctx: PageContext,
  overrides: StatesOptionsInput = {},
  hooks: DiscoverHooks = {},
): Promise<StateDescriptor[]> {
  const opts = resolveStatesOptions(ctx.config, overrides);
  const maxStates = statesLimit(opts.maxStates, ctx.flowStep);
  if (maxStates === 0) return [];
  if (opts.viewports && !opts.viewports.includes(ctx.viewport.name)) return [];
  const { log } = ctx;
  let page = ctx.page;
  const url = page.url();
  // Waiting for a replay of a flow step isn't discovery's own time (ADR 0035, Amendment 2).
  const deadline = deadlineIn(ctx, opts.budgetMs);
  await installRouteGuard(page, url);
  await ensureHelpers(page);
  // On a flow step, what the page showed before anything was tried: after each candidate it is
  // undone without a reset when it can be (Amendment 2).
  const baseline = ctx.flowStep ? await snapshot(page, opts.maxElements) : undefined;

  const destructive = DESTRUCTIVE_NAME.source;
  // Nothing in a CAPTCHA or in a form that holds one is ever pressed or submitted (#232).
  const captcha = await captchaGuard(page);
  const collected = await page.evaluate(collectCandidates, {
    max: opts.maxCandidates,
    destructive,
    captcha,
  });
  const collectedForms = await page.evaluate(collectForms, {
    max: opts.maxForms,
    destructive,
    captcha,
  });
  // The page's picks, read again in Node: the pattern misses zero-width and full-width tricks.
  const picked = recheckPicked(collected.candidates, withoutCaptchaForms(collectedForms.forms));
  // On a flow page (possibly signed in) commit-like controls are never activated either (ADR 0035).
  const flowCandidates = ctx.flowStep ? withoutCommitLike(picked.candidates) : undefined;
  const flowForms = ctx.flowStep
    ? picked.forms.filter((f) => isSafeToActivateOnFlow(f.submitName))
    : picked.forms;
  const candidates = flowCandidates?.kept ?? picked.candidates;
  const skipped = [
    ...collected.skipped,
    ...picked.skipped,
    ...(flowCandidates?.skipped ?? []),
    ...picked.forms
      .filter((f) => !flowForms.includes(f))
      .map((f) => ({ selector: f.submit, name: f.submitName })),
  ];
  const forms = { forms: flowForms, skipped: collectedForms.skipped };
  hooks.skippedControls?.(uniqueSkipped([...skipped, ...forms.skipped]));
  // Language pickers are read on the page as loaded, before anything is clicked.
  const languageTarget = hooks.languageTarget;
  const pageLang = languageTarget ? await page.evaluate(readDocumentLang).catch(() => '') : '';
  const selectOptions: SelectSwitchControl[] = languageTarget
    ? await page
        .evaluate(readLanguageSelects, { maxSelects: 10, maxOptions: 100, destructive, captcha })
        .then((list) =>
          recheckNames(list, (o) => [o.name, ...(o.tested ?? [])]).kept.map(
            ({ tested: _tested, ...o }) => o,
          ),
        )
        .catch(() => [])
    : [];
  const menus: MenuControls[] = [];
  for (const s of [...skipped, ...forms.skipped]) {
    log.info('states: not activating a control with a destructive or commit-like name', {
      url,
      ...s,
    });
  }

  const states: StateDescriptor[] = [];
  const ids = new Set<string>();
  const signatures = new Set<string>();
  const add = (
    signature: string,
    d: Omit<Parameters<typeof descriptor>[0], 'id' | 'opts'> & { target: string },
  ) => {
    if (signatures.has(signature)) return;
    signatures.add(signature);
    const id = uniqueId(stateId(d.kind, d.target), ids);
    ids.add(id);
    states.push(descriptor({ ...d, id, opts }));
  };
  const stop = (what: string, remaining: number) => {
    if (remaining > 0) {
      log.info(`states: ${remaining} ${what} not explored (limit reached)`, {
        url,
        maxStates: opts.maxStates,
        budgetMs: opts.budgetMs,
      });
    }
  };
  // Only the deadline is a gap (ADR 0026): `maxStates` is a count cap the config chose. The
  // runner tags the report with engine-states and the page's base state. On a flow step, running
  // out of replays to reset with is a gap too (`cap`, Amendment 2).
  let cut = false;
  let capped = false;
  const exhausted = () => {
    if (capped || states.length >= maxStates) return true;
    if (!pastDeadline(ctx, deadline)) return false;
    if (!cut) {
      cut = true;
      ctx.reportIncomplete?.('time-budget');
    }
    return true;
  };
  /**
   * The page as it loaded, for the next candidate: loaded again on an ordinary page; on a flow
   * step a replay of the journey (`reloadPageView`, route-guarded like the first), when the
   * runner's `mayReset` and the step's replays allow. False, with `cap` reported, when not.
   */
  const reset = async (): Promise<boolean> => {
    if (!ctx.flowStep) {
      await reload(page, url, ctx.config.timeoutMs);
      return true;
    }
    const fresh =
      hooks.mayReset && !hooks.mayReset(states.length) ? undefined : await reloadPageView(ctx);
    if (!fresh) {
      if (!capped) ctx.reportIncomplete?.('cap');
      capped = true;
      return false;
    }
    page = fresh;
    await installRouteGuard(page, url);
    await ensureHelpers(page);
    return true;
  };
  /** After a candidate on a flow step: still changed unless it could be undone in place. */
  const settle = async (changed: boolean): Promise<boolean> =>
    changed && baseline ? !(await undoCandidate(page, url, baseline, opts)) : changed;

  let dirty = false;
  for (const [i, candidate] of candidates.entries()) {
    if (exhausted()) {
      stop('candidate controls', candidates.length - i);
      break;
    }
    if (dirty && !(await reset())) break;
    const result = await tryCandidate(page, url, candidate, opts).catch((): CandidateResult => ({
      dirty: true,
    }));
    dirty = result.dirty;
    if (!result.found) {
      dirty = await settle(dirty);
      continue;
    }
    const { action, revealed } = result.found;
    const { kind, target } = classifyState(candidate, action.type, revealed);
    const content = revealed.map((r) => r.selector);
    add([...content].sort().join(','), {
      kind,
      target,
      trigger: candidate.selector,
      label: `${KIND_LABEL[kind]} opened by ${action.type} on "${candidate.name || candidate.selector}"`,
      action,
      content,
    });
    if (languageTarget) {
      // While it's open: the controls in it that may switch the language (tried after the loop).
      const controls = await page
        .evaluate(readSwitchControlsIn, {
          roots: content,
          max: MAX_MENU_CONTROLS,
          destructive,
          captcha,
        })
        .then((list) => recheckNames(list, (c) => [c.name]).kept)
        .catch(() => []);
      if (controls.length)
        menus.push({ open: action, via: candidate.name || candidate.selector, controls });
    }
    dirty = await settle(dirty);
  }

  if (languageTarget) {
    const plans = planSwitches(menus, selectOptions, pageLang || null, languageTarget);
    if (plans.length && !exhausted()) {
      const found = await findLanguageSwitch(
        async () => {
          // Each plan starts from the page as it loaded; on a flow step a clean page needs no replay.
          if ((dirty || !ctx.flowStep) && !(await reset())) return undefined;
          dirty = true;
          return page;
        },
        url,
        plans,
        opts,
        exhausted,
      );
      dirty = true;
      if (found) {
        const { plan, sample } = found;
        add(`language,${plan.target}`, {
          kind: 'language',
          target: plan.target,
          trigger: plan.selector,
          label: switchLabel(plan),
          action: switchAction(plan),
          content: [],
          verify: (p) => p.evaluate(ownTextShown, sample).catch(() => false),
          language: { target: plan.target, name: plan.name, control: plan.control },
        });
      }
    }
  }

  const formRuns: [FormInfo, FormMode][] = forms.forms.flatMap((f) => [
    [f, 'empty'],
    [f, 'invalid'],
  ]);
  for (const [i, [form, mode]] of formRuns.entries()) {
    // Forms with nothing to submit are skipped before the budget check, so they can't report a cut.
    const action = formAction(form, mode);
    if (!action) continue;
    if (exhausted()) {
      stop('form submissions', formRuns.length - i);
      break;
    }
    if (dirty && !(await reset())) break;
    dirty = true;
    const obs = await submitAndObserve(page, url, form, action, opts).catch(() => undefined);
    // On a flow step a submit that changed nothing visible needs no reset (Amendment 2).
    dirty = await settle(dirty);
    if (!obs || obs.navigated) continue;
    const invalidFields = obs.fields
      .filter((f) => f.ariaInvalid === 'true' && f.ariaInvalidBefore !== 'true')
      .map((f) => f.selector);
    if (!obs.textSelectors.length && !invalidFields.length && !obs.nativeInvalid) continue;
    const kind: StateKind = mode === 'empty' ? 'form-empty' : 'form-invalid';
    const native = obs.nativeInvalid && !obs.textSelectors.length && !invalidFields.length;
    add(
      [
        'form',
        form.selector,
        ...[...obs.textSelectors].sort(),
        '|',
        ...invalidFields.sort(),
        native,
      ].join(','),
      {
        kind,
        target: form.id || form.selector,
        trigger: form.submit,
        label: `${KIND_LABEL[kind]} ("${form.submitName}")${native ? ' (native validation)' : ''}`,
        action,
        content: obs.textSelectors.length ? obs.textSelectors : invalidFields,
        verify: async (p) => {
          if (await anyVisible(p, obs.textSelectors)) return true;
          for (const sel of invalidFields.slice(0, 3)) {
            const v = await p
              .locator(sel)
              .first()
              .getAttribute('aria-invalid')
              .catch(() => null);
            if (v === 'true') return true;
          }
          return native ? p.evaluate(hasNativeInvalid, form.selector) : false;
        },
      },
    );
  }
  return states;
}
