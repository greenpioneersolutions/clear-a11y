import { VIEWPORTS } from '@clear-a11y/browser';
import {
  analyzeTargetSize,
  clickBox,
  HIT_REACH,
  hitBox,
  TARGET_SIZE_DEFAULT_SIZE_QUESTION,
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
import type { TargetInfo } from './probe.js';

/** Grid spacing of the hit-area samples (CSS px). */
const HIT_STEP = 2;
/** Small targets whose hit area is measured per page view (each is a few hundred hit tests). */
const MAX_HIT_TARGETS = 60;
/** The phone width of the narrow pass (#207 item 4). Pages scanned this narrow already skip it. */
const PHONE = VIEWPORTS.mobile;
const NARROW_MAX = 480;

type Measured = TargetInfo & TargetSizeInput;

interface Measurement {
  targets: Measured[];
  result: TargetSizeResult;
}

/**
 * Measures every target at the current viewport: boxes and exceptions in the page, then the area
 * that takes the click for the small targets that fail on their box alone, then the analysis.
 * Elements with a click listener of their own are marked first, so the probe can add the small
 * ones that aren't links, buttons or controls (#207); a failed listener read leaves them out.
 */
async function measure(run: VisualRun): Promise<Measurement> {
  const { page } = run.ctx;
  await markClickListeners(page).catch(() => undefined);
  const infos: TargetInfo[] = await page.evaluate(
    (eq) => window.__ca11yVisual.targets(eq),
    run.config.targetSizeEquivalent,
  );
  const targets: Measured[] = infos.map((t) => ({ ...t }));
  const first = analyzeTargetSize(targets);
  // Only targets that fail on their own box can change: a hit area never shrinks a target.
  const candidates = first.failures.slice(0, MAX_HIT_TARGETS);
  if (!candidates.length) return { targets, result: first };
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
  return { targets, result: analyzeTargetSize(targets) };
}

const size = (b: Box): string => `${round(b.width, 1)} x ${round(b.height, 1)} CSS px`;

function message(t: Measured, f: TargetSizeFailure, eq: Measured | undefined, at?: string): string {
  const where = at ? `${at}, this` : 'This';
  const what = t.control
    ? 'custom checkbox or radio (drawn by its label)'
    : t.listenerOnly
      ? 'element with a click listener (not a link, button or form control)'
      : t.inShadow
        ? 'target inside a web component'
        : 'target';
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
  if (f.reason === 'default-size') return TARGET_SIZE_DEFAULT_SIZE_QUESTION;
  if (f.reason === 'equivalent-config' || f.reason === 'equivalent-name')
    return TARGET_SIZE_EQUIVALENT_QUESTION;
  return undefined;
}

async function report(run: VisualRun, m: Measurement, narrow?: Box): Promise<Set<string>> {
  const { page } = run.ctx;
  const byId = new Map(m.targets.map((t) => [t.id, t]));
  const reported = new Set<string>();
  for (const f of m.result.failures) {
    const t = byId.get(f.id);
    if (!t) continue;
    const neighbor = f.neighbor === undefined ? undefined : byId.get(f.neighbor);
    const eq = f.equivalentTo === undefined ? undefined : byId.get(f.equivalentTo);
    const at = narrow ? `At ${narrow.width} CSS px wide (a phone)` : undefined;
    const q = question(f);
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
            ...(narrow ? { viewportWidth: narrow.width, viewportHeight: narrow.height } : {}),
            reason: f.reason,
          },
        },
        ...(q ? { question: q } : {}),
        screenshot: true,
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
 * the runner can settle axe's `target-size` on them (ADR 0034).
 */
export async function checkTargetSize(run: VisualRun): Promise<void> {
  const { page, viewport } = run.ctx;
  const wide = await measure(run);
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
    // A listener-only element isn't known to be a target, so its size settles nothing.
    if (!t || t.listenerOnly || reported.has(t.selector) || !isUndersized(t.box)) continue;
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
