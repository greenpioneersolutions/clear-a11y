import type { Finding, Rect, RuleMeta } from '@clear-a11y/core';
import {
  decodePng,
  nativeSelector,
  textContrast,
  toPixels,
  walk,
  type NativeNode,
  type NativeSnapshot,
  type Rgb,
  type RgbaImage,
  type ScreenContext,
  type TextContrast,
} from '@clear-a11y/device';
import type { NativeCheck } from '../lib/check.js';
import { ENGINE_NAME } from '../lib/engine-name.js';
import { nativeFinding } from '../lib/finding.js';

/**
 * Native visual rules: touch target size (2.5.8), text contrast (1.4.3), text resizing (1.4.4)
 * and orientation (1.3.4). Each check is a pure function of the captured screen.
 */

export const targetSizeRule: RuleMeta = {
  id: 'native/target-size',
  engine: ENGINE_NAME,
  wcag: ['2.5.8'],
  tier: 'likely',
  title: 'Touch target smaller than 24 by 24 points without spacing',
  description:
    'A button or other control is smaller than 24 × 24 points and so close to other controls that people with tremors, limited dexterity or large fingers may miss it or tap the wrong one.',
  fix: 'Make the touchable area at least 24 × 24 points (the platform guidelines ask for 44 × 44 pt on iOS and 48 × 48 dp on Android), for example with padding or minWidth/minHeight, or leave more space between small controls.',
};

export const contrastRule: RuleMeta = {
  id: 'native/contrast',
  engine: ENGINE_NAME,
  wcag: ['1.4.3'],
  tier: 'likely',
  title: 'Text with low contrast',
  description:
    'Text is drawn in a color too close to its background (under 4.5:1, or 3:1 for large text), so people with low vision, or anyone using a phone in bright sunlight, may not be able to read it.',
  fix: 'Darken the text or lighten the background until the contrast is at least 4.5:1 (3:1 for text at least 18pt, or 14pt bold). For example, #595959 on white is 7:1.',
};

export const textScalingRule: RuleMeta = {
  id: 'native/text-scaling',
  engine: ENGINE_NAME,
  wcag: ['1.4.4'],
  tier: 'likely',
  title: 'Text does not grow or is cut off at a larger text size',
  description:
    'When the user picks a larger text size in the system settings, text stays the same size, or it grows but is truncated or cut off by its container. People with low vision rely on the system text size to read.',
  fix: 'Let text follow the system text size (do not set allowFontScaling={false}) and let its containers grow: avoid fixed heights and numberOfLines on text that must be read in full, and let long content wrap or scroll.',
};

export const orientationLockRule: RuleMeta = {
  id: 'native/orientation-lock',
  engine: ENGINE_NAME,
  wcag: ['1.3.4'],
  tier: 'needs-review',
  title: 'Screen locked to portrait',
  description:
    'The screen stays in portrait when the device is turned to landscape. People with a device mounted in landscape, for example on a wheelchair, cannot use it unless portrait is essential.',
  fix: 'Support both orientations: remove the portrait lock (Expo "orientation": "default", Android screenOrientation, iOS supported interface orientations) unless one orientation is essential, such as a check deposit camera.',
};

/** The visual rules, in the order their checks run. */
export const visualRules: RuleMeta[] = [
  targetSizeRule,
  contrastRule,
  textScalingRule,
  orientationLockRule,
];

const round = (n: number, digits: number): number => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

const right = (r: Rect): number => r.x + r.width;
const bottom = (r: Rect): number => r.y + r.height;

/** Every node's parent (the root has none). */
function parentsOf(root: NativeNode): Map<NativeNode, NativeNode> {
  const parents = new Map<NativeNode, NativeNode>();
  for (const n of walk(root)) for (const c of n.children) parents.set(c, n);
  return parents;
}

/** True when one node contains the other in the tree (paths are "0/2/1"). */
const related = (a: NativeNode, b: NativeNode): boolean =>
  a.path.startsWith(`${b.path}/`) || b.path.startsWith(`${a.path}/`);

// ---------------------------------------------------------------------------------------------
// Target size (2.5.8)
// ---------------------------------------------------------------------------------------------

/** WCAG 2.5.8 minimum target size, in points. */
export const TARGET_MIN = 24;
/** Tolerance for fractional layout (a 23.999pt box is a 24pt box). */
const EPS = 0.01;

/** True when the box is under `min` points in width or height. */
export function isUndersized(bounds: Rect, min = TARGET_MIN): boolean {
  return bounds.width < min - EPS || bounds.height < min - EPS;
}

function distanceToRect(p: { x: number; y: number }, r: Rect): number {
  const dx = Math.max(r.x - p.x, 0, p.x - right(r));
  const dy = Math.max(r.y - p.y, 0, p.y - bottom(r));
  return Math.hypot(dx, dy);
}

const centerOf = (r: Rect): { x: number; y: number } => ({
  x: r.x + r.width / 2,
  y: r.y + r.height / 2,
});

/**
 * WCAG 2.5.8 spacing test for one undersized target: a 24pt-diameter circle centered on it must
 * not intersect another target's box, nor the circle of another undersized target. Circles
 * that only touch (exactly 24pt apart) do not intersect.
 */
export function failsSpacing(
  bounds: Rect,
  others: readonly { bounds: Rect; undersized: boolean }[],
  min = TARGET_MIN,
): boolean {
  const r = min / 2;
  const c = centerOf(bounds);
  return others.some((o) => {
    if (distanceToRect(c, o.bounds) < r - EPS) return true;
    if (!o.undersized) return false;
    const oc = centerOf(o.bounds);
    return Math.hypot(c.x - oc.x, c.y - oc.y) < 2 * r - EPS;
  });
}

/**
 * Accessible, actionable, visible, enabled controls under 24 × 24 pt on the default snapshot
 * that fail the spacing test. Links inside a text block (parent role text) are exempt as
 * inline targets. A control is never compared with the controls that contain it or that it
 * contains (a small button inside a tappable row). Controls of 24 × 24 pt or more record a pass.
 */
export function targetSizeCheck(ctx: ScreenContext): Finding[] {
  const snap = ctx.capture.default;
  const parents = parentsOf(snap.root);
  const targets = walk(snap.root).filter((n) => n.actionable && n.visible && n.enabled);
  const candidates = targets.filter((n) => n.accessible && parents.get(n)?.role !== 'text');
  const undersized = new Set(candidates.filter((n) => isUndersized(n.bounds)));
  const out: Finding[] = [];
  for (const node of candidates) {
    const width = round(node.bounds.width, 2);
    const height = round(node.bounds.height, 2);
    if (!undersized.has(node)) {
      ctx.recordPass?.({
        ruleId: targetSizeRule.id,
        wcag: targetSizeRule.wcag,
        selector: nativeSelector(node),
        evidence: { data: { width, height } },
      });
      continue;
    }
    const others = targets
      .filter((o) => o !== node && !related(o, node))
      .map((o) => ({ bounds: o.bounds, undersized: undersized.has(o) }));
    if (!failsSpacing(node.bounds, others)) continue;
    out.push(
      nativeFinding(ctx, {
        rule: targetSizeRule,
        snapshot: snap,
        node,
        message: `This control is ${round(width, 1)} × ${round(height, 1)} points: smaller than 24 × 24 and too close to other controls. People with tremors or large fingers may miss it or tap the wrong control.`,
        confidence: 0.85,
        evidence: { data: { width, height } },
      }),
    );
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Contrast (1.4.3)
// ---------------------------------------------------------------------------------------------

/** The pixel functions the contrast check uses (injected in tests). */
export interface ContrastPixels {
  decodePng: (bytes: Uint8Array) => RgbaImage;
  textContrast: (image: RgbaImage, rect: Rect) => TextContrast | undefined;
}

export const CONTRAST_QUESTION = 'Is this text at least 18pt, or 14pt bold? Then 3:1 is enough.';

/** "#rrggbb", channels rounded and clamped to 0..255. */
export function toHex(rgb: Rgb): string {
  const hex = (c: number): string =>
    Math.min(255, Math.max(0, Math.round(c)))
      .toString(16)
      .padStart(2, '0');
  return `#${hex(rgb[0])}${hex(rgb[1])}${hex(rgb[2])}`;
}

/** Visible, enabled text (or a filled text field) at least 6pt tall. */
const isContrastText = (n: NativeNode): boolean =>
  (n.role === 'text' || n.role === 'textfield') &&
  n.visible &&
  n.enabled &&
  n.text.trim() !== '' &&
  n.bounds.height >= 6;

/**
 * Builds the contrast check: measures each text node in the default snapshot's screenshot,
 * decoding the screenshot once. Under 3:1 fails for any text (likely); 3:1 up to 4.5:1 is
 * enough only for large text, which the page source can't tell, so a person is asked
 * (needs-review). No screenshot: no findings.
 */
export function createContrastCheck(
  pixels: ContrastPixels = { decodePng, textContrast },
): (ctx: ScreenContext) => Finding[] {
  return (ctx) => {
    const snap = ctx.capture.default;
    if (!snap.screenshot) return [];
    const texts = walk(snap.root).filter(isContrastText);
    if (texts.length === 0) return [];
    let image: RgbaImage;
    try {
      image = pixels.decodePng(snap.screenshot);
    } catch (error) {
      ctx.log.warn(
        `native/contrast: could not decode the screenshot of ${ctx.capture.url}: ${(error as Error).message}`,
      );
      return [];
    }
    const out: Finding[] = [];
    for (const node of texts) {
      const measured = pixels.textContrast(image, toPixels(node.bounds, snap.scale));
      if (!measured || measured.ratio >= 4.5) continue;
      const ratio = round(measured.ratio, 2);
      const foreground = toHex(measured.foreground);
      const background = toHex(measured.background);
      const evidence = { data: { ratio, foreground, background } };
      const colors = `${ratio}:1 (${foreground} on ${background})`;
      if (measured.ratio < 3) {
        out.push(
          nativeFinding(ctx, {
            rule: contrastRule,
            snapshot: snap,
            node,
            message: `This text has a contrast of ${colors}, under the 3:1 minimum even for large text. People with low vision may not be able to read it.`,
            confidence: 0.75,
            evidence,
          }),
        );
      } else {
        out.push(
          nativeFinding(ctx, {
            rule: contrastRule,
            snapshot: snap,
            node,
            message: `This text has a contrast of ${colors}: enough for large text, but under the 4.5:1 that normal-size text needs.`,
            confidence: 0.5,
            tier: 'needs-review',
            question: CONTRAST_QUESTION,
            evidence,
          }),
        );
      }
    }
    return out;
  };
}

/** The contrast check with the real PNG decoder and contrast measurement. */
export const contrastCheck: (ctx: ScreenContext) => Finding[] = createContrastCheck();

// ---------------------------------------------------------------------------------------------
// Text scaling (1.4.4)
// ---------------------------------------------------------------------------------------------

export const NO_GROWTH_MESSAGE = 'Text does not get larger when the user picks a larger text size.';
/** A matched text grew when its height at the larger size is at least this many times larger. */
const GROWTH_MIN = 1.15;
/** The no-growth test needs a text size at least this large to tell growth from noise. */
const NO_GROWTH_MIN_SCALE = 1.3;
/** Share of matched texts that must not grow for one screen-level finding. */
const SCREEN_SHARE = 0.6;
/** Matched texts needed for a screen-level finding. */
const SCREEN_MIN_MATCHED = 3;
/** Points of overflow tolerated past a container (anti-aliasing, rounding). */
const CLIP_TOLERANCE = 2;

const ELLIPSIS = /(?:…|\.\.\.)$/;
const endsWithEllipsis = (s: string): boolean => ELLIPSIS.test(s.trim());

/** Visible text nodes with text: what the text-scaling check compares. */
const isScalingText = (n: NativeNode): boolean =>
  n.role === 'text' && n.visible && n.text.trim() !== '';

export interface TextPair {
  /** The text at the default size. */
  base: NativeNode;
  /** The same text at the larger size. */
  scaled: NativeNode;
}

/** True when `scaled` is `full` cut short and ended with an ellipsis ("Terms and con…"). */
function isTruncationOf(scaled: string, full: string): boolean {
  const s = scaled.trim();
  if (!endsWithEllipsis(s)) return false;
  const stem = s.replace(ELLIPSIS, '').trimEnd();
  const f = full.trim();
  return stem.length > 0 && stem.length < f.length && f.startsWith(stem);
}

/**
 * Pairs each default-size text with the same text at a larger size: by developer id first,
 * then by exact text (never across two different ids), then truncated text with the full text
 * it starts with. Each scaled node is used once. Pairs come back in `base` order.
 */
export function matchTextNodes(
  base: readonly NativeNode[],
  scaled: readonly NativeNode[],
): TextPair[] {
  const pairs = new Map<NativeNode, NativeNode>();
  const used = new Set<NativeNode>();
  const pass = (match: (d: NativeNode, s: NativeNode) => boolean): void => {
    for (const d of base) {
      if (pairs.has(d)) continue;
      const s = scaled.find((c) => !used.has(c) && match(d, c));
      if (!s) continue;
      pairs.set(d, s);
      used.add(s);
    }
  };
  const idsAgree = (d: NativeNode, s: NativeNode): boolean => !d.id || !s.id || d.id === s.id;
  pass((d, s) => !!d.id && d.id === s.id);
  pass((d, s) => idsAgree(d, s) && s.text.trim() === d.text.trim());
  pass((d, s) => idsAgree(d, s) && isTruncationOf(s.text, d.text));
  return base.flatMap((d) => {
    const s = pairs.get(d);
    return s ? [{ base: d, scaled: s }] : [];
  });
}

/**
 * How far a text node runs past the screen's right edge (more than 1pt) or past its parent
 * container (more than 2pt), in points; 0 when it fits. A parent that is a scroll view or list,
 * hidden or empty is not compared: content may extend past it legitimately.
 */
function overflowOf(
  node: NativeNode,
  snap: NativeSnapshot,
  parents: ReadonlyMap<NativeNode, NativeNode>,
): number {
  const b = node.bounds;
  const pastScreen = right(b) - snap.screen.width;
  if (pastScreen > 1) return pastScreen;
  const parent = parents.get(node);
  if (!parent || !parent.visible || parent.role === 'scrollview' || parent.role === 'list') {
    return 0;
  }
  const p = parent.bounds;
  if (p.width <= 0 || p.height <= 0) return 0;
  const past = Math.max(p.x - b.x, right(b) - right(p), p.y - b.y, bottom(b) - bottom(p));
  return past > CLIP_TOLERANCE ? past : 0;
}

/**
 * Compares each larger-text snapshot with the default one: text that does not grow (one
 * screen-level finding when most of it does not, else one per text), text truncated with an
 * ellipsis only at the larger size, and text that runs past its container or the screen (unless
 * it already did at the default size). At most one finding per text node per snapshot
 * (truncation, then clipping, then no growth). Findings are reported on the larger snapshot.
 */
export function textScalingCheck(ctx: ScreenContext): Finding[] {
  const base = ctx.capture.default;
  const baseTexts = walk(base.root).filter((n) => isScalingText(n) && n.bounds.height > 0);
  const baseParents = parentsOf(base.root);
  const out: Finding[] = [];
  for (const snap of ctx.capture.fontScaled) {
    if (snap.fontScale <= 1) continue;
    const texts = walk(snap.root).filter(isScalingText);
    const parents = parentsOf(snap.root);
    const pairs = matchTextNodes(baseTexts, texts);
    const baseOf = new Map(pairs.map((p) => [p.scaled, p.base]));
    const pct = `${Math.round(snap.fontScale * 100)}%`;

    const notGrown =
      snap.fontScale >= NO_GROWTH_MIN_SCALE
        ? pairs.filter((p) => p.scaled.bounds.height / p.base.bounds.height < GROWTH_MIN)
        : [];
    const screenLevel =
      pairs.length >= SCREEN_MIN_MATCHED && notGrown.length / pairs.length >= SCREEN_SHARE;
    if (screenLevel) {
      out.push(
        nativeFinding(ctx, {
          rule: textScalingRule,
          snapshot: snap,
          message: NO_GROWTH_MESSAGE,
          confidence: 0.8,
          evidence: {
            data: { fontScale: snap.fontScale, matched: pairs.length, notGrown: notGrown.length },
          },
        }),
      );
    }
    const notGrownNodes = new Set<NativeNode>(screenLevel ? [] : notGrown.map((p) => p.scaled));

    for (const node of texts) {
      const original = baseOf.get(node);
      if (original && endsWithEllipsis(node.text) && !endsWithEllipsis(original.text)) {
        out.push(
          nativeFinding(ctx, {
            rule: textScalingRule,
            snapshot: snap,
            node,
            message: `At ${pct} text size this text is cut off and ends with an ellipsis, so part of it can't be read.`,
            confidence: 0.75,
            evidence: { data: { fontScale: snap.fontScale, defaultText: original.text } },
          }),
        );
        continue;
      }
      const overflow = overflowOf(node, snap, parents);
      const alreadyClipped = original ? overflowOf(original, base, baseParents) > 0 : false;
      if (overflow > 0 && !alreadyClipped) {
        out.push(
          nativeFinding(ctx, {
            rule: textScalingRule,
            snapshot: snap,
            node,
            message: `At ${pct} text size this text no longer fits its container or the screen, so it is cut off or overlaps other content.`,
            confidence: 0.7,
            evidence: { data: { fontScale: snap.fontScale, overflow: round(overflow, 2) } },
          }),
        );
        continue;
      }
      if (original && notGrownNodes.has(node)) {
        out.push(
          nativeFinding(ctx, {
            rule: textScalingRule,
            snapshot: snap,
            node,
            message: `This text does not get larger when the user picks a larger text size (${pct}).`,
            confidence: 0.7,
            evidence: {
              data: {
                fontScale: snap.fontScale,
                defaultHeight: round(original.bounds.height, 2),
                scaledHeight: round(node.bounds.height, 2),
              },
            },
          }),
        );
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Orientation (1.3.4)
// ---------------------------------------------------------------------------------------------

export const ORIENTATION_QUESTION =
  'Is portrait-only essential for this screen (for example a bank check deposit)?';

/**
 * After the device was asked to rotate, the screen stayed in portrait (the platform reports
 * portrait, or the app still draws a screen taller than wide). Whether portrait is essential
 * needs a person, so this is needs-review, reported on the landscape snapshot.
 */
export function orientationLockCheck(ctx: ScreenContext): Finding[] {
  const landscape = ctx.capture.landscape;
  if (!landscape) return [];
  const { width, height } = landscape.screen;
  if (landscape.orientation !== 'portrait' && width >= height) return [];
  return [
    nativeFinding(ctx, {
      rule: orientationLockRule,
      snapshot: landscape,
      message:
        'The screen stays in portrait when the device is turned to landscape. People with a device mounted in landscape, for example on a wheelchair, cannot use it.',
      confidence: 0.6,
      question: ORIENTATION_QUESTION,
      evidence: { data: { orientation: landscape.orientation, width, height } },
    }),
  ];
}

/** The visual checks the native engine runs. */
export const visualChecks: NativeCheck[] = [
  targetSizeCheck,
  contrastCheck,
  textScalingCheck,
  orientationLockCheck,
];
