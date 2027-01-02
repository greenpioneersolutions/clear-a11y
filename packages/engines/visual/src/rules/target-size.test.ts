import {
  analyzeTargetSize,
  comparableHref,
  detectTargetSize,
  findEquivalent,
  hitBox,
  TARGET_SIZE_DELEGATED_QUESTION,
  TARGET_SIZE_LISTENER_QUESTION,
  targetSizeRule,
  targetSizeTier,
  type HitSample,
  type TargetSizeInput,
} from './target-size.js';

const t = (
  id: number,
  x: number,
  size: number,
  extra: Partial<TargetSizeInput> = {},
): TargetSizeInput => ({
  id,
  box: { x, y: 0, width: size, height: size },
  ancestors: [],
  ...extra,
});

/** Grid of samples `step` px apart over `area`, hit inside `hitArea`. */
const grid = (
  area: { x: number; y: number; width: number; height: number },
  step: number,
  isHit: (x: number, y: number) => boolean,
): HitSample[] => {
  const out: HitSample[] = [];
  for (let y = area.y + step / 2; y < area.y + area.height; y += step)
    for (let x = area.x + step / 2; x < area.x + area.width; x += step)
      out.push({ x, y, hit: isHit(x, y) });
  return out;
};

describe('visual/target-size', () => {
  it('has rule metadata', () => {
    expect(targetSizeRule.id).toBe('visual/target-size');
    expect(targetSizeRule.wcag).toEqual(['2.5.8']);
  });

  it('detects 12px links packed together', () => {
    const out = detectTargetSize([t(1, 0, 12), t(2, 12, 12), t(3, 24, 12)]);
    expect(out.map((f) => f.id)).toEqual([1, 2, 3]);
    expect(out.every((f) => f.tier === 'violation')).toBe(true);
  });

  it('does not flag 16px targets spaced so their circles do not intersect', () => {
    expect(detectTargetSize([t(1, 0, 16), t(2, 40, 16)])).toEqual([]);
  });

  it('does not flag targets that are 24px or larger', () => {
    expect(detectTargetSize([t(1, 0, 24), t(2, 24, 24)])).toEqual([]);
  });

  it('skips exempt targets but still counts them as neighbors', () => {
    const out = detectTargetSize([t(1, 0, 12, { exempt: 'inline' }), t(2, 14, 12)]);
    expect(out.map((f) => f.id)).toEqual([2]);
  });

  it('never compares a target with a target that contains it', () => {
    expect(detectTargetSize([t(1, 0, 100), t(2, 40, 12, { ancestors: [1] })])).toEqual([]);
  });

  it('downgrades configured equivalent targets to needs-review', () => {
    const out = detectTargetSize([t(1, 0, 12, { equivalent: true }), t(2, 12, 12)]);
    expect(out.find((f) => f.id === 1)).toMatchObject({
      tier: 'needs-review',
      reason: 'equivalent-config',
    });
  });

  it('names the neighbor the 24px circle touches', () => {
    const out = detectTargetSize([t(1, 0, 12), t(2, 60, 12), t(3, 14, 12)]);
    expect(out.find((f) => f.id === 1)?.neighbor).toBe(3);
    expect(out.find((f) => f.id === 3)?.neighbor).toBe(1);
  });

  describe('tier by who set the size (#207 item 2)', () => {
    it('keeps violation when author CSS set the size (the 12px pagination barrier)', () => {
      expect(targetSizeTier(t(1, 0, 12, { authorSized: true }))).toEqual({
        tier: 'violation',
        reason: 'measured',
      });
      // Undefined counts as authored: custom controls and older callers.
      expect(targetSizeTier(t(1, 0, 12)).tier).toBe('violation');
    });

    it('asks about a plain link at the browser default size (the GDS stacked links)', () => {
      const out = detectTargetSize([
        { id: 1, box: { x: 0, y: 0, width: 25, height: 18 }, ancestors: [], authorSized: false },
        { id: 2, box: { x: 0, y: 18, width: 39, height: 18 }, ancestors: [], authorSized: false },
      ]);
      expect(out).toHaveLength(2);
      expect(out.every((f) => f.tier === 'needs-review' && f.reason === 'default-size')).toBe(true);
    });
  });

  describe('hit area (#207 item 3)', () => {
    it('clears a 16px icon whose ::after takes clicks over 44px', () => {
      const out = analyzeTargetSize([
        t(1, 0, 16, { hitBox: { x: -14, y: -14, width: 44, height: 44 } }),
        t(2, 30, 16, { hitBox: { x: 16, y: -14, width: 44, height: 44 } }),
      ]);
      expect(out.failures).toEqual([]);
      expect(out.passes).toEqual([
        { id: 1, reason: 'hit-area' },
        { id: 2, reason: 'hit-area' },
      ]);
    });

    it('still fails a small label drawn as a custom checkbox', () => {
      const out = detectTargetSize([t(1, 0, 14), t(2, 16, 14)]);
      expect(out.map((f) => f.tier)).toEqual(['violation', 'violation']);
    });

    describe('hitBox', () => {
      const el = { x: 14, y: 14, width: 16, height: 16 };
      const area = { x: 0, y: 0, width: 44, height: 44 };

      it('finds a square ::after hit area larger than the element', () => {
        const b = hitBox(
          el,
          grid(area, 2, () => true),
          2,
        );
        expect(b).toEqual({ x: 0, y: 0, width: 44, height: 44 });
      });

      it('accepts a round hit area (pi/4 of its bounding box)', () => {
        const round = grid(area, 2, (x, y) => Math.hypot(x - 22, y - 22) <= 22);
        const b = hitBox(el, round, 2);
        expect(b.width).toBeGreaterThanOrEqual(42);
        expect(b.height).toBeGreaterThanOrEqual(42);
      });

      it('returns the element box itself when only the element takes the click', () => {
        const own = grid(area, 2, (x, y) => x > 14 && x < 30 && y > 14 && y < 30);
        expect(hitBox(el, own, 2)).toBe(el);
      });

      it('keeps the element box when nothing hits (covered or pointer-events: none)', () => {
        expect(
          hitBox(
            el,
            grid(area, 2, () => false),
            2,
          ),
        ).toEqual(el);
      });

      it('keeps the element box when hits are scattered (a far label plus the input)', () => {
        const scattered = grid(
          area,
          2,
          (x, y) =>
            (x < 4 && y < 4) || (x > 40 && y > 40) || (x > 14 && x < 30 && y > 14 && y < 30),
        );
        expect(hitBox(el, scattered, 2)).toEqual(el);
      });

      it('never shrinks the target below its own box', () => {
        const partial = grid(area, 2, (x, y) => x > 14 && x < 22 && y > 14 && y < 30);
        const b = hitBox(el, partial, 2);
        expect(b.width).toBeGreaterThanOrEqual(16);
        expect(b.height).toBeGreaterThanOrEqual(16);
      });

      it('handles a large sample set quickly', () => {
        const many = grid({ x: 0, y: 0, width: 2000, height: 2000 }, 2, () => true);
        const start = Date.now();
        hitBox(el, many, 2);
        expect(Date.now() - start).toBeLessThan(2000);
      });
    });
  });

  describe('equivalent controls (#207 item 5)', () => {
    it('clears a tiny arrow when a passing control goes to the same address', () => {
      const out = analyzeTargetSize([
        t(1, 0, 12, { href: 'https://x.test/results?page=2' }),
        t(2, 14, 12, { href: 'https://x.test/results?page=1' }),
        t(3, 200, 40, { href: 'https://x.test/results?page=2' }),
      ]);
      expect(out.failures.map((f) => f.id)).toEqual([2]);
      expect(out.passes).toContainEqual({ id: 1, reason: 'equivalent-href', equivalentTo: 3 });
    });

    it('asks when a passing control has the same role and name, and points to it', () => {
      const out = detectTargetSize([
        t(1, 0, 12, { role: 'button', name: 'Close' }),
        t(2, 14, 12, { role: 'button', name: 'Undo' }),
        t(3, 200, 40, { role: 'button', name: ' close ' }),
      ]);
      expect(out.find((f) => f.id === 1)).toMatchObject({
        tier: 'needs-review',
        reason: 'equivalent-name',
        equivalentTo: 3,
      });
      expect(out.find((f) => f.id === 2)?.tier).toBe('violation');
    });

    it('never counts a failing target, the target itself or its ancestors as the equivalent', () => {
      const a = t(1, 0, 12, { href: 'https://x.test/a' });
      expect(findEquivalent(a, [a])).toBeUndefined();
      expect(
        findEquivalent({ ...a, ancestors: [2] }, [t(2, 0, 40, { href: 'https://x.test/a' })]),
      ).toBeUndefined();
      const out = detectTargetSize([
        t(1, 0, 12, { href: 'https://x.test/a' }),
        t(2, 12, 12, { href: 'https://x.test/a' }),
      ]);
      expect(out).toHaveLength(2);
    });

    it('ignores fragment-only, javascript:, data: and vbscript: addresses', () => {
      expect(comparableHref('data:text/html,hi')).toBeUndefined();
      expect(comparableHref('VBScript:msgbox')).toBeUndefined();
      expect(comparableHref('#')).toBeUndefined();
      expect(comparableHref('#menu')).toBeUndefined();
      expect(comparableHref(' JavaScript:void(0)')).toBeUndefined();
      expect(comparableHref('https://x.test/a#b')).toBe('https://x.test/a#b');
      expect(comparableHref(`${'#'.repeat(50_000)}x`)).toBeUndefined();
    });
  });
});

describe('visual/target-size listener-only targets (#207)', () => {
  it('asks about small click-listener elements packed together instead of failing them', () => {
    const out = detectTargetSize([
      t(1, 0, 14, { listenerOnly: true }),
      t(2, 16, 14, { listenerOnly: true }),
      t(3, 32, 14, { listenerOnly: true }),
    ]);
    expect(out.map((f) => [f.id, f.tier, f.reason])).toEqual([
      [1, 'needs-review', 'listener-only'],
      [2, 'needs-review', 'listener-only'],
      [3, 'needs-review', 'listener-only'],
    ]);
  });

  it('measures a listener-only element against a known target next to it', () => {
    const out = detectTargetSize([t(1, 0, 14, { listenerOnly: true }), t(2, 16, 30)]);
    expect(out).toEqual([{ id: 1, tier: 'needs-review', reason: 'listener-only', neighbor: 2 }]);
  });

  it('never makes a known target fail as its only neighbor', () => {
    const result = analyzeTargetSize([t(1, 0, 14), t(2, 16, 14, { listenerOnly: true })]);
    expect(result.failures.map((f) => f.id)).toEqual([2]);
    expect(result.passes).toEqual([{ id: 1, reason: 'spacing' }]);
  });

  it('still fails a known target on a known neighbor when a listener-only one is near too', () => {
    const out = detectTargetSize([t(1, 0, 14), t(2, 16, 14), t(3, 32, 14, { listenerOnly: true })]);
    expect(out.map((f) => [f.id, f.tier])).toEqual([
      [1, 'violation'],
      [2, 'violation'],
      [3, 'needs-review'],
    ]);
  });

  it('does not flag listener-only elements that are large enough or spaced apart', () => {
    expect(
      detectTargetSize([
        t(1, 0, 24, { listenerOnly: true }),
        t(2, 24, 24, { listenerOnly: true }),
        t(3, 100, 16, { listenerOnly: true }),
        t(4, 140, 16, { listenerOnly: true }),
      ]),
    ).toEqual([]);
  });

  it('is cleared by a hit area like any other target', () => {
    const result = analyzeTargetSize([
      t(1, 0, 14, { listenerOnly: true, hitBox: { x: -5, y: -5, width: 24, height: 24 } }),
      t(2, 30, 30),
    ]);
    expect(result.failures).toEqual([]);
    expect(result.passes).toEqual([{ id: 1, reason: 'hit-area' }]);
  });

  it('never borrows or lends a same-name equivalent', () => {
    const lender = analyzeTargetSize([
      t(1, 0, 14, { role: 'button', name: 'Close' }),
      t(2, 16, 14, { role: 'button', name: 'Close' }),
      t(3, 200, 40, { role: 'button', name: 'Close', listenerOnly: true }),
    ]);
    expect(lender.failures.map((f) => f.reason)).toEqual(['measured', 'measured']);
    const borrower = analyzeTargetSize([
      t(1, 0, 14, { role: 'button', name: 'Close', listenerOnly: true }),
      t(2, 16, 30),
      t(3, 200, 40, { role: 'button', name: 'Close' }),
    ]);
    expect(borrower.failures.map((f) => f.reason)).toEqual(['listener-only']);
  });

  it('gives the listener-only tier before the configured-equivalent one', () => {
    expect(targetSizeTier(t(1, 0, 14, { listenerOnly: true, equivalent: true }))).toEqual({
      tier: 'needs-review',
      reason: 'listener-only',
    });
  });

  it('asks its question last, ending with a question mark', () => {
    expect(TARGET_SIZE_LISTENER_QUESTION.endsWith('?')).toBe(true);
    expect(TARGET_SIZE_LISTENER_QUESTION.indexOf('?')).toBe(
      TARGET_SIZE_LISTENER_QUESTION.length - 1,
    );
  });
});

describe('visual/target-size delegated children (#562)', () => {
  it('fails tiny children with an action attribute as likely, and pointer-only ones as needs-review', () => {
    const out = detectTargetSize([
      t(1, 0, 16, { delegated: 'action' }),
      t(2, 18, 16, { delegated: 'action' }),
      t(3, 200, 14, { delegated: 'cursor' }),
      t(4, 216, 14, { delegated: 'cursor' }),
    ]);
    expect(out.map((f) => [f.id, f.tier, f.reason])).toEqual([
      [1, 'likely', 'delegated-action'],
      [2, 'likely', 'delegated-action'],
      [3, 'needs-review', 'delegated-cursor'],
      [4, 'needs-review', 'delegated-cursor'],
    ]);
  });

  it('never makes a known target fail as its only neighbor, but is measured against it', () => {
    const result = analyzeTargetSize([t(1, 0, 14), t(2, 16, 14, { delegated: 'action' })]);
    expect(result.failures.map((f) => [f.id, f.neighbor])).toEqual([[2, 1]]);
    expect(result.passes).toEqual([{ id: 1, reason: 'spacing' }]);
  });

  it('is measured against listener-only targets, and they against it', () => {
    const out = detectTargetSize([
      t(1, 0, 14, { delegated: 'cursor' }),
      t(2, 16, 14, { listenerOnly: true }),
    ]);
    expect(out.map((f) => f.reason)).toEqual(['delegated-cursor', 'listener-only']);
  });

  it('does not flag delegated children that are large enough or spaced apart', () => {
    expect(
      detectTargetSize([
        t(1, 0, 28, { delegated: 'action' }),
        t(2, 32, 28, { delegated: 'action' }),
        t(3, 100, 16, { delegated: 'action' }),
        t(4, 140, 16, { delegated: 'action' }),
      ]),
    ).toEqual([]);
  });

  it('never borrows or lends a same-name equivalent', () => {
    const lent = analyzeTargetSize([
      t(1, 0, 14, { role: 'button', name: 'Like' }),
      t(2, 16, 14, { role: 'button', name: 'Like' }),
      t(3, 200, 40, { role: 'button', name: 'Like', delegated: 'action' }),
    ]);
    expect(lent.failures.map((f) => f.reason)).toEqual(['measured', 'measured']);
    const borrowed = analyzeTargetSize([
      t(1, 0, 14, { href: 'https://example.com/a', delegated: 'action' }),
      t(2, 16, 14, { delegated: 'action' }),
      t(3, 200, 40, { href: 'https://example.com/a' }),
    ]);
    expect(borrowed.failures.map((f) => f.reason)).toEqual([
      'delegated-action',
      'delegated-action',
    ]);
  });

  it('keeps the listener-only tier when a child has its own listener too', () => {
    expect(targetSizeTier(t(1, 0, 14, { listenerOnly: true, delegated: 'action' }))).toEqual({
      tier: 'needs-review',
      reason: 'listener-only',
    });
  });

  it('asks its question last, ending with a question mark', () => {
    expect(TARGET_SIZE_DELEGATED_QUESTION.indexOf('?')).toBe(
      TARGET_SIZE_DELEGATED_QUESTION.length - 1,
    );
  });
});
