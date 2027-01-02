import {
  contrastOverBackgroundRule,
  detectContrastOverBackground,
  detectContrastOverMovingBackground,
} from './contrast-over-background.js';

const g = (median: number, p10: number, samples = 500) => ({ samples, median, p10, worst: p10 });

describe('visual/contrast-over-background', () => {
  it('has rule metadata', () => {
    expect(contrastOverBackgroundRule.id).toBe('visual/contrast-over-background');
    expect(contrastOverBackgroundRule.wcag).toEqual(['1.4.3']);
  });

  it('is a violation when the median fails', () => {
    expect(detectContrastOverBackground(g(1.3, 1.2), 3)).toBe('violation');
  });

  it('is likely when only part of the text fails', () => {
    expect(detectContrastOverBackground(g(5.2, 3.9), 4.5)).toBe('likely');
  });

  it('passes white text on a dark gradient, and ignores tiny samples', () => {
    expect(detectContrastOverBackground(g(11.2, 10.4), 3)).toBeUndefined();
    expect(detectContrastOverBackground(g(1.1, 1.1, 5), 3)).toBeUndefined();
    expect(detectContrastOverBackground(undefined, 3)).toBeUndefined();
  });
});

describe('visual/contrast-over-background over a moving background (#188 lead 3)', () => {
  const frames = (...medians: (number | undefined)[]) =>
    medians.map((m, i) => ({ atMs: i * 1000, glyphs: m === undefined ? undefined : g(m, m) }));
  const stepped = { controlled: true, colorKnown: true };

  it('is a violation when every stepped frame fails by its median', () => {
    const v = detectContrastOverMovingBackground(
      frames(1.2, 1.3, 1.1, 1.25, 1.2, 1.3, 1.15, 1.2),
      4.5,
      stepped,
    );
    expect(v).toEqual({ tier: 'violation', failing: 8, measured: 8, worst: 2 });
  });

  it('is likely when only some frames fail', () => {
    const v = detectContrastOverMovingBackground(
      frames(9, 9.5, 1.3, 1.2, 9.1, 8.8, 9, 9.2),
      4.5,
      stepped,
    );
    expect(v.tier).toBe('likely');
    expect(v.failing).toBe(2);
    expect(v.worst).toBe(3);
  });

  it('is likely, not a violation, when the frames were sampled rather than stepped', () => {
    const v = detectContrastOverMovingBackground(frames(1.2, 1.2, 1.2, 1.2, 1.2, 1.2), 4.5, {
      controlled: false,
      colorKnown: true,
    });
    expect(v.tier).toBe('likely');
  });

  it('is likely when the text color is not known', () => {
    const v = detectContrastOverMovingBackground(frames(1.2, 1.2, 1.2, 1.2, 1.2), 4.5, {
      controlled: true,
      colorKnown: false,
    });
    expect(v.tier).toBe('likely');
  });

  it('is likely when a frame could not be measured', () => {
    const v = detectContrastOverMovingBackground(
      frames(1.2, 1.2, undefined, 1.2, 1.2, 1.2),
      4.5,
      stepped,
    );
    expect(v).toMatchObject({ tier: 'likely', failing: 5, measured: 5 });
  });

  it('is likely when too few frames were taken', () => {
    expect(detectContrastOverMovingBackground(frames(1.2, 1.2, 1.2), 4.5, stepped).tier).toBe(
      'likely',
    );
  });

  it('is likely when every frame fails only in its worst 10%', () => {
    const f = [0, 1, 2, 3, 4].map((i) => ({ atMs: i * 1000, glyphs: g(6, 3.9) }));
    expect(detectContrastOverMovingBackground(f, 4.5, stepped).tier).toBe('likely');
  });

  it('passes when every frame passes', () => {
    const v = detectContrastOverMovingBackground(frames(12, 11, 12.5, 11.8, 12), 4.5, stepped);
    expect(v).toEqual({ tier: undefined, failing: 0, measured: 5, worst: 1 });
  });
});
