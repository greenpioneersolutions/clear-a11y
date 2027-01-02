import {
  captureElement,
  captureElementPng,
  markMaskedCopy,
  deadlineIn,
  ensureHelpers,
  isOwnPageState,
  pastDeadline,
  reloadPageView,
  restoreWaitMs,
  toPlaywrightSelector,
  type Engine,
  type Page,
  type PageContext,
} from '@clear-a11y/browser';
import {
  createFinding,
  hueName,
  isCaptchaQuestion,
  type Finding,
  type RuleMeta,
  type Tier,
} from '@clear-a11y/core';
import { describe, performAction, reload, snapshot } from './actions.js';
import { classifyState, significant, type Candidate } from './classify.js';
import { formAction, submitAndObserve, type FormMode, type SubmitObservation } from './forms.js';
import { collectRenderedSuggestionFields } from './suggestion-in-page.js';
import { mergeCandidates, type InputCandidate } from './custom-controls.js';
import type { StateAction } from './descriptor.js';
import { tryCandidate, withoutCommitLike, type CandidateResult } from './discover.js';
import {
  INPUT_READ_LIMIT,
  MAX_INPUT_OPENERS,
  focusAloneMoved,
  inputStop,
  needsFocusOnlyPass,
  pickStateOpeners,
  type InputStop,
} from './input-probes.js';
import {
  collectInputs,
  inputWarning,
  openersOfHiddenInputs,
  probeFocusOnly,
  probeInput,
  type InputProbeResult,
} from './inputs.js';
import {
  collectCandidates,
  collectForms,
  collectRenderedFields,
  expandedProbe,
  fieldCues,
  readLooks,
  type FieldCues,
  type FieldObservation,
  type FormInfo,
} from './in-page.js';
import { resolveStatesOptions, type StatesOptions } from './options.js';
import {
  captchaGuard,
  DESTRUCTIVE_NAME,
  DESTRUCTIVE_NAME_CHECK,
  installRouteGuard,
  recheckNames,
  sameDocument,
  withoutCaptchaForms,
} from './safety.js';
import { NoFreshPage, pressableHere, stateLabel, unlessNoFreshPage } from './flow-step.js';
import { valueForEvidence } from './field-values.js';
import {
  collectTypingFields,
  readFieldLabels,
  type FieldInstructions,
  type TypingField,
} from './labels-in-page.js';
import { stateId } from './state-id.js';
import { visibleSetDiff } from './visible-set-diff.js';
import { detectErrorNotAssociated, errorNotAssociatedRule } from '../rules/error-not-associated.js';
import {
  describeErrorSuggestionMissing,
  detectErrorSuggestionMissing,
  errorSuggestionMissingRule,
} from '../rules/error-suggestion-missing.js';
import {
  describeErrorNamesNoField,
  describeUnclearErrorMessage,
  detectUnclearErrorMessage,
  errorNamesNoFieldRule,
  isErrorBox,
  nearbyErrorText,
  type FieldMarks,
} from '../rules/error-names-no-field.js';
import {
  describeErrorMessageHidden,
  detectErrorMessageHidden,
  errorMessageHiddenRule,
  exposedIn,
} from '../rules/error-message-hidden.js';
import { collectHiddenErrorBoxes } from './hidden-errors-in-page.js';
import {
  collectRenderedErrorForms,
  readErrorFields,
  type FieldRaw,
  type MessageRaw,
} from './error-messages-in-page.js';
import {
  detectErrorNotInText,
  errorNotInTextRule,
  turnedGreen,
} from '../rules/error-not-in-text.js';
import {
  detectErrorColorOnly,
  errorColorOnlyRule,
  namesField,
  pickRenderedErrors,
  toLook,
  type ColorFamily,
  type ErrorChannel,
  type FieldLook,
} from '../rules/error-color-only.js';
import { detectValidColorOnly, validColorOnlyRule } from '../rules/valid-color-only.js';
import { detectSelectedColorOnly, selectedColorOnlyRule } from '../rules/selected-color-only.js';
import { detectRequiredColorOnly, requiredColorOnlyRule } from '../rules/required-color-only.js';
import {
  colorCodedContentRule,
  detectColorCodedList,
  findColorInstructions,
  matchColorInstruction,
} from '../rules/color-coded-content.js';
import { collectColorCandidates, type ColorCandidates } from './color-in-page.js';
import { collectCharts, type ChartRaw } from './chart-in-page.js';
import { besideGrayscale, grayscaleTest } from './grayscale.js';
import { decodePng, encodePng, type RgbaImage } from './png.js';
import { dominantColors } from './canvas-colors.js';
import { installCanvasStrokeRecorder, type CanvasStroke } from './canvas-strokes.js';
import {
  chartColorOnlyRule,
  detectCanvasChartColorOnly,
  detectChartColorOnly,
  type CanvasChartHit,
  type MarkKind,
} from '../rules/chart-color-only.js';
import {
  contextChangeOnInputRule,
  describeInputChange,
  detectContextChangeOnInput,
  type InputContextChange,
  type WarningCheck,
} from '../rules/context-change-on-input.js';
import {
  detectExpandedStateMismatch,
  expandedStateMismatchRule,
} from '../rules/expanded-state-mismatch.js';
import {
  altNotUpdatedRule,
  detectAltNotUpdated,
  isPlaybackControl,
} from '../rules/alt-not-updated.js';
import { imageSwapControls, readSwapImages } from './image-swap-in-page.js';
import {
  armFocusProbe,
  readFocusAfter,
  type FocusAfterRaw,
  type FocusArmed,
} from './focus-loss-in-page.js';
import {
  describeFocusLoss,
  detectFocusLostAfterChange,
  focusLostAfterChangeRule,
  pickFocusLossControls,
} from '../rules/focus-lost-after-change.js';
import { detectVanishingLabel, vanishingLabelRule } from '../rules/vanishing-label.js';
import {
  describeExpected,
  describeRule,
  detectFormatCueBefore,
  detectFormatOnlyInError,
  formatCueMissingRule,
  formatCueTier,
} from '../rules/format-cue-missing.js';

export const ENGINE_NAME = 'engine-states';

const TIER_RANK: Record<Tier, number> = { violation: 0, likely: 1, 'needs-review': 2 };

interface Explorer {
  ctx: PageContext;
  page: Page;
  url: string;
  opts: StatesOptions;
  deadline: number;
  /** Set once the time budget stopped work on this page (reported once, ADR 0026). */
  cut: boolean;
  dirty: boolean;
  findings: Map<string, Finding>;
  /** Grayscale crops taken on this page (at most `MAX_GRAYSCALE_CROPS`). */
  crops: number;
}

/**
 * True once the time budget is used up. Callers check it only before work they would otherwise
 * do, so the first true means the budget cut this page short: it tells the runner once.
 */
function outOfTime(ex: Explorer): boolean {
  // Waiting for a replay of a flow step isn't the engine's own time (ADR 0035, Amendment 2).
  if (!pastDeadline(ex.ctx, ex.deadline)) return false;
  if (!ex.cut) {
    ex.cut = true;
    ex.ctx.reportIncomplete?.('time-budget');
  }
  return true;
}

/**
 * The page back as it loaded: loaded again on an ordinary page; on a recorded flow's step a replay
 * of the journey (`reloadPageView`, which makes it `ctx.page`), route-guarded like the first.
 * Throws `NoFreshPage` when the step has no replay left for this engine.
 */
async function resetPage(ex: Explorer): Promise<void> {
  if (!ex.ctx.flowStep) {
    await reload(ex.page, ex.url, ex.ctx.config.timeoutMs);
    return;
  }
  const page = await reloadPageView(ex.ctx);
  if (!page) throw new NoFreshPage();
  ex.page = page;
  // A replay is a new browser context: the guard goes on its page too, so a form submitted on it
  // is never sent and a link never leaves the step.
  await installRouteGuard(page, ex.url);
  await ensureHelpers(page);
}

async function fresh(ex: Explorer): Promise<void> {
  if (ex.dirty) await resetPage(ex);
  ex.dirty = true;
}

/** Keeps one finding per rule and selector: the strongest tier wins. */
function keep(ex: Explorer, finding: Finding): void {
  const key = `${finding.ruleId}|${finding.target.selector}`;
  const prev = ex.findings.get(key);
  if (!prev || TIER_RANK[finding.tier] < TIER_RANK[prev.tier]) ex.findings.set(key, finding);
}

function finding(
  ex: Explorer,
  rule: RuleMeta,
  input: {
    tier: Tier;
    state: string;
    selector: string;
    name?: string;
    message: string;
    html?: string;
    data: Record<string, unknown>;
    question?: string;
  },
): Finding {
  return createFinding({
    ruleId: rule.id,
    wcag: rule.wcag,
    tier: input.tier,
    confidence: input.tier === 'violation' ? 0.9 : 0.7,
    engine: ENGINE_NAME,
    page: {
      url: ex.ctx.url,
      state: stateLabel(ex.ctx, input.state),
      viewport: ex.ctx.viewport.name,
    },
    target: { selector: input.selector, ...(input.name ? { name: input.name } : {}) },
    evidence: { ...(input.html ? { html: input.html } : {}), data: input.data },
    message: input.message,
    fix: rule.fix,
    ...(input.question ? { question: input.question } : {}),
  });
}

async function withScreenshot(ex: Explorer, f: Finding): Promise<Finding> {
  if (f.tier !== 'violation') return f;
  const shot = await captureElement(ex.ctx, f.target.selector, f.ruleId.replace('/', '-')).catch(
    () => undefined,
  );
  return shot ? { ...f, evidence: { ...f.evidence, screenshot: shot } } : f;
}

/** Most grayscale evidence crops per page: each is a screenshot plus a PNG decode and encode. */
const MAX_GRAYSCALE_CROPS = 8;
/** Largest crop (in pixels) that gets a grayscale copy. */
const MAX_GRAYSCALE_PIXELS = 1_500_000;

/**
 * Grayscale evidence for a colour-only finding (1.4.1, `likely` or `needs-review`): a screenshot
 * crop of the target as it is now, with a grayscale copy to its right, so a reviewer sees what a
 * person who sees no colour sees. Call it while the page shows the state the finding is about.
 * The finding is returned unchanged when screenshots are off, the target isn't visible, the page's
 * crop budget is used up, or `keep` would drop it (a finding as strong is already kept for this
 * rule and target). A crop already taken of the same target in the same state is reused.
 */
async function withGrayscale(ex: Explorer, f: Finding): Promise<Finding> {
  if (f.tier === 'violation') return f;
  const prev = ex.findings.get(`${f.ruleId}|${f.target.selector}`);
  // keep() replaces a kept finding only with a stronger tier: don't crop one it will drop.
  if (prev && TIER_RANK[f.tier] >= TIER_RANK[prev.tier]) return f;
  if (prev?.evidence.screenshot && prev.page.state === f.page.state) {
    return {
      ...f,
      evidence: {
        ...f.evidence,
        screenshot: prev.evidence.screenshot,
        data: {
          ...f.evidence.data,
          screenshotGrayscale: prev.evidence.data?.['screenshotGrayscale'] === true,
        },
      },
    };
  }
  if (ex.crops >= MAX_GRAYSCALE_CROPS) return f;
  ex.crops++;
  const png = await captureElementPng(ex.ctx, f.target.selector).catch(() => undefined);
  if (!png) return f;
  try {
    const img = decodePng(png);
    if (img.width * img.height > MAX_GRAYSCALE_PIXELS) return f;
    const copy = encodePng(besideGrayscale(img));
    // Only the crop's own pixels, so it is masked when the crop is (ADR 0036, section 4).
    markMaskedCopy(ex.ctx, png, copy);
    const shot = await ex.ctx.artifacts.save(
      `${f.ruleId.replace('/', '-')}-grayscale-${ex.crops}`,
      copy,
    );
    if (!shot) return f;
    return {
      ...f,
      evidence: {
        ...f.evidence,
        screenshot: shot,
        data: { ...f.evidence.data, screenshotGrayscale: true },
      },
    };
  } catch (err) {
    ex.ctx.log.debug('states: could not make the grayscale crop', { error: String(err) });
    return f;
  }
}

/** Keeps a colour-only finding, with its grayscale crop (see `withGrayscale`). */
async function keepColor(ex: Explorer, f: Finding): Promise<void> {
  keep(ex, await withGrayscale(ex, f));
}

/**
 * Evidence: two colours rendered in grayscale, and whether they stay 3:1 apart (the difference
 * survives for people who see no colour; Understanding 1.4.1).
 */
function grayscaleData(a: string | undefined, b: string | undefined) {
  const test = a && b ? grayscaleTest([a, b]) : undefined;
  return test
    ? { grayscale: { grays: test.grays, ratio: test.minRatio, survives: test.survives } }
    : {};
}

/** Opens each collapsed aria-expanded trigger (and closes it again) and compares state vs content. */
async function checkExpanded(ex: Explorer, candidates: readonly Candidate[]): Promise<void> {
  for (const c of candidates) {
    if (c.expanded !== 'false' || outOfTime(ex)) continue;
    await fresh(ex);
    const before = await ex.page.evaluate(expandedProbe, c.selector);
    if (before.controlledVisible === true) continue; // already showing: can't judge
    const verified = before.controlledVisible === false;
    const snapBefore = verified ? undefined : await snapshot(ex.page, ex.opts.maxElements);
    try {
      await performAction(ex.page, { type: 'click', selector: c.selector }, ex.opts);
    } catch {
      continue;
    }
    const after = await ex.page.evaluate(expandedProbe, c.selector);
    let opened = after.controlledVisible === true;
    if (snapBefore) {
      const diff = visibleSetDiff(
        snapBefore.visible,
        (await snapshot(ex.page, ex.opts.maxElements)).visible,
      );
      opened = significant(await describe(ex.page, diff.roots.slice(0, 20))).length > 0;
    }
    if (!opened) continue;
    const state = stateId(c.inHeading ? 'accordion' : 'disclosure', c.controls || c.id || c.name);
    const report = (phase: 'open' | 'close', expandedAfter: string | null) =>
      keep(
        ex,
        finding(ex, expandedStateMismatchRule, {
          // Without aria-controls we only know that *something* appeared: not certain enough to fail CI.
          tier: verified ? 'violation' : 'likely',
          state: phase === 'open' ? state : 'default',
          selector: c.selector,
          name: c.name,
          message:
            phase === 'open'
              ? `Activating "${c.name}" shows its content, but the button still has aria-expanded="${expandedAfter}". Screen reader users hear "collapsed" while the content is open.`
              : `Activating "${c.name}" again hides its content, but the button still has aria-expanded="${expandedAfter}". Screen reader users hear "expanded" while the content is closed.`,
          data: { phase, expandedBefore: before.expanded, expandedAfter, controls: c.controls },
        }),
      );
    if (
      detectExpandedStateMismatch({
        phase: 'open',
        expandedAfter: after.expanded,
        contentVisible: true,
      })
    ) {
      report('open', after.expanded);
      continue;
    }
    if (!verified) continue;
    try {
      await performAction(ex.page, { type: 'click', selector: c.selector }, ex.opts);
    } catch {
      continue;
    }
    const closed = await ex.page.evaluate(expandedProbe, c.selector);
    if (
      closed.controlledVisible !== null &&
      detectExpandedStateMismatch({
        phase: 'close',
        expandedAfter: closed.expanded,
        contentVisible: closed.controlledVisible,
      })
    ) {
      report('close', closed.expanded);
    }
  }
}

/** Most controls pressed per page to look for images that change without their alt (F20). */
const MAX_IMAGE_SWAP_CONTROLS = 6;

/** Shortens a long source (a data: URI) for evidence. */
const shortSrc = (src: string) => (src.length > 120 ? `${src.slice(0, 119)}…` : src);

/**
 * states/alt-not-updated (F20): presses each button, tab or toggle that sits near an image with alt
 * text (a carousel's "Next", a colour swatch, a thumbnail) on a fresh page, and compares every
 * image's source and alt before and after. An image that shows a different picture with the same
 * alt is asked about.
 */
async function checkImageSwaps(ex: Explorer, candidates: readonly Candidate[]): Promise<void> {
  const pressable = candidates
    .filter(
      (c) =>
        c.clickable &&
        (c.reason === 'button' || c.reason === 'tab' || c.reason === 'toggle') &&
        !isPlaybackControl(c.name),
    )
    .map((c) => c.selector);
  if (pressable.length === 0 || outOfTime(ex)) return;
  if (ex.dirty) await resetPage(ex);
  ex.dirty = false;
  const controls = await ex.page
    .evaluate(imageSwapControls, { selectors: pressable, max: MAX_IMAGE_SWAP_CONTROLS })
    .catch(() => [] as string[]);
  for (const selector of controls) {
    if (outOfTime(ex)) break;
    await fresh(ex);
    const before = await ex.page.evaluate(readSwapImages, true).catch(() => null);
    if (!before?.length) continue;
    try {
      await performAction(ex.page, { type: 'click', selector }, ex.opts);
    } catch {
      continue;
    }
    const after = await ex.page.evaluate(readSwapImages, false).catch(() => null);
    if (!after) continue;
    const control = candidates.find((c) => c.selector === selector);
    const label = control?.name ? `"${control.name}"` : `\`${selector}\``;
    before.forEach((b, i) => {
      const a = after[i];
      if (!a || !detectAltNotUpdated(b, a)) return;
      keep(
        ex,
        finding(ex, altNotUpdatedRule, {
          tier: 'needs-review',
          state: 'default',
          selector: b.selector,
          name: b.alt,
          message: `Pressing ${label} changes this image to a different picture, but its alt text stays "${b.alt}". Screen reader users are still told what the first picture showed.`,
          question: `After pressing ${label}, the image shows a different picture and its alt text is still "${b.alt}". Does that alt text describe the new picture?`,
          data: {
            control: selector,
            alt: b.alt,
            srcBefore: shortSrc(b.src),
            srcAfter: shortSrc(a.src),
          },
        }),
      );
    });
  }
}

/** Extra wait before a lost focus is reported: pages may move focus after a short delay. */
const FOCUS_LATE_MS = 500;

/**
 * states/focus-lost-after-change: on a fresh page, focuses each plain button
 * (`pickFocusLossControls`: the candidates discovery may press, so the same destructive-name,
 * submit and navigation skips apply, under the same route guard), presses Enter like a keyboard
 * user and checks where focus went. Controls in a dialog or a fixed-position box (cookie banners,
 * toasts) are not pressed. A press that took the control off the page and left focus on the body,
 * or on a removed or hidden element, is reported; `needs-review` when the address changed too (a
 * client-side route change).
 */
async function checkFocusLoss(ex: Explorer, candidates: readonly Candidate[]): Promise<void> {
  for (const c of pickFocusLossControls(candidates)) {
    if (outOfTime(ex)) break;
    await fresh(ex);
    const page = ex.page;
    const armed = await page
      .evaluate(armFocusProbe, c.selector)
      .catch((): FocusArmed => ({ focused: false, inOverlay: false }));
    if (!armed.focused || armed.inOverlay) continue;
    const urlBefore = page.url();
    try {
      await page.keyboard.press('Enter');
    } catch {
      continue;
    }
    if (ex.opts.settleMs > 0) await page.waitForTimeout(ex.opts.settleMs);
    const read = () => page.evaluate(readFocusAfter).catch((): FocusAfterRaw | null => null);
    let after = await read();
    const judge = (raw: FocusAfterRaw) =>
      detectFocusLostAfterChange({
        ...raw,
        focusedBefore: true,
        inOverlay: false,
        urlChanged: page.url() !== urlBefore,
      });
    if (!after || !judge(after)) continue;
    await page.waitForTimeout(FOCUS_LATE_MS);
    after = await read();
    const result = after ? judge(after) : null;
    if (!after || !result) continue;
    const urlAfter = page.url();
    const label = c.name ? `"${c.name}"` : `\`${c.selector}\``;
    const { message, question } = describeFocusLoss({
      label,
      controlRemoved: !after.controlConnected,
      result,
      urlBefore,
      urlAfter,
    });
    keep(
      ex,
      finding(ex, focusLostAfterChangeRule, {
        tier: result.tier,
        state: 'default',
        selector: c.selector,
        name: c.name,
        message,
        ...(question ? { question } : {}),
        data: {
          lost: result.lost,
          controlRemoved: !after.controlConnected,
          controlShown: after.controlShown,
          ...(after.focusSelector ? { focusAfter: after.focusSelector } : {}),
          ...(urlAfter !== urlBefore ? { urlBefore, urlAfter } : {}),
        },
      }),
    );
  }
}

function errorAssociationMessage(field: FieldObservation, tier: Tier): string {
  const text = field.texts[0]?.text ?? '';
  const label = field.name || field.selector;
  return tier === 'violation'
    ? `After submitting the form, the message "${text}" appears next to "${label}", but the field has no aria-invalid and the message is not linked with aria-describedby or aria-errormessage. Screen reader users are not told that this field is wrong or why.`
    : `After submitting the form, "${label}" is marked aria-invalid but the message "${text}" next to it is not linked with aria-describedby or aria-errormessage, so screen reader users hear that the field is wrong but not why.`;
}

const CHANNEL_WORDS: Record<ErrorChannel, string> = {
  border: 'border',
  outline: 'outline',
  background: 'background',
  shadow: 'shadow',
  text: 'text colour',
};

const FAMILY_WORDS: Record<ColorFamily, string> = {
  red: 'red',
  amber: 'orange',
  green: 'green',
};

/** Evidence for states/error-color-only: the colours that changed, valid vs error. */
function colorEvidence(valid: FieldLook, error: FieldLook): Record<string, unknown> {
  const pick = (l: FieldLook) => ({
    border: [...new Set(l.borderColors)],
    outline: l.outlineColor,
    background: l.backgroundColor,
    shadow: l.shadowColors,
    text: l.color,
  });
  return { validLook: pick(valid), errorLook: pick(error) };
}

/** Reports one field whose error is shown only by colour (states/error-color-only). */
async function reportColorOnly(
  ex: Explorer,
  cue: FieldCues,
  hit: { channels: ErrorChannel[]; family: ColorFamily },
  input: { state: string; lead: string; data: Record<string, unknown> },
): Promise<void> {
  const label = cue.name ? `"${cue.name}"` : `\`${cue.selector}\``;
  const what = hit.channels.map((c) => CHANNEL_WORDS[c]).join(', ');
  const color = FAMILY_WORDS[hit.family];
  keep(
    ex,
    await withGrayscale(
      ex,
      finding(ex, errorColorOnlyRule, {
        tier: 'likely',
        state: input.state,
        selector: cue.selector,
        name: cue.name,
        message: `${input.lead.replace('{field}', label).replace('{what}', what).replace('{color}', color)} Nothing but colour identifies this field: no text next to it or naming it, and no icon. People who can't tell ${color} from other colours, and screen reader users, can't find the field that needs fixing.`,
        html: cue.html,
        data: {
          channels: hit.channels,
          color: hit.family,
          ariaInvalid: cue.ariaInvalid,
          ...input.data,
        },
      }),
    ),
  );
}

/** Reports one field marked as accepted only by turning green (states/valid-color-only). */
async function reportValidColorOnly(
  ex: Explorer,
  cue: FieldCues,
  channels: ErrorChannel[],
  state: string,
  before: FieldLook,
  after: FieldLook,
  newText: string[],
): Promise<void> {
  const label = cue.name ? `"${cue.name}"` : `\`${cue.selector}\``;
  const what = channels.map((c) => CHANNEL_WORDS[c]).join(', ');
  keep(
    ex,
    await withGrayscale(
      ex,
      finding(ex, validColorOnlyRule, {
        tier: 'needs-review',
        state,
        selector: cue.selector,
        name: cue.name,
        message: `After submitting the form, ${label} turns green (${what}), which seems to mark the answer as accepted. Nothing but colour says so: no text next to it or naming it, no icon. People who can't tell green from red can't tell which answers were accepted and which still need fixing.`,
        html: cue.html,
        question: `After submitting, ${label} turns green and nothing else changes. Does the green tell people something they need, such as which answers were accepted, that no text or icon on the page also tells them?`,
        data: { mode: 'submitted', channels, newText, ...colorEvidence(before, after) },
      }),
    ),
  );
}

/**
 * On the default page: fields the page loads with in an error colour (a form the server sent
 * back), compared with the other fields of the same kind in the same form.
 */
async function checkRenderedErrors(ex: Explorer): Promise<Set<string>> {
  if (ex.opts.maxForms === 0 || outOfTime(ex)) return new Set();
  try {
    return await findRenderedErrors(ex);
  } catch (err) {
    // A navigation or a reload in the page can destroy the context: skip this check, keep the rest.
    ex.ctx.log.debug('states: could not check errors shown on load', { error: String(err) });
    return new Set();
  }
}

/** Non-colour cues to the input of `detectErrorColorOnly`. */
function cueInput(cue: FieldCues) {
  return {
    focused: cue.focused,
    ariaInvalid: cue.ariaInvalid,
    linkedMessage: cue.linkedMessage,
    nearbyText: cue.nearbyText,
    icon: cue.icon,
    namedElsewhere: cue.linkedFromElsewhere || namesField(cue.name, cue.elsewhereText),
  };
}

/**
 * Reports fields shown in an error colour on load (states/error-color-only) and returns the
 * selectors of every field shown in an error colour, reported or not.
 */
async function findRenderedErrors(ex: Explorer): Promise<Set<string>> {
  const fields = await ex.page.evaluate(collectRenderedFields, {
    maxForms: ex.opts.maxForms,
    maxFields: 50,
  });
  if (fields.length < 2) return new Set();
  const looks = await ex.page.evaluate(
    readLooks,
    fields.map((f) => f.selector),
  );
  const candidates = pickRenderedErrors(
    fields.flatMap((f) => (looks[f.selector] ? [{ ...f, look: looks[f.selector]! }] : [])),
  );
  const red = new Set(candidates.map((c) => c.selector));
  if (candidates.length === 0) return red;
  const cues = await ex.page.evaluate(fieldCues, {
    fields: candidates.map((c) => c.selector),
    phase: 'rendered' as const,
    newTextKeys: [] as number[],
  });
  for (const c of candidates) {
    const cue = cues.find((q) => q.selector === c.selector);
    if (!cue) continue;
    const hit = detectErrorColorOnly({ ...cueInput(cue), valid: c.valid, error: c.error });
    if (!hit) continue;
    await reportColorOnly(ex, cue, hit, {
      state: 'default',
      lead: `{field} is shown in {color} ({what}), unlike the other fields of the form, which marks it as wrong.`,
      data: { mode: 'rendered', reference: c.reference, ...colorEvidence(c.valid, c.error) },
    });
  }
  return red;
}

/** True when a message links to the field (`href="#id"`). */
function linkedFrom(messages: readonly MessageRaw[], raw: FieldRaw): boolean {
  return raw.id !== '' && messages.some((m) => m.links.includes(raw.id));
}

/**
 * Reports a form whose error message doesn't say which field is wrong or what is wrong with it
 * (states/error-names-no-field), when `detectUnclearErrorMessage` finds one: a message that names
 * no field while nothing marks one, or (on a page that loads with the message) one that names a
 * label two fields share, or names a field but gives no cause.
 */
async function reportNamesNoField(
  ex: Explorer,
  input: {
    state: string;
    form: string;
    mode: 'submitted' | 'rendered';
    messages: readonly MessageRaw[];
    fields: readonly FieldMarks[];
    data?: Record<string, unknown>;
  },
): Promise<void> {
  // The name and cause checks read messages a page loads with. After a submit, the message text
  // is gathered outside every field's own area and answers values the engine typed; those checks
  // wait for a benchmark run there.
  const hit = detectUnclearErrorMessage(
    { messages: input.messages.map((m) => m.text), fields: input.fields },
    { nameAndCause: input.mode === 'rendered' },
  );
  const shown = hit === undefined ? undefined : input.messages[hit.index];
  if (!hit || !shown) return;
  const text =
    hit.kind === 'no-field'
      ? describeErrorNamesNoField(shown.text, input.fields, input.mode)
      : describeUnclearErrorMessage(shown.text, hit, input.mode);
  const f = finding(ex, errorNamesNoFieldRule, {
    tier: 'needs-review',
    state: input.state,
    selector: shown.selector,
    message: text.message,
    question: text.question,
    html: shown.html,
    data: {
      mode: input.mode,
      kind: hit.kind,
      form: input.form,
      errorText: shown.text,
      fields: input.fields.map((x) => ({ selector: x.selector, names: x.names })),
      ...(hit.kind === 'no-field' ? {} : { about: hit.fields.map((x) => x.selector) }),
      ...input.data,
    },
  });
  // The whole form, as it looks with the message shown, so a reviewer sees what people see.
  const shot = await captureElement(ex.ctx, input.form, 'states-error-names-no-field').catch(
    () => undefined,
  );
  keep(ex, shot ? { ...f, evidence: { ...f.evidence, screenshot: shot } } : f);
}

/**
 * On the default page: forms that load with an error message (an alert or error box in the form
 * or just before it) that names none of their fields while no field is marked, names a label two
 * fields share, or names a field without saying what is wrong (states/error-names-no-field).
 * `red` holds the fields shown in an error colour, which states/error-color-only judges.
 */
async function checkRenderedMessages(ex: Explorer, red: ReadonlySet<string>): Promise<void> {
  if (ex.opts.maxForms === 0 || outOfTime(ex)) return;
  try {
    const forms = await ex.page.evaluate(collectRenderedErrorForms, {
      maxForms: ex.opts.maxForms,
      maxFields: 50,
    });
    for (const form of forms) {
      const messages = form.messages.filter(isErrorBox);
      if (messages.length === 0) continue;
      const { fields } = await ex.page.evaluate(readErrorFields, {
        fields: form.fields,
        rendered: true,
        newTextKeys: [] as number[],
      });
      await reportNamesNoField(ex, {
        state: 'default',
        form: form.selector,
        mode: 'rendered',
        messages,
        fields: fields.map((raw) => ({
          selector: raw.selector,
          group: raw.group,
          names: raw.names,
          ariaInvalid: raw.ariaInvalid,
          linkedMessage: raw.linkedMessage,
          nearbyText: nearbyErrorText(raw.nearby),
          // Icons beside fields on load are usually decoration (a calendar, a search glass).
          icon: false,
          look: raw.errorClass || red.has(raw.selector),
          linkedFromMessage: linkedFrom(messages, raw),
        })),
      });
    }
  } catch (err) {
    ex.ctx.log.debug('states: could not check error messages shown on load', {
      error: String(err),
    });
  }
}

/**
 * On the default page: error messages shown on screen inside `aria-hidden="true"`, in a form or
 * just before one, that no field points at and whose text isn't exposed anywhere else
 * (states/error-message-hidden).
 */
async function checkHiddenErrors(ex: Explorer): Promise<void> {
  if (ex.opts.maxForms === 0 || outOfTime(ex)) return;
  try {
    const { boxes, exposed } = await ex.page.evaluate(collectHiddenErrorBoxes, { max: 20 });
    for (const box of boxes) {
      const hit = detectErrorMessageHidden({
        ...box,
        exposedElsewhere: exposedIn(box.text, exposed),
      });
      if (!hit) continue;
      const f = finding(ex, errorMessageHiddenRule, {
        tier: 'likely',
        state: 'default',
        selector: box.selector,
        message: describeErrorMessageHidden(box.text),
        html: box.html,
        data: { form: box.form, errorText: box.text, ariaHidden: true },
      });
      const shot = await captureElement(ex.ctx, box.selector, 'states-error-message-hidden').catch(
        () => undefined,
      );
      keep(ex, shot ? { ...f, evidence: { ...f.evidence, screenshot: shot } } : f);
    }
  } catch (err) {
    ex.ctx.log.debug('states: could not check hidden error messages', { error: String(err) });
  }
}

const MARK_WORDS: Record<string, string> = {
  'aria-selected': 'selected',
  'aria-current': 'current',
  'aria-pressed': 'pressed',
  class: 'active',
};

/**
 * On the default page, before anything is clicked: selected or current items, required-field
 * labels and colour-coded content that only colour tells apart (states/selected-color-only,
 * states/required-color-only, states/color-coded-content; SC 1.4.1).
 */
async function checkColorCues(ex: Explorer): Promise<void> {
  if (outOfTime(ex)) return;
  let found: ColorCandidates;
  try {
    found = await ex.page.evaluate(collectColorCandidates, { maxGroups: 20, maxPeers: 12 });
  } catch (err) {
    ex.ctx.log.debug('states: could not read colour cues', { error: String(err) });
    return;
  }
  for (const s of found.selected) {
    const hit = detectSelectedColorOnly({ mark: s.mark, selected: s.style, peers: s.peers });
    if (!hit) continue;
    const label = s.name ? `"${s.name}"` : `\`${s.selector}\``;
    const word = MARK_WORDS[s.mark] ?? 'selected';
    const how =
      s.mark === 'class'
        ? `The page marks ${label} as ${word} only with the class "${s.markValue}", and it`
        : `${label} is marked ${s.mark}="${s.markValue}", but it`;
    await keepColor(
      ex,
      finding(ex, selectedColorOnlyRule, {
        tier: hit.tier,
        state: 'default',
        selector: s.selector,
        name: s.name,
        message: `${how} differs from the items next to it only by colour (${hit.channels.join(', ')}; lightness contrast ${hit.ratio}:1, under 3:1). No underline, border, weight or icon shows it. People who can't tell the colours apart can't see which item is ${word}.${s.mark === 'class' ? ' Screen readers are not told either.' : ''}`,
        html: s.html,
        data: {
          mark: s.mark,
          markValue: s.markValue,
          channels: hit.channels,
          ratio: hit.ratio,
          peersAlike: hit.peersAlike,
          selectedLook: { color: s.style.color, background: s.style.background },
          peerLook: { color: s.peers[0]?.color, background: s.peers[0]?.background },
          peers: s.peerSelectors,
          ...(hit.channels[0] === 'background'
            ? grayscaleData(s.style.background, s.peers[0]?.background)
            : grayscaleData(s.style.color, s.peers[0]?.color)),
        },
        ...(hit.tier === 'needs-review'
          ? {
              question: `Can someone who doesn't see colour tell that ${label} is the ${word} item, from its shape, weight, an icon or text, and not only from its colour?`,
            }
          : {}),
      }),
    );
  }
  for (const form of found.required) {
    for (const hit of detectRequiredColorOnly(form.labels)) {
      const label = form.labels.find((l) => l.selector === hit.selector);
      await keepColor(
        ex,
        finding(ex, requiredColorOnlyRule, {
          tier: 'likely',
          state: 'default',
          selector: hit.selector,
          name: hit.name,
          message: `The label "${hit.name}" belongs to a required field and differs from the labels of the optional fields only by its colour (${hit.channels.join(', ')}). It has no asterisk, no "required" text and no icon. People who can't tell the colours apart can't see that they must fill it in.`,
          html: label?.html,
          data: {
            form: form.form,
            channels: hit.channels,
            color: hit.color,
            optionalColor: hit.referenceColor,
            ...grayscaleData(hit.color, hit.referenceColor),
          },
        }),
      );
    }
  }
  for (const list of found.lists) {
    const hit = detectColorCodedList({
      items: list.items,
      nearbyText: list.nearbyText,
      lang: list.lang,
    });
    if (!hit) continue;
    const groups = hit.groups
      .map((g) => `${g.count} in ${g.hue} ("${g.samples.join('", "')}")`)
      .join('; ');
    await keepColor(
      ex,
      finding(ex, colorCodedContentRule, {
        tier: 'needs-review',
        state: 'default',
        selector: list.selector,
        message: `The items of this list differ only by colour (${groups}), and the text next to it refers to them by colour (${hit.named.join(', ')}). Nothing but colour shows which items are which, so people who can't tell the colours apart miss the information.`,
        html: list.html,
        question: `The text near this list refers to items by colour (${hit.named.join(', ')}). Can someone who doesn't see colour tell which items it means, from text, an icon or grouping?`,
        data: {
          kind: 'list',
          named: hit.named,
          groups: hit.groups,
          nearbyText: list.nearbyText.slice(0, 300),
          ...(list.lang ? { lang: list.lang } : {}),
        },
      }),
    );
  }
  for (const block of found.texts) {
    for (const instruction of findColorInstructions(block.text, block.lang)) {
      const targets = matchColorInstruction(instruction, block.text, found.controls);
      if (targets.length === 0) continue;
      const names = targets
        .slice(0, 3)
        .map((t) => (t.name ? `"${t.name}"` : `\`${t.selector}\``))
        .join(', ');
      await keepColor(
        ex,
        finding(ex, colorCodedContentRule, {
          tier: 'needs-review',
          state: 'default',
          selector: block.selector,
          message: `The text "${block.text.slice(0, 120)}" tells people to "${instruction.phrase}" and names the ${instruction.kind} only by its colour. It seems to mean ${names}. People who can't tell the colours apart can't tell which ${instruction.kind} to use.`,
          html: block.html,
          question: `The instruction "${instruction.phrase}" refers to a ${instruction.kind} by its colour. Does the text also say which ${instruction.kind} it means, by its name, position or shape?`,
          data: {
            kind: 'instruction',
            phrase: instruction.phrase,
            hues: instruction.hues,
            ...(block.lang ? { lang: block.lang } : {}),
            controls: targets.slice(0, 5).map((t) => ({
              selector: t.selector,
              name: t.name,
              color: t.color,
              background: t.background,
            })),
          },
        }),
      );
      break;
    }
  }
}

const KIND_WORDS: Record<MarkKind, [string, string]> = {
  line: ['line', 'lines'],
  bar: ['bar series', 'bar series'],
  point: ['point series', 'point series'],
  area: ['area or slice', 'areas or slices'],
};

/** A colour for people: its hue name, or the CSS value. */
const colorName = (c: string) => hueName(c) ?? c;

/** The message and question of a states/chart-color-only finding. */
function chartWords(chart: ChartRaw, hit: NonNullable<ReturnType<typeof detectChartColorOnly>>) {
  const [one, many] = KIND_WORDS[hit.kind];
  const pair = hit.grayscale.collapsed[0]!;
  const names = hit.keys.length === hit.colors.length ? hit.keys : hit.colors.map(colorName);
  const legend =
    hit.legend === 'swatch-only'
      ? ` The legend keys them only by coloured swatches${hit.keys.length ? ` (${hit.keys.map((k) => `"${k}"`).join(', ')})` : ''}.`
      : hit.legend === 'other'
        ? ' The legend keys them with swatches of different shapes, but the chart itself shows only the colours.'
        : ' The chart has no legend the engine could read.';
  const labelled = hit.labelled
    ? ` ${hit.labelled} of the ${many} ${hit.labelled === 1 ? 'has' : 'have'} a label next to it; the others don't.`
    : '';
  const table = hit.table ? ' A data table next to the chart may carry the same values.' : '';
  const title = chart.name ? `The chart "${chart.name}"` : 'This chart';
  return {
    message: `${title} draws ${hit.colors.length} ${many} (${names.join(', ')}) that differ only by colour: the same shape, line style and markers, no pattern and no label on them. In grayscale, ${colorName(pair.a)} and ${colorName(pair.b)} look alike (${pair.ratio}:1 apart in lightness, under 3:1).${legend}${labelled}${table} People who can't tell the colours apart can't tell which ${one} is which.`,
    question: `The ${many} in this chart differ only by colour and look alike in grayscale. Can someone who doesn't see colour tell which ${one} is which, from labels on the ${many}, a pattern, a table or text next to the chart?`,
  };
}

/** The message and question of a states/chart-color-only finding on a canvas. */
function canvasChartWords(chart: ChartRaw, hit: CanvasChartHit) {
  const pair = hit.grayscale.collapsed[0]!;
  const names = hit.keys.length === hit.colors.length ? hit.keys : hit.colors.map(colorName);
  const legend =
    hit.legend === 'swatch-only'
      ? ` The legend next to it keys them only by coloured swatches (${hit.keys.map((k) => `"${k}"`).join(', ')}).`
      : '';
  const table = hit.table ? ' A data table next to the chart may carry the same values.' : '';
  const title = chart.name ? `The chart "${chart.name}"` : 'This chart';
  const styles =
    hit.lineStyles === 'same'
      ? " The page drew these lines with the same line style and width. The engine can't read markers, patterns or labels drawn on a canvas."
      : " The engine can't read line styles, markers, patterns or labels drawn on a canvas.";
  return {
    message: `${title} is drawn on a canvas in ${hit.colors.length} colours (${names.join(', ')}) that look alike in grayscale: ${colorName(pair.a)} and ${colorName(pair.b)} are ${pair.ratio}:1 apart in lightness, under 3:1.${legend}${table}${styles} If only colour tells the series apart, people who can't tell the colours apart can't tell which series is which.`,
    question: `This chart is drawn on a canvas, and its colours look alike in grayscale. Can someone who doesn't see colour tell its series apart, from line styles, markers, patterns or labels on the chart, a table or text next to it?`,
  };
}

/** Largest canvas (in pixels) whose colours are read. */
const MAX_CANVAS_PIXELS = 2_000_000;

/**
 * The pixels of a canvas as the page shows it: a screenshot of its box, without scrolling the
 * page. Undefined when it isn't visible or is too big. Taken whether or not screenshots are kept
 * as evidence: it is only read, never saved.
 */
async function canvasPixels(ex: Explorer, selector: string): Promise<RgbaImage | undefined> {
  const box = await ex.page
    .locator(toPlaywrightSelector(selector))
    .first()
    .boundingBox({ timeout: 1_000 })
    .catch(() => null);
  if (!box || box.width < 1 || box.height < 1) return undefined;
  if (box.width * box.height > MAX_CANVAS_PIXELS) return undefined;
  const scroll = await ex.page.evaluate(() => ({ x: window.scrollX, y: window.scrollY }));
  const png = await ex.page.screenshot({
    clip: { x: box.x + scroll.x, y: box.y + scroll.y, width: box.width, height: box.height },
    fullPage: true,
    animations: 'disabled',
    caret: 'initial',
  });
  return decodePng(png);
}

/** The colours a canvas chart paints, read from a screenshot; undefined when they can't be read. */
async function canvasColors(ex: Explorer, chart: ChartRaw): Promise<string[] | undefined> {
  try {
    const img = await canvasPixels(ex, chart.selector);
    return img ? dominantColors(img).map((c) => c.color) : undefined;
  } catch (err) {
    ex.ctx.log.debug('states: could not read a canvas chart', { error: String(err) });
    return undefined;
  }
}

/** How long to wait for a chart to draw after the load (charts often draw on later frames). */
const STROKE_WAIT_MS = 500;

/**
 * The line styles the page stroked on each canvas (`installCanvasStrokeRecorder`): loads the page
 * again with the recorder, once, and reads what each canvas drew, waiting up to half a second for
 * the first lines. Only called when a canvas chart would be reported, so most pages don't load
 * again. Undefined when the page can't be loaded or read: line styles stay unknown.
 */
async function canvasStrokes(
  ex: Explorer,
  selectors: string[],
): Promise<CanvasStroke[][] | undefined> {
  // A flow step can't be loaded again with the recorder installed (a replay is a new browser
  // context): line styles stay unknown there.
  if (ex.ctx.flowStep) return undefined;
  let script: { dispose(): Promise<void> } | undefined;
  try {
    script = await ex.page.addInitScript(installCanvasStrokeRecorder);
    await reload(ex.page, ex.url, ex.ctx.config.timeoutMs);
    ex.dirty = false;
    return await ex.page.evaluate(
      async ({ selectors, waitMs }) => {
        const read = () =>
          selectors.map((s) => {
            const el = window.__clearA11y?.query(s) ?? null;
            return el && window.__clearA11yCanvasStrokes
              ? window.__clearA11yCanvasStrokes.strokes(el)
              : [];
          });
        let out = read();
        for (let waited = 0; waited < waitMs && out.some((t) => t.length === 0); waited += 100) {
          await new Promise((resolve) => setTimeout(resolve, 100));
          out = read();
        }
        return out;
      },
      { selectors, waitMs: STROKE_WAIT_MS },
    );
  } catch (err) {
    ex.dirty = true;
    ex.ctx.log.debug('states: could not record canvas line styles', { error: String(err) });
    return undefined;
  } finally {
    await script?.dispose().catch(() => undefined);
  }
}

/**
 * States/chart-color-only on canvas charts: their colours read from a screenshot; then, for the
 * canvases that look reportable, the line styles the page drew with, so a dashed series next to a
 * solid one (G111) is not reported.
 */
async function checkCanvasCharts(ex: Explorer, charts: readonly ChartRaw[]): Promise<void> {
  const candidates: { chart: ChartRaw; colors: string[] }[] = [];
  for (const chart of charts) {
    if (outOfTime(ex)) break;
    const colors = await canvasColors(ex, chart);
    if (!colors) continue;
    const input = {
      colors,
      legend: chart.legend,
      table: chart.table,
      chartLike: chart.chartLike,
    };
    if (detectCanvasChartColorOnly(input)) candidates.push({ chart, colors });
  }
  if (candidates.length === 0) return;
  const strokes = outOfTime(ex)
    ? undefined
    : await canvasStrokes(
        ex,
        candidates.map((c) => c.chart.selector),
      );
  for (const [i, { chart, colors }] of candidates.entries()) {
    const drawn = strokes?.[i];
    const hit = detectCanvasChartColorOnly({
      colors,
      legend: chart.legend,
      table: chart.table,
      chartLike: chart.chartLike,
      ...(drawn ? { strokes: drawn } : {}),
    });
    if (!hit) continue;
    const words = canvasChartWords(chart, hit);
    await keepColor(
      ex,
      finding(ex, chartColorOnlyRule, {
        tier: hit.tier,
        state: 'default',
        selector: chart.selector,
        ...(chart.name ? { name: chart.name } : {}),
        message: words.message,
        html: chart.html,
        question: words.question,
        data: {
          drawing: 'canvas',
          colors: hit.colors,
          legend: hit.legend,
          keys: hit.keys,
          table: hit.table,
          canvasColors: colors,
          lineStyles: hit.lineStyles,
          ...(drawn ? { strokes: drawn.slice(0, 20) } : {}),
          grayscale: {
            grays: hit.grayscale.grays,
            ratio: hit.grayscale.minRatio,
            survives: hit.grayscale.survives,
            collapsed: hit.grayscale.collapsed,
          },
        },
      }),
    );
  }
}

/**
 * On the default page: charts whose series only colour tells apart, with colours that look alike
 * in grayscale (states/chart-color-only, SC 1.4.1, G111). SVG charts and HTML bar charts are read
 * from their markup, canvas charts from their pixels and the line styles the page stroked them with.
 */
async function checkCharts(ex: Explorer): Promise<void> {
  if (outOfTime(ex)) return;
  let charts: ChartRaw[];
  try {
    charts = await ex.page.evaluate(collectCharts, { maxCharts: 10, maxMarks: 600 });
  } catch (err) {
    ex.ctx.log.debug('states: could not read charts', { error: String(err) });
    return;
  }
  for (const chart of charts) {
    if (chart.drawing === 'canvas') continue;
    const hit = detectChartColorOnly(chart);
    if (!hit) continue;
    const words = chartWords(chart, hit);
    await keepColor(
      ex,
      finding(ex, chartColorOnlyRule, {
        tier: hit.tier,
        state: 'default',
        selector: chart.selector,
        ...(chart.name ? { name: chart.name } : {}),
        message: words.message,
        html: chart.html,
        ...(hit.tier === 'needs-review' ? { question: words.question } : {}),
        data: {
          drawing: chart.drawing,
          kind: hit.kind,
          colors: hit.colors,
          legend: hit.legend,
          keys: hit.keys,
          labelled: hit.labelled,
          table: hit.table,
          grayscale: {
            grays: hit.grayscale.grays,
            ratio: hit.grayscale.minRatio,
            survives: hit.grayscale.survives,
            collapsed: hit.grayscale.collapsed,
          },
          series: chart.series
            .filter((s) => hit.colors.includes(s.color))
            .map((s) => ({
              color: s.color,
              marks: s.marks,
              labelled: s.labelled,
              sample: s.sample,
            })),
        },
      }),
    );
  }
  // Last: the line styles of canvas charts may need the page loaded again.
  await checkCanvasCharts(
    ex,
    charts.filter((c) => c.drawing === 'canvas'),
  );
}

/** Submits each form empty and with invalid values, then checks how errors are identified. */
async function checkForms(ex: Explorer): Promise<void> {
  const collected = await ex.page.evaluate(collectForms, {
    max: ex.opts.maxForms,
    destructive: DESTRUCTIVE_NAME.source,
    captcha: await captchaGuard(ex.page),
  });
  // Read again in Node (zero-width and full-width names pass the in-page pattern). On a flow page a
  // form whose submit control is commit-like ("Place order") is never submitted.
  const forms = pressableHere(
    recheckNames(withoutCaptchaForms(collected.forms), (f) => [f.submitName]).kept,
    ex.ctx.flowStep,
    (f) => f.submitName,
  );
  const formatChecked = new Set<string>();
  for (const form of forms) {
    // states/error-suggestion-missing: what the empty submit found waits for the invalid submit,
    // whose typed value is better evidence for the same field.
    const emptyAsks: Finding[] = [];
    const askedInvalid = new Set<string>();
    for (const mode of ['empty', 'invalid'] as FormMode[]) {
      const action = formAction(form, mode);
      if (!action || outOfTime(ex)) continue;
      await fresh(ex);
      const obs = await submitAndObserve(ex.page, ex.url, form, action, ex.opts).catch(
        () => undefined,
      );
      if (!obs) continue;
      if (!formatChecked.has(form.selector) && obs.instructionsBefore.length > 0) {
        formatChecked.add(form.selector);
        checkFormatBefore(ex, form, obs.instructionsBefore);
      }
      if (obs.navigated) continue;
      const state = stateId(
        mode === 'empty' ? 'form-empty' : 'form-invalid',
        form.id || form.selector,
      );
      checkFormatAfter(ex, state, obs.fields, obs.instructionsBefore, obs.instructionsAfter);
      // Values the engine typed, and fields it left empty whose message calls the value invalid
      // ("Invalid date of birth"). "Enter your date of birth" or "Date of birth is required"
      // already says what to do for an empty field, so the empty submit asks only about the first.
      if (!obs.nativeInvalid) {
        const asks = suggestionsAfter(ex, state, form, action.fill, obs, mode === 'empty');
        if (mode === 'empty') emptyAsks.push(...asks);
        for (const f of mode === 'invalid' ? asks : []) {
          askedInvalid.add(f.target.selector);
          keep(ex, f);
        }
      }
      if (!obs.nativeInvalid && obs.messages.length > 0) {
        await reportNamesNoField(ex, {
          state,
          form: form.selector,
          mode: 'submitted',
          messages: obs.messages,
          fields: obs.errorFields.map((raw) => {
            const cue = obs.cues.find((c) => c.selector === raw.selector);
            const seen = obs.fields.find((x) => x.selector === raw.selector);
            return {
              selector: raw.selector,
              group: raw.group,
              names: raw.names,
              ariaInvalid: raw.ariaInvalid,
              linkedMessage: raw.linkedMessage,
              nearbyText: (cue?.nearbyText ?? false) || (seen?.texts.length ?? 0) > 0,
              icon: cue?.icon ?? false,
              look: seen?.styleChanged ?? false,
              linkedFromMessage:
                linkedFrom(obs.messages, raw) || (cue?.linkedFromElsewhere ?? false),
            };
          }),
          data: { filled: action.fill },
        });
      }
      for (const field of obs.fields) {
        const tier = detectErrorNotAssociated(field);
        if (tier) {
          keep(
            ex,
            await withScreenshot(
              ex,
              finding(ex, errorNotAssociatedRule, {
                tier,
                state,
                selector: field.selector,
                name: field.name,
                message: errorAssociationMessage(field, tier),
                html: field.html,
                data: {
                  errorText: field.texts.map((t) => t.text),
                  errorSelector: field.texts.map((t) => t.selector),
                  ariaInvalid: field.ariaInvalid,
                  ariaDescribedby: field.describedBy,
                  ariaErrormessage: field.errorMessage,
                  filled: action.fill[field.selector] ?? null,
                },
              }),
            ),
          );
          continue;
        }
        const before = obs.looksBefore[field.selector];
        const after = obs.looksAfter[field.selector];
        const notInText = detectErrorNotInText({
          newTextOnPage: obs.textSelectors.length,
          styleChanged: field.styleChanged,
          focused: field.focused,
          ariaInvalidBefore: field.ariaInvalidBefore,
          ariaInvalid: field.ariaInvalid,
          nativeInvalid: obs.nativeInvalid,
          turnedGreen: !!before && !!after && turnedGreen(toLook(before), toLook(after)),
        });
        // No text names this field: either text appeared but none of it identifies the field
        // (states/error-color-only), or the field only turned green, with or without other text
        // (states/valid-color-only). states/error-not-in-text covers an error look with no text at
        // all, so the rules never report the same field.
        if (!notInText && !obs.nativeInvalid) {
          const cue = obs.cues.find((c) => c.selector === field.selector);
          if (cue && before && after) {
            const valid = toLook(before);
            const error = toLook(after);
            const seen = { ...cueInput(cue), valid, error };
            const hit = obs.textSelectors.length > 0 ? detectErrorColorOnly(seen) : undefined;
            const shown = obs.newText[0] ?? '';
            if (hit) {
              await reportColorOnly(ex, cue, hit, {
                state,
                lead: `After submitting the form, {field} turns {color} ({what}). The text that appears${shown ? ` ("${shown.slice(0, 80)}")` : ''} doesn't say which field is wrong.`,
                data: {
                  mode: 'submitted',
                  newText: obs.newText,
                  filled: action.fill[field.selector] ?? null,
                  ...colorEvidence(valid, error),
                },
              });
            } else {
              const ok = detectValidColorOnly(seen);
              if (ok)
                await reportValidColorOnly(ex, cue, ok.channels, state, valid, error, obs.newText);
            }
          }
        }
        if (notInText) {
          keep(
            ex,
            finding(ex, errorNotInTextRule, {
              tier: 'likely',
              state,
              selector: field.selector,
              name: field.name,
              message: `After submitting the form, "${field.name || field.selector}" changes its look${field.ariaInvalid === 'true' ? ' and is marked aria-invalid' : ''}, but no text on the page says what is wrong. People who cannot see the colour change are not told about the error.`,
              html: field.html,
              data: {
                styleChanged: field.styleChanged,
                ariaInvalid: field.ariaInvalid,
                filled: action.fill[field.selector] ?? null,
              },
            }),
          );
        }
      }
    }
    for (const f of emptyAsks) if (!askedInvalid.has(f.target.selector)) keep(ex, f);
  }
}

/**
 * After a submit: fields whose code says what they accept and whose new error text says only that
 * something is wrong (states/error-suggestion-missing, `needs-review`). `empty`: the engine left
 * the fields empty, so only a message that calls the value invalid counts. Returns the findings;
 * the caller keeps them.
 */
function suggestionsAfter(
  ex: Explorer,
  state: string,
  form: FormInfo,
  fill: Readonly<Record<string, string>>,
  obs: SubmitObservation,
  empty: boolean,
): Finding[] {
  const out: Finding[] = [];
  for (const field of obs.fields) {
    const typed = fill[field.selector];
    if (typed === undefined) continue;
    const info = form.fields.find((f) => f.selector === field.selector);
    const was = obs.instructionsBefore.find((b) => b.selector === field.selector);
    if (!info || !was) continue;
    const now = obs.instructionsAfter.find((a) => a.selector === field.selector);
    const errorTexts = field.texts.map((t) => t.text);
    if (now && now.described && now.described !== was.described) errorTexts.push(now.described);
    if (errorTexts.length === 0) continue;
    const label = was.label || field.name;
    const hit = detectErrorSuggestionMissing({
      field: { ...info, autocomplete: was.autocomplete, idName: was.idName, label },
      errorTexts,
      shown: [was.label, was.described, was.nearby].join(' '),
      value: typed,
      ...(empty ? { empty: true } : {}),
    });
    if (!hit) continue;
    const text = describeErrorSuggestionMissing({ hit, label, selector: field.selector, typed });
    out.push(
      finding(ex, errorSuggestionMissingRule, {
        tier: 'needs-review',
        state,
        selector: field.selector,
        name: label,
        message: text.message,
        question: text.question,
        html: field.html,
        data: {
          mode: 'submitted',
          constraint: hit.constraint.kind,
          expects: hit.constraint.words,
          errorText: hit.message,
          errorSelector: field.texts.map((t) => t.selector),
          filled: typed,
        },
      }),
    );
  }
  return out;
}

/**
 * On the default page: fields a form loads with an error message tied to them (a form the
 * server sent back) whose code says what they accept and whose message says only that something
 * is wrong (states/error-suggestion-missing, `needs-review`).
 */
async function checkRenderedSuggestions(ex: Explorer): Promise<void> {
  if (ex.opts.maxForms === 0 || outOfTime(ex)) return;
  try {
    const fields = await ex.page.evaluate(collectRenderedSuggestionFields, {
      maxForms: ex.opts.maxForms,
      maxFields: 50,
    });
    for (const f of fields) {
      const hit = detectErrorSuggestionMissing({
        field: f,
        errorTexts: f.errors.map((e) => e.text),
        shown: f.shown,
        value: f.value,
      });
      if (!hit) continue;
      const text = describeErrorSuggestionMissing({ hit, label: f.label, selector: f.selector });
      keep(
        ex,
        finding(ex, errorSuggestionMissingRule, {
          tier: 'needs-review',
          state: 'default',
          selector: f.selector,
          name: f.label,
          message: text.message,
          question: text.question,
          html: f.html,
          data: {
            mode: 'rendered',
            constraint: hit.constraint.kind,
            expects: hit.constraint.words,
            errorText: hit.message,
            errorSelector: f.errors.map((e) => e.selector),
            // Never on a flow step, never for a password or card field (field-values.ts).
            ...(valueForEvidence(f, ex.ctx.flowStep) !== undefined
              ? { value: valueForEvidence(f, ex.ctx.flowStep) }
              : {}),
          },
        }),
      );
    }
  } catch (err) {
    ex.ctx.log.debug('states: could not check error suggestions shown on load', {
      error: String(err),
    });
  }
}

/** The text a field showed before input, for the format checks. */
function shownBefore(i: FieldInstructions) {
  return { text: [i.label, i.described, i.nearby].join(' '), placeholder: i.placeholder };
}

const fieldLabel = (name: string, selector: string) => (name ? `"${name}"` : `\`${selector}\``);

/**
 * Before any submit: fields whose markup expects a format (a pattern, a free-text date, a
 * password minlength) that no visible text gives (states/format-cue-missing, `needs-review`).
 */
function checkFormatBefore(ex: Explorer, form: FormInfo, shown: FieldInstructions[]): void {
  for (const field of form.fields) {
    const i = shown.find((s) => s.selector === field.selector);
    if (!i) continue;
    const expected = detectFormatCueBefore({
      field: {
        type: field.type,
        ...(field.pattern ? { pattern: field.pattern } : {}),
        ...(field.minLength !== undefined ? { minLength: field.minLength } : {}),
        autocomplete: i.autocomplete,
        idName: i.idName,
        label: i.label,
      },
      before: shownBefore(i),
    });
    if (!expected) continue;
    const label = fieldLabel(i.label, field.selector);
    keep(
      ex,
      finding(ex, formatCueMissingRule, {
        tier: formatCueTier(false),
        state: 'default',
        selector: field.selector,
        name: i.label,
        message: `${label} expects ${describeExpected(expected)}, but no label, hint or placeholder says what format to use before someone types. People have to guess, submit, and read the error to find out.`,
        question: `${label} expects ${describeExpected(expected)} and no visible text gives the format before input. Does the field need a specific format that people should be told about before they type?`,
        data: {
          phase: 'before-input',
          expected,
          shown: {
            label: i.label,
            hint: i.described,
            nearby: i.nearby,
            placeholder: i.placeholder,
          },
        },
      }),
    );
  }
}

/**
 * After a submit: error text that states a rule (a length, a date format, a character class, an
 * example) that nothing shown before the submit gave (states/format-cue-missing, `likely`).
 */
function checkFormatAfter(
  ex: Explorer,
  state: string,
  fields: readonly FieldObservation[],
  before: readonly FieldInstructions[],
  after: readonly FieldInstructions[],
): void {
  for (const field of fields) {
    const was = before.find((b) => b.selector === field.selector);
    if (!was) continue;
    const now = after.find((a) => a.selector === field.selector);
    const errorTexts = field.texts.map((t) => t.text);
    if (now && now.described && now.described !== was.described) errorTexts.push(now.described);
    if (errorTexts.length === 0) continue;
    const rules = detectFormatOnlyInError({ errorTexts, before: shownBefore(was) });
    if (rules.length === 0) continue;
    const label = fieldLabel(was.label || field.name, field.selector);
    const said = rules.map(describeRule).join(', ');
    keep(
      ex,
      finding(ex, formatCueMissingRule, {
        tier: formatCueTier(true),
        state,
        selector: field.selector,
        name: was.label || field.name,
        message: `After submitting the form, the error for ${label} says ${said}, but nothing shown before the submit gave that rule: not the label, a hint or the placeholder. People learn the format only after they get it wrong.`,
        html: field.html,
        data: {
          phase: 'after-submit',
          rules,
          errorText: errorTexts.slice(0, 3),
          shown: {
            label: was.label,
            hint: was.described,
            nearby: was.nearby,
            placeholder: was.placeholder,
          },
        },
      }),
    );
  }
}

/** Fields typed into per page (states/vanishing-label). */
const MAX_TYPED_FIELDS = 15;

/** A value each kind of field accepts, typed to see whether its label stays. */
const TYPED_VALUE: Record<string, string> = {
  email: 'sam@example.com',
  tel: '5550123',
  url: 'https://example.com',
  number: '42',
  password: 'Typing1!',
};

/**
 * SC 3.3.2: types into each empty text field on a fresh, route-guarded page and compares the
 * visible text that says what the field is for, before and after (states/vanishing-label).
 */
async function checkTypedLabels(ex: Explorer): Promise<void> {
  if (outOfTime(ex)) return;
  await fresh(ex);
  let fields: TypingField[];
  try {
    // #232: never type into a CAPTCHA, a form that holds one, or a field that asks a CAPTCHA
    // question outside a form.
    fields = (
      await ex.page.evaluate(collectTypingFields, {
        max: MAX_TYPED_FIELDS,
        captcha: await captchaGuard(ex.page),
      })
    ).filter((f) => !isCaptchaQuestion(f.name));
  } catch (err) {
    ex.ctx.log.debug('states: could not collect text fields', { error: String(err) });
    return;
  }
  for (const field of fields) {
    if (outOfTime(ex)) break;
    try {
      await typeAndCompare(ex, field);
    } catch (err) {
      ex.ctx.log.debug('states: could not type into a field', {
        selector: field.selector,
        error: String(err),
      });
    }
    if (!sameDocument(ex.page.url(), ex.url)) await resetPage(ex);
  }
}

async function typeAndCompare(ex: Explorer, field: TypingField): Promise<void> {
  const before = await ex.page.evaluate(readFieldLabels, field.selector);
  if (!before) return;
  const value = TYPED_VALUE[field.type] ?? 'Sam';
  const timeout = ex.opts.candidateTimeoutMs;
  const locator = ex.page.locator(field.selector).first();
  await locator.focus({ timeout });
  await locator.pressSequentially(value, { timeout });
  if (ex.opts.settleMs > 0) await ex.page.waitForTimeout(ex.opts.settleMs);
  if (!sameDocument(ex.page.url(), ex.url)) return;
  const after = await ex.page.evaluate(readFieldLabels, field.selector);
  await locator.fill('', { timeout }).catch(() => undefined);
  await locator.blur({ timeout }).catch(() => undefined);
  if (!after) return;
  const hit = detectVanishingLabel({ before, after, otherName: field.otherName });
  if (!hit) return;
  const label = fieldLabel(field.name, field.selector);
  const lost = hit.lost.map((t) => `"${t}"`).join(', ');
  keep(
    ex,
    finding(ex, vanishingLabelRule, {
      tier: 'likely',
      state: 'default',
      selector: field.selector,
      name: field.name,
      message:
        hit.kind === 'placeholder'
          ? `The placeholder ${lost} is the only visible text that says what ${label} is for. Once someone types, it disappears and nothing on screen says what the field asks for. Screen readers get a name from elsewhere, so it is sighted users who are left guessing, most of all people with memory difficulties and screen magnifier users.`
          : `Before typing, ${lost} shows what ${label} is for. After typing "${value}", that text is hidden and no other visible text identifies the field. People who forget mid-entry, or check the form before sending it, can't tell what the field asks for.`,
      data: {
        kind: hit.kind,
        lost: hit.lost,
        typed: value,
        before: before.texts.map((t) => ({ text: t.text, how: t.how, selector: t.selector })),
        placeholder: before.placeholder,
      },
    }),
  );
}

const INPUT_ACTION: Record<string, string> = {
  select: 'Choosing',
  checkbox: 'Ticking or unticking',
  radio: 'Selecting',
  text: 'Typing into',
  switch: 'Turning on or off',
  combobox: 'Choosing',
  listbox: 'Choosing',
  slider: 'Moving',
  date: 'Changing the date or time in',
};

/** Where the warning text was found, for the question. */
const WARNING_PLACE: Record<NonNullable<WarningCheck['source']>, string> = {
  label: 'in its label',
  description: 'in its description',
  legend: 'in the legend of its group',
  group: "in its group's label",
  title: 'in its title',
  before: 'before it on the page',
};

/**
 * The 3.2.2 probe's progress on one page and viewport, shared by the page as loaded and the states
 * it opens (`states.inputBudgetMs`, `states.maxInputs`).
 */
interface InputRun {
  deadline: number;
  probed: number;
  /** Controls already changed, by selector: a control shown in two states is changed once. */
  seen: Set<string>;
  /** Controls left unchanged, and why (logged, and reported as not checked). */
  unprobed: { selector: string; state: string; why: InputStop }[];
  /** The probe stopped before it tried to open the states that hold the page's hidden controls. */
  hiddenLeft: InputStop | null;
  /** Evidence crops taken (names them). */
  crops: number;
}

/** A state the probe opened to reach hidden controls, and how it re-opens it. */
interface InputState {
  id: string;
  action: StateAction;
}

/** Why `probeControls` stopped: the engine's own deadline, the input budget or cap, or null. */
type ProbeEnd = 'engine' | InputStop | null;

/** A fresh page (reloaded when it was used), in `state` when one is given. False when it failed. */
async function openForInput(ex: Explorer, state: InputState | null): Promise<boolean> {
  if (!state) {
    await fresh(ex);
    return true;
  }
  await resetPage(ex);
  ex.dirty = true;
  try {
    await performAction(ex.page, state.action, ex.opts);
    return true;
  } catch {
    return false;
  }
}

/** Reads the controls on the page (or inside `within`) and plans how to change them. */
async function readControls(
  ex: Explorer,
  within?: string[],
): Promise<{ inputs: InputCandidate[]; hidden: number; truncated: boolean } | null> {
  const collected = await ex.page
    .evaluate(collectInputs, {
      max: INPUT_READ_LIMIT,
      destructive: DESTRUCTIVE_NAME.source,
      captcha: await captchaGuard(ex.page),
      ...(within ? { within } : {}),
    })
    .catch((err) => {
      ex.ctx.log.debug('states: could not collect form controls', { error: String(err) });
      return null;
    });
  if (!collected) return null;
  for (const s of collected.skipped) {
    ex.ctx.log.debug('states: control not changed (destructive name)', { ...s });
  }
  return {
    // On a flow page a control with a commit-like name ("Confirm order") is never changed.
    // Options and names read again in Node with the word reader, not the in-page pattern alone.
    inputs: pressableHere(
      recheckNames(
        mergeCandidates(
          collected.inputs,
          collected.custom,
          DESTRUCTIVE_NAME_CHECK,
          INPUT_READ_LIMIT,
        ),
        (c) => [c.name, c.valueLabel, c.arrow?.label],
        // A CAPTCHA answer field ("What is 3 + 4?") is never typed into (#232).
      ).kept.filter((c) => !isCaptchaQuestion(c.name)),
      ex.ctx.flowStep,
      (c) => c.name,
    ),
    hidden: collected.hidden,
    truncated: collected.truncated,
  };
}

/** The states/context-change-on-input finding for one control. */
function inputFinding(
  ex: Explorer,
  input: InputCandidate,
  obs: InputProbeResult,
  change: InputContextChange,
  warning: WarningCheck,
  state: string,
): Finding {
  const warned = warning.warned;
  const label = input.name ? `"${input.name}"` : `\`${input.selector}\``;
  const option = obs.selected?.label ?? obs.chosen ?? input.valueLabel;
  const value =
    ['select', 'combobox', 'listbox'].includes(input.kind) && option
      ? ` the option "${option}" in`
      : '';
  const keys = obs.keys?.length ? ` (keys: ${obs.keys.join(', ')})` : '';
  const verb = input.multiple ? 'Also choosing' : (INPUT_ACTION[input.kind] ?? 'Changing');
  const to = input.kind === 'date' && obs.typed ? ` to ${obs.typed}` : '';
  const action = obs.selected
    ? `Pressing Down Arrow on ${label} while its list is closed (it selects "${obs.selected.label}")`
    : `${verb}${value} ${label}${to}${keys}`;
  const suggestion = obs.acceptedSuggestion === true && !warned && change.tier === 'needs-review';
  const what = describeInputChange(change);
  const notice = warned
    ? ''
    : warning.after
      ? `, and the only text that mentions it ("${warning.after}") comes after the control, so people read it once the change has happened`
      : ' and with no warning on the page';
  return finding(ex, contextChangeOnInputRule, {
    tier: change.tier,
    state,
    selector: input.selector,
    name: input.name,
    message: `${action} ${what}, without the user pressing a submit button${notice}. Keyboard and screen reader users who change a value to explore the options are taken somewhere they did not choose to go.`,
    data: {
      change: change.kind,
      ...(change.detail ? { detail: change.detail } : {}),
      control: input.kind,
      ...(input.aria ? { aria: true } : {}),
      ...(input.multiple ? { multiple: true } : {}),
      value: obs.selected?.value ?? obs.chosen ?? obs.typed ?? input.value,
      ...(obs.keys?.length ? { keys: obs.keys } : {}),
      ...(obs.selected ? { arrowDown: true } : {}),
      ...(obs.acceptedSuggestion ? { acceptedSuggestion: true } : {}),
      visibleBefore: obs.visibleBefore,
      visibleRemoved: obs.visibleRemoved,
      warned,
      warningText: warning.text ?? 'none found',
      ...(warning.source ? { warningSource: warning.source } : {}),
      ...(warning.after ? { warningAfter: warning.after } : {}),
    },
    ...(change.tier === 'needs-review'
      ? {
          question:
            change.kind === 'content-replaced'
              ? `Is it clear to users, before they change ${label}, that most of the page will be replaced?`
              : suggestion
                ? `Do people expect that choosing a suggestion in ${label} and pressing Enter ${what}, as a site search does?`
                : warning.text && warning.source
                  ? `The text "${warning.text}" comes ${WARNING_PLACE[warning.source]}. Does it tell users, before they change ${label}, that doing so ${what}?`
                  : `Does the text near ${label} tell users, before they change it, that doing so ${what}?`,
        }
      : {}),
  });
}

/**
 * Evidence crop for a 3.2.2 finding: the control with its label and the text around it, as it was
 * before the change (the page is reloaded, and the state re-opened, first). Unchanged when
 * screenshots are off or the crop fails.
 */
async function withInputCrop(
  ex: Explorer,
  run: InputRun,
  f: Finding,
  input: InputCandidate,
  state: InputState | null,
): Promise<Finding> {
  if (!ex.ctx.config.output.screenshots) return f;
  if (!(await openForInput(ex, state).catch(unlessNoFreshPage(false)))) return f;
  run.crops++;
  const shot = await captureElement(
    ex.ctx,
    input.around ?? input.selector,
    `states-context-change-on-input-${run.crops}`,
  ).catch(() => undefined);
  return shot ? { ...f, evidence: { ...f.evidence, screenshot: shot } } : f;
}

/**
 * The focus-only pass (#397): when a change seemed to move focus, the control is focused again on a
 * fresh page (in `state`, re-opened) with nothing changed, and watched for up to
 * `FOCUS_ONLY_WAIT_MS`. True when focusing alone moved focus to the same element: a focus handler
 * on a timer later than the probe's first look did it (SC 3.2.1, engine-keyboard), so the 3.2.2
 * finding is dropped. False (the finding stays) for other changes, when the engine is out of time,
 * or when the pass fails.
 */
async function focusAloneMoves(
  ex: Explorer,
  input: InputCandidate,
  change: InputContextChange,
  state: InputState | null,
): Promise<boolean> {
  if (!needsFocusOnlyPass(change.kind) || !change.detail || outOfTime(ex)) return false;
  if (!(await openForInput(ex, state).catch(unlessNoFreshPage(false)))) return false;
  ex.dirty = true;
  const seen = await probeFocusOnly(ex.page, input, ex.opts).catch(() => undefined);
  return seen !== undefined && focusAloneMoved(change.detail, seen);
}

/**
 * Changes each control in `inputs` on a fresh page (in `state`, re-opened each time, when given)
 * and keeps a finding for each change of context. Stops at the engine's deadline, the input budget
 * or the input cap, and records the controls it left.
 */
async function probeControls(
  ex: Explorer,
  run: InputRun,
  inputs: readonly InputCandidate[],
  state: InputState | null,
): Promise<ProbeEnd> {
  for (const [i, input] of inputs.entries()) {
    if (run.seen.has(input.selector)) continue;
    if (outOfTime(ex)) {
      ex.ctx.log.debug('states: input budget used up', { remaining: input.selector });
      return 'engine';
    }
    const stop = inputStop(inputNow(ex), run.deadline, run.probed, ex.opts.maxInputs);
    if (stop) {
      for (const rest of inputs.slice(i)) {
        if (!run.seen.has(rest.selector)) {
          run.unprobed.push({ selector: rest.selector, state: state?.id ?? 'default', why: stop });
        }
      }
      return stop;
    }
    if (!(await openForInput(ex, state))) continue;
    if (
      state &&
      !(await ex.page
        .locator(input.focusSelector ?? input.selector)
        .first()
        .isVisible()
        .catch(() => false))
    )
      continue;
    run.seen.add(input.selector);
    run.probed++;
    const obs = await probeInput(ex.page, ex.url, input, ex.opts).catch(() => null);
    if (!obs) continue;
    const warning = inputWarning(input);
    const change = detectContextChangeOnInput({ ...obs, warned: warning.warned });
    if (!change) continue;
    if (await focusAloneMoves(ex, input, change, state)) {
      ex.ctx.log.debug('states: focusing alone moves focus (SC 3.2.1), not the change', {
        selector: input.selector,
        to: change.detail,
      });
      continue;
    }
    const f = inputFinding(ex, input, obs, change, warning, state?.id ?? 'default');
    keep(ex, await withInputCrop(ex, run, f, input, state));
  }
  return null;
}

/**
 * Opens the states that may hold the page's hidden form controls (a dialog, a collapsed panel,
 * another tab), as the explorer opens them, and changes the controls each one shows. Controls
 * linked to hidden controls come first; at most `MAX_INPUT_OPENERS` are tried.
 */
async function probeOpenedStates(ex: Explorer, run: InputRun): Promise<ProbeEnd> {
  await fresh(ex);
  const { candidates } = await ex.page
    .evaluate(collectCandidates, {
      max: ex.opts.maxCandidates,
      destructive: DESTRUCTIVE_NAME.source,
      captcha: await captchaGuard(ex.page),
    })
    .catch(() => ({ candidates: [] as Candidate[] }))
    // Read again in Node; on a flow page a commit-like control is never pressed to open a state.
    .then((r) => ({ candidates: recheckNames(r.candidates, (c) => [c.name]).kept }))
    .then((r) => (ex.ctx.flowStep ? { candidates: withoutCommitLike(r.candidates).kept } : r));
  const linked = await ex.page
    .evaluate(
      openersOfHiddenInputs,
      candidates.map((c) => ({
        selector: c.selector,
        reason: c.reason,
        ...(c.controls ? { controls: c.controls } : {}),
        ...(c.popovertarget ? { popovertarget: c.popovertarget } : {}),
      })),
    )
    .catch(() => [] as boolean[]);
  for (const opener of pickStateOpeners(candidates, linked, MAX_INPUT_OPENERS)) {
    if (outOfTime(ex)) return 'engine';
    const stop = inputStop(inputNow(ex), run.deadline, run.probed, ex.opts.maxInputs);
    if (stop) return stop;
    await fresh(ex);
    const result = await tryCandidate(ex.page, ex.url, opener, ex.opts).catch(
      (): CandidateResult => ({ dirty: true }),
    );
    ex.dirty = true;
    if (!result.found) continue;
    const { action, revealed } = result.found;
    const read = await readControls(
      ex,
      revealed.map((r) => r.selector),
    );
    const inputs = read?.inputs.filter((c) => !run.seen.has(c.selector)) ?? [];
    if (inputs.length === 0) continue;
    const { kind, target } = classifyState(opener, action.type, revealed);
    const end = await probeControls(ex, run, inputs, { id: stateId(kind, target), action });
    if (end) return end;
  }
  return null;
}

/**
 * SC 3.2.2: changes each form control without submitting (choose another option or one more in a
 * multi-select, toggle a checkbox, switch or radio, type into a field and leave it, step a date
 * field or a slider with the arrow keys; native controls and
 * custom ones built with ARIA roles) on a fresh, route-guarded page and looks for a change of
 * context: a submitted form, a navigation, a new window, a modal, moved focus, or most of the page
 * replaced. When the page has form controls in hidden content, it also opens the states that show
 * them (dialogs, disclosures, tabs) and changes them there. The page as loaded and its states share
 * one time budget (`inputBudgetMs`) and one cap (`maxInputs`); controls left over are reported as
 * not checked for this rule (ADR 0026).
 */
/** The clock for the 3.2.2 probe's budget: time spent waiting for replays of a flow step left out. */
const inputNow = (ex: Explorer): number => Date.now() - restoreWaitMs(ex.ctx);

async function checkInputs(ex: Explorer): Promise<void> {
  if (ex.opts.maxInputs === 0) return;
  if (ex.dirty) await resetPage(ex);
  ex.dirty = false;
  const read = await readControls(ex);
  if (!read) return;
  const run: InputRun = {
    deadline: inputNow(ex) + ex.opts.inputBudgetMs,
    probed: 0,
    seen: new Set(),
    unprobed: [],
    hiddenLeft: null,
    crops: 0,
  };
  let end = await probeControls(ex, run, read.inputs, null);
  if (read.hidden > 0) {
    if (end === null) end = await probeOpenedStates(ex, run);
    if (end !== null && end !== 'engine') run.hiddenLeft = end;
  }
  // The engine's own deadline is already reported for every rule (outOfTime).
  if (end === 'engine') return;
  const why: InputStop | null =
    run.unprobed.some((u) => u.why === 'time-budget') || run.hiddenLeft === 'time-budget'
      ? 'time-budget'
      : run.unprobed.length || run.hiddenLeft || read.truncated
        ? 'cap'
        : null;
  if (!why) return;
  ex.ctx.log.info('states: form controls left unchanged (3.2.2)', {
    url: ex.url,
    reason: why,
    controls: run.unprobed.slice(0, 50).map((u) => `${u.state} ${u.selector}`),
    hiddenControlsLeft: run.hiddenLeft !== null,
  });
  ex.ctx.reportIncomplete?.(why, { ruleId: contextChangeOnInputRule.id });
}

/**
 * State explorer engine. As an engine it reports barriers it observes while opening states from the
 * default page (aria-expanded mismatches, form errors that are not identified, shown only by
 * colour, or not associated, focus lost when a pressed control takes itself off the page), and
 * form errors the default page loads with that only colour shows.
 * Discovery of states for other engines is the separate `discoverStates` export, which the runner
 * calls. In non-default states it does nothing: states are explored from the default page only.
 */
export function createStatesEngine(): Engine {
  return {
    name: ENGINE_NAME,
    // On a recorded flow's step every reset is a replay (`ctx.restore`), never a load of its
    // address, and commit-like controls are never pressed (ADR 0035, Amendment 2).
    runsOnFlowSteps: true,
    async run(ctx: PageContext): Promise<Finding[]> {
      if (!isOwnPageState(ctx)) return [];
      const opts = resolveStatesOptions(ctx.config);
      const page = ctx.page;
      const url = page.url();
      await installRouteGuard(page, url);
      await ensureHelpers(page);
      const ex: Explorer = {
        ctx,
        page,
        url,
        opts,
        deadline: deadlineIn(ctx, opts.budgetMs),
        cut: false,
        dirty: false,
        findings: new Map(),
        crops: 0,
      };
      const collected = await page.evaluate(collectCandidates, {
        max: opts.maxCandidates,
        destructive: DESTRUCTIVE_NAME.source,
        captcha: await captchaGuard(page),
      });
      // Read again in Node (the in-page pattern misses zero-width and full-width names). On a flow
      // page (possibly signed in) commit-like controls are never pressed (ADR 0035).
      const picked = recheckNames(collected.candidates, (c) => [c.name]).kept;
      const candidates = ctx.flowStep ? withoutCommitLike(picked).kept : picked;
      // A check that needs a reset at a flow step with no replay left stops there, and its rules
      // are reported `cap` (Amendment 2); the checks after it still run when they need no reset.
      const capped = async (rules: readonly RuleMeta[], check: () => Promise<unknown>) => {
        try {
          await check();
        } catch (err) {
          if (!(err instanceof NoFreshPage)) throw err;
          if (rules.length === 0) ctx.reportIncomplete?.('cap');
          for (const rule of rules) ctx.reportIncomplete?.('cap', { ruleId: rule.id });
        }
      };
      await checkColorCues(ex);
      await checkCharts(ex);
      const red = await checkRenderedErrors(ex);
      await checkRenderedMessages(ex, red);
      await checkHiddenErrors(ex);
      await checkRenderedSuggestions(ex);
      await capped([expandedStateMismatchRule], () => checkExpanded(ex, candidates));
      await capped([altNotUpdatedRule], () => checkImageSwaps(ex, candidates));
      await capped([focusLostAfterChangeRule], () => checkFocusLoss(ex, candidates));
      // Form submits report several rules: a cap there covers the engine's findings on the page.
      await capped([], async () => {
        if (ex.dirty) await resetPage(ex);
        ex.dirty = false;
        await checkForms(ex);
      });
      await capped([vanishingLabelRule], () => checkTypedLabels(ex));
      await capped([contextChangeOnInputRule], () => checkInputs(ex));
      return [...ex.findings.values()];
    },
  };
}
