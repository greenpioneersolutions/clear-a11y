import { detectPlaceholderContrast, placeholderContrastRule } from './placeholder-contrast.js';

const measured = (median: number, p10 = median, samples = 120) => ({
  samples,
  median,
  p10,
  worst: p10,
});

describe('visual/placeholder-contrast', () => {
  it('has rule metadata', () => {
    expect(placeholderContrastRule.id).toBe('visual/placeholder-contrast');
    expect(placeholderContrastRule.wcag).toEqual(['1.4.3']);
    expect(placeholderContrastRule.tier).toBe('violation');
  });

  it('reports a faint placeholder as a violation', () => {
    expect(detectPlaceholderContrast(measured(1.6), 4.5)).toBe('violation');
  });

  it('reports a placeholder that fails only over part of its background as likely', () => {
    expect(detectPlaceholderContrast(measured(5.2, 3.9), 4.5)).toBe('likely');
  });

  it('uses the large-text bar it is given', () => {
    expect(detectPlaceholderContrast(measured(3.4), 3)).toBeUndefined();
  });

  it('does not flag the correct pattern', () => {
    expect(detectPlaceholderContrast(measured(4.61), 4.5)).toBeUndefined();
  });

  it('gives no verdict on too few glyph pixels', () => {
    expect(detectPlaceholderContrast(measured(1.2, 1.2, 12), 4.5)).toBeUndefined();
    expect(detectPlaceholderContrast(undefined, 4.5)).toBeUndefined();
  });
});
