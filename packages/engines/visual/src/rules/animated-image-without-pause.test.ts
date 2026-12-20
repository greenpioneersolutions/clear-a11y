import type { ImageAnimation } from '../lib/image-frames.js';
import {
  animatedImageVerdict,
  animatedImageWithoutPauseRule,
  animationLength,
  isImageCandidate,
} from './animated-image-without-pause.js';

const anim = (o: Partial<ImageAnimation>): ImageAnimation => ({
  format: 'gif',
  frames: 4,
  cycleMs: 1600,
  plays: 1,
  truncated: false,
  ...o,
});

describe('visual/animated-image-without-pause', () => {
  it('has rule metadata', () => {
    expect(animatedImageWithoutPauseRule.id).toBe('visual/animated-image-without-pause');
    expect(animatedImageWithoutPauseRule.wcag).toEqual(['2.2.2']);
    expect(animatedImageWithoutPauseRule.tier).toBe('likely');
  });

  describe('animationLength', () => {
    it('treats one frame as still', () => {
      expect(animationLength(anim({ frames: 1, plays: Infinity }))).toBe('still');
    });

    it('treats looping forever, or more than five seconds in total, as long', () => {
      expect(animationLength(anim({ plays: Infinity }))).toBe('long');
      expect(animationLength(anim({ cycleMs: 2000, plays: 3 }))).toBe('long');
      expect(animationLength(anim({ cycleMs: null, plays: Infinity }))).toBe('long');
    });

    it('treats an animation that stops within five seconds as short (G152)', () => {
      expect(animationLength(anim({ cycleMs: 2000, plays: 2 }))).toBe('short');
      expect(animationLength(anim({ cycleMs: 5000, plays: 1 }))).toBe('short');
    });

    it('is unknown when the timing or frame count is not readable, or the file was cut off', () => {
      expect(
        animationLength(anim({ format: 'avif', frames: null, cycleMs: null, plays: null })),
      ).toBe('unknown');
      expect(animationLength(anim({ cycleMs: 2000, plays: 1, truncated: true }))).toBe('unknown');
      expect(animationLength(anim({ cycleMs: 6000, plays: 1, truncated: true }))).toBe('long');
    });
  });

  describe('animatedImageVerdict', () => {
    const base = { control: 'none', stopsWithReducedMotion: false } as const;

    it('reports a long animation without a control as likely', () => {
      expect(animatedImageVerdict({ ...base, length: 'long' })).toBe('likely');
    });

    it('does not report still or short animations, or ones a control stops', () => {
      expect(animatedImageVerdict({ ...base, length: 'still' })).toBeNull();
      expect(animatedImageVerdict({ ...base, length: 'short' })).toBeNull();
      expect(animatedImageVerdict({ ...base, length: 'long', control: 'works' })).toBeNull();
      expect(animatedImageVerdict({ ...base, length: 'unknown', control: 'works' })).toBeNull();
    });

    it('asks a human when the length is unknown, the control is unverified, or only reduced motion stops it', () => {
      expect(animatedImageVerdict({ ...base, length: 'unknown' })).toBe('needs-review');
      expect(animatedImageVerdict({ ...base, length: 'long', control: 'unverified' })).toBe(
        'needs-review',
      );
      expect(animatedImageVerdict({ ...base, length: 'long', stopsWithReducedMotion: true })).toBe(
        'needs-review',
      );
    });
  });

  it('skips icons, loading indicators and images that are the only content', () => {
    const ok = { width: 157, height: 193, progressLike: false, otherText: 40 };
    expect(isImageCandidate(ok)).toBe(true);
    expect(isImageCandidate({ ...ok, width: 12, height: 12 })).toBe(false);
    expect(isImageCandidate({ ...ok, progressLike: true })).toBe(false);
    expect(isImageCandidate({ ...ok, otherText: 5 })).toBe(false);
  });
});
