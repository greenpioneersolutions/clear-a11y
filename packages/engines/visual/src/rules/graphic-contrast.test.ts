import {
  detectGraphicContrast,
  graphicContrastRule,
  MIN_GRAPHIC_SAMPLES,
} from './graphic-contrast.js';

describe('visual/graphic-contrast', () => {
  it('has rule metadata', () => {
    expect(graphicContrastRule.id).toBe('visual/graphic-contrast');
    expect(graphicContrastRule.wcag).toEqual(['1.4.11']);
    // Whether a graphic is needed to understand the content is a human call (Understanding 1.4.11).
    expect(graphicContrastRule.tier).toBe('needs-review');
  });

  it('reports a graphic whose strongest pixels stay under 3:1', () => {
    expect(detectGraphicContrast({ samples: 400, strongest: 1.6 })).toBe(true);
    expect(detectGraphicContrast({ samples: 400, strongest: 2.99 })).toBe(true);
  });

  it('does not report a graphic with a part that reaches 3:1', () => {
    expect(detectGraphicContrast({ samples: 400, strongest: 3 })).toBe(false);
    expect(detectGraphicContrast({ samples: 400, strongest: 7.1 })).toBe(false);
  });

  it('does not report when too few graphic pixels were measured', () => {
    expect(detectGraphicContrast({ samples: MIN_GRAPHIC_SAMPLES - 1, strongest: 1.1 })).toBe(false);
    expect(detectGraphicContrast({ samples: 0, strongest: 1 })).toBe(false);
  });
});
