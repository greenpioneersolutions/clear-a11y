import type { ContrastCandidate } from './probe.js';

/**
 * How far the text-contrast pass may go past `visual.maxContrastCandidates` on a text-heavy page
 * while time is left: up to this many times the configured number (#188). The configured number
 * is always measured first, budget permitting.
 */
export const ADAPTIVE_FACTOR = 4;

/**
 * Share of the time left when the pass starts that measuring past the configured number may use,
 * and its ceiling in ms, so the checks after it (non-text contrast, resize, reflow, hover) keep
 * their time.
 */
export const ADAPTIVE_SHARE = 0.25;
export const ADAPTIVE_MAX_MS = 20_000;

/**
 * Share of the time left when the pass starts that measuring text axe-core asks about
 * (`candidateRank` 0) past the configured number may use (#574). Each such candidate left
 * unmeasured leaves a `static/color-contrast` question open, so it gets more room than the other
 * kinds: on BAD's ticket page the 83 candidates took about as long as `ADAPTIVE_SHARE` allowed,
 * and the last list item was measured in some runs and not in others. Half the time left keeps
 * the pass well clear of its limit there, and the checks after it keep the other half.
 */
export const SETTLE_SHARE = 0.5;

/**
 * Pure: the order kinds of candidates are measured in.
 * 0. Text whose background axe-core can't determine (an image, a gradient, an overlap): each is
 *    an open `static/color-contrast` question that a measured pass settles.
 * 1. Text no rules scanner measures: placeholders, `::before`/`::after` text, gradient text.
 * 2. Content that is only symbols (axe asks about these too, but they are measured against 3:1).
 */
export function candidateRank(c: Pick<ContrastCandidate, 'part' | 'symbols'>): 0 | 1 | 2 {
  if (c.symbols) return 2;
  return c.part ? 1 : 0;
}

/** A candidate to measure and the candidates whose colors are exactly the same (`copies`). */
export interface PlannedCandidate {
  candidate: ContrastCandidate;
  /**
   * Candidates with the same `sameAs` key: the same text color and opacity, the same solid
   * background set in CSS, the same size class and kind. Their contrast is the same as this one's,
   * so they take its verdict without being captured.
   */
  copies: ContrastCandidate[];
}

export interface ContrastPlan {
  /** In measuring order: one of each distinct color pair first, then the repeats. */
  order: PlannedCandidate[];
}

/**
 * Pure: the measuring order of a page view's candidates (#188, BAD's ticket page left 34 of 53
 * contrast questions open when 40 slots ran out in page order).
 * - Candidates with the same `sameAs` key are measured once: the first stands for the others.
 * - One candidate of each color pair (`pair`: the text color and what paints the background) comes
 *   first, so a page with forty cells in one style still reaches the heading in another; the
 *   repeats follow. Within each, the kinds go in `candidateRank` order, then page order.
 */
export function planContrast(candidates: readonly ContrastCandidate[]): ContrastPlan {
  const reps = new Map<string, PlannedCandidate>();
  const planned: { p: PlannedCandidate; index: number }[] = [];
  candidates.forEach((c, index) => {
    const rep = c.sameAs !== undefined ? reps.get(c.sameAs) : undefined;
    if (rep) {
      rep.copies.push(c);
      return;
    }
    const p: PlannedCandidate = { candidate: c, copies: [] };
    if (c.sameAs !== undefined) reps.set(c.sameAs, p);
    planned.push({ p, index });
  });
  const seen = new Set<string>();
  const keyed = planned.map(({ p, index }) => {
    const pairKey = `${candidateRank(p.candidate)}|${p.candidate.pair ?? `#${index}`}`;
    const repeat = seen.has(pairKey) ? 1 : 0;
    seen.add(pairKey);
    return { p, index, repeat, rank: candidateRank(p.candidate) };
  });
  keyed.sort((a, b) => a.repeat - b.repeat || a.rank - b.rank || a.index - b.index);
  return { order: keyed.map((k) => k.p) };
}

/** Until when the pass may measure past the configured number, by kind of candidate. */
export interface MeasureWindow {
  /** `visual.maxContrastCandidates`: always measured, the run's time budget permitting. */
  base: number;
  /** For text no rules scanner measures and symbols (`extraTimeUntil`). */
  extraUntil: number;
  /** For text axe-core asks about, which a measured pass settles (`settleTimeUntil`). */
  settleUntil: number;
}

/**
 * Pure: whether a candidate of `rank` (`candidateRank`) may be measured when `index` candidates
 * were measured before it. The first `base` always may: the run's time budget guards them. Past
 * them, up to `ADAPTIVE_FACTOR` times `base`, only while the pass is inside the time for its kind:
 * `settleUntil` for text axe-core asks about (rank 0), `extraUntil` for the rest.
 */
export function mayMeasure(index: number, rank: 0 | 1 | 2, now: number, w: MeasureWindow): boolean {
  if (index < w.base) return true;
  if (index >= w.base * ADAPTIVE_FACTOR) return false;
  return now < (rank === 0 ? w.settleUntil : w.extraUntil);
}

/**
 * Pure: whether nothing left in the plan can be measured any more, so the pass can stop: the
 * count is at its ceiling, or both windows are closed.
 */
export function measureWindowClosed(index: number, now: number, w: MeasureWindow): boolean {
  if (index < w.base) return false;
  return index >= w.base * ADAPTIVE_FACTOR || (now >= w.settleUntil && now >= w.extraUntil);
}

/** Pure: until when the pass may measure past `base`, given the time left when it starts. */
export function extraTimeUntil(start: number, timeLeftMs: number): number {
  return start + Math.max(0, Math.min(ADAPTIVE_MAX_MS, timeLeftMs * ADAPTIVE_SHARE));
}

/**
 * Pure: until when the pass may measure text axe-core asks about past `base` (#574): half the time
 * left when it starts. No ceiling in ms: `ADAPTIVE_FACTOR` caps the count.
 */
export function settleTimeUntil(start: number, timeLeftMs: number): number {
  return start + Math.max(0, timeLeftMs * SETTLE_SHARE);
}
