import type { FontMeasure, TextSizeSample } from '../lib/text-size.js';
import {
  detectTextNotResizable,
  TEXT_NOT_RESIZABLE_QUESTION,
  textNotResizableRule,
} from './text-not-resizable.js';

const f = (id: number, fontSize: number, extra: Partial<FontMeasure> = {}): FontMeasure => ({
  id,
  selector: `#t${id}`,
  fontSize,
  ...extra,
});

const zoom = (scale: number, layout: string, fonts: FontMeasure[]): TextSizeSample => ({
  method: 'zoom',
  scale,
  layout,
  fonts,
});
const textSize = (fonts: FontMeasure[]): TextSizeSample => ({
  method: 'text-size',
  scale: 1,
  layout: '1280x800',
  fonts,
});

describe('visual/text-not-resizable', () => {
  it('has rule metadata', () => {
    expect(textNotResizableRule.id).toBe('visual/text-not-resizable');
    expect(textNotResizableRule.wcag).toEqual(['1.4.4']);
    expect(textNotResizableRule.tier).toBe('violation');
  });

  it('reports text sized in vw: it shrinks in CSS px as the zoom grows (F94)', () => {
    // font-size: 2vw at 1280, 640 and 512 px wide; the text size setting doesn't change it.
    const [r] = detectTextNotResizable(
      [f(1, 25.6)],
      [
        zoom(2, '640x400', [f(1, 12.8)]),
        zoom(2.5, '512x320', [f(1, 10.24)]),
        textSize([f(1, 25.6)]),
      ],
    );
    expect(r).toMatchObject({ tier: 'violation' });
    expect(r?.best).toBeCloseTo(1, 5);
    expect(r?.growth.map((g) => g.layout)).toEqual(['640x400', '512x320', '1280x800']);
  });

  it('passes text in rem or px: zoom doubles it', () => {
    expect(
      detectTextNotResizable(
        [f(1, 24), f(2, 16)],
        [
          zoom(2, '640x400', [f(1, 24), f(2, 16)]),
          zoom(2.5, '512x320', [f(1, 24), f(2, 16)]),
          textSize([f(1, 48), f(2, 16)]),
        ],
      ),
    ).toEqual([]);
  });

  it('passes text that reaches 200% with the text size setting only', () => {
    // A rem heading that drops a step at the narrow breakpoint still doubles with the setting.
    expect(
      detectTextNotResizable(
        [f(1, 48)],
        [zoom(2, '640x400', [f(1, 32)]), zoom(2.5, '512x320', [f(1, 32)]), textSize([f(1, 96)])],
      ),
    ).toEqual([]);
  });

  it('passes text that reaches 200% at the deeper zoom level', () => {
    // 18px body text that drops to 16px at narrow widths: 178% at 2x, 222% at 2.5x.
    expect(
      detectTextNotResizable(
        [f(1, 18)],
        [zoom(2, '640x400', [f(1, 16)]), zoom(2.5, '512x320', [f(1, 16)]), textSize([f(1, 18)])],
      ),
    ).toEqual([]);
  });

  it('asks when the text grows but never to 200% (a px heading that drops a step)', () => {
    const [r] = detectTextNotResizable(
      [f(1, 48)],
      [zoom(2, '640x400', [f(1, 28)]), zoom(2.5, '512x320', [f(1, 28)]), textSize([f(1, 48)])],
    );
    expect(r?.tier).toBe('needs-review');
    expect(r?.best).toBeCloseTo(1.458, 2);
    expect(TEXT_NOT_RESIZABLE_QUESTION).toMatch(/twice/);
  });

  it('only asks when a single zoom level was measured (more zoom might still help)', () => {
    const [r] = detectTextNotResizable(
      [f(1, 20.48)],
      [zoom(2, '512x320', [f(1, 10.24)]), textSize([f(1, 20.48)])],
    );
    expect(r?.tier).toBe('needs-review');
  });

  it('only asks when the text is missing from one of the layouts', () => {
    const [r] = detectTextNotResizable(
      [f(1, 25.6)],
      [zoom(2, '640x400', [f(1, 12.8)]), zoom(2.5, '512x320', []), textSize([f(1, 25.6)])],
    );
    expect(r?.tier).toBe('needs-review');
  });

  it('skips text missing from every zoom layout', () => {
    expect(
      detectTextNotResizable(
        [f(1, 25.6)],
        [zoom(2, '640x400', []), zoom(2.5, '512x320', []), textSize([f(1, 25.6)])],
      ),
    ).toEqual([]);
  });

  it('reports the outermost element only when its descendants inherit the size', () => {
    const base = [f(1, 25.6), f(2, 25.6, { parent: 1 }), f(3, 25.6, { parent: 2 })];
    const at = (size: number) => [f(1, size), f(2, size, { parent: 1 }), f(3, size, { parent: 2 })];
    const out = detectTextNotResizable(base, [
      zoom(2, '640x400', at(12.8)),
      zoom(2.5, '512x320', at(10.24)),
      textSize(at(25.6)),
    ]);
    expect(out.map((r) => r.base.id)).toEqual([1]);
  });
});
