import { VIEWPORTS } from '@clear-a11y/browser';
import {
  analyzeTargetSize,
  clickBox,
  HIT_REACH,
  hitBox,
  TARGET_SIZE_DEFAULT_SIZE_QUESTION,
  TARGET_SIZE_DELEGATED_QUESTION,
  TARGET_SIZE_EQUIVALENT_QUESTION,
  TARGET_SIZE_LISTENER_QUESTION,
  targetSizeRule,
  type TargetSizeFailure,
  type TargetSizeInput,
  type TargetSizeResult,
} from '../rules/target-size.js';
import { markClickListeners } from './click-listeners.js';
import { round, type VisualRun } from './context.js';
import { isUndersized, TARGET_MIN, type Box } from './geometry.js';
import { settle } from './layout.js';
import { readMatchedStyles } from './matched-styles.js';
import type { TargetInfo } from './probe.js';
import {
  judgeTrial,
  needsSpacing,
  planTargetGrow,
  sizeRules,
  spacingShift,
  targetSizeFix,
  type SizeRule,
  type TargetFixPlan,
  type TrialReport,
  type TrialResult,
} from './target-fix.js';

/** Grid spacing of the hit-area samples (CSS px). */
const HIT_STEP = 2;
/** Small targets whose hit area is measured per page view (each is a few hundred hit tests). */
const MAX_HIT_TARGETS = 60;
/** The phone width of the narrow pass (#207 item 4). Pages scanned this narrow already skip it. */
const PHONE = VIEWPORTS.mobile;
const NARROW_MAX = 480;
/** Failing targets per page view whose fix is looked up and tried (#207 lead 4). */
const MAX_FIX_TRIALS = 30;
/** Time the fix trials leave for the rest of the run; below it they stop, quietly (ms). */
const FIX_TIME_RESERVE = 3_000;

type Measured = TargetInfo & TargetSizeInput;

interface Measurement {
  targets: Measured[];
  result: TargetSizeResult;
  /** Drawn frames whose targets couldn't be read (cross-origin, sandboxed, not loaded; #562). */
  unreadFrames: number;
}

/**
 * Measures every target at the current viewport: boxes and exceptions in the page, then the area
 * that takes the click for the small targets that fail on their box alone, then the analysis.
 * Elements with a click listener of their own are marked first, so the probe can add the small
 * ones that aren't links, buttons or controls (#207), and the small children a parent's listener
 * acts on (#562); a failed listener read leaves them out. Targets of same-origin frames come
 * placed in the top page (#562); frames that can't be read are counted.
 */
async function measure(run: VisualRun): Promise<Measurement> {
  const { page } = run.ctx;
  await markClickListeners(page).catch(() => undefined);
  const infos: TargetInfo[] = await page.evaluate(
    (eq) => window.__ca11yVisual.targets(eq),
    run.config.targetSizeEquivalent,
  );
  const targets: Measured[] = infos.map((t) => ({ ...t }));
  const unreadFrames = await page
    .evaluate(() => window.__ca11yVisual.unreadFrames())
    .catch(() => 0);
  const first = analyzeTargetSize(targets);
  // Only targets that fail on their own box can change: a hit area never shrinks a target.
  const candidates = first.failures.slice(0, MAX_HIT_TARGETS);
  if (!candidates.length) return { targets, result: first, unreadFrames };
  const byId = new Map(targets.map((t) => [t.id, t]));
  await page.evaluate(() => window.__ca11yVisual.saveScroll());
  try {
    for (const f of candidates) {
      const t = byId.get(f.id);
      if (!t) continue;
      const raw = await page.evaluate(
        ([id, reach, step]) => window.__ca11yVisual.hitSamples(id, reach, step),
        [t.id, HIT_REACH, HIT_STEP] as const,
      );
      if (!raw) continue;
      const samples = raw.map(([dx, dy, hit]) => ({
        x: t.box.x + dx,
        y: t.box.y + dy,
        hit: hit === 1,
      }));
      const box = hitBox(t.box, samples, HIT_STEP);
      if (box !== t.box) t.hitBox = box;
    }
  } finally {
    await page.evaluate(() => window.__ca11yVisual.restoreScroll()).catch(() => undefined);
  }
  return { targets, result: analyzeTargetSize(targets), unreadFrames };
}

/** The looked-up and tried fix of one failing target (#207 lead 4). */
interface FixCheck {
  text?: string;
  data: Record<string, unknown>;
}

const trialReport = (r: TrialResult, selectorOf: (id: number) => string): TrialReport => ({
  width: round(r.box.width),
  height: round(r.box.height),
  clears: r.clears,
  overlaps: r.overlaps.map(selectorOf),
  newFailures: r.newFailures.map(selectorOf),
});

/**
 * SC 2.5.8 fix check (#207 lead 4): for each failing target (up to `MAX_FIX_TRIALS`), names the
 * CSS rules that set its size (CDP `CSS.getMatchedStylesForNode`, the lookup the contrast and
 * reflow fixes use), plans the smallest size fix, and tries it in the page for a moment
 * (`targetFixTrial` puts the style attribute back exactly), measuring every target again. When
 * growing in place overlaps another target or doesn't clear, the spacing fix is tried too, by
 * moving the target with `translate`. Evidence and fix text only: the tier never changes. Best
 * effort: a target that can't be read keeps the rule's general fix.
 */
async function checkFixes(run: VisualRun, m: Measurement): Promise<Map<number, FixCheck>> {
  const out = new Map<number, FixCheck>();
  const { page } = run.ctx;
  const failures = m.result.failures.slice(0, MAX_FIX_TRIALS);
  if (!failures.length || run.timeLeft() < FIX_TIME_RESERVE) return out;
  const byId = new Map(m.targets.map((t) => [t.id, t]));
  const selectorOf = (id: number) => byId.get(id)?.selector ?? '';
  const rules: Map<number, SizeRule[]> = await readMatchedStyles(
    page,
    failures.map((f) => f.id),
    (matched, sheets) => sizeRules(matched, sheets),
  ).catch(() => new Map<number, SizeRule[]>());
  const allIds = m.targets.map((t) => t.id);
  const before = new Set(m.result.failures.map((f) => f.id));
  const trial = async (id: number, plan: [string, string][]): Promise<TrialResult | undefined> => {
    const boxes = await page
      .evaluate(([i, d, all]) => window.__ca11yVisual.targetFixTrial(i, d, all), [
        id,
        plan,
        allIds,
      ] as [number, [string, string][], number[]])
      .catch(() => undefined);
    if (!boxes) return undefined;
    const after = new Map<number, Box>();
    allIds.forEach((i, k) => {
      const b = boxes[k];
      if (b) after.set(i, b);
    });
    return judgeTrial(m.targets, id, after, before);
  };
  for (const f of failures) {
    if (run.timeLeft() < FIX_TIME_RESERVE) break;
    const t = byId.get(f.id);
    if (!t) continue;
    const found = rules.get(f.id) ?? [];
    const facts = await page
      .evaluate((id) => window.__ca11yVisual.targetFixFacts(id), f.id)
      .catch(() => undefined);
    if (!facts) continue;
    const grow: TargetFixPlan | undefined = planTargetGrow(t.box, facts);
    const grown = grow ? await trial(f.id, grow.declarations) : undefined;
    let spacing: { px: number; neighbor: string; check?: TrialReport } | undefined;
    const neighbor = f.neighbor === undefined ? undefined : byId.get(f.neighbor);
    if (neighbor && needsSpacing(grown)) {
      const shift = spacingShift(t.box, {
        box: clickBox(neighbor),
        undersized: !neighbor.exempt && isUndersized(clickBox(neighbor)),
      });
      if (shift) {
        const moved = facts.movable
          ? await trial(f.id, [['translate', `${shift.dx}px ${shift.dy}px`]])
          : undefined;
        spacing = {
          px: shift.px,
          neighbor: neighbor.selector,
          ...(moved ? { check: trialReport(moved, selectorOf) } : {}),
        };
      }
    }
    const growCheck = grown ? trialReport(grown, selectorOf) : undefined;
    out.set(f.id, {
      text: targetSizeFix({
        ...(grow ? { grow } : {}),
        ...(growCheck ? { growCheck } : {}),
        ...(spacing ? { spacing } : {}),
        rules: found,
      }),
      data: {
        ...(found.length
          ? {
              sizeRules: found.map((r) => ({
                property: r.property,
                value: r.value,
                selector: r.selector,
                ...(r.important ? { important: true } : {}),
                ...(r.source ? { source: r.source } : {}),
                ...(r.sheet ? { sheet: r.sheet } : {}),
                ...(r.customProperty ? { customProperty: r.customProperty } : {}),
              })),
            }
          : {}),
        ...(grow ? { suggestedCss: grow.css } : {}),
        ...(growCheck ? { fixCheck: growCheck } : {}),
        ...(spacing
          ? {
              spacingFix: {
                px: spacing.px,
                neighbor: spacing.neighbor,
                ...(spacing.check ? { check: spacing.check } : {}),
              },
            }
          : {}),
      },
    });
  }
  return out;
}

const size = (b: Box): string => `${round(b.width, 1)} x ${round(b.height, 1)} CSS px`;

/** What the message calls the target. */
function kindOf(t: Measured): string {
  if (t.control) return 'custom checkbox or radio (drawn by its label)';
  if (t.listenerOnly) return 'element with a click listener (not a link, button or form control)';
  const parent = t.delegatedFrom ?? 'its parent';
  if (t.delegated === 'action')
    return `element that the click listener on ${parent} acts on (it carries an action attribute, but it is not a link, button or form control)`;
  if (t.delegated === 'cursor')
    return `element with a pointer cursor inside ${parent}, which has a click listener (it is not a link, button or form control)`;
  if (t.inFrame)
    return t.inShadow ? 'target inside a web component in a frame' : 'target inside a frame';
  return t.inShadow ? 'target inside a web component' : 'target';
}

function message(t: Measured, f: TargetSizeFailure, eq: Measured | undefined, at?: string): string {
  const where = at ? `${at}, this` : 'This';
  const what = kindOf(t);
  const clicks = t.hitBox ? ` (the area that takes the click is ${size(t.hitBox)})` : '';
  let text = `${where} ${what} is ${size(t.box)}${clicks}, smaller than 24 x 24, and a 24px circle centered on it touches another target. People with limited dexterity may activate the wrong one.`;
  if (f.reason === 'default-size')
    text +=
      " Its size is the browser's default for its text and the page's CSS doesn't change it, so whether the user-agent exception applies needs a person.";
  if (f.reason === 'equivalent-name' && eq)
    text += ` ${eq.selector} has the same name and role and is large enough; if it does the same thing, this target is exempt.`;
  return text;
}

function question(f: TargetSizeFailure): string | undefined {
  if (f.reason === 'listener-only') return TARGET_SIZE_LISTENER_QUESTION;
  if (f.reason === 'delegated-cursor') return TARGET_SIZE_DELEGATED_QUESTION;
  if (f.reason === 'default-size') return TARGET_SIZE_DEFAULT_SIZE_QUESTION;
  if (f.reason === 'equivalent-config' || f.reason === 'equivalent-name')
    return TARGET_SIZE_EQUIVALENT_QUESTION;
  return undefined;
}

async function report(run: VisualRun, m: Measurement, narrow?: Box): Promise<Set<string>> {
  const { page } = run.ctx;
  const byId = new Map(m.targets.map((t) => [t.id, t]));
  const reported = new Set<string>();
  const fixes = await checkFixes(run, m);
  for (const f of m.result.failures) {
    const t = byId.get(f.id);
    if (!t) continue;
    const neighbor = f.neighbor === undefined ? undefined : byId.get(f.neighbor);
    const eq = f.equivalentTo === undefined ? undefined : byId.get(f.equivalentTo);
    const at = narrow ? `At ${narrow.width} CSS px wide (a phone)` : undefined;
    const q = question(f);
    const fix = fixes.get(f.id);
    // The screenshot shows the 24px circle the spacing test uses (#207 item 6).
    await page
      .evaluate(([b, d]) => window.__ca11yVisual.targetCircle(b, d), [
        clickBox(t),
        TARGET_MIN,
      ] as const)
      .catch(() => undefined);
    try {
      await run.emit(targetSizeRule, {
        selector: t.selector,
        tier: f.tier,
        message: message(t, f, eq, at),
        evidence: {
          html: t.html,
          data: {
            width: round(t.box.width),
            height: round(t.box.height),
            ...(t.hitBox
              ? { hitWidth: round(t.hitBox.width), hitHeight: round(t.hitBox.height) }
              : {}),
            authorSized: t.authorSized,
            ...(neighbor ? { neighbor: neighbor.selector } : {}),
            ...(eq ? { equivalent: eq.selector } : {}),
            ...(t.control ? { control: t.control } : {}),
            ...(t.listenerOnly ? { listenerOnly: true } : {}),
            ...(t.inShadow ? { inShadow: true } : {}),
            ...(t.inFrame ? { inFrame: true } : {}),
            ...(t.delegated ? { delegated: t.delegated, delegatedFrom: t.delegatedFrom } : {}),
            ...(narrow ? { viewportWidth: narrow.width, viewportHeight: narrow.height } : {}),
            reason: f.reason,
            ...(fix?.data ?? {}),
          },
        },
        ...(fix?.text ? { fix: fix.text } : {}),
        ...(q ? { question: q } : {}),
        // A crop is taken by the selector, which a frame's target doesn't resolve to in the top
        // page: it would only wait out the lookup.
        screenshot: !t.inFrame,
      });
    } finally {
      await page
        .evaluate(() => window.__ca11yVisual.targetCircle(undefined, 0))
        .catch(() => undefined);
    }
    reported.add(t.selector);
  }
  return reported;
}

/**
 * SC 2.5.8: targets under 24 x 24 CSS px whose 24px circle hits a neighbor, measured by the area
 * that takes the click. With `visual.targetSizeNarrow` on, the page is measured again at a phone
 * width. Targets whose own box is small but that meet 2.5.8 are recorded as verified passes, so
 * the runner can settle axe's `target-size` on them (ADR 0034). Targets in same-origin frames are
 * measured too (#562); a drawn frame that can't be read (cross-origin, or sandboxed without
 * `allow-same-origin`) marks the page view incomplete for this rule (ADR 0026), since its targets
 * went unmeasured.
 */
export async function checkTargetSize(run: VisualRun): Promise<void> {
  const { page, viewport } = run.ctx;
  const wide = await measure(run);
  if (wide.unreadFrames > 0) {
    run.ctx.log.debug('target size: frames not readable', { frames: wide.unreadFrames });
    run.ctx.reportIncomplete?.('incomplete', { ruleId: targetSizeRule.id });
  }
  const reported = await report(run, wide);

  if (
    run.config.targetSizeNarrow &&
    run.ctx.state === 'default' &&
    viewport.width > NARROW_MAX &&
    !run.outOfTime(3_000)
  ) {
    await page.setViewportSize({ width: PHONE.width, height: PHONE.height });
    try {
      await settle(page);
      const narrow = await measure(run);
      for (const s of await report(run, narrow, {
        x: 0,
        y: 0,
        width: PHONE.width,
        height: PHONE.height,
      }))
        reported.add(s);
    } finally {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await settle(page);
    }
  }

  const byId = new Map(wide.targets.map((t) => [t.id, t]));
  for (const p of wide.result.passes) {
    const t = byId.get(p.id);
    // A listener-only or delegated element isn't known to be a target, so its size settles nothing.
    if (!t || t.listenerOnly || t.delegated || reported.has(t.selector) || !isUndersized(t.box))
      continue;
    const eq = p.equivalentTo === undefined ? undefined : byId.get(p.equivalentTo);
    run.ctx.recordPass?.({
      ruleId: targetSizeRule.id,
      wcag: targetSizeRule.wcag,
      selector: t.selector,
      evidence: {
        data: {
          width: round(t.box.width),
          height: round(t.box.height),
          ...(t.hitBox
            ? { hitWidth: round(t.hitBox.width), hitHeight: round(t.hitBox.height) }
            : {}),
          reason: p.reason,
          ...(eq ? { equivalent: eq.selector } : {}),
        },
      },
    });
  }
}
