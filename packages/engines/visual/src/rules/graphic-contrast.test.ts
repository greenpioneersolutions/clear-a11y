import {
  detectFaintPart,
  detectGraphicContrast,
  graphicContrastRule,
  MIN_GRAPHIC_SAMPLES,
  type PartMeasure,
} from './graphic-contrast.js';

const part = (p: Partial<PartMeasure>): PartMeasure => ({
  color: '#a6c8e8',
  kind: 'line',
  shapes: 1,
  ratio: 1.7,
  pixels: 600,
  behind: [],
  ...p,
});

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

  it('names the faintest part under 3:1 (#562)', () => {
    const faint = detectFaintPart([
      part({ color: '#1a5fb4', ratio: 6.3 }),
      part({ color: '#c8c8c8', ratio: 1.9, kind: 'points', shapes: 6 }),
      part({ color: '#a6c8e8', ratio: 1.7 }),
    ]);
    expect(faint?.color).toBe('#a6c8e8');
  });

  it('reports no part when every part reaches 3:1', () => {
    expect(detectFaintPart([part({ ratio: 3 }), part({ ratio: 6.3 })])).toBeUndefined();
    expect(detectFaintPart([])).toBeUndefined();
  });

  it('skips a part measured on too few pixels', () => {
    expect(
      detectFaintPart([part({ pixels: MIN_GRAPHIC_SAMPLES - 1, ratio: 1.2 })]),
    ).toBeUndefined();
  });
});
