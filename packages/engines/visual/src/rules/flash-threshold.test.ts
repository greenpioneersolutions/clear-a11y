import type { FlashMeasure } from '../lib/flash-analysis.js';
import { flashReport, flashThresholdRule, flashVerdict } from './flash-threshold.js';

const measure = (o: Partial<FlashMeasure> = {}): FlashMeasure => ({
  kind: 'general',
  level: 'over',
  controlled: true,
  coherence: 1,
  transitions: 8,
  areaPx: 23_104,
  limitPx: 21_824,
  box: { x: 16, y: 120, width: 176, height: 176 },
  atMs: 1_000,
  ...o,
});

describe('visual/flash-threshold', () => {
  it('has rule metadata', () => {
    expect(flashThresholdRule.id).toBe('visual/flash-threshold');
    expect(flashThresholdRule.wcag).toEqual(['2.3.1']);
    expect(flashThresholdRule.tier).toBe('violation');
  });

  describe('flashVerdict', () => {
    it('is a violation when measured over the area limit with page time controlled', () => {
      expect(flashVerdict(measure())).toEqual({ tier: 'violation', reason: 'measured' });
      expect(flashVerdict(measure({ kind: 'red' }))).toEqual({
        tier: 'violation',
        reason: 'measured',
      });
    });

    it('asks a person when the flashing area is only about 80% of the limit', () => {
      expect(flashVerdict(measure({ level: 'near', areaPx: 18_496 }))).toEqual({
        tier: 'needs-review',
        reason: 'near-limit',
      });
    });

    it('asks a person when part of the area changed while page time was stopped', () => {
      expect(flashVerdict(measure({ controlled: false }))).toEqual({
        tier: 'needs-review',
        reason: 'uncontrolled',
      });
    });

    it('asks a person when the change looks like a moving pattern', () => {
      expect(flashVerdict(measure({ coherence: 0.2 }))).toEqual({
        tier: 'needs-review',
        reason: 'moving',
      });
    });
  });

  describe('flashReport', () => {
    it('says how often and over how much area it flashes, and who it affects', () => {
      const r = flashReport(measure(), 'measured', 'This area of the page');
      expect(r.message).toContain('8 transitions in one second, about 4 flashes');
      expect(r.message).toContain('30 frames a second');
      expect(r.message).toContain('23,104 CSS px²');
      expect(r.message).toContain('21,824 CSS px²');
      expect(r.message).toContain('photosensitive epilepsy');
      expect(r.question).toBeUndefined();
    });

    it('names a red flash', () => {
      expect(
        flashReport(measure({ kind: 'red' }), 'measured', 'This animated GIF').message,
      ).toMatch(/^This animated GIF flashes with a saturated red flash/);
    });

    it('asks a yes/no question, question last, for each needs-review reason', () => {
      for (const reason of ['near-limit', 'uncontrolled', 'moving'] as const) {
        const r = flashReport(
          measure({ level: reason === 'near-limit' ? 'near' : 'over' }),
          reason,
          'This area',
        );
        expect(r.question, reason).toMatch(/\?$/);
        expect(r.message.length, reason).toBeGreaterThan(50);
      }
    });
  });
});
