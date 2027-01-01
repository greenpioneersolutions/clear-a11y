/**
 * SC 2.5.8 fix check (#207 lead 4): which CSS rule sets a small target's size, the smallest fix
 * (a minimum size of 24px, or more space from the neighbor its 24px circle touches), and what the
 * page looks like when that fix is tried. Pure: `targets.ts` reads the styles, applies the fix in
 * the page for a moment and hands the measured boxes here. The result is evidence and a better
 * fix text; it never changes a finding's tier.
 */
import { analyzeTargetSize, clickBox, type TargetSizeInput } from '../rules/target-size.js';
import type { DeclaredValue } from './clip-cause.js';
import { customProperty, describeSource } from './contrast-fix.js';
import { intersection, spacingConflict, TARGET_MIN, type Box } from './geometry.js';
import {
  winningDeclarations,
  type CssPropertyLike,
  type MatchedStylesLike,
  type SheetInfo,
} from './matched-styles.js';
import type { TargetFixFacts } from './probe.js';

/** Properties that set a box's width or height, in the order a fix names them. */
export const TARGET_SIZE_PROPERTIES = [
  'width',
  'height',
  'inline-size',
  'block-size',
  'max-width',
  'max-height',
  'max-inline-size',
  'max-block-size',
  'min-width',
  'min-height',
  'padding',
  'padding-inline',
  'padding-block',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
] as const;

/** What sets the size of a box with no width, height or padding of its own: its text. */
const TEXT_SIZE_PROPERTIES = ['font-size', 'line-height'] as const;

/** The author declaration that sets part of a target's size. */
export interface SizeRule extends DeclaredValue {
  property: string;
  /** The custom property the value comes from (`--chip-icon` in `var(--chip-icon)`). */
  customProperty?: string;
}

/** Most declarations a finding names. */
const MAX_RULES = 4;

/**
 * Pure: the styles with, in each rule (and the style attribute) that has declarations as written
 * (with a source range), only those. CDP lists a shorthand such as `padding: 0` as written and
 * again as its longhands (`padding-top: 0px`...) without a range; a fix names what the author
 * wrote.
 */
function asWritten(matched: MatchedStylesLike): MatchedStylesLike {
  const keep = <S extends { cssProperties: CssPropertyLike[] }>(style: S): S => {
    const written = style.cssProperties.filter((p) => p.range);
    return written.length ? { ...style, cssProperties: written } : style;
  };
  return {
    ...matched,
    ...(matched.matchedCSSRules
      ? {
          matchedCSSRules: matched.matchedCSSRules.map((m) => ({
            ...m,
            rule: { ...m.rule, style: keep(m.rule.style) },
          })),
        }
      : {}),
    ...(matched.inlineStyle ? { inlineStyle: keep(matched.inlineStyle) } : {}),
  };
}

/**
 * Pure: the author declarations that win the cascade for the target's width, height and padding
 * (reusing `winningDeclarations`, the lookup the reflow and text-resize fixes use), in
 * `TARGET_SIZE_PROPERTIES` order, with the custom property each value comes from. When none is
 * set, the font size and line height that size its text. Browser rules are left out.
 */
export function sizeRules(
  matched: MatchedStylesLike,
  sheets: ReadonlyMap<string, SheetInfo>,
): SizeRule[] {
  const name = (won: Partial<Record<string, DeclaredValue>>, props: readonly string[]) =>
    props.flatMap((property) => {
      const d = won[property];
      if (!d) return [];
      const token = customProperty(d.value);
      return [{ property, ...d, ...(token ? { customProperty: token } : {}) }];
    });
  const styles = asWritten(matched);
  const box = name(winningDeclarations(styles, sheets, TARGET_SIZE_PROPERTIES), [
    ...TARGET_SIZE_PROPERTIES,
  ]);
  if (box.length) return box.slice(0, MAX_RULES);
  return name(winningDeclarations(styles, sheets, TEXT_SIZE_PROPERTIES), [...TEXT_SIZE_PROPERTIES]);
}

/** A fix to try in the page: declarations set on the target's style attribute. */
export interface TargetFixPlan {
  declarations: [string, string][];
  /** The same as CSS text: `min-width: 24px; min-height: 24px`. */
  css: string;
}

const px = (n: number): string => `${Math.round(n * 100) / 100}px`;

/**
 * Pure: the smallest change that makes the target's box at least 24 by 24 CSS px: `min-width`
 * and `min-height` on the axes that are short. A minimum size wins over `width`, `height` and
 * `max-*`, so it works whatever rule sets the size now. With `box-sizing: content-box` the
 * minimum leaves out the padding and border, so the border box is 24px. A non-replaced inline
 * box ignores a minimum size, so it gets `display: inline-block` too. Undefined when the box is
 * already big enough.
 */
export function planTargetGrow(box: Box, facts: TargetFixFacts): TargetFixPlan | undefined {
  const declarations: [string, string][] = [];
  if (facts.display === 'inline' && !facts.replaced) declarations.push(['display', 'inline-block']);
  const content = facts.boxSizing === 'content-box';
  if (box.width < TARGET_MIN - 0.01)
    declarations.push(['min-width', px(Math.max(0, TARGET_MIN - (content ? facts.padX : 0)))]);
  if (box.height < TARGET_MIN - 0.01)
    declarations.push(['min-height', px(Math.max(0, TARGET_MIN - (content ? facts.padY : 0)))]);
  if (!declarations.some(([p]) => p.startsWith('min-'))) return undefined;
  return { declarations, css: declarations.map(([p, v]) => `${p}: ${v}`).join('; ') };
}

/** Moving a target this far, at most, is tried for the spacing fix (CSS px). */
const MAX_SHIFT = 48;

/** How far to move a small target away from a neighbor for the 24px circles to clear it. */
export interface SpacingShift {
  dx: number;
  dy: number;
  /** The distance, in whole CSS px. */
  px: number;
  axis: 'x' | 'y';
}

/**
 * Pure (Understanding 2.5.8, spacing exception): how many whole CSS px the undersized target must
 * move away from `neighbor` so that a 24px circle centered on it no longer intersects the
 * neighbor's box, nor (for an undersized neighbor) the neighbor's circle. It moves along the axis
 * on which the two are further apart (a row of icons moves sideways). Undefined when already
 * clear, or when no move up to 48px clears it.
 */
export function spacingShift(
  target: Box,
  neighbor: { box: Box; undersized: boolean },
): SpacingShift | undefined {
  if (spacingConflict(target, [neighbor]) < 0) return undefined;
  const dx = target.x + target.width / 2 - (neighbor.box.x + neighbor.box.width / 2);
  const dy = target.y + target.height / 2 - (neighbor.box.y + neighbor.box.height / 2);
  const axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
  const sign = (axis === 'x' ? dx : dy) >= 0 ? 1 : -1;
  for (let d = 1; d <= MAX_SHIFT; d++) {
    const move = { dx: axis === 'x' ? sign * d : 0, dy: axis === 'y' ? sign * d : 0 };
    const moved = { ...target, x: target.x + move.dx, y: target.y + move.dy };
    if (spacingConflict(moved, [neighbor]) < 0) return { ...move, px: d, axis };
  }
  return undefined;
}

/** What the page measured with a fix applied. */
export interface TrialResult {
  /** The target's own box with the fix. */
  box: Box;
  /** The target no longer fails: big enough, or clear of its neighbors. */
  clears: boolean;
  /** Ids of targets whose box the target's box now overlaps. */
  overlaps: number[];
  /** Ids of other targets that passed before and fail with the fix (they moved, or it grew). */
  newFailures: number[];
}

/** Boxes that share less than this (CSS px) in either direction only touch. */
const OVERLAP_MIN = 0.5;

const union = (a: Box, b: Box): Box => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
};

/**
 * Pure: judges a fix tried on target `id` from the boxes measured with it applied (`after`, by
 * id; a target missing there kept its box). Every target is analyzed again as
 * `analyzeTargetSize` does. The target itself is judged by its own box (a hit area measured
 * before may not hold); a measured hit area of another target moves with its box. `before` is
 * the set of targets that failed without the fix.
 */
export function judgeTrial<T extends TargetSizeInput>(
  targets: readonly T[],
  id: number,
  after: ReadonlyMap<number, Box>,
  before: ReadonlySet<number>,
): TrialResult | undefined {
  const self = targets.find((t) => t.id === id);
  const box = after.get(id);
  if (!self || !box) return undefined;
  const moved: TargetSizeInput[] = targets.map((t) => {
    const nb = after.get(t.id) ?? t.box;
    if (t.id === id) {
      const own: TargetSizeInput = { ...t, box: nb };
      delete own.hitBox;
      return own;
    }
    if (!t.hitBox) return { ...t, box: nb };
    const hit = {
      ...t.hitBox,
      x: t.hitBox.x + nb.x - t.box.x,
      y: t.hitBox.y + nb.y - t.box.y,
    };
    return { ...t, box: nb, hitBox: union(hit, nb) };
  });
  const result = analyzeTargetSize(moved);
  const failing = new Set(result.failures.map((f) => f.id));
  const overlaps = moved
    .filter((o) => {
      if (o.id === id || self.ancestors.includes(o.id) || o.ancestors.includes(id)) return false;
      const i = intersection(box, clickBox(o));
      return i.width > OVERLAP_MIN && i.height > OVERLAP_MIN;
    })
    .map((o) => o.id);
  return {
    box,
    clears: !failing.has(id),
    overlaps,
    newFailures: [...failing].filter((f) => f !== id && !before.has(f)),
  };
}

/** A tried fix, with other targets named by selector, for the finding's fix text and evidence. */
export interface TrialReport {
  width: number;
  height: number;
  clears: boolean;
  overlaps: string[];
  newFailures: string[];
}

export interface TargetSizeFixInput {
  /** The size fix, when the target is short on an axis. */
  grow?: TargetFixPlan;
  /** What the page measured with `grow` applied; undefined when it couldn't be tried. */
  growCheck?: TrialReport;
  /** The spacing fix: this far from `neighbor`. */
  spacing?: { px: number; neighbor: string; check?: TrialReport };
  /** The author declarations that set the size now. */
  rules: readonly SizeRule[];
}

const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
const list = (names: readonly string[]): string => {
  const shown = names.slice(0, 3).map((n) => cut(n, 80));
  const more = names.length > 3 ? ` and ${names.length - 3} more` : '';
  return shown.join(', ') + more;
};
const size = (r: TrialReport): string => `${r.width} x ${r.height} CSS px`;

/**
 * Pure: "`.chip-remove { width: var(--chip-icon); height: var(--chip-icon) }` in chips.css line
 * 44": the size rules grouped by selector and style sheet, each group with the file and line of
 * its first declaration.
 */
export function describeSizeRules(rules: readonly SizeRule[]): string {
  const groups = new Map<string, SizeRule[]>();
  for (const r of rules) {
    const key = `${r.selector}\u0000${r.sheet?.url ?? r.source ?? ''}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const parts = [...groups.values()].map((g) => {
    const first = g[0] as SizeRule;
    if (g.length === 1) return describeSource(first);
    const body = g
      .map((r) => `${r.property}: ${cut(r.value, 60)}${r.important ? ' !important' : ''}`)
      .join('; ');
    if (first.selector === 'style attribute') return `the element's style attribute (\`${body}\`)`;
    return `\`${cut(first.selector, 120)} { ${body} }\`${first.source ? ` in ${first.source}` : ''}`;
  });
  return parts.join(' and ');
}

/**
 * Pure (#207 lead 4): the fix text of a target-size finding. It names the smallest size fix, the
 * CSS rule (and custom property) that sets the size now, what the page measured when the fix was
 * tried (whether it overlapped another target or made one fail), and the spacing fix when growing
 * in place overlaps or doesn't clear. Never claims the page will conform: the measurement is for
 * this target at this viewport only.
 */
export function targetSizeFix(input: TargetSizeFixInput): string {
  const { grow, growCheck, spacing, rules } = input;
  const parts: string[] = [];
  if (grow) {
    const bordered = grow.declarations.some(
      ([p, v]) => p.startsWith('min-') && v !== `${TARGET_MIN}px`,
    );
    parts.push(
      `Make the target at least 24 x 24 CSS px: add \`${grow.css}\`${bordered ? ' (its padding and border make up the rest of 24px)' : ''}${rules.length ? ' to the rule that sets its size' : ''}, or padding that grows it as much.`,
    );
  }
  if (rules.length) {
    const token = rules.find((r) => r.customProperty)?.customProperty;
    parts.push(
      `Its size is set by ${describeSizeRules(rules)}.${token ? ` The value comes from the custom property ${token}: change the token if every target that uses it can be 24px, or set the minimum size in this rule.` : ''}`,
    );
  }
  if (grow && growCheck) {
    if (!growCheck.clears)
      parts.push(
        `Tried in the page, that change left the target at ${size(growCheck)} and the spacing test still fails: something else (its container, or a rule on its parent) limits its size.`,
      );
    else if (growCheck.overlaps.length)
      parts.push(
        `Tried in the page, that change made the target ${size(growCheck)} but it then overlapped ${list(growCheck.overlaps)}, so growing it where it is placed is not enough: move the targets apart too.`,
      );
    else
      parts.push(
        `Tried in the page, that change made the target ${size(growCheck)} and it overlapped no other target.`,
      );
    if (growCheck.newFailures.length)
      parts.push(
        `It also brought ${list(growCheck.newFailures)} close enough to fail the spacing test.`,
      );
  }
  if (spacing) {
    parts.push(
      `${grow ? 'Or keep' : 'Keep'} the target this size and leave ${spacing.px}px more space between it and ${cut(spacing.neighbor, 80)} (with margin or a gap), so a 24px circle centered on it stays clear of that target and its circle.`,
    );
    const c = spacing.check;
    if (c) {
      if (!c.clears)
        parts.push(
          `Tried in the page by moving it ${spacing.px}px, it still failed the spacing test against another target.`,
        );
      else if (c.overlaps.length)
        parts.push(
          `Tried in the page by moving it ${spacing.px}px, it cleared the spacing test but overlapped ${list(c.overlaps)}.`,
        );
      else
        parts.push(
          `Tried in the page by moving it ${spacing.px}px, it cleared the spacing test and overlapped no other target.`,
        );
    }
  }
  return parts.join(' ');
}

/** True when the grow fix needs the spacing fix too: it overlaps, or it didn't clear. */
export const needsSpacing = (check: TrialResult | undefined): boolean =>
  !check || !check.clears || check.overlaps.length > 0;
