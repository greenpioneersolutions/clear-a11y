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
import { clipCause, describeDeclaration, type Declarations } from './clip-cause.js';
import {
  classifyNewClips,
  hiddenOverflow,
  type ClassifiedClip,
  type ClipMeasure,
} from './clipping.js';
import { round, type VisualRun } from './context.js';
import type { TextBox } from './geometry.js';
import { measureLayout, settle, type LayoutSnapshot } from './layout.js';
import { declaredClipStyles } from './matched-styles.js';
import {
  confirmGeneratedClips,
  generatedOverlaps,
  paragraphBlocks,
  widenedTier,
  type GeneratedOverlap,
} from './spacing-coverage.js';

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
/**
 * Wider coverage (#212 item 5): `<div>`/`<li>` blocks measured for paragraph-like use, findings per
 * pass, and the time each pass needs (a layout and, for generated text, one more measure).
 */
const MAX_PARAGRAPH_CANDIDATES = 400;
const MAX_WIDENED_FINDINGS = 10;
const WIDENED_PASS_MS = 1_500;
/** Elements with text drawn by `::before`/`::after` measured for overlap, per page view. */
const MAX_GENERATED_BOXES = 100;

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

/**
 * Which measurement found a clip or an overlap: the bookmarklet's exact spacing, the 2em paragraph
 * spacing also given to `<div>`/`<li>` blocks that work as paragraphs, or the exact spacing on text
 * drawn by `::before`/`::after` (#212 item 5).
 */
type Coverage = 'exact' | 'paragraph-spacing' | 'generated-text';

const APPLIED: Record<Coverage, string> = {
  exact: 'With WCAG text spacing applied',
  'paragraph-spacing':
    'With WCAG text spacing applied, and the 2em paragraph spacing also given to the div or li blocks that work as paragraphs here (not only to p)',
  'generated-text': 'With WCAG text spacing applied',
};
const CLIPPED_TEXT: Record<Coverage, string> = {
  exact: 'its text',
  'paragraph-spacing': 'its text',
  'generated-text': 'the text drawn by its CSS ::before or ::after content',
};

function clipMessage(
  c: ClassifiedClip,
  hidden: number,
  cause: string | undefined,
  coverage: Coverage = 'exact',
): string {
  const sel = c.after.selector;
  const applied = APPLIED[coverage];
  const what = CLIPPED_TEXT[coverage];
  if (c.truncated)
    return `${applied}, ${sel} shortens ${what} to fit (${hidden}px hidden${c.extra.x > 0 ? ' behind an ellipsis' : ' below its first line'}). People who need extra spacing lose the rest unless it is available another way.`;
  const why = cause ? ` because of ${cause}` : ' (fixed size with overflow hidden)';
  return c.startedClipping
    ? `${applied}, ${sel} starts to cut off ${what}: ${hidden}px is hidden${why}. People who need extra spacing lose that content.`
    : `${applied}, ${sel} cuts off ${hidden}px of ${what}${why}. People who need extra spacing lose that content.`;
}

/** Emits one visual/text-spacing-clipped finding for a clipped box. */
async function emitClip(
  run: VisualRun,
  c: ClassifiedClip,
  decl: Declarations | undefined,
  options: { coverage?: Coverage; beforeShot?: string; tier?: ClassifiedClip['tier'] } = {},
): Promise<void> {
  const { coverage = 'exact', beforeShot } = options;
  const hidden = hiddenOverflow(c.after);
  const cause = decl ? clipCause(hidden, decl) : undefined;
  await run.emit(textSpacingClippedRule, {
    selector: c.after.selector,
    tier: options.tier ?? c.tier,
    message: clipMessage(
      c,
      round(Math.max(c.extra.x, c.extra.y), 0),
      cause?.declarations.map(describeDeclaration).join(' and '),
      coverage,
    ),
    ...(c.truncated ? { question: TEXT_SPACING_TRUNCATED_QUESTION } : {}),
    ...(cause ? { fix: cause.fix } : {}),
    evidence: {
      data: {
        before: c.startedClipping ? 'not clipping' : sizes(c.before),
        after: sizes(c.after),
        hiddenPx: hidden,
        ...(coverage !== 'exact' ? { coverage } : {}),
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

/** An overlapping pair as the text that is hard to read and what it runs into. */
const orient = ({ a, b }: { a: TextBox; b: TextBox }) =>
  a.kind === 'text' ? { text: a, other: b } : { text: b, other: a };

/** Emits one visual/text-spacing-clipped overlap finding (always `likely`). */
async function emitOverlap(
  run: VisualRun,
  { text, other }: { text: TextBox; other: TextBox },
  options: { coverage?: Coverage; beforeShot?: string } = {},
): Promise<void> {
  const { coverage = 'exact', beforeShot } = options;
  const what =
    coverage === 'generated-text'
      ? `the text drawn by the CSS ::before or ::after content of ${text.selector}`
      : `text in ${text.selector}`;
  await run.emit(textSpacingClippedRule, {
    selector: text.selector,
    tier: 'likely',
    message: `${APPLIED[coverage]}, ${what} overlaps ${other.kind === 'control' ? 'the control' : 'the text in'} ${other.selector}, so parts of it can't be read.`,
    evidence: {
      data: {
        overlap: other.selector,
        ...(coverage !== 'exact' ? { coverage } : {}),
        ...(beforeShot ? { beforeScreenshot: beforeShot } : {}),
      },
    },
    screenshot: true,
  });
}

const causesFor = (run: VisualRun, clips: readonly ClassifiedClip[]) =>
  declaredClipStyles(
    run.ctx.page,
    clips
      .filter((c) => !c.truncated)
      .slice(0, MAX_CAUSES)
      .map((c) => c.after.id),
  );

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
 * The bookmarklet's exact spacing, measured: new clipping and overlap in `after`, and controls
 * that lost their function. Reports them and returns the selectors reported. Leaves the spacing on.
 */
async function reportSpacedLayout(
  run: VisualRun,
  base: LayoutSnapshot,
  after: LayoutSnapshot,
  rendered: ReadonlySet<number>,
  atRest: readonly ControlHit[],
  setSpacing: (on: boolean) => Promise<void>,
): Promise<Set<string>> {
  const reported = new Set<string>();
  const result = detectTextSpacingClipped(base, after, { renderedBefore: rendered });
  const lost = await lostControls(run, atRest, setSpacing);
  if (!result.clipped.length && !result.overlaps.length && !lost.length) return reported;
  const declared = await causesFor(run, result.clipped);
  // Text drawn over a control that lost its function is that control's finding: the text
  // itself stays readable on top.
  const lostSelectors = new Set(lost.map((l) => l.selector));
  const overlaps = result.overlaps
    .map(orient)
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
    reported.add(l.selector);
  }
  for (const c of result.clipped) {
    const beforeShot = before.get(c.after.selector);
    await emitClip(run, c, declared.get(c.after.id), beforeShot ? { beforeShot } : {});
    reported.add(c.after.selector);
  }
  for (const o of overlaps) {
    const beforeShot = before.get(o.text.selector);
    await emitOverlap(run, o, beforeShot ? { beforeShot } : {});
    reported.add(o.text.selector);
  }
  return reported;
}

/** What the generated-text passes measured, before and with the spacing (#212 item 5). */
interface GeneratedMeasures {
  clipsBefore: readonly ClipMeasure[];
  clipsAfter: readonly ClipMeasure[];
  boxesBefore: readonly TextBox[];
  boxesAfter: readonly TextBox[];
}

/**
 * Clipping boxes whose only text is drawn by `::before`/`::after` (the default clipping measure
 * looks for text nodes and passes them by). A box that hides more with the spacing is measured
 * again with its generated text turned off: kept only when that undoes the extra hidden content,
 * so the lost content is that text.
 */
async function generatedClips(
  run: VisualRun,
  m: GeneratedMeasures,
  reported: ReadonlySet<string>,
): Promise<ClassifiedClip[]> {
  const fresh = classifyNewClips(m.clipsBefore, m.clipsAfter, {
    cutTier: 'likely',
    wholeLine: true,
  })
    .filter((c) => !reported.has(c.after.selector))
    .slice(0, MAX_WIDENED_FINDINGS);
  if (!fresh.length) return [];
  const without = await run.ctx.page.evaluate(
    (ids) => window.__ca11yVisual.clipsWithoutGenerated(ids),
    fresh.map((c) => c.after.id),
  );
  return confirmGeneratedClips(fresh, without);
}

/**
 * Wider coverage (#212 item 5): text drawn by `::before`/`::after`, on the page and in open shadow
 * roots. (1) Clipping boxes that cut it off (`generatedClips`). (2) Elements whose only text is
 * generated (a label or badge made of CSS content) that run into other text or a control once the
 * spacing is applied (`generatedOverlaps`), compared like the exact pass's overlaps. Both get a
 * crop from before the spacing, like the exact pass's findings. Never `violation`. Leaves the
 * spacing on.
 */
async function reportGeneratedText(
  run: VisualRun,
  base: LayoutSnapshot,
  after: LayoutSnapshot,
  m: GeneratedMeasures,
  reported: Set<string>,
  setSpacing: (on: boolean) => Promise<void>,
): Promise<void> {
  if (run.outOfTime(WIDENED_PASS_MS)) return;
  const clips = await generatedClips(run, m, reported);
  const clipped = new Set(clips.map((c) => c.after.selector));
  const overlaps: GeneratedOverlap[] = generatedOverlaps(
    { boxes: base.boxes, generated: m.boxesBefore },
    { boxes: after.boxes, generated: m.boxesAfter },
  )
    .filter((o) => !reported.has(o.text.selector) && !clipped.has(o.text.selector))
    .filter((o, i, list) => list.findIndex((x) => x.text.id === o.text.id) === i)
    .slice(0, MAX_WIDENED_FINDINGS);
  if (!clips.length && !overlaps.length) return;
  const declared = await causesFor(run, clips);
  const before = await beforeShots(
    run,
    [...clips.map((c) => c.after.selector), ...overlaps.map((o) => o.text.selector)],
    setSpacing,
  );
  for (const c of clips) {
    const beforeShot = before.get(c.after.selector);
    await emitClip(run, c, declared.get(c.after.id), {
      coverage: 'generated-text',
      tier: widenedTier(c),
      ...(beforeShot ? { beforeShot } : {}),
    });
    reported.add(c.after.selector);
  }
  for (const o of overlaps) {
    const beforeShot = before.get(o.text.selector);
    await emitOverlap(run, o, {
      coverage: 'generated-text',
      ...(beforeShot ? { beforeShot } : {}),
    });
    reported.add(o.text.selector);
  }
}

/**
 * Wider coverage (#212 item 5): the bookmarklet gives only `<p>` its 2em paragraph spacing. Blocks
 * built from `<div>` or `<li>` that work as paragraphs (`paragraphBlocks`) get it too in a second
 * pass, compared with the layout under the exact spacing (`after`), so only what that extra
 * spacing changes is reported. Never `violation`; the blocks' style attributes are put back. Each
 * finding gets a crop from before any spacing (`beforeScreenshot`, #562), like the exact pass's
 * findings: both the paragraph spacing and the exact spacing are turned off for the crops and put
 * back for the crop with the spacing.
 */
async function reportParagraphSpacing(
  run: VisualRun,
  after: LayoutSnapshot,
  rendered: ReadonlySet<number>,
  reported: Set<string>,
  setSpacing: (on: boolean) => Promise<void>,
): Promise<void> {
  const { page } = run.ctx;
  if (run.outOfTime(WIDENED_PASS_MS)) return;
  const ids = paragraphBlocks(
    await page.evaluate(
      (max) => window.__ca11yVisual.paragraphCandidates(max),
      MAX_PARAGRAPH_CANDIDATES,
    ),
  );
  if (!ids.length) return;
  await page.evaluate((i) => window.__ca11yVisual.setParagraphSpacing(i), ids);
  try {
    const spaced = await measureLayout(page);
    const result = detectTextSpacingClipped(after, spaced, { renderedBefore: rendered });
    const clipped = result.clipped
      .filter((c) => !reported.has(c.after.selector))
      .slice(0, MAX_WIDENED_FINDINGS);
    const overlaps = result.overlaps
      .map(orient)
      .filter((o) => !reported.has(o.text.selector))
      .slice(0, MAX_WIDENED_FINDINGS);
    const declared = clipped.length
      ? await causesFor(run, clipped)
      : new Map<number, Declarations>();
    // Off in the reverse order they went on: the paragraph spacing's saved style attributes were
    // read with the exact spacing on.
    const setAll = async (on: boolean) => {
      if (on) {
        await setSpacing(true);
        await page.evaluate((i) => window.__ca11yVisual.setParagraphSpacing(i), ids);
      } else {
        await page.evaluate(() => window.__ca11yVisual.setParagraphSpacing(null));
        await setSpacing(false);
      }
    };
    const before = await beforeShots(
      run,
      [...clipped.map((c) => c.after.selector), ...overlaps.map((o) => o.text.selector)],
      setAll,
    );
    for (const c of clipped) {
      const beforeShot = before.get(c.after.selector);
      await emitClip(run, c, declared.get(c.after.id), {
        coverage: 'paragraph-spacing',
        tier: widenedTier(c),
        ...(beforeShot ? { beforeShot } : {}),
      });
      reported.add(c.after.selector);
    }
    for (const o of overlaps) {
      if (reported.has(o.text.selector)) continue;
      const beforeShot = before.get(o.text.selector);
      await emitOverlap(run, o, {
        coverage: 'paragraph-spacing',
        ...(beforeShot ? { beforeShot } : {}),
      });
      reported.add(o.text.selector);
    }
  } finally {
    await page.evaluate(() => window.__ca11yVisual.setParagraphSpacing(null));
  }
}

/**
 * SC 1.4.12. (a) Spacing locked by an inline `!important` (ACT 24afc2, 9e45ec, 78fd32). (b) Apply
 * the WCAG text-spacing overrides (in the document, open shadow roots, same-origin frames and over
 * inline `!important`), then look for new clipping or overlap, name the CSS that clips, and add
 * crops from before and after the spacing. (c) Hit-test the page's controls before and after the
 * spacing: one pushed out of a clipping box or covered has lost its function (#212). (d) Wider
 * coverage, never `violation` (#212 item 5): text drawn by `::before`/`::after` that clipping
 * boxes cut off or that runs into other text, also in open shadow roots, and the 2em paragraph
 * spacing on `<div>`/`<li>` blocks that work as paragraphs.
 */
export async function checkTextSpacing(run: VisualRun, base: LayoutSnapshot): Promise<void> {
  const { page } = run.ctx;
  await reportInlineImportant(run);
  // The baseline: which elements show text, so boxes that only start clipping count (#212).
  const rendered = new Set(await page.evaluate(() => window.__ca11yVisual.renderedTextIds()));
  const generatedBefore = await page.evaluate(() => window.__ca11yVisual.clipping(true));
  const generatedBoxes = () =>
    page.evaluate((max) => window.__ca11yVisual.generatedTextBoxes(max), MAX_GENERATED_BOXES);
  const boxesBefore = run.outOfTime(WIDENED_PASS_MS) ? [] : await generatedBoxes();
  const setSpacing = async (on: boolean) => {
    await page.evaluate((v) => window.__ca11yVisual.setTextSpacing(v), on);
  };
  const atRest = run.outOfTime(CONTROL_PASS_MS) ? [] : await controlHits(run, null);
  await setSpacing(true);
  try {
    const after = await measureLayout(page);
    const generated: GeneratedMeasures = {
      clipsBefore: generatedBefore,
      clipsAfter: await page.evaluate(() => window.__ca11yVisual.clipping(true)),
      boxesBefore,
      // Nothing to compare when no element showed generated text before the spacing.
      boxesAfter: boxesBefore.length ? await generatedBoxes() : [],
    };
    const reported = await reportSpacedLayout(run, base, after, rendered, atRest, setSpacing);
    await reportGeneratedText(run, base, after, generated, reported, setSpacing);
    await reportParagraphSpacing(run, after, rendered, reported, setSpacing);
  } finally {
    await setSpacing(false);
  }
}
