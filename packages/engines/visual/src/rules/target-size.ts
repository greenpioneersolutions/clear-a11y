import type { RuleMeta, Tier } from '@clear-a11y/core';
import { isUndersized, spacingConflict, TARGET_MIN, type Box } from '../lib/geometry.js';

export const targetSizeRule: RuleMeta = {
  id: 'visual/target-size',
  engine: 'engine-visual',
  wcag: ['2.5.8'],
  tier: 'violation',
  title: 'Target smaller than 24 by 24 CSS px without spacing',
  description:
    'A link, button or other control is smaller than 24 by 24 CSS px and too close to another control: a 24px circle centered on it touches a neighbor. People with tremors, limited dexterity or large fingers hit the wrong target.',
  fix: 'Make the target at least 24 by 24 CSS px (padding counts: min-width and min-height of 24px), or space small targets so 24px circles centered on them do not overlap each other or another target.',
};

export interface TargetSizeInput {
  id: number;
  /** The element's own box. */
  box: Box;
  /**
   * The area that takes the click, when it was measured (`hitBox`): the element's box grown by a
   * `::before`/`::after` hit area, a label or a padded descendant. Never smaller than `box`.
   */
  hitBox?: Box;
  /** Ids of targets that contain this one (never compared with each other). */
  ancestors: number[];
  /** SC exception that applies: inline in a sentence, or size set by the user agent. */
  exempt?: 'inline' | 'user-agent';
  /** Configured as having an equivalent, compliant control elsewhere on the page. */
  equivalent?: boolean;
  /**
   * False when the target is a plain link or button whose box is what the browser draws for its
   * text with no author styles (the page's CSS did not set its size). Undefined counts as true.
   */
  authorSized?: boolean;
  /** Absolute URL a link goes to (`a[href]`), for finding an equivalent control. */
  href?: string;
  /** Role (explicit or implied) and accessible name, for finding an equivalent control. */
  role?: string;
  name?: string;
  /**
   * Found only by a click listener of its own: not a link, button, form control or element with
   * a control role. A delegated or decorative listener doesn't prove the spot is clickable, so it
   * is `needs-review`, and it never makes a known target fail as its neighbor.
   */
  listenerOnly?: boolean;
  /**
   * A child with no listener of its own that a parent's click listener acts on (#562): `action`
   * when it carries an action attribute (`data-action`, `data-cmd`...), `cursor` when only a
   * pointer cursor its parent lacks (shared with a sibling) says so. Like `listenerOnly`, it is
   * unproven: it never makes a known target fail as its neighbor.
   */
  delegated?: 'action' | 'cursor';
}

/** Found by a listener (its own or its parent's) rather than by its tag or role. */
const unproven = (t: TargetSizeInput): boolean => !!t.listenerOnly || !!t.delegated;

/**
 * Why a failing target got its tier:
 * - `measured`: author CSS (or a custom control) set the size and no exception applies.
 * - `default-size`: a plain link or button at the browser's default size for its text.
 * - `equivalent-config`: listed in `visual.targetSizeEquivalent`.
 * - `equivalent-name`: another target that passes has the same role and accessible name.
 * - `listener-only`: found only by its click listener (no link, button or control role).
 * - `delegated-action`: a child with an action attribute that a parent's listener acts on.
 * - `delegated-cursor`: a child with only a pointer cursor that a parent's listener acts on.
 */
export type TargetSizeReason =
  | 'measured'
  | 'default-size'
  | 'equivalent-config'
  | 'equivalent-name'
  | 'listener-only'
  | 'delegated-action'
  | 'delegated-cursor';

export interface TargetSizeFailure {
  id: number;
  tier: Tier;
  reason: TargetSizeReason;
  /** The target the 24px circle touches. */
  neighbor?: number;
  /** For `equivalent-name`: the larger control with the same role and name. */
  equivalentTo?: number;
}

/** Why an undersized element was cleared (a verified pass, ADR 0003 and ADR 0034). */
export type TargetSizePassReason =
  'inline' | 'user-agent' | 'hit-area' | 'spacing' | 'equivalent-href';

export interface TargetSizePass {
  id: number;
  reason: TargetSizePassReason;
  /** For `equivalent-href`: the passing control that goes to the same address. */
  equivalentTo?: number;
}

export interface TargetSizeResult {
  failures: TargetSizeFailure[];
  /** Targets whose own box is under 24 by 24 CSS px but that meet 2.5.8 anyway. */
  passes: TargetSizePass[];
}

/** The box that takes the click: the measured hit area when there is one. */
export const clickBox = (t: TargetSizeInput): Box => t.hitBox ?? t.box;

/** Schemes that run or embed something instead of naming a place to go. */
const NOT_AN_ADDRESS = ['javascript:', 'data:', 'vbscript:'];

/**
 * Pure: an `href` that names a real address both controls go to. `#`, `#top`-style fragments on
 * the same page and `javascript:`, `data:` and `vbscript:` URLs say nothing about what a
 * script-driven control does.
 */
export function comparableHref(href: string | undefined): string | undefined {
  if (!href) return undefined;
  const h = href.trim();
  const lower = h.toLowerCase();
  if (!h || NOT_AN_ADDRESS.some((scheme) => lower.startsWith(scheme))) return undefined;
  // A bare fragment ("#", "#menu") is a same-page script hook more often than a link.
  if (h.startsWith('#')) return undefined;
  return h;
}

const normName = (s: string | undefined): string =>
  (s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Pure (SC 2.5.8 "equivalent" exception): a target that passes and does the same thing as `t`.
 * Same `href` is the same function (a link goes where its address says), so that clears `t`.
 * Same role and accessible name is a strong hint, but two buttons named alike can run different
 * scripts, so a person confirms it.
 */
export function findEquivalent(
  t: TargetSizeInput,
  passing: readonly TargetSizeInput[],
): { id: number; by: 'href' | 'name' } | undefined {
  const href = comparableHref(t.href);
  const related = (o: TargetSizeInput) =>
    o.id === t.id || t.ancestors.includes(o.id) || o.ancestors.includes(t.id);
  if (href) {
    const same = passing.find((o) => !related(o) && comparableHref(o.href) === href);
    if (same) return { id: same.id, by: 'href' };
  }
  const name = normName(t.name);
  if (name && t.role) {
    const same = passing.find((o) => !related(o) && o.role === t.role && normName(o.name) === name);
    if (same) return { id: same.id, by: 'name' };
  }
  return undefined;
}

/**
 * Pure: the tier of a target that fails the size and spacing tests, from who set its size.
 * Author CSS, a custom control and a label drawn as the control are `violation`. A plain link or
 * button the browser drew at its default size for its text is `needs-review`: the user-agent
 * exception ("determined by the user agent and not modified by the author") is debatable there.
 * An element found only by its click listener is `needs-review`: the listener may be delegation
 * or do nothing a person would call activating it. A child a parent's listener acts on (#562) is
 * `likely` when it carries an action attribute (a strong sign the page treats it as a
 * control of its own), and `needs-review` when only a pointer cursor says so. Neither is ever a
 * `violation`: no listener of its own proves the spot is a separate target.
 */
export function targetSizeTier(t: TargetSizeInput): { tier: Tier; reason: TargetSizeReason } {
  if (t.listenerOnly) return { tier: 'needs-review', reason: 'listener-only' };
  if (t.delegated === 'action') return { tier: 'likely', reason: 'delegated-action' };
  if (t.delegated === 'cursor') return { tier: 'needs-review', reason: 'delegated-cursor' };
  if (t.equivalent) return { tier: 'needs-review', reason: 'equivalent-config' };
  if (t.authorSized === false) return { tier: 'needs-review', reason: 'default-size' };
  return { tier: 'violation', reason: 'measured' };
}

/**
 * Pure analysis for visual/target-size (SC 2.5.8): undersized targets that fail the spacing
 * exception, and the undersized ones that are cleared (with the reason). Each target is measured
 * by the area that takes the click (`hitBox`) when known. Exempt targets still count as neighbors.
 * A target that fails but has an equivalent control (same `href`) is cleared; one with the same
 * role and name as a passing control becomes `needs-review` and names that control.
 * A listener-only or delegated target (`unproven`) is measured against every target, but is never
 * the neighbor that makes a known target fail, and never the passing control that clears or names
 * another.
 */
export function analyzeTargetSize(targets: readonly TargetSizeInput[]): TargetSizeResult {
  const failing: { t: TargetSizeInput; neighbor: number }[] = [];
  const passes: TargetSizePass[] = [];
  for (const t of targets) {
    if (!isUndersized(clickBox(t))) {
      if (isUndersized(t.box)) passes.push({ id: t.id, reason: 'hit-area' });
      continue;
    }
    if (t.exempt) {
      passes.push({ id: t.id, reason: t.exempt });
      continue;
    }
    const others = targets.filter(
      (o) =>
        o.id !== t.id &&
        !t.ancestors.includes(o.id) &&
        !o.ancestors.includes(t.id) &&
        (unproven(t) || !unproven(o)),
    );
    const hit = spacingConflict(
      clickBox(t),
      others.map((o) => ({ box: clickBox(o), undersized: !o.exempt && isUndersized(clickBox(o)) })),
    );
    if (hit < 0) {
      passes.push({ id: t.id, reason: 'spacing' });
      continue;
    }
    failing.push({ t, neighbor: others[hit]?.id ?? -1 });
  }
  const failed = new Set(failing.map((f) => f.t.id));
  const passing = targets.filter((o) => !failed.has(o.id) && !o.exempt && !unproven(o));
  const failures: TargetSizeFailure[] = [];
  for (const { t, neighbor } of failing) {
    const eq = t.equivalent || unproven(t) ? undefined : findEquivalent(t, passing);
    if (eq?.by === 'href') {
      passes.push({ id: t.id, reason: 'equivalent-href', equivalentTo: eq.id });
      continue;
    }
    const base = { id: t.id, ...(neighbor >= 0 ? { neighbor } : {}) };
    if (eq) {
      failures.push({
        ...base,
        tier: 'needs-review',
        reason: 'equivalent-name',
        equivalentTo: eq.id,
      });
      continue;
    }
    failures.push({ ...base, ...targetSizeTier(t) });
  }
  return { failures, passes };
}

/** The failures of `analyzeTargetSize`. */
export function detectTargetSize(targets: readonly TargetSizeInput[]): TargetSizeFailure[] {
  return analyzeTargetSize(targets).failures;
}

/** One point tested with `document.elementFromPoint`, in page coordinates. */
export interface HitSample {
  x: number;
  y: number;
  /** The point lands on the target, one of its descendants or (checkbox, radio) its label. */
  hit: boolean;
}

/**
 * Share of the samples inside the hit box that must land on the target before the box is trusted.
 * A round hit area covers pi/4 (0.785) of its bounding box; a stray hit on a far label does not.
 */
export const HIT_COVERAGE = 0.75;

/**
 * Pure: the area that takes the click, from points sampled on a grid `step` px apart around the
 * target. It is the bounding box of the points that hit (grown by half a step on each side) joined
 * with the element's own box, kept only when the hits fill at least `HIT_COVERAGE` of that bounding
 * box.
 * Otherwise (nothing hit, or scattered hits) the element's own box is the answer: the measurement
 * never shrinks a target, so a covered or `pointer-events: none` target is judged by its box.
 */
export function hitBox(element: Box, samples: readonly HitSample[], step: number): Box {
  const hits = samples.filter((s) => s.hit);
  if (!hits.length) return element;
  const half = step / 2;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const s of hits) {
    x0 = Math.min(x0, s.x - half);
    y0 = Math.min(y0, s.y - half);
    x1 = Math.max(x1, s.x + half);
    y1 = Math.max(y1, s.y + half);
  }
  const inside = samples.filter((s) => s.x >= x0 && s.x <= x1 && s.y >= y0 && s.y <= y1);
  if (!inside.length || hits.length / inside.length < HIT_COVERAGE) return element;
  // Never smaller than the element itself.
  const x = Math.min(x0, element.x);
  const y = Math.min(y0, element.y);
  const right = Math.max(x1, element.x + element.width);
  const bottom = Math.max(y1, element.y + element.height);
  const grown = { x, y, width: right - x, height: bottom - y };
  // Within half a pixel of the element's own box: nothing extra takes the click.
  if (grown.width - element.width < 0.5 && grown.height - element.height < 0.5) return element;
  return grown;
}

/** How far around a small target the hit area is sampled (CSS px on each side). */
export const HIT_REACH = TARGET_MIN / 2 + 4;

export const TARGET_SIZE_EQUIVALENT_QUESTION =
  'Is there another control on this page, at least 24 by 24 CSS px, that does the same thing as this small target?';

export const TARGET_SIZE_DEFAULT_SIZE_QUESTION =
  "This plain link or button is drawn at the browser's default size for its text, and the page's CSS doesn't change that size. Did the page make it this small or this crowded some other way (its font, or packing targets together outside a sentence), so the user-agent exception of 2.5.8 doesn't apply?";

export const TARGET_SIZE_DELEGATED_QUESTION =
  'This element shows a pointer cursor and its parent has a click listener, but it has no listener, role or action attribute of its own, so nothing in the markup says it is a separate target. Does clicking or tapping it do something of its own, so it needs to be at least 24 by 24 CSS px or spaced from the targets around it?';

export const TARGET_SIZE_LISTENER_QUESTION =
  'This element has a click listener of its own but is not a link, button or form control, so nothing in the markup says it is a target. Does clicking or tapping it do something, so it needs to be at least 24 by 24 CSS px or spaced from the targets around it?';
