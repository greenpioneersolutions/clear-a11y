import {
  detectGeneratedTextContrast,
  generatedTextContrastRule,
} from './generated-text-contrast.js';

const measured = (median: number, p10 = median, samples = 120) => ({
  samples,
  median,
  p10,
  worst: p10,
});

describe('visual/generated-text-contrast', () => {
  it('has rule metadata', () => {
    expect(generatedTextContrastRule.id).toBe('visual/generated-text-contrast');
    expect(generatedTextContrastRule.wcag).toEqual(['1.4.3']);
    expect(generatedTextContrastRule.tier).toBe('violation');
  });

  it('reports faint generated text as a violation', () => {
    expect(detectGeneratedTextContrast(measured(2.1), 4.5)).toBe('violation');
  });

  it('reports generated text that fails only over part of its background as likely', () => {
    expect(detectGeneratedTextContrast(measured(6, 4.2), 4.5)).toBe('likely');
  });

  it('does not flag the correct pattern', () => {
    expect(detectGeneratedTextContrast(measured(7.1), 4.5)).toBeUndefined();
  });

  it('gives no verdict on too few glyph pixels', () => {
    expect(detectGeneratedTextContrast(measured(1.5, 1.5, 3), 4.5)).toBeUndefined();
  });
});
