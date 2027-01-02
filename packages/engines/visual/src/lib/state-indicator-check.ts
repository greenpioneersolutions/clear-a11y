import type { Page } from '@clear-a11y/browser';
import type { Tier } from '@clear-a11y/core';
import {
  stateIndicatorContrastRule,
  stateIndicatorTier,
} from '../rules/state-indicator-contrast.js';
import { toHex } from './suggest-color.js';
import { round, type VisualRun } from './context.js';
import { viewportClip, viewportShot, withScrollRestored } from './contrast.js';
import type { Box } from './geometry.js';
import { showsWhole } from './graphic-contrast.js';
import type { RgbaImage } from './pixels.js';
import { measureStateIndicator, sameShot, type StateIndicatorMeasure } from './state-indicator.js';
import {
  installStateIndicatorProbe,
  type StateAttribute,
  type StateFlip,
  type StateWidget,
} from './state-indicator-probe.js';

/** Widgets (one per group) measured per page view. */
export const MAX_STATE_WIDGETS = 20;
/**
 * Padding around the widget in the shots: an indicator drawn just outside it (an underline below
 * the tab, a ring, a marker a sibling selector draws) is part of what changes.
 */
export const STATE_PAD = 16;

/**
 * SC 1.4.11 for the states of ARIA widgets (#194 item 2b): the selected tab, a checked
 * `role="switch"` or `role="checkbox"`, a pressed toggle button, the current link. Each widget is
 * shot in its state, given the state of a peer in the other state (or, for a lone switch,
 * checkbox or toggle button, its own other state) without events, shot again and put back. The
 * pixels that differ are what shows the state; they are measured against each other and against
 * the colors next to them. Each widget is scrolled into view; the page's scroll positions are put
 * back afterwards.
 */
export async function checkStateIndicatorContrast(run: VisualRun): Promise<void> {
  const { page } = run.ctx;
  await page.evaluate(installStateIndicatorProbe);
  await withScrollRestored(page, async () => {
    const { widgets, found } = await page.evaluate(
      (max) => window.__ca11yStateIndicator.candidates(max),
      MAX_STATE_WIDGETS,
    );
    // More groups than the cap: the rest are a gap, not a silent pass (ADR 0026).
    if (found > widgets.length)
      run.ctx.reportIncomplete?.('cap', { ruleId: stateIndicatorContrastRule.id });
    for (const w of widgets) {
      if (run.outOfTime(2_000)) break;
      const shots = await captureStates(page, w);
      if (!shots) continue;
      const m = measureStateIndicator(shots.on, shots.off, shots.local);
      const tier = stateIndicatorTier({
        ...m,
        shortSide: Math.min(shots.box.width, shots.box.height),
        stable: shots.stable,
        verified: shots.flip.matchesPeer,
        imagery: shots.flip.imagery,
      });
      if (tier) await reportStateIndicator(run, w, m, shots.flip, tier);
    }
  });
}

interface StateShots {
  on: RgbaImage;
  off: RgbaImage;
  /** The widget's box, in CSS px. */
  box: Box;
  /** The widget's box in the shots. */
  local: Box;
  /** The first and last shots of the widget as it is were the same, and it was put back exactly. */
  stable: boolean;
  flip: StateFlip;
}

/**
 * Shoots the widget as it is, in its other state and as it is again, without a focus ring (a
 * focused widget is blurred first and focused again afterwards). A widget that doesn't fit where
 * it can be seen is skipped: the part left out may hold the indicator.
 */
async function captureStates(page: Page, w: StateWidget): Promise<StateShots | undefined> {
  const blurred = await page.evaluate((id) => window.__ca11yStateIndicator.blurIfFocused(id), w.id);
  try {
    const view = await page.evaluate(
      ([id, peer]) => window.__ca11yStateIndicator.view(id, peer ?? undefined),
      [w.id, w.peerId ?? null] as const,
    );
    if (!view) return undefined;
    const clip = viewportClip(view.box, STATE_PAD, view.bounds);
    if (!clip || !showsWhole(clip, view.box)) return undefined;
    const before = await viewportShot(page, clip);
    if (Math.abs(before.width / clip.width - 1) > 0.01) return undefined; // Pixel math assumes DPR 1.
    let flip: StateFlip;
    let other: RgbaImage;
    let restored = false;
    try {
      flip = await page.evaluate(
        ([id, peer]) => window.__ca11yStateIndicator.flip(id, peer ?? undefined),
        [w.id, w.peerId ?? null] as const,
      );
      if (!flip.changed) return undefined;
      other = await viewportShot(page, clip);
    } finally {
      restored = await page
        .evaluate(() => window.__ca11yStateIndicator.restore())
        .catch(() => false);
    }
    const after = await viewportShot(page, clip);
    return {
      on: w.on ? before : other,
      off: w.on ? other : before,
      box: view.box,
      local: {
        x: Math.round(view.box.x - clip.x),
        y: Math.round(view.box.y - clip.y),
        width: Math.round(view.box.width),
        height: Math.round(view.box.height),
      },
      stable: restored && sameShot(before, after),
      flip,
    };
  } finally {
    if (blurred) await page.evaluate((id) => window.__ca11yStateIndicator.focus(id), w.id);
  }
}

const STATE_WORD: Record<StateAttribute, { on: string; off: string }> = {
  'aria-selected': { on: 'selected', off: 'not selected' },
  'aria-checked': { on: 'on', off: 'off' },
  'aria-pressed': { on: 'pressed', off: 'not pressed' },
  'aria-current': { on: 'current', off: 'not current' },
};

async function reportStateIndicator(
  run: VisualRun,
  w: StateWidget,
  m: StateIndicatorMeasure,
  flip: StateFlip,
  tier: Tier,
): Promise<void> {
  const words = STATE_WORD[w.attribute];
  const what = w.kind;
  const compared = w.peerSelector
    ? `the ${what} next to it that is ${words.off} (${w.peerSelector})`
    : `its own ${words.off} state`;
  const change = round(m.maxChange);
  const adjacent = round(m.adjacentRatio);
  const how = m.fill
    ? `only with a new background color (${m.changed} pixels change`
    : `only with a change of ${m.changed} pixels (`;
  const message = `Compared with ${compared}, this ${what} shows that it is ${words.on} ${how}${m.fill ? ', ' : ''}${m.strong ? `only ${m.strong} of them` : 'none of them'} by 3:1 or more; the most is ${change}:1), and the changed part reaches only ${adjacent}:1 against the colors next to it. People with low vision may not see which state it is in.`;
  const question =
    tier !== 'needs-review'
      ? undefined
      : m.fill
        ? `Only the background color of this ${what} changes when it is ${words.on}: ${change}:1 at most between the two states, and ${adjacent}:1 against the colors next to it. Is there another cue, with at least 3:1 contrast against the colors next to it, that shows it is ${words.on}?`
        : `The change that shows this ${what} is ${words.on} is drawn with a gradient, an image or many colors, and measured at most ${change}:1 between the two states and ${adjacent}:1 against the colors next to it. Can you see whether it is ${words.on} from a part with at least 3:1 contrast against the colors next to it?`;
  await run.emit(stateIndicatorContrastRule, {
    selector: w.selector,
    tier,
    message,
    ...(question ? { question } : {}),
    evidence: {
      data: {
        method: 'real-pixel',
        threshold: 3,
        attribute: w.attribute,
        state: words.on,
        comparedWith: w.peerSelector ?? 'own-other-state',
        verified: flip.matchesPeer,
        changedPixels: m.changed,
        strongPixels: m.strong,
        maxChangeRatio: change,
        adjacentRatio: adjacent,
        ...(m.indicator ? { indicatorColor: toHex(m.indicator) } : {}),
        ...(m.adjacent ? { adjacentColor: toHex(m.adjacent) } : {}),
        solidShare: round(m.solidShare),
        ...(m.fill ? { fill: true } : {}),
        ...(flip.imagery ? { imagery: true } : {}),
      },
    },
    screenshot: true,
  });
}
