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

/**
 * Pure: whether the candidate at `index` (0-based, in plan order) may be measured. The first
 * `base` (`visual.maxContrastCandidates`) always may: the run's time budget guards them. Past
 * them, up to `ADAPTIVE_FACTOR` times `base`, only while the pass is inside its extra time
 * (`now < extraUntil`).
 */
export function mayMeasure(index: number, base: number, now: number, extraUntil: number): boolean {
  if (index < base) return true;
  return index < base * ADAPTIVE_FACTOR && now < extraUntil;
}

/** Pure: until when the pass may measure past `base`, given the time left when it starts. */
export function extraTimeUntil(start: number, timeLeftMs: number): number {
  return start + Math.max(0, Math.min(ADAPTIVE_MAX_MS, timeLeftMs * ADAPTIVE_SHARE));
}
