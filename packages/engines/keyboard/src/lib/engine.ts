import {
  captureElement,
  reloadPageView,
  type Engine,
  type Page,
  type PageContext,
  type StateMeta,
} from '@clear-a11y/browser';
import {
  createFinding,
  isSafeToActivateOnFlow,
  type Evidence,
  type FocusStop,
  type Finding,
  type PageRef,
  type RuleMeta,
  type Tier,
} from '@clear-a11y/core';
import {
  classifyClickCandidate,
  clickNotFocusableRule,
  needsClickProbe,
} from '../rules/click-not-focusable.js';
import {
  classifyDoubleClick,
  doubleClickMessage,
  doubleClickOnlyRule,
} from '../rules/double-click-only.js';
import { hoverOnlyContentRule } from '../rules/hover-only-content.js';
import {
  contextChangeOnFocusRule,
  contextChangeQuestion,
  describeContextChange,
  detectContextChangeOnFocus,
  detectSettledChange,
  focusHandlerCandidates,
  lateCandidates,
  pickPerTrigger,
  settledKinds,
  type FocusContextChange,
  type SettledKind,
  type ViewChange,
} from '../rules/context-change-on-focus.js';
import {
  escapeDoesNotCloseRule,
  escapeFindingText,
  hasKeyboardCloseControl,
  isDialogKind,
  isOverlayKind,
  isOverlayLayer,
} from '../rules/escape-does-not-close.js';
import { focusNotReturnedRule } from '../rules/focus-not-returned.js';
import { focusIndicatorContrastRule, hex, ringSides } from '../rules/focus-indicator-contrast.js';
import {
  droppedIndicator,
  FORCED_COLORS_QUESTION,
  focusNotVisibleForcedColorsRule,
  forcedColorsTier,
  ForcedColorsBudget,
  type IndicatorCss,
} from '../rules/focus-not-visible-forced-colors.js';
import {
  askAboutFrameFocus,
  COMPOSITE_FOCUS_QUESTION,
  compositeFocusTier,
  focusNotVisibleRule,
  focusNotVisibleTier,
  FRAME_FOCUS_QUESTION,
} from '../rules/focus-not-visible.js';
import {
  focusObscuredRule,
  isEntirelyObscured,
  userCanRevealByEscape,
} from '../rules/focus-obscured.js';
import { detectFocusInvisibleRun, focusInvisibleRunRule } from '../rules/focus-invisible-run.js';
import {
  classifyColumnRevisit,
  describeOrderCause,
  detectColumnRevisits,
  detectFocusOrderBackward,
  focusOrderBackwardRule,
  isFieldColumnRevisit,
  isFloatedLinkSwap,
  pickOrderCause,
  type OrderCauseHit,
} from '../rules/focus-order-backward.js';
import {
  detectFocusOrderOpenedContent,
  focusOrderOpenedContentRule,
  isOpenedContentKind,
  MAX_REACH_PRESSES,
  stopsUntilContent,
} from '../rules/focus-order-opened-content.js';
import { detectFocusRemoved, focusRemovedRule } from '../rules/focus-removed.js';
import { windowOpenedOnLoadRule } from '../rules/window-opened-on-load.js';
import {
  detectIframeExcluded,
  iframeExcludedFromTabOrderRule,
} from '../rules/iframe-excluded-from-tab-order.js';
import {
  detectKeyboardTrap,
  helpControlInCycle,
  advisedKeyUnsafeOnFlowStep,
  keyboardTrapRule,
  parseAdvisedExitKeys,
} from '../rules/keyboard-trap.js';
import {
  dialogContainTier,
  overlayFocusNotContainedRule,
} from '../rules/overlay-focus-not-contained.js';
import { overlayFocusNotMovedRule } from '../rules/overlay-focus-not-moved.js';
import {
  detectSkipLinkBroken,
  isSkipButtonCandidate,
  isSkipLinkCandidate,
  skipLinkBrokenRule,
  skipTargetId,
} from '../rules/skip-link-broken.js';
import {
  detectSkipLinkLate,
  MAX_STOPS_BEFORE_SKIP,
  skipLinkLateRule,
} from '../rules/skip-link-late.js';
import {
  blockCollapsed,
  bypassVerified,
  contentFirst,
  continueInDocumentOrder,
  detectSkipLinkMissing,
  isBlockToggleCandidate,
  landmarkAfterBlock,
  leadingBlockLength,
  MAX_SKIP_HOPS,
  MIN_REPEATED_STOPS,
  skipLinkMissingRule,
  tabPresses,
  type LeadingStopFacts,
  type SkipHop,
  type TabPresses,
} from '../rules/skip-link-missing.js';
import { isContentSkip, pointsAtContent } from '../rules/skip-phrases.js';
import { toggledBlock } from './block-toggle.js';
import { compositeMove } from './composite.js';
import {
  readFocusMovers,
  SETTLE_MS,
  startContextWatch,
  type ContextWatch,
} from './context-watch.js';
import { FocusStyleReader } from './css-sources.js';
import {
  FocusStyleSampler,
  focusStyleKey,
  outlineRemovedBy,
  type FocusStyleRule,
  type UnmeasuredStops,
} from './focus-style.js';
import { checkWindowsOnLoad } from './load-windows.js';
import { sameRow } from './geometry.js';
import { checkHoverOnlyContent } from './hover-content.js';
import { checkTitleOnlyContent } from './title-content.js';
import {
  collectClickCandidates,
  type ClickCandidateInfo,
  type DoubleClickTargetInfo,
} from './listeners.js';
import { parseKeyboardOptions, type KeyboardOptions } from './options.js';
import {
  allInsideContent,
  anyShowing,
  loopHeldByOpenedContent,
  openedContent,
  reachSteps,
} from './opened-content.js';
import {
  check,
  escapeCloses,
  focusContained,
  focusMovedIn,
  focusReturned,
} from './monitors/index.js';
import {
  closeOverlay,
  containSteps,
  findOverlay,
  isOpen,
  stateOverlayTrace,
  type OverlayInfo,
} from './overlay.js';
import { probeOverlays, restoreStorage, saveStorage, type SavedStorage } from './overlay-probe.js';
import { describeChange } from './page-change.js';
import { probePointerActions } from './pointer-probe.js';
import {
  describeCause,
  focusRemovedCauses,
  groupSameCause,
  type CausedStop,
} from './same-cause.js';
import { checkScrollRegions } from './scroll-regions.js';
import {
  compositeFacts,
  countTabbable,
  describeActive,
  focusInView,
  frameTabbable,
  framesOutOfTabOrder,
  inModalWithCloseControl,
  hasFocusableAfter,
  landedAfter,
  blockContainer,
  blockPositions,
  leadContentFacts,
  toggleFacts,
  documentSelector,
  headingAfter,
  landingIndex,
  leadingStopFacts,
  columnRevisitFacts,
  linkInfo,
  listTabbable,
  nextFrames,
  openModalOf,
  orderCauseFacts,
  pageStructure,
  locationState,
  refocus,
  safeToPress,
  skipButtonTarget,
  skipTargetExists,
  tabbableOrder,
  visibleText,
} from './page-scripts.js';
import { focusEvidenceShot, maskedFocusCropper } from './masked-focus.js';
import {
  measureCompositeMove,
  measureFocusIndicator,
  measureForcedColors,
  preparePage,
  type CompositeMeasure,
  type FocusMeasure,
} from './screenshot.js';
import { detectCycle, isStrictSubset } from './trap.js';
import {
  beforeResume,
  escapesSet,
  invisibleFocusStop,
  nextAfterLoop,
  toFocusStop,
  walkFocus,
  walkSegments,
  type HiddenReason,
  type WalkResult,
  type WalkStop,
} from './walker.js';

export const ENGINE_NAME = 'engine-keyboard';

/** Screenshot crops saved per page state. */
const MAX_SCREENSHOTS = 10;
/** Stops on either side of the relevant stop in a windowed focus path. */
const PATH_WINDOW = 5;

const WHO = 'Keyboard-only and switch users';
const WHO_LOWER = 'keyboard-only and switch users';

export interface Draft {
  rule: RuleMeta;
  selector: string;
  message: string;
  confidence: number;
  evidence: Evidence;
  tier?: Tier;
  wcag?: string[];
  role?: string;
  name?: string;
  question?: string;
}

/**
 * Builds findings with per-rule caps and a screenshot budget. When the cap drops a finding, the
 * engine reports that rule incomplete on this page view (once per rule), so diffs, retests and run
 * analytics don't call its dropped findings fixed. Exported for tests.
 */
export class Findings {
  readonly list: Finding[] = [];
  private readonly perRule = new Map<string, number>();
  private readonly capped = new Set<string>();
  private shots = 0;

  constructor(
    private readonly ctx: PageContext,
    private readonly page: PageRef,
    private readonly maxPerRule: number,
  ) {}

  full(ruleId: string): boolean {
    return (this.perRule.get(ruleId) ?? 0) >= this.maxPerRule;
  }

  /**
   * On a flow step that typed a value from a placeholder: focus findings may store only crops
   * taken with the step's mask (`focusEvidenceShot`, ADR 0035 Amendment 4).
   */
  get masked(): boolean {
    return this.ctx.screenshotMasking !== undefined;
  }

  /** `screenshot`: bytes to save, 'capture' for an element crop, or null for none. */
  async add(
    d: Draft,
    screenshot: Buffer | 'capture' | null | undefined = 'capture',
  ): Promise<void> {
    if (this.full(d.rule.id)) {
      if (!this.capped.has(d.rule.id)) {
        this.capped.add(d.rule.id);
        this.ctx.reportIncomplete?.('cap', { ruleId: d.rule.id });
      }
      return;
    }
    this.perRule.set(d.rule.id, (this.perRule.get(d.rule.id) ?? 0) + 1);
    const evidence: Evidence = { ...d.evidence };
    if (screenshot && this.shots < MAX_SCREENSHOTS && this.ctx.config.output.screenshots) {
      const name = `${d.rule.id.replace('/', '-')}`;
      const path =
        screenshot === 'capture'
          ? await captureElement(this.ctx, d.selector, name)
          : await this.ctx.artifacts.save(name, screenshot).catch(() => undefined);
      if (path) {
        evidence.screenshot = path;
        this.shots++;
      }
    }
    this.list.push(
      createFinding({
        ruleId: d.rule.id,
        wcag: d.wcag ?? d.rule.wcag,
        tier: d.tier ?? d.rule.tier,
        confidence: d.confidence,
        engine: ENGINE_NAME,
        page: this.page,
        target: {
          selector: d.selector,
          ...(d.role ? { role: d.role } : {}),
          ...(d.name ? { name: d.name } : {}),
        },
        message: d.message,
        fix: d.rule.fix,
        evidence,
        ...(d.question ? { question: d.question } : {}),
      }),
    );
  }
}

/** What `walkGap` needs to know about the page besides the walk itself. */
export interface WalkGapFacts {
  /**
   * `listTabbable()` result: the light-DOM tabbable selectors, and whether an open shadow root
   * holds a tabbable element. Null when it failed or wasn't needed.
   */
  tabbable: {
    selectors: readonly string[];
    /** Named radio groups: Tab stops on one radio per group, so any one of them counts. */
    radioGroups?: readonly (readonly string[])[];
    inShadow: boolean;
  } | null;
  /** The state is a dialog (isDialogKind) and an overlay selector was found. */
  dialogOverlay: boolean;
  /**
   * For each member of the walk's cycle, the open modal dialog that holds it (`openModalOf`: a
   * `<dialog>` opened with `showModal()`, or a visible `role=dialog`/`alertdialog` with
   * `aria-modal="true"`), or null when it is in none. Null or absent when not read.
   */
  modalOf?: ReadonlyMap<string, number | null> | null;
  /**
   * In a state a control opened, the walk's loop sat in the content the state opened, and the
   * trap check's Escape press closed it (`loopHeldByOpenedContent`, #196).
   */
  heldByOpenedContent?: boolean;
}

/**
 * True when every member of a Tab cycle sits in one and the same open modal dialog
 * (`WalkGapFacts.modalOf`). Pure; exported for tests.
 */
export function cycleInOneModal(
  members: readonly string[],
  modalOf: ReadonlyMap<string, number | null>,
): boolean {
  if (!members.length) return false;
  const first = modalOf.get(members[0] as string);
  if (first === null || first === undefined) return false;
  return members.every((m) => modalOf.get(m) === first);
}

/**
 * True when every light-DOM tabbable element (one radio per named group) is among the walk's
 * stops and no open shadow root holds a tabbable element: the walk saw the whole Tab order. Sets,
 * not counts: extra stops the list doesn't hold (opacity-0 inputs, scrollers) can't make up for
 * unvisited ones. False when the list could not be read (claim less).
 */
function visitedEveryTabbable(
  stops: readonly Pick<WalkStop, 'selector'>[],
  tabbable: WalkGapFacts['tabbable'],
): boolean {
  if (!tabbable || tabbable.inShadow) return false;
  const visited = new Set(stops.map((s) => s.selector));
  const radiosSeen = (tabbable.radioGroups ?? []).every((group) =>
    group.some((s) => visited.has(s)),
  );
  return radiosSeen && tabbable.selectors.every((s) => visited.has(s));
}

/**
 * Did the walk leave part of the Tab order unvisited? (ADR 0026, decision 52.)
 * - `wrapped`: focus left the document, so the whole Tab order was seen: no gap.
 * - `max` and `frame`: a read limit (`keyboard.maxStops`, or 50 presses inside one iframe) cut
 *   the walk: `cap`.
 * - `cycle`: no gap when the walk visited every tabbable element (`visitedEveryTabbable`), or
 *   when a dialog keeps focus inside on purpose and every stop of the cycle is in the dialog: the
 *   dialog of a dialog state, or one open modal dialog (`aria-modal="true"`, `showModal()`) in
 *   any state, such as a dialog open when the page loads (#196). Also no gap, in a state a
 *   control opened, when the loop sits in the content the state opened and Escape closed it
 *   (`heldByOpenedContent`): the page behind it is walked in the default state. Otherwise
 *   `incomplete`, including when the tabbable list could not be read (claim less).
 * - The walk went on past a Tab loop (`resumed`, #196): a read limit in the second part is `cap`;
 *   otherwise no gap only when the two parts together visited every tabbable element (the walk
 *   wrapped out of the page after the loop, and nothing was left between the loop's members),
 *   else `incomplete`.
 * Pure; exported for tests.
 */
export function walkGap(
  walk: Pick<WalkResult, 'end' | 'stops' | 'sequence' | 'resumed'>,
  facts: WalkGapFacts,
): 'cap' | 'incomplete' | null {
  if (walk.resumed) {
    if (walk.end === 'max' || walk.end === 'frame') return 'cap';
    return visitedEveryTabbable(walk.stops, facts.tabbable) ? null : 'incomplete';
  }
  switch (walk.end) {
    case 'wrapped':
      return null;
    case 'max':
    case 'frame':
      return 'cap';
    case 'cycle': {
      if (visitedEveryTabbable(walk.stops, facts.tabbable)) return null;
      const cycle = detectCycle(walk.sequence);
      if (cycle && cycle.members.length > 0) {
        if (facts.dialogOverlay) {
          const inside = cycle.members.every((m) =>
            walk.stops.some((s) => s.selector === m && s.inOverlay),
          );
          if (inside) return null;
        }
        if (facts.modalOf && cycleInOneModal(cycle.members, facts.modalOf)) return null;
        if (facts.heldByOpenedContent) return null;
      }
      return 'incomplete';
    }
  }
}

/**
 * Reports a walk gap as one engine-wide entry (no rule id): every walk-based check reads the walk.
 * Exported for tests.
 */
export function reportWalkGap(
  ctx: Pick<PageContext, 'reportIncomplete'>,
  gap: 'cap' | 'incomplete' | null,
): void {
  if (gap) ctx.reportIncomplete?.(gap);
}

/** A window of the focus path around one stop. */
function pathAround(stops: readonly WalkStop[], index: number, backward = new Set<number>()) {
  const from = Math.max(0, index - PATH_WINDOW);
  return stops
    .slice(from, index + PATH_WINDOW + 1)
    .map((s) => toFocusStop(s, backward.has(s.index)));
}

const label = (s: { name?: string; selector: string }) =>
  s.name ? `"${s.name.slice(0, 60)}"` : `\`${s.selector}\``;

/**
 * Keyboard-only testing: walks the Tab order and compares it with the visual order, checks that
 * focus is visible and not hidden, detects traps and mouse-only controls, checks Escape and focus
 * return on overlays (when the state explorer hands over an overlay state), and verifies skip links.
 */
export function createKeyboardEngine(): Engine {
  return {
    name: ENGINE_NAME,
    // Presses keys, blurs, closes overlays and follows skip links: needs its own page load.
    mutatesPage: true,
    // On a recorded flow's step it never loads the address again: its resets go through
    // `reloadPageView` (a replay of the step from `ctx.restore`), and the load-time window check,
    // which can't be watched through a replay, is reported as not done (ADR 0035, section 4).
    runsOnFlowSteps: true,
    run: (ctx) => runKeyboard(ctx),
  };
}

/**
 * Whether the checks that run only in a page's own state (frames, title tooltips, skip links and
 * the probes that load the page again) run in this state: the default state, not a state the
 * explorer opened and not a recorded flow's step (`kind` "flow", ADR 0035). Exported for tests.
 */
export function runsDefaultStateChecks(meta: Pick<StateMeta, 'kind'> | undefined): boolean {
  return !meta || meta.kind === 'default';
}

async function runKeyboard(ctx: PageContext): Promise<Finding[]> {
  const started = Date.now();
  const options = parseKeyboardOptions(ctx.config.keyboard);
  // A reset (`reloadPageView`) on a flow step brings a new page: re-read `ctx.page` after one.
  let { page } = ctx;
  const out = new Findings(
    ctx,
    { url: ctx.url, state: ctx.state, viewport: ctx.viewport.name },
    options.maxFindingsPerRule,
  );
  await preparePage(page);

  const meta = ctx.stateMeta;
  // F85 (#196): content a control opened should come next in the Tab order. Runs first, on the
  // state as it opened; when its presses moved far or closed the content, the state is opened
  // again for the other checks.
  if (isOpenedContentKind(meta?.kind) && meta?.triggerSelector) {
    const disturbed = await checkOpenedContent(ctx, meta.triggerSelector, out).catch(
      (err: unknown) => {
        ctx.log.debug('opened content check failed', { error: String(err) });
        return true;
      },
    );
    if (disturbed && meta.replay && !(await replayState(ctx))) {
      ctx.reportIncomplete?.('incomplete');
      return out.list;
    }
    page = ctx.page;
  }
  const overlayState = isOverlayKind(meta?.kind);
  let overlaySelector: string | null = null;
  if (overlayState) {
    const reopened = await checkOverlay(ctx, out);
    if (reopened === STATE_LOST) {
      // The close checks ran; the walk and the checks that read it would run on a page that is
      // no longer in this state, so they are reported as not done (ADR 0026) rather than guessed.
      ctx.reportIncomplete?.('incomplete');
      return out.list;
    }
    overlaySelector = reopened;
    page = ctx.page;
  }

  const measures = new Map<number, FocusMeasure>();
  // On a flow step that typed a value: focus crops are measured without the mask and never saved;
  // a finding's crop is a separate masked capture, at most a few per step (ADR 0035 Amendment 4).
  const cropper = maskedFocusCropper(ctx);
  // Focus style groups (#192 item 4): one or two stops of each style first, one finding per style.
  const styles: FocusStyles = {
    keys: new Map(),
    rules: new Map(),
    sampler: new FocusStyleSampler(options.focusVisibleMaxStops),
  };
  const styleReader = new FocusStyleReader(page);
  // Forced colors (#192): one stop per focus style whose indicator is a box shadow or a
  // background, measured again with `forced-colors: active` emulated.
  const forcedBudget =
    options.focusVisibleForcedColorsMaxStops > 0
      ? new ForcedColorsBudget(options.focusVisibleForcedColorsMaxStops)
      : null;
  let forcedUnsupported = false;
  const forced: { stop: WalkStop; m: FocusMeasure; css: IndicatorCss }[] = [];
  // Arrow-key focus inside composite widgets (#192): one probe per widget.
  const composites: { stop: WalkStop; m: CompositeMeasure }[] = [];
  const widgets = new Set<string>();
  const contextChanges: FocusContextChange[] = [];
  const watch: ContextWatch | null = await startContextWatch(page).catch((err) => {
    ctx.log.debug('context watch failed', { error: String(err) });
    return null;
  });
  // SC 2.1.2 (#196): the trap check runs when Tab first cycles, on the page as the loop left it.
  // When nobody can leave the loop, the walk then goes on past it so the rest of the page is
  // still checked.
  const trap = { found: false };
  const dialogOverlay = isDialogKind(meta?.kind) && overlaySelector !== null;
  // A modal dialog open when the page loads keeps Tab inside it on purpose (#196): which open
  // modal dialog, if any, holds each member of the first loop. Read before the trap check, whose
  // Escape press may close the dialog.
  const loop: { modalOf: ReadonlyMap<string, number | null> | null; heldByContent: boolean } = {
    modalOf: null,
    heldByContent: false,
  };
  const stateContent = meta?.contentSelectors ?? [];
  const walk = await walkFocus(page, {
    maxStops: options.maxStops,
    overlaySelector,
    afterCycle: async (sofar) => {
      const members = detectCycle(sofar.sequence)?.members ?? [];
      loop.modalOf = members.length && !dialogOverlay ? await readModalOf(ctx.page, members) : null;
      // In a state a control opened (#196): is the loop inside the content it opened? Read before
      // the trap check, whose Escape press may close that content.
      const inContent =
        members.length > 0 && stateContent.length > 0 && !overlaySelector
          ? await page
              .evaluate(allInsideContent, { members, roots: stateContent })
              .catch(() => false)
          : false;
      const seen = { escapedAfterEscape: false };
      trap.found = await checkTrap(ctx, sofar, null, out, seen).catch((err: unknown) => {
        ctx.log.debug('trap check failed', { error: String(err) });
        ctx.reportIncomplete?.('incomplete', { ruleId: keyboardTrapRule.id });
        return false;
      });
      loop.heldByContent =
        !trap.found &&
        inContent &&
        loopHeldByOpenedContent({
          inContent,
          escapedAfterEscape: seen.escapedAfterEscape,
          showingAfter: await page.evaluate(anyShowing, members).catch(() => true),
        });
      // The trap check's own presses are never blamed on a stop (3.2.1).
      await watch?.discard();
      // The content held focus on purpose and Escape closed it: the walk ends at the loop.
      if (loop.heldByContent) return null;
      return pastLoop(ctx, sofar, overlaySelector, loop.modalOf);
    },
    onResumed: async () => {
      await watch?.discard();
    },
    onPress: async () => {
      const press = await watch?.take();
      const change = press ? detectContextChangeOnFocus(press) : null;
      if (change) contextChanges.push(change);
    },
    onStop: async (stop) => {
      if (overlaySelector && !stop.inOverlay) return; // behind an open overlay
      // Covered by sticky content: focus-obscured (2.4.11) reports the real cause.
      if (isEntirelyObscured(stop.hits)) return;
      const viewport = page.viewportSize();
      const key = focusStyleKey(
        stop,
        viewport ? invisibleFocusStop(stop, viewport) : { kind: 'measurable' },
      );
      styles.keys.set(stop.index, key);
      if (styles.sampler.decide(key) !== 'measure') return;
      const m = await measureFocusIndicator(page, stop, options.focusCropPadding, cropper).catch(
        (err: unknown) => {
          ctx.log.debug('focus measure failed', { selector: stop.selector, error: String(err) });
          return null;
        },
      );
      styles.sampler.record(key, m?.indicator ?? null);
      if (m) {
        measures.set(stop.index, m);
        // The CSS behind a failing style, read once per style while the stop has focus (item 3).
        const failing = m.indicator === 'none' || m.indicator === 'weak' || m.ringLow === true;
        if (failing && !stop.frame && !styles.rules.has(key)) {
          if (styles.rules.size < options.maxFindingsPerRule) {
            styles.rules.set(key, await styleReader.readActive());
          }
        }
        if (
          m.indicator === 'visible' &&
          forcedBudget &&
          !forcedUnsupported &&
          !stop.frame &&
          stop.indicatorCss &&
          forcedBudget.decide(key, stop.indicatorCss) === 'check'
        ) {
          const css = stop.indicatorCss;
          const r = await measureForcedColors(page, stop, options.focusCropPadding, cropper).catch(
            (err: unknown) => {
              ctx.log.debug('forced colors measure failed', {
                selector: stop.selector,
                error: String(err),
              });
              return null;
            },
          );
          if (r?.kind === 'unsupported') {
            forcedUnsupported = true;
            ctx.reportIncomplete?.('incomplete', { ruleId: focusNotVisibleForcedColorsRule.id });
          } else if (r?.kind === 'measured') forced.push({ stop, m: r.m, css });
        }
        if (m.indicator === 'visible' && widgets.size < options.focusVisibleMaxWidgets) {
          const cm = await probeComposite(page, stop, widgets, options).catch((err) => {
            ctx.log.debug('composite focus probe failed', { error: String(err) });
            return null;
          });
          if (cm) composites.push({ stop, m: cm });
        }
      }
      // The measurement blurred and refocused the stop, and the composite probe pressed arrow
      // keys: never blame that on the next press.
      await watch?.discard();
    },
  });
  await styleReader.close();
  if (forcedBudget && forcedBudget.capped > 0 && !forcedUnsupported)
    ctx.reportIncomplete?.('cap', { ruleId: focusNotVisibleForcedColorsRule.id });
  ctx.log.debug('focus walk', { stops: walk.stops.length, end: walk.end, fromTop: walk.fromTop });
  // Before any check presses keys: the read sees the page as the walk left it. `walkGap` compares
  // the tabbable set with the visited stops.
  const tabbable =
    walk.end === 'cycle' || walk.resumed
      ? await page.evaluate(listTabbable).catch(() => null)
      : null;
  // The modal read taken when the walk first looped (`afterCycle`), for a walk that ended there.
  const modalOf = walk.end === 'cycle' && !walk.resumed ? loop.modalOf : null;
  const heldByOpenedContent = walk.end === 'cycle' && !walk.resumed && loop.heldByContent;
  reportWalkGap(ctx, walkGap(walk, { tabbable, dialogOverlay, modalOf, heldByOpenedContent }));
  // Route changes, popups, and navigations or new windows made outside a focus event (#231):
  // confirmed one element at a time, then the address the walk started on is put back.
  if (watch) {
    const known = new Set(contextChanges.map((c) => c.trigger));
    const settled = await confirmSettledChanges(ctx, watch, known).catch((err: unknown) => {
      ctx.log.debug('settle-window confirmation failed', { error: String(err) });
      return [];
    });
    contextChanges.push(...settled);
    await watch.restoreUrl();
  }

  // The trap check ran during the walk (`afterCycle`), so 3.2.1 can leave it a focus move it
  // reported as a trap.
  // Focus that a script put back on an earlier stop a moment after Tab moved on, reported as a
  // trap, is not also a focus handler on the stop Tab reached (3.2.1).
  const late = trap.found ? walk.lateReturn : undefined;
  await reportContextChanges(
    walk,
    late
      ? contextChanges.filter((c) => !(c.trigger === late.from && c.detail === late.to))
      : contextChanges,
    out,
  );
  await reportFocusRemoved(page, walk, overlaySelector, out);
  await reportFocusOrder(ctx, walk, out);
  await reportFocusVisible(
    walk,
    measures,
    styles,
    out,
    await framesWithNothingToFocus(ctx, walk, measures),
  );
  await reportFocusIndicatorContrast(walk, measures, styles, out);
  await reportForcedColors(walk, forced, styles, out);
  await reportCompositeFocus(walk, composites, out);
  await reportInvisibleRuns(walk, measures, out);
  // The page's own state: every check below that loads the page again (skip-link toggle,
  // overlay, hover and pointer probes, F52) runs only there. A recorded flow's step
  // (`stateMeta.kind` "flow") isn't one, so on flow steps the engine never resets the page and
  // never calls `ctx.restore` (`runsDefaultStateChecks`).
  const ownState = runsDefaultStateChecks(meta);
  // Default state only, like the skip links: the frames are the same in every state.
  if (ownState) await checkFramesOutOfTabOrder(ctx, walk, out);
  // Default state only: text kept in title tooltips on elements the keyboard can't reach (#193).
  // A page read, nothing is hovered.
  if (ownState) {
    const drafts = await checkTitleOnlyContent(ctx, options.maxFindingsPerRule).catch(
      (err: unknown) => {
        ctx.log.debug('title tooltip check failed', { error: String(err) });
        return [];
      },
    );
    for (const draft of drafts) await out.add(draft, undefined);
  }
  // Default state only: clicking and hovering are tried on fresh loads at the end.
  const probing = ownState && options.maxPointerProbes > 0;
  const clickable = await checkClickable(ctx, walk, options, out, { probe: probing });
  await checkScrollRegions(ctx, walk).catch((err: unknown) =>
    ctx.log.debug('scroll region check failed', { error: String(err) }),
  );
  // Skip links are about what Tab reaches from the top: only the part of the walk before a loop.
  const toggle = ownState ? await checkSkipLinks(ctx, beforeResume(walk), out) : null;
  // Last: the 2.4.11 exception check presses Escape, which may close the state.
  await reportObscured(ctx, walk, overlaySelector, out);
  // A control that may hide the leading block (2.4.1, SCR28) is pressed after every check that
  // reads the page as it loaded, while the watch still holds navigations, and the page is
  // reloaded once the watch is gone.
  const pressed = toggle ? await pressBypassToggle(ctx, toggle) : null;
  await watch?.stop();
  if (toggle && pressed) await settleBypassToggle(ctx, toggle, pressed, out);
  // Overlays without a dialog role (#132): presses triggers on fresh loads, so it runs last and
  // after the context watch is gone. Its findings are about content hidden in this state, so no
  // screenshot: the page is reloaded when the probe ends.
  if (ownState && options.maxOverlayProbes > 0) {
    const drafts = await probeOverlays(ctx, walk, options).catch((err: unknown) => {
      ctx.log.debug('overlay probe failed', { error: String(err) });
      return [];
    });
    for (const draft of drafts) await out.add(draft, undefined);
  }
  // Content shown only on hover, then mouse-only handlers (#193): last, after the overlay probe,
  // each within a share of the page time limit so the engine finishes in time.
  if (ownState) {
    const limit = started + Math.floor(ctx.config.timeoutMs * 0.75);
    const hoverBy = Math.min(limit, Date.now() + Math.floor(ctx.config.timeoutMs * 0.2));
    const hover = await checkHoverOnlyContent(ctx, options.maxHoverContentProbes, hoverBy).catch(
      (err: unknown) => {
        ctx.log.debug('hover content check failed', { error: String(err) });
        return null;
      },
    );
    if (hover?.outOfTime)
      ctx.reportIncomplete?.('time-budget', { ruleId: hoverOnlyContentRule.id });
    for (const draft of hover?.drafts ?? []) await out.add(draft, undefined);
    await settlePointerProbes(ctx, clickable, options, out, limit);
    // F52: a window the page opens by itself while it loads. Last: it loads the page once more.
    const loadBy = started + Math.floor(ctx.config.timeoutMs * 0.85);
    if (Date.now() < loadBy) {
      for (const draft of await checkWindowsOnLoad(ctx, loadBy - Date.now()))
        await out.add(draft, undefined);
    } else {
      ctx.reportIncomplete?.('time-budget', { ruleId: windowOpenedOnLoadRule.id });
    }
  }
  return out.list;
}

/** Elements confirmed per page after the walk (each costs `CONFIRM_WAIT_MS`). */
const MAX_SETTLE_CONFIRMATIONS = 6;
/** How long a confirmation watches: the settle window, plus time for a popup to report. */
const CONFIRM_WAIT_MS = SETTLE_MS + 300;
/** How long the engine watches with nothing newly focused, to learn the page's own timers. */
const BACKGROUND_WAIT_MS = 2 * CONFIRM_WAIT_MS;

/**
 * SC 3.2.1 settle window (#231): a navigation, new window or route change made within
 * `SETTLE_MS` of a press but outside its focus event (a timer, a popup reported late), and every
 * route change, is confirmed after the walk. The engine first waits with nothing new focused, to
 * learn what the page does by itself, then focuses each candidate by script (no scrolling) and
 * watches for `CONFIRM_WAIT_MS`. Only what the element's focus does, and the page doesn't do
 * anyway, is reported. Elements the walk reached whose own focus handler moves focus are
 * confirmed too (`readFocusMovers`): a handler that moves focus on a timer only while the element
 * still has focus never fires during the walk, which blurs the stop to measure it and moves on.
 * `known` are the elements the walk already reported.
 */
async function confirmSettledChanges(
  ctx: PageContext,
  watch: ContextWatch,
  known: ReadonlySet<string>,
): Promise<FocusContextChange[]> {
  const { presses, events } = await watch.late();
  const late = lateCandidates(presses, events);
  const movers = presses.length
    ? await readFocusMovers(ctx.page).catch((err: unknown) => {
        ctx.log.debug('focus handler read failed', { error: String(err) });
        return new Set<string>();
      })
    : new Set<string>();
  const candidates = [
    ...late,
    ...focusHandlerCandidates(presses, movers, known).filter((t) => !late.includes(t)),
  ];
  if (!candidates.length) return [];
  if (candidates.length > MAX_SETTLE_CONFIRMATIONS) {
    ctx.reportIncomplete?.('cap', { ruleId: contextChangeOnFocusRule.id });
  }
  // Each wait starts from the address the walk started on, so a route the walk already moved to
  // can be moved to again.
  await watch.restoreUrl();
  const quiet = await watch.background(BACKGROUND_WAIT_MS);
  const background: Set<SettledKind> = quiet ? settledKinds(quiet) : new Set();
  // What each element's press changed on screen during the walk (#397): the confirmation can't
  // measure it, because the walk already left the new view in place.
  const views = new Map<string, ViewChange>();
  for (const p of presses) if (p.view && !views.has(p.trigger)) views.set(p.trigger, p.view);
  const out: FocusContextChange[] = [];
  for (const trigger of candidates.slice(0, MAX_SETTLE_CONFIRMATIONS)) {
    await watch.restoreUrl();
    const press = await watch.confirm(trigger, CONFIRM_WAIT_MS);
    const change = press
      ? detectSettledChange(press, trigger, background, views.get(trigger))
      : null;
    if (change) out.push(change);
  }
  ctx.log.debug('settle-window confirmation', {
    candidates: candidates.length,
    background: [...background],
    confirmed: out.length,
  });
  return out;
}

/** SC 3.2.1: changes of context caused only by Tab moving focus onto an element. */
async function reportContextChanges(
  walk: WalkResult,
  changes: readonly FocusContextChange[],
  out: Findings,
): Promise<void> {
  for (const change of pickPerTrigger(changes)) {
    const stop = walk.stops.find((s) => s.selector === change.trigger);
    const target = stop ?? { selector: change.trigger, name: '' };
    const who =
      change.kind === 'focus-moved'
        ? `${WHO} lose their place and may not be able to reach or use this control.`
        : `${WHO} and screen reader users explore a page by tabbing through it and are taken somewhere they did not ask to go.`;
    const question = contextChangeQuestion(change, label(target));
    const v = change.view;
    await out.add(
      {
        rule: contextChangeOnFocusRule,
        selector: change.trigger,
        ...(stop ? { role: stop.role, name: stop.name } : {}),
        tier: change.tier,
        confidence: change.tier === 'violation' ? 0.95 : change.tier === 'likely' ? 0.75 : 0.5,
        message: `${describeContextChange(change, label(target))} ${who}`,
        ...(question ? { question } : {}),
        evidence: {
          ...(stop ? { focusPath: pathAround(walk.stops, stop.index) } : {}),
          data: {
            change: change.kind,
            ...(change.detail ? { detail: change.detail } : {}),
            ...(change.confirmed ? { confirmed: true, settleMs: SETTLE_MS } : {}),
            // What the press changed on screen (#397): counts outside the element's own content,
            // and a few of the texts that went away and appeared.
            ...(v
              ? {
                  view: {
                    visibleBefore: v.visibleBefore,
                    removed: v.removed,
                    added: v.added,
                    changed: v.anyChange,
                    ...(v.textsGone.length ? { textsGone: v.textsGone } : {}),
                    ...(v.textsNew.length ? { textsNew: v.textsNew } : {}),
                  },
                }
              : {}),
          },
        },
      },
      undefined,
    );
  }
}

/**
 * F55 (2.4.7, 3.2.1, and 2.1.1 for controls): Tab reached the element and a script removed focus
 * from it at once. The only owner of these stops: they are never measured for focus-not-visible
 * (the walk doesn't call `onStop` for them), and context-change-on-focus leaves removed focus here.
 * Stops whose focus the same handler removes (`focusRemovedCauses`, `groupSameCause`) are one
 * finding on the first of them, with the others in `evidence.data.sameCause` (#196).
 */
async function reportFocusRemoved(
  page: PageContext['page'],
  walk: WalkResult,
  overlaySelector: string | null,
  out: Findings,
): Promise<void> {
  const dropped = walk.stops.flatMap((stop) => {
    if (overlaySelector && !stop.inOverlay) return []; // behind an open overlay: the default state reports it
    const result = detectFocusRemoved(stop);
    return result ? [{ stop, result }] : [];
  });
  if (!dropped.length) return;
  // Stops with the same focus handler are one finding on the first of them (#196). Stops inside
  // a frame are never grouped: their selectors don't resolve in the top document.
  const top = dropped.filter((d) => !d.stop.frame).map((d) => d.stop.selector);
  const read = top.length
    ? await page.evaluate(focusRemovedCauses, top).catch(() => top.map(() => null))
    : [];
  const causeOf = new Map(top.map((s, i) => [s, read[i] ?? null]));
  const caused: CausedStop[] = dropped.map(({ stop, result }) => ({
    selector: stop.selector,
    cause: stop.frame ? null : (causeOf.get(stop.selector) ?? null),
    variant: result.wcag.join(','),
  }));
  for (const group of groupSameCause(caused)) {
    const { stop, result } = dropped[group.lead] as (typeof dropped)[number];
    const others = group.others.map((i) => (dropped[i] as (typeof dropped)[number]).stop);
    const cause = (caused[group.lead] as CausedStop).cause;
    const how = describeCause(cause);
    const sameCause =
      others.length > 0
        ? {
            sameCause: {
              stops: others.length + 1,
              cause: how,
              selectors: others.slice(0, MAX_SAME_CAUSE_LISTED).map((s) => s.selector),
            },
          }
        : {};
    const shown = others.slice(0, 3).map(label).join(', ');
    const more = others.length > 3 ? ` and ${others.length - 3} more` : '';
    const also = others.length
      ? ` ${others.length} more control${others.length === 1 ? '' : 's'} lose focus the same way (\`${how}\`): ${shown}${more}.`
      : '';
    await out.add({
      rule: focusRemovedRule,
      selector: stop.selector,
      role: stop.role,
      name: stop.name,
      wcag: result.wcag,
      confidence: 0.95,
      message: `When ${label(stop)} receives keyboard focus, focus is lost straight away (a script blurs it or moves it in the page), so nothing has focus. Sighted ${WHO_LOWER} cannot see where they are${result.control ? `, and ${WHO_LOWER} cannot activate it: Enter and Space have nothing to act on` : ''}.${also}`,
      evidence: {
        focusPath: pathAround(walk.stops, stop.index),
        data: { failure: 'F55', activeAfter: null, control: result.control, ...sameCause },
      },
    });
  }
}

/** Selectors of the other stops listed in a folded keyboard/focus-removed finding. */
const MAX_SAME_CAUSE_LISTED = 25;

/**
 * keyboard/focus-order-opened-content (F85, #196): in a menu, popover, disclosure or accordion
 * state, when the page left focus outside the content it opened, press Tab from the trigger and
 * count the stops before focus gets there. Returns whether the presses may have changed the state
 * (more than one press, or the content closed), so the caller opens it again.
 */
async function checkOpenedContent(
  ctx: PageContext,
  trigger: string,
  out: Findings,
): Promise<boolean> {
  const { page } = ctx;
  const content = await page.evaluate(openedContent, {
    trigger,
    content: ctx.stateMeta?.contentSelectors ?? [],
  });
  // Nothing showing, focus already moved in, or nothing in it Tab can reach: nothing to check.
  if (!content || content.focusInside || content.focusables === 0) return false;
  const steps = await reachSteps(page, trigger, content.roots);
  if (!steps.length) return false;
  const reach = stopsUntilContent(steps);
  const disturbed = steps.length > 1 || reach.outcome !== 'reached';
  const tier = detectFocusOrderOpenedContent(reach);
  if (!tier) return disturbed;
  const root = content.roots[0] as string;
  const kind = ctx.stateMeta?.kind ?? 'content';
  const n = reach.before.length;
  const stops = `${n} other stop${n === 1 ? '' : 's'}`;
  const where =
    reach.outcome === 'reached'
      ? `Tab goes through ${stops} before it reaches the ${kind}`
      : reach.outcome === 'left-page'
        ? `Tab ${n ? `goes through ${stops} and then ` : ''}leaves the page without reaching the ${kind}: it comes earlier in the Tab order than its control`
        : `after ${MAX_REACH_PRESSES} Tab presses focus still hasn't reached the ${kind}`;
  const reached = steps.find((s) => s.place === 'inside');
  await out.add(
    {
      rule: focusOrderOpenedContentRule,
      selector: root,
      tier,
      confidence: tier === 'likely' ? 0.8 : 0.55,
      message: `Pressing \`${trigger}\` opens this ${kind} but does not move focus into it, and from the control ${where}. ${WHO} have to Tab through unrelated parts of the page to reach what they just opened (F85).`,
      ...(tier === 'needs-review'
        ? {
            question: `Tab from the control goes to ${stops} before the ${kind} it opened. ${n === 1 ? 'Does that stop' : 'Do those stops'} belong with the control, so reaching the ${kind} after ${n === 1 ? 'it' : 'them'} still makes sense?`,
          }
        : {}),
      evidence: {
        focusPath: [
          { index: 0, selector: trigger, name: 'control that opened it' },
          ...reach.before.map((selector, i) => ({ index: i + 1, selector })),
          ...(reached?.selector
            ? [{ index: n + 1, selector: reached.selector, name: `first stop in the ${kind}` }]
            : []),
        ],
        data: {
          failure: 'F85',
          kind,
          trigger,
          content: content.roots,
          outcome: reach.outcome,
          stopsBefore: n,
          presses: steps.length,
        },
      },
    },
    undefined,
  );
  return disturbed;
}

/** Loads the page again and replays the state (after a check moved it). False when it failed. */
async function replayState(ctx: PageContext): Promise<boolean> {
  const replay = ctx.stateMeta?.replay;
  if (!replay) return false;
  for (let attempt = 1; attempt <= REOPEN_ATTEMPTS; attempt++) {
    try {
      // On a flow step: a replay of the step (`ctx.restore`), or none left.
      const page = await reloadPageView(ctx);
      if (!page) return false;
      await replay(page);
      await preparePage(page);
      return true;
    } catch (err) {
      ctx.log.warn('could not replay state', { state: ctx.state, attempt, error: String(err) });
    }
  }
  return false;
}

/** `checkOverlay` could not put the page back in the overlay state after closing it. */
const STATE_LOST = Symbol('state lost');
/** Loads and replays of the overlay state after its close check, before giving up. */
const REOPEN_ATTEMPTS = 2;

/**
 * Overlay states (from the state explorer): focus should move into a dialog when it opens,
 * Escape should close it, and closing should return focus to the trigger. Afterwards the state
 * is replayed so the walk sees the overlay open. Returns the overlay selector for the walk (null
 * when none is found or a menu or popover state's content sits in the page flow), or
 * `STATE_LOST` when the state could not be opened again.
 */
async function checkOverlay(
  ctx: PageContext,
  out: Findings,
): Promise<string | null | typeof STATE_LOST> {
  const { page } = ctx;
  const meta = ctx.stateMeta;
  const overlay = await findOverlay(page, meta?.triggerSelector);
  if (!overlay) {
    ctx.log.debug('overlay state but no visible overlay found', { state: ctx.state });
    return null;
  }
  // A menu or popover state whose content opened in the page flow, such as a disclosure
  // navigation list, is not an overlay: nothing to close with Escape, and the walk reads the
  // whole page as it does for any other shown content.
  if (!isDialogKind(meta?.kind) && !isOverlayLayer(overlay.layer)) {
    ctx.log.debug('overlay state opened content in the page flow', {
      state: ctx.state,
      content: overlay.selector,
    });
    return null;
  }
  const trigger = meta?.triggerSelector;
  const trail: FocusStop[] = [
    ...(trigger ? [{ index: 0, selector: trigger, name: 'trigger' }] : []),
  ];

  // The trace of this opening (#196): the monitors below read it, never the page.
  const trace = stateOverlayTrace(overlay, trigger, isDialogKind(meta?.kind));
  const notMoved = check(focusMovedIn, trace);
  if (notMoved) {
    await out.add({
      rule: overlayFocusNotMovedRule,
      selector: overlay.selector,
      confidence: 0.85,
      message: `Opening this dialog leaves keyboard focus on ${notMoved.focus ? `\`${notMoved.focus}\`` : 'the page body'}, behind the dialog. ${WHO} must Tab through the page to reach it, and screen reader users may not notice it opened.`,
      evidence: {
        focusPath: [
          ...trail,
          {
            index: trail.length,
            selector: notMoved.focus ?? 'body',
            name: 'focus after open',
          },
        ],
        data: {
          overlay: overlay.selector,
          activeAfterOpen: notMoved.focus,
          kind: meta?.kind,
        },
      },
    });
  }

  const closed = await closeOverlay(page, overlay.selector, trigger);
  trace.steps.push(...closed.steps);
  if (check(escapeCloses, trace)) {
    // A reachable, working close button makes this a question about Escape, not a missed way
    // out (docs/decisions/2026-12-21-escape-with-close-button-is-a-question.md).
    const exit = {
      closeControl: closed.closeControl,
      closeControlTabbable: closed.closeControlTabbable,
      closedByControl: closed.closedBy === 'close-control',
    };
    const closeButton = hasKeyboardCloseControl(exit);
    await out.add({
      rule: escapeDoesNotCloseRule,
      selector: overlay.selector,
      tier: 'needs-review',
      confidence: closeButton ? 0.4 : 0.6,
      ...escapeFindingText(`this ${meta?.kind ?? 'overlay'}`, WHO, exit),
      evidence: {
        focusPath: trail,
        data: {
          overlay: overlay.selector,
          closeControl: closed.closeControl,
          closeControlTabbable: closed.closeControlTabbable,
          closeButton,
          kind: meta?.kind,
        },
      },
    });
  }

  const notReturned = check(focusReturned, trace);
  if (trigger && notReturned) {
    const byEscape = notReturned.via === 'Escape';
    const via = byEscape ? 'Escape' : `its close control`;
    await out.add(
      {
        rule: focusNotReturnedRule,
        selector: !byEscape && notReturned.control ? notReturned.control : overlay.selector,
        confidence: 0.85,
        message: `After closing the ${meta?.kind ?? 'overlay'} with ${via}, focus lands on ${notReturned.selector ? `\`${notReturned.selector}\`` : 'the page body'} instead of returning to the control that opened it (\`${trigger}\`). ${WHO} and screen reader users lose their place.`,
        evidence: {
          focusPath: [
            ...trail,
            ...(notReturned.control
              ? [{ index: trail.length, selector: notReturned.control, name: 'close control' }]
              : []),
            {
              index: trail.length + (notReturned.control ? 1 : 0),
              selector: notReturned.selector ?? 'body',
              name: 'focus after close',
            },
          ],
          data: {
            overlay: overlay.selector,
            closedBy: byEscape ? 'escape' : 'close-control',
            activeAfterClose: notReturned.selector,
            trigger,
          },
        },
      },
      undefined,
    );
  }

  // Re-open the state so the walk and the other checks see the overlay. The reload drops the
  // helpers, so a failed replay must never fall through to the walk.
  const replay = meta?.replay;
  if (!replay) return null;
  const reopen = async (): Promise<OverlayInfo | null | typeof STATE_LOST> => {
    for (let attempt = 1; ; attempt++) {
      try {
        // On a flow step: a replay of the step (`ctx.restore`), which becomes `ctx.page`.
        const fresh = await reloadPageView(ctx);
        if (!fresh) return STATE_LOST;
        await replay(fresh);
        await preparePage(fresh);
        return await findOverlay(fresh, trigger);
      } catch (err) {
        ctx.log.warn('could not replay overlay state', {
          state: ctx.state,
          attempt,
          error: String(err),
        });
        if (attempt >= REOPEN_ATTEMPTS) return STATE_LOST;
      }
    }
  };
  const reopened = await reopen();
  if (reopened === STATE_LOST || reopened === null) return reopened;
  // Declared dialogs: Tab and Shift+Tab stay inside while it is open (#196). Runs on the reopened
  // dialog, after the close checks, so its presses can't change where focus lands on close.
  if (!isDialogKind(meta?.kind)) return reopened.selector;
  const stillOpen = await checkDialogContained(ctx, reopened, trail, out);
  if (stillOpen) return reopened.selector;
  // The presses closed the dialog (it closes when focus leaves): open it again for the walk.
  const again = await reopen();
  return again === STATE_LOST || again === null ? again : again.selector;
}

/**
 * keyboard/overlay-focus-not-contained on a dialog the state explorer opened: from its first
 * control, press Tab, then Shift+Tab, and report the first press that puts focus on the page
 * behind it while it is open. One finding per dialog. Returns whether the dialog is still open.
 */
async function checkDialogContained(
  ctx: PageContext,
  overlay: OverlayInfo,
  trail: readonly FocusStop[],
  out: Findings,
): Promise<boolean> {
  const { page } = ctx;
  const kind = ctx.stateMeta?.kind;
  // The trace of the reopened dialog: a run of Tab presses, then one of Shift+Tab presses.
  const trace = stateOverlayTrace(overlay, ctx.stateMeta?.triggerSelector, true);
  const forward = await containSteps(page, overlay.selector, overlay.focusables, 'Tab');
  trace.steps.push(...forward);
  // The first step puts focus inside; the rest are presses.
  if (
    forward.length > 1 &&
    !check(focusContained, trace) &&
    (await page.evaluate(isOpen, overlay.selector))
  )
    trace.steps.push(
      ...(await containSteps(page, overlay.selector, overlay.focusables, 'Shift+Tab')),
    );
  const escaped = check(focusContained, trace);
  if (escaped) {
    const tier = dialogContainTier(overlay.modal);
    const promise =
      overlay.modal === 'native'
        ? 'opened with `showModal()`'
        : overlay.modal === 'aria'
          ? 'marked `aria-modal="true"`'
          : null;
    await out.add(
      {
        rule: overlayFocusNotContainedRule,
        selector: overlay.selector,
        tier,
        confidence: tier === 'likely' ? 0.8 : 0.55,
        message: `While this ${kind ?? 'dialog'}${promise ? `, ${promise},` : ''} is open, ${escaped.key} moves keyboard focus out of it to ${escaped.selector ? `\`${escaped.selector}\`` : 'the page'} behind it. ${WHO} lose their place under the dialog, and screen reader users may read the page it covers.`,
        ...(tier === 'needs-review'
          ? {
              question:
                'Is this dialog modal, meant to be dealt with before the rest of the page? If so, focus should stay inside it until it is closed.',
            }
          : {}),
        evidence: {
          focusPath: [
            ...trail,
            { index: trail.length, selector: overlay.selector, name: 'inside the dialog' },
            {
              index: trail.length + 1,
              selector: escaped.selector ?? 'body',
              name: `focus after ${escaped.key}`,
            },
          ],
          data: {
            overlay: overlay.selector,
            kind,
            modal: overlay.modal,
            key: escaped.key,
            presses: escaped.presses,
            escapedTo: escaped.selector,
          },
        },
      },
      undefined,
    );
  }
  return page.evaluate(isOpen, overlay.selector);
}

async function reportFocusOrder(ctx: PageContext, walk: WalkResult, out: Findings): Promise<void> {
  // Each stop reads in its own direction (`rtl`); the first stop's is the default (#196).
  const options = { rtl: walk.stops[0]?.rtl ?? false };
  // Each run of real Tab presses alone: the move past a Tab loop is not a press (#196).
  const backward = walkSegments(walk.stops, walk.resumed).flatMap((run) =>
    detectFocusOrderBackward(run, options).map((i) => (run[i] as WalkStop).index),
  );
  await reportColumnRevisits(ctx, walk, options, out);
  if (!backward.length) return;
  const jumps: { i: number; prev: WalkStop; next: WalkStop; cause: OrderCauseHit | null }[] = [];
  for (const i of backward) {
    const prev = walk.stops[i - 1] as WalkStop;
    const next = walk.stops[i] as WalkStop;
    // What draws the stop away from its place in the Tab order, named in the evidence (#196).
    const hits = await ctx.page
      .evaluate(orderCauseFacts, [prev.selector, next.selector] as const)
      .catch(() => []);
    // Two independent links that only `float` swapped read the same in either order (#196).
    if (isFloatedLinkSwap(prev, next, hits)) continue;
    jumps.push({ i, prev, next, cause: pickOrderCause(hits) });
  }
  if (!jumps.length) return;
  const marks = new Set(jumps.map((j) => j.i));
  const path = walk.stops.map((s) => toFocusStop(s, marks.has(s.index)));
  for (const { prev, next, cause } of jumps) {
    const move = !sameRow(prev.rect, next.rect)
      ? `back up to ${label(next)}, against the visual reading order`
      : next.rtl
        ? `to ${label(next)}, to its right on the same row, against the right-to-left reading order`
        : `to ${label(next)}, to its left on the same row, against the reading order`;
    await out.add(
      {
        rule: focusOrderBackwardRule,
        selector: next.selector,
        role: next.role,
        name: next.name,
        confidence: 0.75,
        message: `Tab moves from ${label(prev)} ${move}.${cause ? ` ${describeOrderCause(cause)}` : ''} ${WHO} lose their place, and screen magnifier users have to search for focus.`,
        evidence: {
          focusPath: path,
          data: {
            from: prev.selector,
            to: next.selector,
            fromRect: prev.rect,
            toRect: next.rect,
            direction: next.rtl ? 'rtl' : 'ltr',
            ...(cause
              ? { cause: cause.cause, causeSelector: cause.selector, causeProperty: cause.property }
              : {}),
          },
        },
      },
      undefined,
    );
  }
}

/**
 * 2.4.3, F85 as the W3C "Before and After" survey reports it (#196): Tab goes down a column and
 * then back up to a row it had already started, like Mrs. (row 1), eMail (row 2), then back up to
 * Name beside Mrs. A two-column form has the same shape, so only columns with nothing to set them
 * apart (no fieldset, list, section or heading) are asked about, as `needs-review`, and only when
 * the three stops are form fields (`isFieldColumnRevisit`).
 */
async function reportColumnRevisits(
  ctx: PageContext,
  walk: WalkResult,
  options: { rtl: boolean },
  out: Findings,
): Promise<void> {
  const revisits = walkSegments(walk.stops, walk.resumed).flatMap((run) =>
    detectColumnRevisits(run, options).map((r) => ({
      index: (run[r.index] as WalkStop).index,
      rowStop: (run[r.rowStop] as WalkStop).index,
    })),
  );
  if (!revisits.length) return;
  for (const { index, rowStop } of revisits) {
    const start = walk.stops[rowStop] as WalkStop;
    const prev = walk.stops[index - 1] as WalkStop;
    const next = walk.stops[index] as WalkStop;
    // Only form fields read across a row; a column of links beside the content reads down.
    if (!isFieldColumnRevisit([start.role, prev.role, next.role])) continue;
    const facts = await ctx.page
      .evaluate(columnRevisitFacts, [start.selector, prev.selector, next.selector] as const)
      .catch(() => null);
    if (!facts) continue;
    const tier = classifyColumnRevisit(facts);
    if (!tier) continue;
    const marked = new Set([index]);
    await out.add(
      {
        rule: focusOrderBackwardRule,
        selector: next.selector,
        role: next.role,
        name: next.name,
        tier,
        confidence: 0.5,
        message: `Tab leaves the row of ${label(start)} for ${label(prev)} below it, then goes back up to ${label(next)}, drawn beside ${label(start)} on that row. If the row reads across, ${WHO_LOWER} fill in the fields out of order and may miss one.`,
        question: `${label(next)} sits on the same row as ${label(start)}, in the next column (\`${facts.otherColumn}\`), but Tab reaches ${label(prev)} on the row below first. Does this part of the page read row by row, so ${label(next)} should come right after ${label(start)}?`,
        evidence: {
          focusPath: walk.stops.map((s) => toFocusStop(s, marked.has(s.index))),
          data: {
            pattern: 'column-revisit',
            rowStop: start.selector,
            from: prev.selector,
            to: next.selector,
            fromRect: prev.rect,
            toRect: next.rect,
            column: facts.column,
            otherColumn: facts.otherColumn,
            direction: next.rtl ? 'rtl' : 'ltr',
          },
        },
      },
      undefined,
    );
  }
}

/**
 * 2.4.3: two or more Tab presses in a row land on stops nobody can see (#196). One finding per run,
 * about the order; each stop keeps its own keyboard/focus-not-visible finding (2.4.7), so this one
 * claims 2.4.3 only (docs/decisions/2026-12-19-invisible-focus-one-finding.md).
 */
async function reportInvisibleRuns(
  walk: WalkResult,
  measures: ReadonlyMap<number, FocusMeasure>,
  out: Findings,
): Promise<void> {
  // Each run of real Tab presses alone: the move past a Tab loop is not a press (#196).
  const runs = walkSegments(walk.stops, walk.resumed).flatMap((part) =>
    detectFocusInvisibleRun(part.map((s) => measures.get(s.index)?.indicator === 'hidden')).map(
      ([a, b]) => ({ part, a, b }),
    ),
  );
  for (const { part, a, b } of runs) {
    const run = part.slice(a, b + 1);
    const start = run[0] as WalkStop;
    const first = start.index;
    const last = (run.at(-1) as WalkStop).index;
    const before = part[a - 1];
    const after = part[b + 1];
    await out.add(
      {
        rule: focusInvisibleRunRule,
        selector: start.selector,
        role: start.role,
        name: start.name,
        confidence: 0.75,
        message: `${run.length} Tab presses in a row${before ? ` after ${label(before)}` : ''} put focus on elements nobody can see (${run.map(label).join(', ')}), before it ${after ? `reaches ${label(after)}` : 'leaves the page'}. ${WHO} press Tab and focus seems to vanish, so they lose their place.`,
        evidence: {
          focusPath: pathAround(walk.stops, first).concat(
            walk.stops.slice(first + PATH_WINDOW + 1, last + 2).map((s) => toFocusStop(s)),
          ),
          data: {
            stops: run.map((s) => ({
              selector: s.selector,
              hidden: measures.get(s.index)?.hidden ?? 'clipped',
            })),
          },
        },
      },
      undefined,
    );
  }
}

/** Order of focus-not-visible findings, so the per-rule cap keeps the most certain ones. */
const TIER_ORDER: Record<Tier, number> = { violation: 0, likely: 1, 'needs-review': 2 };

/** How a hidden stop is out of sight, for the finding's message. */
const HIDDEN_WHY: Record<HiddenReason, string> = {
  clipped:
    'is clipped to nothing (a visually hidden style, or a parent with `overflow: hidden` that has no room for it)',
  'off-screen': 'sits outside the visible page',
  transparent: 'is fully transparent (`opacity: 0` on it or a parent)',
  'no-size': 'has no width or height',
};

/** What the walk learned about focus styles: group keys, the CSS behind failing ones, sampling. */
interface FocusStyles {
  /** Group key per stop index, for every stop the measurement looked at. */
  keys: Map<number, string>;
  /** The CSS rules behind a failing style, by group key (#192 item 3). */
  rules: Map<string, FocusStyleRule[]>;
  sampler: FocusStyleSampler;
}

/** Stops left unmeasured in this page state, for evidence, or nothing when none were. */
const unmeasuredData = (u: UnmeasuredStops) =>
  u.sameStyle + u.budget > 0 ? { unmeasuredStops: u } : {};

/** "2 more controls with the same focus style look the same: "Pricing", "Contact"." or ''. */
function sameStyleSentence(others: readonly WalkStop[], verb: string): string {
  if (others.length === 0) return '';
  const shown = others.slice(0, 3).map(label).join(', ');
  const more = others.length > 3 ? ` and ${others.length - 3} more` : '';
  return ` ${others.length} more control${others.length === 1 ? '' : 's'} with the same focus style ${verb}: ${shown}${more}.`;
}

/** Variant of a focus finding: members of one group share it, so they share a message. */
function focusVariant(m: FocusMeasure, stop: WalkStop): string {
  if (m.indicator === 'hidden') return `hidden:${m.hidden ?? 'clipped'}`;
  if (m.indicator === 'none' && stop.frame) return 'frame';
  return m.onlyShift ? 'shift' : m.indicator;
}

/**
 * keyboard/focus-not-visible for Tab stops. Stops that share a focus style (`focusStyleKey`), a
 * tier and a kind of failure are one finding, on the first of them in the most certain tier, with
 * the others listed in `evidence.data.sameStyle` (#192 item 4). An element is in one finding at
 * most.
 */
async function reportFocusVisible(
  walk: WalkResult,
  measures: Map<number, FocusMeasure>,
  styles: FocusStyles,
  out: Findings,
  quietFrames: ReadonlySet<number> = new Set(),
): Promise<void> {
  const ranked = [...measures]
    .filter(([index]) => !quietFrames.has(index))
    .map(([index, m]) => {
      const stop = walk.stops[index] as WalkStop;
      return { index, m, stop, tier: focusNotVisibleTier(m.indicator, stop.frame) };
    })
    // A ring measured under 3:1 against both adjacent colors is keyboard/focus-indicator-contrast's
    // finding, with the numbers, instead of a question here (#194).
    .filter((r) => !r.m.ringLow)
    .filter((r): r is typeof r & { tier: Tier } => r.tier !== null)
    .sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || a.index - b.index);
  const groups = new Map<string, typeof ranked>();
  for (const r of ranked) {
    const style = styles.keys.get(r.index) ?? r.stop.selector;
    const key = [style, r.tier, focusVariant(r.m, r.stop)].join('\u0000');
    const list = groups.get(key);
    if (list) list.push(r);
    else groups.set(key, [r]);
  }
  const unmeasured = unmeasuredData(styles.sampler.unmeasured());
  for (const members of groups.values()) {
    const { index, m, stop, tier } = members[0] as (typeof ranked)[number];
    const others = members.slice(1).map((r) => r.stop);
    const group =
      others.length > 0
        ? {
            sameStyle: {
              stops: members.length,
              selectors: others.slice(0, 10).map((s) => s.selector),
            },
          }
        : {};
    const evidenceBase = { focusPath: pathAround(walk.stops, index) };
    if (m.indicator === 'hidden') {
      const hiddenShot = focusEvidenceShot(m, out.masked);
      // One element, one finding: this is the only report of focus landing on something nobody
      // can see (docs/decisions/2026-12-19-invisible-focus-one-finding.md); stops with the same
      // style share it (docs/decisions/2026-12-20-focus-visible-style-groups-and-widgets.md).
      await out.add(
        {
          rule: focusNotVisibleRule,
          selector: stop.selector,
          role: stop.role,
          name: stop.name,
          tier,
          wcag: ['2.4.7'],
          confidence: 0.8,
          message: `Keyboard focus lands on ${label(stop)}, but it ${HIDDEN_WHY[m.hidden ?? 'clipped']} while it has focus, and nothing else on screen changes. Sighted ${WHO_LOWER} lose track of where focus is.${sameStyleSentence(others, 'are hidden the same way')}`,
          evidence: {
            ...evidenceBase,
            data: {
              hidden: m.hidden ?? 'clipped',
              viewportChangedPixels: 0,
              rect: stop.client,
              ...group,
              ...unmeasured,
              ...(hiddenShot?.masked ? { screenshotMasked: true } : {}),
            },
          },
        },
        hiddenShot?.png ?? null,
      );
      continue;
    }
    const none = tier === 'violation';
    const frameQuestion = m.indicator === 'none' && stop.frame;
    const shift = m.onlyShift === true;
    const rules = styles.rules.get(styles.keys.get(index) ?? '') ?? [];
    const removedBy = rules.length ? ` ${outlineRemovedBy(rules)}`.trimEnd() : '';
    const shot = focusEvidenceShot(m, out.masked);
    await out.add(
      {
        rule: focusNotVisibleRule,
        selector: stop.selector,
        role: stop.role,
        name: stop.name,
        tier,
        wcag: none || frameQuestion || shift ? ['2.4.7'] : ['2.4.7', '1.4.11'],
        confidence: none ? 0.95 : 0.5,
        message:
          (none
            ? `Nothing on screen changes when ${label(stop)} receives keyboard focus. Sighted ${WHO_LOWER} cannot tell where they are.`
            : frameQuestion
              ? `Nothing changes on the box of ${label(stop)} when keyboard focus moves into it. The frame's own page draws any focus indicator, and Clear A11Y cannot see inside it.`
              : shift
                ? `The only change when ${label(stop)} receives keyboard focus is its content moving by a pixel or two: no outline, underline or color appears that wasn't there before. Sighted ${WHO_LOWER} may not see where focus is.`
                : `The focus indicator on ${label(stop)} is very small or faint (${m.change.changed} pixels changed, ${m.change.strong} of them by 3:1 or more, largest change ${m.change.maxContrast}:1). Sighted ${WHO_LOWER} and people with low vision may not see where focus is.`) +
          sameStyleSentence(others, 'look the same') +
          removedBy,
        ...(none
          ? {}
          : {
              question: frameQuestion
                ? FRAME_FOCUS_QUESTION
                : 'Can you see where focus is on this control?',
            }),
        evidence: {
          ...evidenceBase,
          data: {
            changedPixels: m.change.changed,
            strongPixels: m.change.strong,
            maxContrastChange: m.change.maxContrast,
            ...(m.viewportChanged !== undefined
              ? { viewportChangedPixels: m.viewportChanged }
              : {}),
            ...(shift ? { onlyShift: true } : {}),
            clip: m.clip,
            ...(shot?.panels ? { screenshotFocusPanels: true } : {}),
            ...(shot?.masked ? { screenshotMasked: true } : {}),
            ...(rules.length ? { focusStyleRules: rules } : {}),
            ...group,
            ...unmeasured,
          },
        },
      },
      shot?.png ?? null,
    );
  }
}

/**
 * Frame stops where nothing changed on the frame's box and the frame's document, read through
 * Playwright, has nothing in its own Tab order (`askAboutFrameFocus`): Tab put focus on the
 * frame's document itself, so keyboard/focus-not-visible doesn't ask about them (#196).
 */
async function framesWithNothingToFocus(
  ctx: PageContext,
  walk: WalkResult,
  measures: ReadonlyMap<number, FocusMeasure>,
): Promise<Set<number>> {
  const quiet = new Set<number>();
  const read = new Map<string, boolean>();
  for (const [index, m] of measures) {
    const stop = walk.stops[index];
    if (!stop?.frame || m.indicator !== 'none') continue;
    let ask = read.get(stop.selector);
    if (ask === undefined) {
      ask = askAboutFrameFocus(await readFrameTabbable(ctx, stop.selector, { loadedOnly: true }));
      read.set(stop.selector, ask);
    }
    if (!ask) quiet.add(index);
  }
  return quiet;
}

/**
 * keyboard/focus-indicator-contrast (#194): Tab stops whose author-drawn focus indicator has under
 * 3:1 contrast with both the fill inside the element and the background outside it
 * (`FocusMeasure.ringLow`). Stops that share a focus style are one finding, on the first of them,
 * with the others listed in `evidence.data.sameStyle`.
 */
async function reportFocusIndicatorContrast(
  walk: WalkResult,
  measures: Map<number, FocusMeasure>,
  styles: FocusStyles,
  out: Findings,
): Promise<void> {
  const groups = new Map<string, { stop: WalkStop; m: FocusMeasure }[]>();
  for (const [index, m] of [...measures].sort((a, b) => a[0] - b[0])) {
    if (!m.ringLow || !m.ring) continue;
    const stop = walk.stops[index] as WalkStop;
    const key = styles.keys.get(index) ?? stop.selector;
    const list = groups.get(key);
    if (list) list.push({ stop, m });
    else groups.set(key, [{ stop, m }]);
  }
  const unmeasured = unmeasuredData(styles.sampler.unmeasured());
  for (const [key, members] of groups) {
    const { stop, m } = members[0] as { stop: WalkStop; m: FocusMeasure };
    const ring = m.ring as NonNullable<FocusMeasure['ring']>;
    const others = members.slice(1).map((r) => r.stop);
    const rules = styles.rules.get(key) ?? [];
    const shot = focusEvidenceShot(m, out.masked);
    const color = ring.ring ? ` (mostly ${hex(ring.ring)})` : '';
    await out.add(
      {
        rule: focusIndicatorContrastRule,
        selector: stop.selector,
        role: stop.role,
        name: stop.name,
        tier: 'likely',
        confidence: 0.75,
        message:
          `The focus indicator on ${label(stop)}${color} has too little contrast with the colors next to it: ${ringSides(ring)}, under 3:1. Only ${ring.contrasting} of the ${ring.changed} pixels that change on focus reach 3:1 against either side. People with low vision may not see where focus is.` +
          sameStyleSentence(others, 'use the same focus style'),
        evidence: {
          focusPath: pathAround(walk.stops, stop.index),
          data: {
            ringColor: ring.ring ? hex(ring.ring) : null,
            insideColor: ring.inside ? hex(ring.inside) : null,
            outsideColor: ring.outside ? hex(ring.outside) : null,
            insideContrast: ring.insideRatio,
            outsideContrast: ring.outsideRatio,
            changedPixels: ring.changed,
            contrastingPixels: ring.contrasting,
            clip: m.clip,
            ...(shot?.panels ? { screenshotFocusPanels: true } : {}),
            ...(shot?.masked ? { screenshotMasked: true } : {}),
            ...(rules.length ? { focusStyleRules: rules } : {}),
            ...(others.length
              ? {
                  sameStyle: {
                    stops: members.length,
                    selectors: others.slice(0, 10).map((s) => s.selector),
                  },
                }
              : {}),
            ...unmeasured,
          },
        },
      },
      shot?.png ?? null,
    );
  }
}

/**
 * keyboard/focus-not-visible-forced-colors (#192): a stop whose indicator showed in normal colors,
 * but nothing changed with `forced-colors: active` emulated. One finding per focus style (the
 * budget measures one stop per style); the other stops of that style are listed.
 */
async function reportForcedColors(
  walk: WalkResult,
  forced: readonly { stop: WalkStop; m: FocusMeasure; css: IndicatorCss }[],
  styles: FocusStyles,
  out: Findings,
): Promise<void> {
  for (const { stop, m, css } of forced) {
    const tier = forcedColorsTier(m.indicator);
    if (!tier) continue;
    const key = styles.keys.get(stop.index);
    const others =
      key === undefined
        ? []
        : walk.stops.filter((s) => s.index !== stop.index && styles.keys.get(s.index) === key);
    const shot = focusEvidenceShot(m, out.masked);
    await out.add(
      {
        rule: focusNotVisibleForcedColorsRule,
        selector: stop.selector,
        role: stop.role,
        name: stop.name,
        tier,
        confidence: 0.6,
        message:
          `${label(stop)} draws no outline when it has focus, only ${droppedIndicator(css)}, which forced colors mode (Windows contrast themes) removes or repaints in the theme's colors. With forced colors emulated, nothing on screen changed when it received keyboard focus, so sighted keyboard users who rely on a contrast theme may not see where focus is.` +
          sameStyleSentence(others, 'use the same focus style'),
        question: FORCED_COLORS_QUESTION,
        evidence: {
          focusPath: pathAround(walk.stops, stop.index),
          data: {
            forcedColors: 'active',
            indicatorCss: css,
            changedPixels: m.change.changed,
            ...(m.viewportChanged !== undefined
              ? { viewportChangedPixels: m.viewportChanged }
              : {}),
            clip: m.clip,
            ...(shot?.panels ? { screenshotFocusPanels: true } : {}),
            ...(shot?.masked ? { screenshotMasked: true } : {}),
            ...(others.length
              ? {
                  sameStyle: {
                    stops: others.length + 1,
                    selectors: others.slice(0, 10).map((s) => s.selector),
                  },
                }
              : {}),
          },
        },
      },
      shot?.png ?? null,
    );
  }
}

/**
 * Probes arrow-key focus inside the composite widget the stop belongs to, once per widget
 * (`compositeMove`, `measureCompositeMove`). Null when the stop isn't in one, or its widget was
 * probed already.
 */
async function probeComposite(
  page: Page,
  stop: WalkStop,
  widgets: Set<string>,
  options: KeyboardOptions,
): Promise<CompositeMeasure | null> {
  if (stop.frame) return null;
  const facts = await page.evaluate(compositeFacts);
  const move = facts ? compositeMove(facts) : null;
  if (!move || widgets.has(move.container)) return null;
  widgets.add(move.container);
  return measureCompositeMove(page, stop, move, options.focusCropPadding);
}

const ARROW_NAME: Record<string, string> = {
  ArrowDown: 'Down Arrow',
  ArrowUp: 'Up Arrow',
  ArrowLeft: 'Left Arrow',
  ArrowRight: 'Right Arrow',
};

/**
 * keyboard/focus-not-visible for items an arrow key moved focus (or `aria-activedescendant`) to
 * inside a composite widget (#192): `likely` when the item looks the same as when it isn't
 * active, `needs-review` when the change is weak. One finding per widget.
 */
async function reportCompositeFocus(
  walk: WalkResult,
  composites: readonly { stop: WalkStop; m: CompositeMeasure }[],
  out: Findings,
): Promise<void> {
  const ranked = composites
    .map((c) => ({
      ...c,
      tier: c.m.indicator === 'hidden' ? null : compositeFocusTier(c.m.indicator),
    }))
    .filter((r): r is typeof r & { tier: Tier } => r.tier !== null)
    .sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || a.stop.index - b.stop.index);
  for (const { stop, m, tier } of ranked) {
    const none = m.indicator === 'none';
    const key = ARROW_NAME[m.move.key] ?? m.move.key;
    const item = m.targetName ? `"${m.targetName.slice(0, 60)}"` : `\`${m.target}\``;
    const how =
      m.move.kind === 'activedescendant'
        ? `${key} makes ${item} the active item inside ${label(stop)} (\`aria-activedescendant\`; keyboard focus stays on ${label(stop)})`
        : `${key} moves keyboard focus from ${label(stop)} to ${item}`;
    const shot = focusEvidenceShot(m, out.masked);
    await out.add(
      {
        rule: focusNotVisibleRule,
        selector: m.target,
        ...(m.targetName ? { name: m.targetName } : {}),
        tier,
        wcag: none || m.onlyShift ? ['2.4.7'] : ['2.4.7', '1.4.11'],
        confidence: none ? 0.8 : 0.5,
        message: none
          ? `${how}, but nothing marks that item: it looks the same as when it isn't active. Sighted ${WHO_LOWER} cannot tell which item an arrow key moved to.`
          : `${how}, and the item's look changes only a little (${m.change.changed} pixels changed, ${m.change.strong} of them by 3:1 or more, largest change ${m.change.maxContrast}:1). Sighted ${WHO_LOWER} may not see which item is active.`,
        ...(none ? {} : { question: COMPOSITE_FOCUS_QUESTION }),
        evidence: {
          focusPath: pathAround(walk.stops, stop.index),
          data: {
            composite: m.move.kind,
            key: m.move.key,
            widget: m.move.container,
            next: m.next,
            changedPixels: m.change.changed,
            strongPixels: m.change.strong,
            maxContrastChange: m.change.maxContrast,
            ...(m.onlyShift ? { onlyShift: true } : {}),
            clip: m.clip,
            ...(shot?.panels ? { screenshotFocusPanels: true } : {}),
            ...(shot?.masked ? { screenshotMasked: true } : {}),
          },
        },
      },
      shot?.png ?? null,
    );
  }
}

/** Obscured stops checked for the 2.4.11 user-opened-content exception, per state. */
const MAX_DISMISS_CHECKS = 5;

/**
 * 2.4.11 exception (Understanding 2.4.11, "content opened by the user"): in a state the user
 * opened, focus the covered stop again, press Escape and look again. When focus stayed and the
 * stop is no longer entirely covered, the user can reveal it without moving focus. Escape may
 * close the state, so it is replayed when the stop is no longer covered before the test.
 */
async function revealedByEscape(
  ctx: PageContext,
  stop: WalkStop,
  overlaySelector: string | null,
): Promise<boolean> {
  const { page } = ctx;
  const kind = ctx.stateMeta?.kind;
  if (!kind || kind === 'default') return false;
  try {
    const focusStop = async () => {
      if (!(await page.evaluate(focusInView, stop.selector))) return undefined;
      await page.evaluate(nextFrames);
      return page.evaluate(describeActive, overlaySelector);
    };
    let before = await focusStop();
    if (before && !isEntirelyObscured(before.hits) && ctx.stateMeta?.replay) {
      await ctx.stateMeta.replay(page);
      before = await focusStop();
    }
    if (!before) return false;
    await page.keyboard.press('Escape');
    await page.evaluate(nextFrames);
    const after = await page.evaluate(describeActive, overlaySelector);
    return userCanRevealByEscape({
      stateKind: kind,
      before: before.hits,
      afterEscape: after?.hits ?? [],
      focusStayed: after?.selector === stop.selector,
    });
  } catch (err) {
    ctx.log.debug('focus-obscured dismiss check failed', {
      selector: stop.selector,
      error: String(err),
    });
    return false;
  }
}

async function reportObscured(
  ctx: PageContext,
  walk: WalkResult,
  overlaySelector: string | null,
  out: Findings,
): Promise<void> {
  let dismissChecks = 0;
  for (const stop of walk.stops) {
    // Behind an open overlay the real problem is focus leaving it, not the overlay covering it.
    if (overlaySelector && !stop.inOverlay) continue;
    // Focus was removed from it at once (focus-removed reports that): nothing focused to hide.
    if (stop.dropped) continue;
    if (!isEntirelyObscured(stop.hits)) continue;
    if (dismissChecks < MAX_DISMISS_CHECKS) {
      dismissChecks++;
      if (await revealedByEscape(ctx, stop, overlaySelector)) {
        ctx.log.debug('focus-obscured: user-opened content closes with Escape', {
          selector: stop.selector,
        });
        continue;
      }
    }
    await out.add({
      rule: focusObscuredRule,
      selector: stop.selector,
      role: stop.role,
      name: stop.name,
      confidence: 0.9,
      message: `When ${label(stop)} receives keyboard focus it is completely covered by fixed or sticky content. ${WHO} cannot see what they are about to activate.`,
      evidence: {
        focusPath: pathAround(walk.stops, stop.index),
        data: { samples: stop.hits.length, viewportRect: stop.client },
      },
    });
  }
}

/**
 * SC 2.1.1 (W3C ACT akn7bn): a frame with a negative tabindex whose document has elements in its
 * own Tab order. Each frame's document is read through Playwright's `Frame`, so cross-origin
 * frames are read too; a frame that can't be read is reported `incomplete` for the rule.
 * Exported for tests.
 */
export async function checkFramesOutOfTabOrder(
  ctx: PageContext,
  walk: Pick<WalkResult, 'stops'>,
  out: Findings,
): Promise<void> {
  const { page } = ctx;
  const read = await page.evaluate(framesOutOfTabOrder).catch((err) => {
    ctx.log.debug('frame read failed', { error: String(err) });
    ctx.reportIncomplete?.('incomplete', { ruleId: iframeExcludedFromTabOrderRule.id });
    return { frames: [], truncated: false };
  });
  if (read.truncated) ctx.reportIncomplete?.('cap', { ruleId: iframeExcludedFromTabOrderRule.id });
  for (const c of read.frames) {
    const reachedByWalk = walk.stops.some((s) => s.frame && s.selector === c.selector);
    const applies = c.tabIndex < 0 && !c.inert && c.visible && !reachedByWalk;
    const inside = applies ? await readFrameTabbable(ctx, c.selector) : null;
    const verdict = detectIframeExcluded({
      tabIndex: c.tabIndex,
      inert: c.inert,
      visible: c.visible,
      innerTabbable: inside ? inside.count : null,
      reachedByWalk,
    });
    if (verdict === 'unknown') {
      ctx.reportIncomplete?.('incomplete', { ruleId: iframeExcludedFromTabOrderRule.id });
      continue;
    }
    if (verdict !== 'violation' || !inside) continue;
    const frameLabel = c.name
      ? `The frame "${c.name.slice(0, 60)}"`
      : `The frame \`${c.selector}\``;
    const what = inside.examples.join(', ');
    await out.add({
      rule: iframeExcludedFromTabOrderRule,
      selector: c.selector,
      role: 'iframe',
      ...(c.name ? { name: c.name } : {}),
      confidence: 0.95,
      message: `${frameLabel} has tabindex="${c.tabIndex}", which takes everything inside it out of the Tab order, but its page has ${inside.count} element${inside.count === 1 ? '' : 's'} keyboard users would Tab to (${what}${inside.count > inside.examples.length ? ', ...' : ''}). ${WHO} and screen reader users who move with Tab can't reach them.`,
      evidence: {
        html: c.html,
        data: { tabIndex: c.tabIndex, tabbableInFrame: inside.count, examples: inside.examples },
      },
    });
  }
}

/**
 * Reads the Tab order of the frame `selector` names, or null when its document can't be read.
 * With `loadedOnly`, also null when the frame shows the browser's error page (it didn't load).
 */
async function readFrameTabbable(
  ctx: PageContext,
  selector: string,
  { loadedOnly = false }: { loadedOnly?: boolean } = {},
): Promise<{ count: number; examples: string[] } | null> {
  const handle = await ctx.page.$(selector).catch(() => null);
  if (!handle) return null;
  try {
    const frame = await handle.contentFrame();
    if (!frame) return null;
    if (loadedOnly && frame.url().startsWith('chrome-error:')) return null;
    return await frame.evaluate(frameTabbable);
  } catch (err) {
    ctx.log.debug('frame document read failed', { selector, error: String(err) });
    return null;
  } finally {
    await handle.dispose().catch(() => undefined);
  }
}

/** Which open modal dialog, if any, holds each of `members` (`openModalOf`); null when the read failed. */
async function readModalOf(
  page: PageContext['page'],
  members: readonly string[],
): Promise<Map<string, number | null> | null> {
  return page
    .evaluate(openModalOf, members)
    .then((keys) => new Map(members.map((m, i) => [m, keys[i] ?? null] as const)))
    .catch(() => null);
}

/**
 * Where the walk goes on after a Tab loop (#196): the first tabbable element after the loop in
 * document order that the walk hasn't reached (`nextAfterLoop`). Null, so the walk ends there as
 * before, in an overlay state (stops behind the overlay aren't checked) and when every member of
 * the loop is in one open modal dialog, which keeps focus inside on purpose.
 */
async function pastLoop(
  ctx: PageContext,
  sofar: WalkResult,
  overlaySelector: string | null,
  modalOf: ReadonlyMap<string, number | null> | null,
): Promise<string | null> {
  if (overlaySelector) return null;
  const cycle = detectCycle(sofar.sequence);
  if (!cycle?.members.length) return null;
  // The modal read failed: claim less and end the walk at the loop.
  if (!modalOf || cycleInOneModal(cycle.members, modalOf)) return null;
  const { page } = ctx;
  const order = await page.evaluate(tabbableOrder).catch(() => null);
  if (!order) return null;
  return nextAfterLoop(order, cycle.members, new Set(sofar.stops.map((s) => s.selector)));
}

/**
 * SC 2.1.2: a Tab loop that Shift+Tab, Escape and advised exit keys can't leave. True when
 * reported. Runs during the walk, when Tab first cycles (`WalkOptions.afterCycle`). `seen`, when
 * given, records whether the Escape press let Tab leave the loop.
 */
async function checkTrap(
  ctx: PageContext,
  walk: WalkResult,
  knownTabbableCount: number | null,
  out: Findings,
  seen?: { escapedAfterEscape: boolean },
): Promise<boolean> {
  if (walk.end !== 'cycle') return false;
  const cycle = detectCycle(walk.sequence);
  if (!cycle) return false;
  const { page } = ctx;
  const tabbableCount = knownTabbableCount ?? (await page.evaluate(countTabbable));
  if (!isStrictSubset(cycle, tabbableCount)) return false;
  const members = new Set(cycle.members);
  const presses = cycle.members.length + 2;
  const first = cycle.members[0] as string;

  await page.evaluate(refocus, first);
  const escapedBackward = await escapesSet(page, members, 'Shift+Tab', presses);
  let escapedAfterEscape = false;
  let modalWithCloseControl = false;
  if (!escapedBackward) {
    await page.evaluate(refocus, first);
    await page.keyboard.press('Escape');
    await page.evaluate(nextFrames);
    escapedAfterEscape = await escapesSet(page, members, 'Tab', presses);
    if (seen) seen.escapedAfterEscape = escapedAfterEscape;
    if (!escapedAfterEscape)
      modalWithCloseControl = await page.evaluate(inModalWithCloseControl, first);
  }
  // SC 2.1.2 allows a non-standard exit when users are told about it: press each key combination
  // the page advises ("Press Ctrl+M to exit") and see whether focus leaves, directly or on Tab.
  const advisedKeys =
    escapedBackward || escapedAfterEscape || modalWithCloseControl
      ? []
      : parseAdvisedExitKeys(await page.evaluate(visibleText));
  // On a recorded flow's step an advised key that activates the focused control (Enter, Space) is
  // never pressed on a commit-like control or in a text field, where it could submit a form
  // (ADR 0035). Without it the trap can't be judged: the rule is reported as not checked.
  const focusedStop = walk.stops.find((s) => s.selector === first) ?? {};
  const pressable = ctx.flowStep
    ? advisedKeys.filter((key) => !advisedKeyUnsafeOnFlowStep(key, focusedStop))
    : advisedKeys;
  let escapedByAdvisedKey = false;
  for (const key of pressable) {
    await page.evaluate(refocus, first);
    await page.keyboard.press(key);
    await page.evaluate(nextFrames);
    const info = await page.evaluate(describeActive, null);
    if (!info || !members.has(info.selector) || (await escapesSet(page, members, 'Tab', presses))) {
      escapedByAdvisedKey = true;
      break;
    }
  }
  if (!escapedByAdvisedKey && pressable.length < advisedKeys.length) {
    ctx.reportIncomplete?.('incomplete', { ruleId: keyboardTrapRule.id });
    return false;
  }
  const input = {
    cycleSize: cycle.members.length,
    tabbableCount,
    escapedBackward,
    escapedAfterEscape,
    modalWithCloseControl,
    escapedByAdvisedKey,
  };
  if (!detectKeyboardTrap(input)) return false;
  const stop = walk.stops[cycle.start] as WalkStop;
  // The page may explain the exit behind a help control in the loop, which a scan can't read.
  const helpSelector = helpControlInCycle(walk.stops, members);
  const helpStop = helpSelector ? walk.stops.find((s) => s.selector === helpSelector) : undefined;
  const group =
    cycle.members.length === 1
      ? label(stop)
      : `a group of ${cycle.members.length} controls starting at ${label(stop)}`;
  await out.add({
    rule: keyboardTrapRule,
    selector: first,
    role: stop?.role,
    name: stop?.name,
    ...(helpStop
      ? {
          tier: 'needs-review' as const,
          confidence: 0.5,
          question: `Focus loops among ${cycle.members.length} controls starting at ${label(stop)}. Does ${label(helpStop)} (or other text on the page) tell keyboard users how to leave the loop?`,
        }
      : { confidence: 0.95 }),
    message: `Keyboard focus ${helpStop ? 'is held' : 'gets stuck'} in ${group}: Tab, Shift+Tab and Escape${advisedKeys.length ? `, and the ${advisedKeys.join(', ')} the page tells users to press,` : ''} do not move it out (the page has ${tabbableCount} tabbable elements). ${helpStop ? `The page may explain the exit behind ${label(helpStop)}, which a scan can't read. ${WHO} may be unable to reach the rest of the page if it does not.` : `${WHO} cannot reach the rest of the page.`}`,
    evidence: {
      focusPath: pathAround(walk.stops, cycle.start),
      data: { cycle: cycle.members, ...input, ...(advisedKeys.length ? { advisedKeys } : {}) },
    },
  });
  return true;
}

/** Click candidates whose tier a click decides, and double-click targets, for `settlePointerProbes`. */
export interface Clickable {
  /** Candidates that would be `needs-review` without a click (pointer cursor or delegation only). */
  deferred: ClickCandidateInfo[];
  doubleClick: DoubleClickTargetInfo[];
  /** The start of the focus path, for evidence. */
  path: FocusStop[];
}

/**
 * SC 2.1.1: elements that act like mouse controls but can't be reached with Tab.
 * `keyboard.maxClickCandidates` is a read cap: when it cut the read, this rule (only) is
 * reported `cap` on the page view; a read that failed, or a failed DevTools listener read, is
 * reported `incomplete` for this rule.
 *
 * With `probe` (default state, `keyboard.maxPointerProbes` above 0) the click and double-click
 * handlers are also read for delegation, and the candidates only a click can settle (a pointer
 * cursor, or a delegated handler) are returned in `deferred` instead of reported, with the
 * double-click targets, for `settlePointerProbes`. A failed delegation read is reported
 * `incomplete` for keyboard/double-click-only.
 * Exported for tests.
 */
export async function checkClickable(
  ctx: PageContext,
  walk: WalkResult,
  options: KeyboardOptions,
  out: Findings,
  mode: { probe?: boolean } = {},
): Promise<Clickable> {
  const read = await collectClickCandidates(ctx.page, options.maxClickCandidates, {
    delegation: mode.probe === true,
  }).catch((err) => {
    // A failed read checked nothing: missing click-not-focusable findings prove nothing here.
    ctx.log.debug('click candidates failed', { error: String(err) });
    ctx.reportIncomplete?.('incomplete', { ruleId: clickNotFocusableRule.id });
    if (mode.probe) ctx.reportIncomplete?.('incomplete', { ruleId: doubleClickOnlyRule.id });
    return null;
  });
  const path = walk.stops.slice(0, 30).map((s) => toFocusStop(s));
  const result: Clickable = { deferred: [], doubleClick: read?.doubleClick ?? [], path };
  if (!read) return result;
  const { candidates, truncated, listenersFailed, listenerError } = read;
  if (listenersFailed) {
    // Listener-only targets were never examined: their findings missing proves nothing.
    ctx.log.debug('click listener read failed', { error: listenerError });
    ctx.reportIncomplete?.('incomplete', { ruleId: clickNotFocusableRule.id });
  }
  if (read.delegationFailed)
    ctx.reportIncomplete?.('incomplete', { ruleId: doubleClickOnlyRule.id });
  if (truncated) ctx.reportIncomplete?.('cap', { ruleId: clickNotFocusableRule.id });
  for (const c of candidates) {
    // Pointer cursors and delegated matches wait for a real click when probing. A delegated
    // match is nothing until then, so it must be deferred before the null check drops it.
    if (mode.probe && needsClickProbe(c)) {
      result.deferred.push(c);
      continue;
    }
    const tier = classifyClickCandidate(c);
    if (!tier) continue;
    await out.add(clickDraft(c, tier, path));
  }
  return result;
}

/** The click-not-focusable draft for one candidate. `clicked` is what a click on a fresh load did. */
function clickDraft(
  c: ClickCandidateInfo,
  tier: Tier,
  path: FocusStop[],
  clicked?: { change: string },
): Draft {
  const listener = tier === 'likely';
  const who = c.name ? `"${c.name}"` : 'This element';
  const message = clicked
    ? `Clicking ${c.name ? `"${c.name}"` : 'this element'} ${clicked.change}, but it cannot be reached with Tab, and nothing focusable around it does the same thing. Keyboard-only, switch and voice control users cannot use it.`
    : listener
      ? `${who} responds to mouse clicks but cannot be reached with Tab, and nothing focusable around it does the same thing. Keyboard-only, switch and voice control users cannot use it.`
      : `${who} shows a pointer cursor like a control but cannot be reached with Tab.`;
  return {
    rule: clickNotFocusableRule,
    selector: c.selector,
    ...(c.name ? { name: c.name } : {}),
    tier,
    confidence: clicked ? 0.85 : listener ? 0.8 : 0.4,
    message,
    ...(listener
      ? {}
      : {
          question:
            'Does clicking this element do something that keyboard users cannot do another way?',
        }),
    evidence: {
      html: c.html,
      focusPath: path,
      data: {
        clickListener: c.hasListener,
        onclick: c.hasOnclick,
        pointerCursor: c.pointerCursor,
        ...(c.delegated ? { delegatedSelector: c.delegatedSelector ?? '' } : {}),
        ...(clicked ? { clickChanged: clicked.change } : {}),
        // An item of a composite widget is reported only when no focusable owner with a key
        // listener reaches it: say which widget, and what owner (if any) was found.
        ...(c.composite
          ? {
              compositeRole: c.composite.containerRole,
              compositeOwner: c.composite.owner ?? null,
              compositeKeyListener: c.composite.keyListener ?? null,
            }
          : {}),
      },
    },
  };
}

/**
 * The end of the click-not-focusable check, and keyboard/double-click-only (2.1.1, #193): clicks
 * the deferred candidates and double-clicks the double-click targets on fresh loads
 * (`probePointerActions`, at most `keyboard.maxPointerProbes` elements, delegated handlers first),
 * then reports them. A click that changed the page makes a candidate `likely`; a pointer cursor
 * whose click changed nothing, or wasn't tried, keeps its question; a delegated match is reported
 * only when its click changed the page. Elements click-not-focusable reports are not double-click
 * findings too. When the time ran out before every delegated candidate or double-click target was
 * tried, that rule is reported `time-budget` for the page view.
 */
async function settlePointerProbes(
  ctx: PageContext,
  clickable: Clickable,
  options: KeyboardOptions,
  out: Findings,
  deadline: number,
): Promise<void> {
  const ordered = [
    ...clickable.deferred.filter((c) => c.delegated),
    ...clickable.deferred.filter((c) => !c.delegated),
  ];
  const probed =
    options.maxPointerProbes > 0 && (ordered.length || clickable.doubleClick.length)
      ? await probePointerActions(ctx, ordered, clickable.doubleClick, {
          maxProbes: options.maxPointerProbes,
          deadline,
        }).catch((err: unknown) => {
          ctx.log.debug('pointer probe failed', { error: String(err) });
          return null;
        })
      : null;
  const reported = new Set<string>(
    out.list.filter((f) => f.ruleId === clickNotFocusableRule.id).map((f) => f.target.selector),
  );
  for (const c of ordered) {
    const tried = probed?.clicks.has(c.selector) === true;
    const change = probed?.clicks.get(c.selector) ?? null;
    const tier = classifyClickCandidate({ ...c, ...(tried ? { clickChanged: !!change } : {}) });
    if (!tier) continue;
    reported.add(c.selector);
    await out.add(
      clickDraft(c, tier, clickable.path, change ? { change: describeChange(change) } : undefined),
    );
  }
  if (!probed) return;
  if (probed.outOfTime && ordered.some((c) => c.delegated && !probed.clicks.has(c.selector)))
    ctx.reportIncomplete?.('time-budget', { ruleId: clickNotFocusableRule.id });
  const untried = clickable.doubleClick.some(
    (d) => !probed.doubleClicks.has(d.selector) && !reported.has(d.selector),
  );
  if (probed.outOfTime && untried)
    ctx.reportIncomplete?.('time-budget', { ruleId: doubleClickOnlyRule.id });
  for (const d of clickable.doubleClick) {
    const outcome = probed.doubleClicks.get(d.selector);
    if (!outcome?.change || reported.has(d.selector)) continue;
    const facts = {
      dblclickChanged: true,
      focusable: d.focusTarget !== null,
      keySameResult: outcome.keys.some((k) => k.result === 'same'),
      // A nearby button that does something else (marks a task done) says nothing about this one.
      keyOtherChange: outcome.keys.some((k) => !k.control && k.result === 'other'),
    };
    const tier = classifyDoubleClick(facts);
    if (!tier) continue;
    await out.add(
      {
        rule: doubleClickOnlyRule,
        selector: d.selector,
        ...(d.name ? { name: d.name } : {}),
        tier,
        confidence: tier === 'likely' ? 0.8 : 0.45,
        message: doubleClickMessage({
          name: d.name,
          focusable: facts.focusable,
          keyOtherChange: facts.keyOtherChange,
          change: describeChange(outcome.change),
        }),
        ...(tier === 'needs-review'
          ? {
              question:
                'A key pressed on this element changed the page, but not the way a double-click did. Does that key give keyboard users the same feature?',
            }
          : {}),
        evidence: {
          html: d.html,
          data: {
            delegatedSelector: d.delegatedSelector,
            focusTarget: d.focusTarget,
            nearbyControls: d.nearbyControls.map((c) => c.selector),
            change: describeChange(outcome.change),
            keys: outcome.keys,
          },
        },
      },
      undefined,
    );
  }
}

/**
 * SC 2.4.1. Follows the page's skip links from the top (a skip link can land on another one, as
 * in a site header around an embedded app), reporting broken ones among the first stops. From
 * where the skip links get furthest (or the top of the page), a block of five or more navigation
 * stops with no skip link, no main landmark after it and no heading after it is
 * `skip-link-missing` (or `skip-link-late`, when the page's skip link sits behind more than five
 * of its stops). When the skip links leave no such block, or the page puts its content first, the
 * bypass is verified and recorded as a pass for the page (ADR 0003), so axe's page-level `bypass`
 * question is settled by the runner. A control that may hide the block (SCR28) is returned to be
 * pressed later by `settleBypassToggle`, since that press needs a reload afterwards.
 */
async function checkSkipLinks(
  ctx: PageContext,
  walk: WalkResult,
  out: Findings,
): Promise<PendingToggle | null> {
  try {
    return await followSkipLinks(ctx, walk, out);
  } catch (err) {
    // A skip control that navigated or reloaded the page: keep the walk's other findings.
    ctx.log.debug('skip link check failed', { error: String(err) });
    return null;
  }
}

/** Where a skip control sent focus: the walk index of the stop Tab reached, or why it didn't. */
type SkipResult =
  { landing: number; pastContent: boolean } | { unverified: true } | { navigated: true };

/** Skip links followed, for evidence and the pass record. */
type Followed = { selector: string; href: string; landedAt: number }[];

/**
 * A control before the leading block that may hide it (SCR28), to press once the other checks are
 * done: `draft` is the `skip-link-missing` finding to report if pressing it leaves the block in
 * the Tab order.
 */
interface PendingToggle {
  toggle: string;
  block: string[];
  draft: Draft | null;
  presses: TabPresses;
}

/** Skip controls checked from the top of the page: up to five stops may come before one. */
const FIRST_HOP_WINDOW = MAX_STOPS_BEFORE_SKIP + 1;
/** Skip controls checked after each landing, and reported broken from the top. */
const HOP_WINDOW = 3;

async function followSkipLinks(
  ctx: PageContext,
  walk: WalkResult,
  out: Findings,
): Promise<PendingToggle | null> {
  const { page } = ctx;
  const selectors = walk.stops.map((s) => s.selector);
  const checked = new Set<number>();
  let start = 0;
  let workingSkipLinks = 0;
  let unverified = false;
  let sawSkipControl = false;
  // Tab left the skip target's content behind (it holds text but nothing focusable): the user
  // reached the content, and what follows (a footer) isn't a block in front of it.
  let pastContent = false;
  const followed: Followed = [];
  const hops: SkipHop[] = [];
  for (let hop = 0; hop < MAX_SKIP_HOPS; hop++) {
    let next: { landing: number; pastContent: boolean; skipIndex: number } | null = null;
    const window = hop === 0 ? FIRST_HOP_WINDOW : HOP_WINDOW;
    for (const [offset, stop] of walk.stops.slice(start, start + window).entries()) {
      if (checked.has(stop.index)) continue;
      checked.add(stop.index);
      // Past the first three stops, only a control that names the content is tried, and only a
      // working one counts: "Jump to comments" further in is not the page's bypass.
      const late = offset >= HOP_WINDOW;
      const info = await page.evaluate(linkInfo, stop.selector);
      if (!info || (late && !pointsAtContent(info.name))) continue;
      let result: SkipResult | null = null;
      let href = info.href ?? '';
      if (info.isButton && isSkipButtonCandidate(info.name)) {
        const pressed = await pressSkipButton(page, stop.selector, selectors);
        if ('id' in pressed) href = `#${pressed.id}`;
        result = pressed.result;
      } else if (isSkipLinkCandidate(info.name, info.href)) {
        result = await followSkipLink(page, walk, stop, info.href as string, selectors, {
          // Broken links are reported among the page's first stops only: further in, an in-page
          // link named "Jump to comments" is not the page's bypass mechanism.
          report: hop === 0 && !late ? out : null,
        });
      }
      if (!result) continue;
      if ('navigated' in result) return null;
      const landed = 'landing' in result && result.landing > stop.index ? result : null;
      if (late && !landed) continue;
      sawSkipControl = true;
      if (!landed) {
        unverified = true;
        continue;
      }
      // "Skip to footer" or "Skip to search" works but doesn't bypass to the content: it's not
      // followed and counts for neither a pass nor "no skip link".
      if (!isContentSkip(info.name)) continue;
      workingSkipLinks++;
      followed.push({ selector: stop.selector, href, landedAt: landed.landing });
      if (!next || landed.landing > next.landing) next = { ...landed, skipIndex: stop.index };
    }
    if (next === null) break;
    hops.push({ skipIndex: next.skipIndex, landedAt: next.landing });
    start = next.landing;
    pastContent = next.pastContent;
  }
  // A skip control that is broken, couldn't be checked or goes elsewhere: skip-link-broken reports
  // the first, and a human can see the others. Don't also call the bypass missing.
  if (workingSkipLinks === 0 && sawSkipControl) return null;
  if (start >= walk.stops.length) return null;
  if (pastContent) {
    if (!unverified)
      await recordBypassPass(ctx, workingSkipLinks, 0, followed, tabPresses(start, hops));
    return null;
  }

  let ahead = selectors.slice(start, start + 40);
  let facts = await page.evaluate(leadingStopFacts, ahead);
  let count = leadingBlockLength(facts);
  if (count === ahead.length && walk.end === 'wrapped') {
    // The walk ended inside the block: focus was lost (a link that blurs itself on focus) before
    // Tab reached the end of the page. The rest of the block is still in the Tab order, so carry
    // on in document order.
    const tabbable = await page.evaluate(listTabbable).catch(() => null);
    const rest = tabbable ? continueInDocumentOrder(selectors, tabbable.selectors) : [];
    if (rest.length) {
      ahead = [...ahead, ...rest].slice(0, 40);
      facts = await page.evaluate(leadingStopFacts, ahead);
      count = leadingBlockLength(facts);
    }
  }
  // Nothing was followed: the check starts at the top of the page.
  const fromTop = workingSkipLinks === 0;
  if (fromTop) {
    // Content placed before the block (ACT cf77f2): nobody has to get past the block to reach it.
    const lead = await page.evaluate(leadContentFacts, ahead[0] as string);
    if (contentFirst(lead)) {
      recordMechanismPass(ctx, await page.evaluate(documentSelector).catch(() => null), {
        mechanism: 'content-first',
        leadTextChars: lead.leadTextChars,
      });
      return null;
    }
  }
  const walked = Math.min(count, walk.stops.length - start);
  const block = ahead.slice(0, count);
  const structure = await page.evaluate(pageStructure);
  const hasHeadingAfter = await page.evaluate(headingAfter, ahead[0] as string);
  // A main landmark counts only when it gets past the block, the way headings already do.
  const hasMainAfter =
    count >= MIN_REPEATED_STOPS && structure.hasMainLandmark
      ? mainGetsPast(await page.evaluate(blockPositions, block), facts)
      : structure.hasMainLandmark;
  const presses = tabPresses(start + count, hops);
  let draft: Draft | null = null;
  if (
    detectSkipLinkMissing({
      hasSkipLink: unverified,
      hasMainLandmark: hasMainAfter,
      hasHeadings: hasHeadingAfter,
      leadingNavStops: count,
    })
  ) {
    const container = await page.evaluate(blockContainer, block);
    if (!container) return null;
    if (fromTop && (await reportLateSkip(page, walk, ahead, count, container, out))) return null;
    const after = followed.at(-1);
    draft = {
      rule: skipLinkMissingRule,
      selector: container,
      confidence: 0.5,
      message: after
        ? `The skip link \`${after.href}\` lands before this block of navigation, and ${WHO_LOWER} must still press Tab ${count} times to get past it (${presses.withSkip ?? presses.withoutSkip} Tab presses from the top of the page with the skip link, ${presses.withoutSkip} without). Nothing after the skip link lets them jump past it: no further skip link, no main landmark after the block and no heading after it.`
        : `${WHO} must press Tab ${count} times to get past this navigation (${presses.withoutSkip} Tab presses from the top of the page to the first stop after it), and the page has no skip link, no main landmark after it and no heading after it to jump past it.`,
      question: 'Can keyboard users skip this repeated navigation block some other way?',
      evidence: {
        focusPath: walk.stops.slice(start, start + walked + 1).map((s) => toFocusStop(s)),
        data: {
          leadingNavStops: count,
          ...(walked < count ? { stopsAfterFocusLost: count - walked } : {}),
          hasMainLandmark: structure.hasMainLandmark,
          hasMainLandmarkAfterBlock: hasMainAfter,
          hasHeadings: structure.hasHeadings,
          hasHeadingAfterBlockStart: hasHeadingAfter,
          skipLinksFollowed: followed.map((f) => f.href),
          tabPresses: presses,
        },
      },
    };
  }
  // A control that may hide the block (SCR28): pressed after the other checks, then reloaded.
  // Only from the top, and only when the page leaves something to settle: a question about the
  // block, or no landmark and no heading at all (axe asks about `bypass` then).
  if (fromTop && !unverified && (draft || (!structure.hasMainLandmark && !structure.hasHeadings))) {
    const toggle = await findBlockToggle(page, ahead, facts, ctx.flowStep);
    if (toggle) return { ...toggle, draft, presses };
  }
  if (draft) {
    await out.add(draft);
    return null;
  }
  // The pass counts the presses to where the skip links led: what is left there is no block.
  if (!unverified)
    await recordBypassPass(ctx, workingSkipLinks, count, followed, tabPresses(start, hops));
  return null;
}

/** True when any `main` landmark on the page gets past the block (`landmarkAfterBlock`). */
function mainGetsPast(
  positions: { stops: number[]; mains: { start: number; end: number }[] },
  facts: readonly LeadingStopFacts[],
): boolean {
  const block = positions.stops.map((at, i) => ({ at, inNav: facts[i]?.inNav ?? false }));
  return positions.mains.some((m) => landmarkAfterBlock(block, m));
}

/**
 * Looks for the page's skip control further into the leading block than the engine follows one,
 * and reports `skip-link-late` when there is one: it replaces the `skip-link-missing` question.
 * Returns true when it reported.
 */
async function reportLateSkip(
  page: Page,
  walk: WalkResult,
  ahead: readonly string[],
  count: number,
  container: string,
  out: Findings,
): Promise<boolean> {
  for (let i = FIRST_HOP_WINDOW; i <= Math.min(count, ahead.length - 1); i++) {
    const info = await page.evaluate(linkInfo, ahead[i] as string);
    if (!info || !pointsAtContent(info.name) || !isContentSkip(info.name)) continue;
    const skip = info.isButton
      ? isSkipButtonCandidate(info.name)
      : isSkipLinkCandidate(info.name, info.href);
    if (!skip) continue;
    if (!detectSkipLinkLate({ stopsBefore: i, otherBypass: false })) return false;
    const stop = walk.stops[i];
    await out.add({
      rule: skipLinkLateRule,
      selector: stop?.selector ?? (ahead[i] as string),
      ...(stop ? { role: stop.role, name: stop.name } : {}),
      confidence: 0.6,
      message: `The skip link "${info.name.slice(0, 60)}" is Tab stop ${i + 1}: ${WHO_LOWER} press Tab ${i} times, through the navigation it should let them skip, before they reach it. Nothing else gets them past the block: no main landmark after it and no heading after it.`,
      question: `Is a skip link after ${i} other Tab stops early enough for keyboard users to bypass this block?`,
      evidence: {
        focusPath: walk.stops.slice(0, i + 1).map((s) => toFocusStop(s)),
        data: { stopsBefore: i, leadingNavStops: count, block: container },
      },
    });
    return true;
  }
  return false;
}

/**
 * A control among the first three stops that may hide the navigation block after it
 * (`isBlockToggleCandidate`), with the stops it should take out of the Tab order. The block starts
 * right after the control or past a few unrelated controls packed in beside it (`toggledBlock`).
 * Null when there is none.
 */
async function findBlockToggle(
  page: Page,
  ahead: readonly string[],
  facts: readonly LeadingStopFacts[],
  flowStep?: boolean,
): Promise<{ toggle: string; block: string[] } | null> {
  for (let t = 0; t < Math.min(HOP_WINDOW, ahead.length - 1); t++) {
    const selector = ahead[t] as string;
    const found = toggledBlock(facts, t);
    if (!found) continue;
    const block = ahead.slice(found.start, found.start + found.length);
    const toggle = await page.evaluate(toggleFacts, [selector, block] as [string, string[]]);
    if (!toggle || !isBlockToggleCandidate(toggle)) continue;
    // On a recorded flow's page nothing commit-like or nameless is pressed (ADR 0035, Amendment 2).
    if (flowStep === true && !isSafeToActivateOnFlow(toggle.name)) continue;
    if (!(await page.evaluate(safeToPress, selector))) continue;
    // A control that names what it hides (`aria-controls`): its block is the stops in there, not
    // the content links that follow the menu.
    return {
      toggle: selector,
      block: toggle.controlsBlock ? block.filter((_, i) => toggle.controlled[i]) : block,
    };
  }
  return null;
}

/**
 * Presses the control that may hide the leading block (SCR28) and checks that the block's stops
 * left the Tab order (`blockCollapsed`). Runs while the context watch still holds navigations, so
 * a control that tries to leave the page can't. Cookies and storage are saved first so that
 * `restoreAfterToggle` can put back a remembered choice.
 */
async function pressBypassToggle(
  ctx: PageContext,
  pending: PendingToggle,
): Promise<{ collapsed: boolean; saved: SavedStorage | null }> {
  const { page } = ctx;
  const saved = await saveStorage(page).catch(() => null);
  try {
    const before = await page.evaluate(locationState);
    await page.evaluate(refocus, pending.toggle);
    await page.keyboard.press('Enter');
    await page.evaluate(nextFrames);
    const after = await page.evaluate(locationState).catch(() => null);
    if (!after || after.page !== before.page) return { collapsed: false, saved };
    const tabbable = await page.evaluate(listTabbable).catch(() => null);
    return { collapsed: !!tabbable && blockCollapsed(pending.block, tabbable.selectors), saved };
  } catch (err) {
    ctx.log.debug('bypass toggle check failed', { error: String(err) });
    return { collapsed: false, saved };
  }
}

/**
 * After `pressBypassToggle`, with the context watch stopped: puts back cookies and storage and
 * reloads the page so the checks after it see the page as it loaded, then records the pass when
 * the toggle hid the block, or reports the `skip-link-missing` question it was holding.
 */
async function settleBypassToggle(
  ctx: PageContext,
  pending: PendingToggle,
  pressed: { collapsed: boolean; saved: SavedStorage | null },
  out: Findings,
): Promise<void> {
  const base = ctx.page.url().replace(/#.*$/, '');
  if (pressed.saved) await restoreStorage(ctx.page, pressed.saved).catch(() => undefined);
  // On a flow step: a replay of the step (`ctx.restore`), which becomes `ctx.page`. Without one
  // the page stays as the press left it, and the checks after this one are reported as not done.
  const fresh = await reloadPageView(ctx, base)
    .then(async (p) => {
      if (p) await preparePage(p);
      return p;
    })
    .catch((err: unknown) => {
      ctx.log.debug('reload after bypass toggle failed', { error: String(err) });
      return ctx.page;
    });
  if (!fresh) ctx.reportIncomplete?.('incomplete');
  if (pressed.collapsed) {
    recordMechanismPass(ctx, await ctx.page.evaluate(documentSelector).catch(() => 'html'), {
      mechanism: 'toggle',
      toggle: pending.toggle,
      collapsedStops: pending.block.length,
      tabPresses: pending.presses,
    });
    return;
  }
  if (pending.draft) await out.add(pending.draft);
}

/**
 * Activates the in-page skip link at `stop` and measures where Tab goes next. Reports it as
 * broken to `report` when its target is missing or Tab doesn't land in or after it.
 */
async function followSkipLink(
  page: Page,
  walk: WalkResult,
  stop: WalkStop,
  href: string,
  selectors: string[],
  { report }: { report: Findings | null },
): Promise<SkipResult> {
  const id = skipTargetId(href);
  const targetExists = await page.evaluate(skipTargetExists, id);
  let landedAfterTarget: boolean | undefined;
  if (targetExists && (await page.evaluate(hasFocusableAfter, id))) {
    await page.evaluate(refocus, stop.selector);
    await page.keyboard.press('Enter');
    await page.evaluate(nextFrames);
    await page.keyboard.press('Tab');
    landedAfterTarget = (await page.evaluate(landedAfter, id)) ?? undefined;
  }
  if (detectSkipLinkBroken({ targetExists, landedAfterTarget })) {
    await report?.add({
      rule: skipLinkBrokenRule,
      selector: stop.selector,
      role: stop.role,
      name: stop.name,
      confidence: 0.95,
      message: targetExists
        ? `After activating the skip link ${label(stop)}, the next Tab does not land in or after \`#${id}\`. ${WHO} still have to Tab through the repeated content.`
        : `The skip link ${label(stop)} points at \`#${id}\`, which does not exist on the page. ${WHO} still have to Tab through the repeated content.`,
      evidence: {
        focusPath: pathAround(walk.stops, stop.index),
        data: { href, targetExists, landedAfterTarget: landedAfterTarget ?? null },
      },
    });
    return { unverified: true };
  }
  // A skip link we couldn't operate (no focusable after its target): it may well work.
  if (landedAfterTarget !== true) return { unverified: true };
  return page.evaluate(landingIndex, [id, selectors] as [string, string[]]);
}

/**
 * Presses a scripted skip button and measures where Tab goes next. It has no href to check in
 * advance, so a button that goes nowhere measurable is left unverified, never reported broken.
 * Buttons that would submit a form are not pressed; if pressing one leaves the page anyway, the
 * check stops.
 */
async function pressSkipButton(
  page: Page,
  selector: string,
  selectors: string[],
): Promise<{ result: SkipResult; id?: string }> {
  if (!(await page.evaluate(safeToPress, selector))) return { result: { unverified: true } };
  const before = await page.evaluate(locationState);
  await page.evaluate(refocus, selector);
  await page.keyboard.press('Enter');
  await page.evaluate(nextFrames);
  const after = await page.evaluate(locationState).catch(() => null);
  if (!after || after.page !== before.page) return { result: { navigated: true } };
  const id = await page.evaluate(skipButtonTarget, [selector, before.hash] as [string, string]);
  if (!id || !(await page.evaluate(hasFocusableAfter, id))) return { result: { unverified: true } };
  await page.keyboard.press('Tab');
  if ((await page.evaluate(landedAfter, id)) !== true) return { result: { unverified: true }, id };
  return { result: await page.evaluate(landingIndex, [id, selectors] as [string, string[]]), id };
}

/** Records the verified bypass as a page-level 2.4.1 pass (ADR 0003), when it is verified. */
async function recordBypassPass(
  ctx: PageContext,
  workingSkipLinks: number,
  leadingNavStopsAfter: number,
  followed: Followed,
  presses: TabPresses,
): Promise<void> {
  if (!ctx.recordPass || !bypassVerified({ workingSkipLinks, leadingNavStopsAfter })) return;
  recordMechanismPass(ctx, await ctx.page.evaluate(documentSelector).catch(() => null), {
    mechanism: 'skip-link',
    skipLinks: followed.map((f) => ({ selector: f.selector, href: f.href })),
    leadingNavStopsAfter,
    tabPresses: presses,
  });
}

/**
 * Records a page-level 2.4.1 pass on the document element (ADR 0003, Amendment 1) for a bypass
 * the engine operated and saw work: skip links, content placed first, or a toggle that hides the
 * block. `data` says which and what was measured.
 */
function recordMechanismPass(
  ctx: PageContext,
  selector: string | null,
  data: Record<string, unknown>,
): void {
  if (!ctx.recordPass || !selector) return;
  ctx.recordPass({
    ruleId: skipLinkMissingRule.id,
    wcag: [...skipLinkMissingRule.wcag],
    selector,
    evidence: { data },
  });
}
