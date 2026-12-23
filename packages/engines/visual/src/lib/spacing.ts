import { captureElement } from '@clear-a11y/browser';
import {
  detectTextSpacingClipped,
  TEXT_SPACING_TRUNCATED_QUESTION,
  textSpacingClippedRule,
} from '../rules/text-spacing-clipped.js';
import {
  confirmLostControls,
  findLostControls,
  lostControlMessage,
  textSpacingControlLostRule,
  type ControlHit,
  type LostControl,
} from '../rules/text-spacing-control-lost.js';
import {
  detectTextSpacingInlineImportant,
  textSpacingInlineImportantRule,
  type SpacingProperty,
} from '../rules/text-spacing-inline-important.js';
import { clipCause, describeDeclaration } from './clip-cause.js';
import { hiddenOverflow, type ClassifiedClip } from './clipping.js';
import { round, type VisualRun } from './context.js';
import { measureLayout, settle, type LayoutSnapshot } from './layout.js';
import { declaredClipStyles } from './matched-styles.js';

/** Inline spacing declarations measured, and findings reported, per page view. */
const MAX_INLINE_MEASURES = 200;
const MAX_INLINE_FINDINGS = 10;
/** Clipped boxes whose CSS is looked up through CDP. */
const MAX_CAUSES = 10;
/** "Before" crops per page view, and the time they need (two layouts and the crops). */
const MAX_BEFORE_SHOTS = 5;
const BEFORE_SHOTS_MS = 2_000;
/** Controls hit-tested per page view (#212 lost function), and the time the passes need. */
const MAX_CONTROLS = 150;
const CONTROL_PASS_MS = 3_000;

const SPACED: Record<SpacingProperty, string> = {
  'letter-spacing': 'letters',
  'word-spacing': 'words',
  'line-height': 'lines',
};

/**
 * ACT 24afc2, 9e45ec, 78fd32: spacing below the WCAG minimums that a style attribute locks with
 * `!important`. Measured before any override is applied.
 */
async function reportInlineImportant(run: VisualRun): Promise<void> {
  const measures = await run.ctx.page.evaluate(
    (max) => window.__ca11yVisual.inlineSpacing(max),
    MAX_INLINE_MEASURES,
  );
  for (const r of detectTextSpacingInlineImportant(measures).slice(0, MAX_INLINE_FINDINGS)) {
    const list = r.failures
      .map(
        (f) =>
          `${f.property}: ${f.declared} !important (${round(f.used, 1)}px, at least ${round(f.required, 1)}px needed)`,
      )
      .join('; ');
    const what = r.failures.map((f) => SPACED[f.property]).join(' and ');
    await run.emit(textSpacingInlineImportantRule, {
      selector: r.selector,
      message: `The style attribute of ${r.selector} sets ${list} on its ${round(r.fontSize, 1)}px text. Text-spacing bookmarklets and browser extensions can't override an inline !important value, so people who need more space between ${what} can't get it on this text.`,
      evidence: {
        data: {
          fontSize: round(r.fontSize),
          failures: r.failures.map((f) => ({
            property: f.property,
            declared: f.declared,
            usedPx: round(f.used),
            requiredPx: round(f.required),
          })),
        },
      },
    });
  }
}

/**
 * Crops of the flagged elements without the spacing, to show next to the crop with it. Turns the
 * spacing off for the crops and back on afterwards. Empty when screenshots are off or time is short.
 */
async function beforeShots(
  run: VisualRun,
  selectors: readonly string[],
  setSpacing: (on: boolean) => Promise<void>,
): Promise<Map<string, string>> {
  const shots = new Map<string, string>();
  const wanted = [...new Set(selectors)].slice(0, MAX_BEFORE_SHOTS);
  // Extra evidence, not coverage: skipped quietly (no incomplete page view) when time is short.
  if (!wanted.length || !run.ctx.config.output.screenshots || run.timeLeft() < BEFORE_SHOTS_MS)
    return shots;
  await setSpacing(false);
  try {
    await settle(run.ctx.page);
    for (const selector of wanted) {
      const shot = await captureElement(run.ctx, selector, 'visual-text-spacing-before');
      if (shot) shots.set(selector, shot);
    }
  } finally {
    await setSpacing(true);
    await settle(run.ctx.page);
  }
  return shots;
}

const sizes = (m: ClassifiedClip['after']) => ({
  clientHeight: m.clientHeight,
  scrollHeight: m.scrollHeight,
  clientWidth: m.clientWidth,
  scrollWidth: m.scrollWidth,
});

function clipMessage(c: ClassifiedClip, hidden: number, cause: string | undefined): string {
  const sel = c.after.selector;
  if (c.truncated)
    return `With WCAG text spacing applied, ${sel} shortens its text to fit (${hidden}px hidden${c.extra.x > 0 ? ' behind an ellipsis' : ' below its first line'}). People who need extra spacing lose the rest unless it is available another way.`;
  const why = cause ? ` because of ${cause}` : ' (fixed size with overflow hidden)';
  return c.startedClipping
    ? `With WCAG text spacing applied, ${sel} starts to cut off its text: ${hidden}px is hidden${why}. People who need extra spacing lose that content.`
    : `With WCAG text spacing applied, ${sel} cuts off ${hidden}px of its text${why}. People who need extra spacing lose that content.`;
}

const controlHits = (run: VisualRun, ids: number[] | null): Promise<ControlHit[]> =>
  run.ctx.page.evaluate(([i, max]) => window.__ca11yVisual.controlHits(i, max), [
    ids,
    MAX_CONTROLS,
  ] as const);

/**
 * Lost function (#212 lead 1): controls clickable before the spacing (`atRest`) that are now
 * pushed out of a clipping box or covered, measured with the spacing on. The control
 * measurement turns the spacing off and tests those controls again: a loss the spacing didn't
 * cause (an animation, a carousel turning) is dropped. Leaves the spacing on.
 */
async function lostControls(
  run: VisualRun,
  atRest: readonly ControlHit[],
  setSpacing: (on: boolean) => Promise<void>,
): Promise<LostControl[]> {
  if (!atRest.length || run.outOfTime(CONTROL_PASS_MS)) return [];
  const lost = findLostControls(
    atRest,
    await controlHits(
      run,
      atRest.map((h) => h.id),
    ),
  );
  if (!lost.length) return [];
  const clippers = [...new Set(lost.flatMap((l) => (l.clippedBy ? [l.clippedBy.id] : [])))];
  await setSpacing(false);
  try {
    await settle(run.ctx.page);
    const recheck = await controlHits(
      run,
      lost.map((l) => l.id),
    );
    const overflowed = await run.ctx.page.evaluate(
      (ids) => window.__ca11yVisual.overflowingNow(ids),
      clippers,
    );
    return confirmLostControls(lost, recheck, new Set(overflowed));
  } finally {
    await setSpacing(true);
    await settle(run.ctx.page);
  }
}

/**
 * SC 1.4.12. (a) Spacing locked by an inline `!important` (ACT 24afc2, 9e45ec, 78fd32). (b) Apply
 * the WCAG text-spacing overrides (in the document, open shadow roots, same-origin frames and over
 * inline `!important`), then look for new clipping or overlap, name the CSS that clips, and add
 * crops from before and after the spacing. (c) Hit-test the page's controls before and after the
 * spacing: one pushed out of a clipping box or covered has lost its function (#212).
 */
export async function checkTextSpacing(run: VisualRun, base: LayoutSnapshot): Promise<void> {
  const { page } = run.ctx;
  await reportInlineImportant(run);
  // The baseline: which elements show text, so boxes that only start clipping count (#212).
  const rendered = new Set(await page.evaluate(() => window.__ca11yVisual.renderedTextIds()));
  const setSpacing = async (on: boolean) => {
    await page.evaluate((v) => window.__ca11yVisual.setTextSpacing(v), on);
  };
  const atRest = run.outOfTime(CONTROL_PASS_MS) ? [] : await controlHits(run, null);
  await setSpacing(true);
  try {
    const after = await measureLayout(page);
    const result = detectTextSpacingClipped(base, after, { renderedBefore: rendered });
    const lost = await lostControls(run, atRest, setSpacing);
    if (!result.clipped.length && !result.overlaps.length && !lost.length) return;
    const declared = await declaredClipStyles(
      page,
      result.clipped
        .filter((c) => !c.truncated)
        .slice(0, MAX_CAUSES)
        .map((c) => c.after.id),
    );
    // Text drawn over a control that lost its function is that control's finding: the text
    // itself stays readable on top.
    const lostSelectors = new Set(lost.map((l) => l.selector));
    const overlaps = result.overlaps
      .map(({ a, b }) => (a.kind === 'text' ? { text: a, other: b } : { text: b, other: a }))
      .filter((o) => !(o.other.kind === 'control' && lostSelectors.has(o.other.selector)));
    const before = await beforeShots(
      run,
      [
        ...lost.map((l) => l.selector),
        ...result.clipped.map((c) => c.after.selector),
        ...overlaps.map((o) => o.text.selector),
      ],
      setSpacing,
    );

    for (const l of lost) {
      const beforeShot = before.get(l.selector);
      await run.emit(textSpacingControlLostRule, {
        selector: l.selector,
        tier: l.tier,
        message: lostControlMessage(l),
        evidence: {
          html: l.html,
          data: {
            how: l.how,
            pointsTested: l.sampled,
            pointsHit: l.hit,
            pointsLost: l.lost,
            ...(l.clippedBy ? { clippedBy: l.clippedBy.selector } : {}),
            ...(l.coveredBy ? { coveredBy: l.coveredBy } : {}),
            ...(beforeShot ? { beforeScreenshot: beforeShot } : {}),
          },
        },
        screenshot: true,
      });
    }

    for (const c of result.clipped) {
      const hidden = hiddenOverflow(c.after);
      const decl = declared.get(c.after.id);
      const cause = decl ? clipCause(hidden, decl) : undefined;
      const beforeShot = before.get(c.after.selector);
      await run.emit(textSpacingClippedRule, {
        selector: c.after.selector,
        tier: c.tier,
        message: clipMessage(
          c,
          round(Math.max(c.extra.x, c.extra.y), 0),
          cause?.declarations.map(describeDeclaration).join(' and '),
        ),
        ...(c.truncated ? { question: TEXT_SPACING_TRUNCATED_QUESTION } : {}),
        ...(cause ? { fix: cause.fix } : {}),
        evidence: {
          data: {
            before: c.startedClipping ? 'not clipping' : sizes(c.before),
            after: sizes(c.after),
            hiddenPx: hidden,
            ...(cause
              ? {
                  cause: cause.declarations.map((d) => ({
                    property: d.property,
                    value: d.value,
                    selector: d.selector,
                    ...(d.source ? { source: d.source } : {}),
                    ...(d.sheet ? { sheet: d.sheet } : {}),
                  })),
                }
              : {}),
            ...(beforeShot ? { beforeScreenshot: beforeShot } : {}),
          },
        },
        screenshot: true,
      });
    }
    for (const { text, other } of overlaps) {
      const beforeShot = before.get(text.selector);
      await run.emit(textSpacingClippedRule, {
        selector: text.selector,
        tier: 'likely',
        message: `With WCAG text spacing applied, text in ${text.selector} overlaps ${other.kind === 'control' ? 'the control' : 'the text in'} ${other.selector}, so parts of it can't be read.`,
        evidence: {
          data: {
            overlap: other.selector,
            ...(beforeShot ? { beforeScreenshot: beforeShot } : {}),
          },
        },
        screenshot: true,
      });
    }
  } finally {
    await setSpacing(false);
  }
}
