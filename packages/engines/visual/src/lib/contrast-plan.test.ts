import {
  ADAPTIVE_FACTOR,
  ADAPTIVE_MAX_MS,
  candidateRank,
  extraTimeUntil,
  type MeasureWindow,
  mayMeasure,
  measureWindowClosed,
  planContrast,
  SETTLE_SHARE,
  settleTimeUntil,
} from './contrast-plan.js';
import type { ContrastCandidate } from './probe.js';

const c = (id: number, more: Partial<ContrastCandidate> = {}): ContrastCandidate => ({
  id,
  selector: `#c${id}`,
  clip: { x: 0, y: 0, width: 10, height: 10 },
  color: 'rgb(255, 255, 255)',
  opacity: 1,
  fontSize: 16,
  fontWeight: 400,
  reason: 'background-image',
  text: `cell ${id}`,
  ...more,
});
const ids = (plan: ReturnType<typeof planContrast>) => plan.order.map((p) => p.candidate.id);

describe('candidateRank', () => {
  it('puts text axe asks about first, then text no scanner measures, then symbols', () => {
    expect(candidateRank(c(1))).toBe(0);
    expect(candidateRank(c(1, { part: 'placeholder' }))).toBe(1);
    expect(candidateRank(c(1, { part: 'gradient' }))).toBe(1);
    expect(candidateRank(c(1, { symbols: { alone: true } }))).toBe(2);
  });
});

describe('planContrast (#188)', () => {
  it('measures one candidate of each color pair before the repeats', () => {
    // Forty cells in one style, then a heading in another: the heading is not left to the end.
    const cells = Array.from({ length: 40 }, (_, i) => c(i + 1, { pair: 'white|7' }));
    const heading = c(99, { pair: 'yellow|7' });
    const order = ids(planContrast([...cells, heading]));
    expect(order.slice(0, 2)).toEqual([1, 99]);
    expect(order).toHaveLength(41);
  });

  it('orders the kinds within the distinct pairs and within the repeats', () => {
    const order = ids(
      planContrast([
        c(1, { symbols: { alone: true }, pair: 'a' }),
        c(2, { part: 'placeholder', pair: 'b' }),
        c(3, { pair: 'c' }),
        c(4, { pair: 'c' }),
        c(5, { part: 'placeholder', pair: 'b' }),
      ]),
    );
    expect(order).toEqual([3, 2, 1, 4, 5]);
  });

  it('measures candidates with the same colors over the same solid background once', () => {
    const plan = planContrast([
      c(1, { part: 'placeholder', sameAs: 'k' }),
      c(2, { part: 'placeholder', sameAs: 'k' }),
      c(3, { part: 'placeholder', sameAs: 'other' }),
      c(4, { part: 'placeholder', sameAs: 'k' }),
    ]);
    expect(ids(plan)).toEqual([1, 3]);
    expect(plan.order[0]?.copies.map((x) => x.id)).toEqual([2, 4]);
    expect(plan.order[1]?.copies).toEqual([]);
  });

  it('treats candidates without a pair as distinct', () => {
    expect(ids(planContrast([c(2), c(1)]))).toEqual([2, 1]);
  });

  it('keeps page order for an empty or single list', () => {
    expect(ids(planContrast([]))).toEqual([]);
    expect(ids(planContrast([c(5)]))).toEqual([5]);
  });
});

const w = (more: Partial<MeasureWindow> = {}): MeasureWindow => ({
  base: 40,
  extraUntil: 2_000,
  settleUntil: 2_000,
  ...more,
});

describe('mayMeasure and extraTimeUntil (#188)', () => {
  it('always measures the configured number', () => {
    expect(mayMeasure(39, 0, 10_000, w({ extraUntil: 0, settleUntil: 0 }))).toBe(true);
    expect(mayMeasure(39, 2, 10_000, w({ extraUntil: 0, settleUntil: 0 }))).toBe(true);
  });

  it(`goes on to ${ADAPTIVE_FACTOR} times the configured number while extra time is left`, () => {
    for (const rank of [0, 1, 2] as const) {
      expect(mayMeasure(40, rank, 1_000, w())).toBe(true);
      expect(mayMeasure(40 * ADAPTIVE_FACTOR - 1, rank, 1_000, w())).toBe(true);
      expect(mayMeasure(40 * ADAPTIVE_FACTOR, rank, 1_000, w())).toBe(false);
      expect(mayMeasure(40, rank, 2_000, w())).toBe(false);
    }
  });

  it('measures nothing when the check is off', () => {
    expect(mayMeasure(0, 0, 0, w({ base: 0, extraUntil: 10_000, settleUntil: 10_000 }))).toBe(
      false,
    );
  });

  it('gives the extra a quarter of the time left, at most its ceiling', () => {
    expect(extraTimeUntil(1_000, 8_000)).toBe(3_000);
    expect(extraTimeUntil(0, 10_000_000)).toBe(ADAPTIVE_MAX_MS);
    expect(extraTimeUntil(500, -100)).toBe(500);
  });
});

describe('text axe asks about gets its own window (#574)', () => {
  // BAD's ticket page: 83 candidates, the last list item the 83rd. With 20 s left when the pass
  // started, the quarter (5 s) ran out right around it, so it was measured in some runs only.
  const start = 1_000;
  const left = 20_000;
  const limits = w({
    extraUntil: extraTimeUntil(start, left),
    settleUntil: settleTimeUntil(start, left),
  });

  it('keeps measuring text axe asks about after the extra time for the other kinds ran out', () => {
    const at = start + 5_500;
    expect(mayMeasure(82, 0, at, limits)).toBe(true);
    expect(mayMeasure(82, 1, at, limits)).toBe(false);
    expect(mayMeasure(82, 2, at, limits)).toBe(false);
    // The pass skips the other kinds and goes on to the text axe asks about further on.
    expect(measureWindowClosed(82, at, limits)).toBe(false);
  });

  it(`gives it ${SETTLE_SHARE * 100}% of the time left, with no ceiling in ms`, () => {
    expect(settleTimeUntil(1_000, 20_000)).toBe(11_000);
    expect(settleTimeUntil(0, 10_000_000)).toBe(5_000_000);
    expect(settleTimeUntil(500, -100)).toBe(500);
  });

  it('never gives it less time than the other kinds', () => {
    for (const t of [0, 1_000, 20_000, 80_000, 10_000_000])
      expect(settleTimeUntil(0, t)).toBeGreaterThanOrEqual(extraTimeUntil(0, t));
  });

  it('still stops it at the count ceiling and at the end of its own window', () => {
    expect(mayMeasure(40 * ADAPTIVE_FACTOR, 0, start, limits)).toBe(false);
    expect(mayMeasure(82, 0, limits.settleUntil, limits)).toBe(false);
  });

  it('stops the pass when both windows are closed or the count is at its ceiling', () => {
    expect(measureWindowClosed(39, 1_000_000, limits)).toBe(false);
    expect(measureWindowClosed(82, limits.settleUntil, limits)).toBe(true);
    expect(measureWindowClosed(40 * ADAPTIVE_FACTOR, start, limits)).toBe(true);
    expect(measureWindowClosed(0, start, w({ base: 0 }))).toBe(true);
  });
});
