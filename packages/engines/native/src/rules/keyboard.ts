import type { Finding, FocusStop, Rect, RuleMeta } from '@clear-a11y/core';
import {
  decodePng,
  imageDifference,
  nativeSelector,
  walk,
  type KeyboardStop,
  type KeyboardWalk,
  type NativeNode,
  type ScreenContext,
} from '@clear-a11y/device';
import type { NativeCheck } from '../lib/check.js';
import { ENGINE_NAME } from '../lib/engine-name.js';
import { nativeFinding } from '../lib/finding.js';

/**
 * Native keyboard rules (Android, external keyboard). They read `capture.keyboard`: the stops of
 * a Tab walk on a hardware keyboard. iOS keyboard walks are not captured, so these rules report
 * nothing without a walk. Labels and ids are page content: data only.
 */

export const keyboardUnreachable: RuleMeta = {
  id: 'native/keyboard-unreachable',
  engine: ENGINE_NAME,
  wcag: ['2.1.1'],
  tier: 'likely',
  title: 'Control not reachable with a keyboard',
  description:
    'A control on the screen never receives focus when you press Tab on a hardware keyboard. People who use a keyboard, switch access or other keyboard-like input cannot reach it.',
  fix: 'Make every control keyboard-focusable. In React Native, do not set focusable={false} on a Pressable or Touchable that people need to use; on Android views keep android:focusable="true" on clickable views.',
};

export const keyboardTrap: RuleMeta = {
  id: 'native/keyboard-trap',
  engine: ENGINE_NAME,
  wcag: ['2.1.2'],
  tier: 'likely',
  title: 'Keyboard focus stuck on one control',
  description:
    'Pressing Tab again and again leaves keyboard focus on the same control while the screen has other controls. Keyboard and switch users cannot move on.',
  fix: 'Let Tab move focus to the next control. Do not swallow the Tab key in a key handler (onKeyDown, dispatchKeyEvent) and do not call requestFocus() again when the control loses focus.',
};

export const focusOrder: RuleMeta = {
  id: 'native/focus-order',
  engine: ENGINE_NAME,
  wcag: ['2.4.3'],
  tier: 'needs-review',
  title: 'Keyboard focus jumps back up the screen',
  description:
    'Pressing Tab moves keyboard focus to a control clearly above the previous one, against the reading order. The order may confuse keyboard users, or it may be intended, so a person decides.',
  fix: 'Put controls in the view tree in the order people read them, top to bottom. Avoid absolute positioning that draws a control somewhere other than its place in the tree, and only override the order (android:nextFocusForward) when the result reads naturally.',
};

export const focusVisible: RuleMeta = {
  id: 'native/focus-visible',
  engine: ENGINE_NAME,
  wcag: ['2.4.7'],
  tier: 'likely',
  title: 'Keyboard focus not visible',
  description:
    'Nothing on screen changes when a control receives keyboard focus. Sighted keyboard users cannot tell which control is focused.',
  fix: 'Give focused controls a visible style such as a border, outline or background change. In React Native, track onFocus and onBlur and change the style; on Android use a state-list drawable with android:state_focused.',
};

/** Native keyboard rules. */
export const keyboardRules: RuleMeta[] = [
  keyboardUnreachable,
  keyboardTrap,
  focusOrder,
  focusVisible,
];

/** Bounds closer than this (points, on every edge) belong to the same element. */
export const BOUNDS_TOLERANCE = 2;
/** Consecutive stops on one node that count as a keyboard trap. */
export const TRAP_STOPS = 5;
/** How far (points) a stop's bottom must be above the previous stop's top to be a backward jump. */
export const BACKWARD_MARGIN = 8;
/** Most focus-order findings per screen. */
export const MAX_FOCUS_ORDER = 5;
/** Below this fraction of changed pixels, focus made no visible change. */
export const FOCUS_CHANGE_MIN = 0.01;

/** True when every edge of `a` is within `tolerance` points of the same edge of `b`. */
export function boundsClose(a: Rect, b: Rect, tolerance = BOUNDS_TOLERANCE): boolean {
  return (
    Math.abs(a.x - b.x) <= tolerance &&
    Math.abs(a.y - b.y) <= tolerance &&
    Math.abs(a.x + a.width - (b.x + b.width)) <= tolerance &&
    Math.abs(a.y + a.height - (b.y + b.height)) <= tolerance
  );
}

/** Two nodes may be the same element: they don't carry different developer ids. */
const idsCompatible = (a: NativeNode, b: NativeNode): boolean => !a.id || !b.id || a.id === b.id;

/**
 * The node of `candidates` (usually the default snapshot) that `n` (a walk stop) is: by developer
 * id, else by tree path, else by bounds within 2pt. When several candidates share the id (list
 * rows), the one with the same path or bounds wins. Path and bounds never match a node that has
 * a different id.
 */
export function matchNode(
  n: NativeNode,
  candidates: readonly NativeNode[],
): NativeNode | undefined {
  if (n.id) {
    const byId = candidates.filter((c) => c.id === n.id);
    if (byId.length === 1) return byId[0];
    if (byId.length > 1)
      return (
        byId.find((c) => c.path === n.path) ??
        byId.find((c) => boundsClose(c.bounds, n.bounds)) ??
        byId[0]
      );
  }
  return (
    candidates.find((c) => c.path === n.path && idsCompatible(c, n)) ??
    candidates.find((c) => boundsClose(c.bounds, n.bounds) && idsCompatible(c, n))
  );
}

/** Two walk stops are on the same element: the same id (or both none), and the same path or bounds. */
export function isSameNode(a: NativeNode, b: NativeNode): boolean {
  if (a.id !== b.id) return false;
  return a.path === b.path || boundsClose(a.bounds, b.bounds);
}

/** `inner` is a descendant of `outer` in the same tree. */
const isInside = (inner: NativeNode, outer: NativeNode): boolean =>
  inner.path.startsWith(`${outer.path}/`);

/** A control a keyboard user must be able to reach: exposed, actionable, on screen and enabled. */
export function isKeyboardControl(n: NativeNode): boolean {
  return n.accessible && n.actionable && n.visible && n.enabled;
}

/** `next` is clearly above `prev` (its bottom at least `margin` above prev's top) and overlaps it horizontally. */
export function isBackwardJump(prev: Rect, next: Rect, margin = BACKWARD_MARGIN): boolean {
  const above = next.y + next.height <= prev.y - margin;
  const overlap = next.x < prev.x + prev.width && prev.x < next.x + next.width;
  return above && overlap;
}

/** "the button "Save"" / "a button": how people know a control. The name is quoted data. */
function described(n: NativeNode, capital = false): string {
  const role = n.role === 'none' ? 'control' : n.role;
  const name = n.label || n.text || n.id;
  const text = name ? `the ${role} ${JSON.stringify(name)}` : `a ${role} without a name`;
  return capital ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

function focusStop(s: KeyboardStop, n: NativeNode, backward = false): FocusStop {
  return {
    index: s.index,
    selector: nativeSelector(n),
    ...(n.label ? { name: n.label } : {}),
    role: n.role,
    rect: n.bounds,
    ...(backward ? { backward } : {}),
  };
}

/** The walk's stops where something had keyboard focus, with the focused node. */
function focusedStops(w: KeyboardWalk): { stop: KeyboardStop; node: NativeNode }[] {
  return w.stops.flatMap((s) => (s.node ? [{ stop: s, node: s.node }] : []));
}

/** native/keyboard-unreachable */
export function checkKeyboardUnreachable(ctx: ScreenContext): Finding[] {
  const w = ctx.capture.keyboard;
  if (!w || w.stops.length === 0) return [];
  const snapshot = ctx.capture.default;
  const nodes = walk(snapshot.root);
  const controls = nodes.filter(isKeyboardControl);
  // A screen without controls has nothing a keyboard user must reach.
  if (controls.length === 0) return [];
  const focused = focusedStops(w);
  if (focused.length === 0) {
    return [
      nativeFinding(ctx, {
        rule: keyboardUnreachable,
        snapshot,
        message: 'No control on this screen receives keyboard focus.',
        confidence: 0.7,
        evidence: {
          data: { tabPresses: w.stops.length, controls: controls.map((c) => nativeSelector(c)) },
        },
      }),
    ];
  }
  // A walk that stopped at the press limit proves nothing about the controls it didn't get to.
  if (!w.cycled) return [];
  const reached = focused.map((f) => matchNode(f.node, nodes) ?? f.node);
  // Focus on a control's own child (a focusable view inside a clickable row) reaches it too.
  const wasReached = (c: NativeNode): boolean => reached.some((r) => r === c || isInside(r, c));
  return controls
    .filter((c) => !wasReached(c))
    .map((c) =>
      nativeFinding(ctx, {
        rule: keyboardUnreachable,
        snapshot,
        node: c,
        message: `${described(c, true)} never receives focus when you press Tab on a hardware keyboard, so keyboard and switch users cannot reach it.`,
        confidence: 0.8,
        evidence: {
          focusPath: focused.map((f) => focusStop(f.stop, f.node)),
          data: { tabPresses: w.stops.length, cycled: true },
        },
      }),
    );
}

/** native/keyboard-trap */
export function checkKeyboardTrap(ctx: ScreenContext): Finding[] {
  const w = ctx.capture.keyboard;
  if (!w) return [];
  const snapshot = ctx.capture.default;
  const nodes = walk(snapshot.root);
  const out: Finding[] = [];
  const reported: NativeNode[] = [];
  let run: NativeNode | undefined;
  let length = 0;
  for (const s of w.stops) {
    const current = s.node;
    if (!current) {
      run = undefined;
      length = 0;
      continue;
    }
    if (run && isSameNode(run, current)) length += 1;
    else {
      run = current;
      length = 1;
    }
    if (length !== TRAP_STOPS || reported.some((r) => isSameNode(r, current))) continue;
    const trapped = matchNode(current, nodes) ?? current;
    // Focus staying on the only control is not a trap: there is nowhere else to go.
    const others = nodes.filter(
      (n) =>
        n.actionable &&
        n.visible &&
        n.enabled &&
        n !== trapped &&
        !isSameNode(n, trapped) &&
        !isInside(n, trapped) &&
        !isInside(trapped, n),
    );
    if (others.length === 0) continue;
    reported.push(current);
    out.push(
      nativeFinding(ctx, {
        rule: keyboardTrap,
        snapshot,
        node: trapped,
        message: `Keyboard focus stays on ${described(trapped)} for ${TRAP_STOPS} Tab presses in a row while the screen has other controls, so keyboard users cannot move on.`,
        confidence: 0.85,
        evidence: {
          data: { consecutiveStops: TRAP_STOPS, firstStop: s.index - TRAP_STOPS + 1 },
        },
      }),
    );
  }
  return out;
}

/** native/focus-order */
export function checkFocusOrder(ctx: ScreenContext): Finding[] {
  const w = ctx.capture.keyboard;
  if (!w) return [];
  const snapshot = ctx.capture.default;
  const nodes = walk(snapshot.root);
  const first = w.stops.find((s) => s.node)?.node;
  const out: Finding[] = [];
  const reported: NativeNode[] = [];
  for (let i = 1; i < w.stops.length && out.length < MAX_FOCUS_ORDER; i++) {
    const prevStop = w.stops[i - 1];
    const nextStop = w.stops[i];
    const prev = prevStop?.node;
    const next = nextStop?.node;
    if (!prevStop || !nextStop || !prev || !next || isSameNode(prev, next)) continue;
    // Coming back to the first stop is the wrap at the end of a cycle, not a jump.
    if (first && isSameNode(next, first)) continue;
    if (!isBackwardJump(prev.bounds, next.bounds)) continue;
    if (reported.some((r) => isSameNode(r, next))) continue;
    reported.push(next);
    const target = matchNode(next, nodes) ?? next;
    out.push(
      nativeFinding(ctx, {
        rule: focusOrder,
        snapshot,
        node: target,
        message: `Pressing Tab moves keyboard focus from ${described(prev)} up to ${described(next)}, which is drawn above it. Keyboard users may lose their place.`,
        confidence: 0.55,
        question: `After ${described(prev)}, Tab moves focus up to ${described(next)}. Is this focus order logical for this screen?`,
        evidence: {
          focusPath: [focusStop(prevStop, prev), focusStop(nextStop, next, true)],
        },
      }),
    );
  }
  return out;
}

/** Fraction (0..1) of pixels that differ between a focused and an unfocused PNG crop. */
export type CropDifference = (focused: Uint8Array, unfocused: Uint8Array) => number;

export const pngCropDifference: CropDifference = (focused, unfocused) =>
  imageDifference(decodePng(focused), decodePng(unfocused));

/** native/focus-visible. `difference` is a test seam; it defaults to a pixel comparison. */
export async function checkFocusVisible(
  ctx: ScreenContext,
  difference: CropDifference = pngCropDifference,
): Promise<Finding[]> {
  const w = ctx.capture.keyboard;
  if (!w) return [];
  const snapshot = ctx.capture.default;
  const nodes = walk(snapshot.root);
  const out: Finding[] = [];
  const reported: NativeNode[] = [];
  for (const s of w.stops) {
    const n = s.node;
    if (!n || !s.focusedCrop || !s.unfocusedCrop) continue;
    // Text fields show a caret and the on-screen keyboard instead of a focus style.
    if (n.role === 'textfield') continue;
    if (reported.some((r) => isSameNode(r, n))) continue;
    let changed: number;
    try {
      changed = difference(s.focusedCrop, s.unfocusedCrop);
    } catch (error) {
      ctx.log.debug(
        `native/focus-visible: could not compare the crops of Tab stop ${s.index}: ${(error as Error).message}`,
      );
      continue;
    }
    if (changed >= FOCUS_CHANGE_MIN) continue;
    reported.push(n);
    const target = matchNode(n, nodes) ?? n;
    const finding = nativeFinding(ctx, {
      rule: focusVisible,
      snapshot,
      node: target,
      message: `${described(target, true)} looks the same with and without keyboard focus, so sighted keyboard users cannot see where focus is.`,
      confidence: 0.8,
      evidence: { data: { changedPixels: changed, tabStop: s.index } },
    });
    let screenshot: string | undefined;
    try {
      screenshot = await ctx.artifacts.save(`focus-visible-${finding.id}`, s.focusedCrop, 'png');
    } catch (error) {
      ctx.log.debug(
        `native/focus-visible: could not save the focused crop: ${(error as Error).message}`,
      );
    }
    out.push(screenshot ? { ...finding, evidence: { ...finding.evidence, screenshot } } : finding);
  }
  return out;
}

export const keyboardChecks: NativeCheck[] = [
  checkKeyboardUnreachable,
  checkKeyboardTrap,
  checkFocusOrder,
  (ctx) => checkFocusVisible(ctx),
];
