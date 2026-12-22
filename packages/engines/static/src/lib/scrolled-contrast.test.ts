import { createFinding, type Finding, type Tier } from '@clear-a11y/core';
import {
  scrolledContrastSelectors,
  scrolledTextContrast,
  settleScrolledContrast,
  type ScrolledTextRead,
} from './scrolled-contrast.js';

const question = (
  selector: string,
  axeReason: string | undefined,
  { tier = 'needs-review' as Tier, ruleId = 'static/color-contrast' } = {},
): Finding =>
  createFinding({
    ruleId,
    wcag: ['1.4.3'],
    tier,
    confidence: tier === 'violation' ? 0.95 : 0.5,
    engine: 'engine-static',
    page: { url: 'http://127.0.0.1/x.html', state: 'default', viewport: 'desktop' },
    target: { selector },
    message: 'axe could not decide',
    evidence: {
      data: { axeRule: ruleId.slice('static/'.length), ...(axeReason ? { axeReason } : {}) },
    },
    ...(tier === 'needs-review' ? { question: 'Does it pass?' } : {}),
  });

const read = (over: Partial<ScrolledTextRead> = {}): ScrolledTextRead => ({
  color: 'rgb(0, 0, 0)',
  fontSizePx: 16,
  fontWeight: 400,
  background: 'rgb(255, 255, 255)',
  ...over,
});

describe('scrolled-out text contrast (static/color-contrast)', () => {
  it('lists questions whose reason can come from text out of view', () => {
    expect(
      scrolledContrastSelectors([
        question('.extra', 'bgOverlap'),
        question('td:nth-child(9)', 'elmPartiallyObscured'),
        question('#far', 'outsideViewport'),
        question('#far', 'outsideViewport'),
        question('#image-bg', 'bgImage'),
        question('#none', undefined),
        question('#v', 'bgOverlap', { tier: 'violation' }),
        question('x-card >>> p', 'bgOverlap'),
      ]),
    ).toEqual(['.extra', 'td:nth-child(9)', '#far']);
  });

  it('measures the text against the solid colour behind it', () => {
    expect(scrolledTextContrast(read())).toBeCloseTo(21, 0);
    expect(
      scrolledTextContrast(read({ color: 'rgb(170, 170, 170)', background: 'rgb(255, 255, 255)' })),
    ).toBeLessThan(2.5);
    // Black at 50% over white is a mid grey, about 3.9:1.
    const half = scrolledTextContrast(read({ color: 'rgba(0, 0, 0, 0.5)' }));
    expect(half).toBeGreaterThan(3.5);
    expect(half).toBeLessThan(4.5);
  });

  it("can't measure when the background is unknown or translucent", () => {
    expect(scrolledTextContrast(read({ background: '', unknown: 'covered' }))).toBeUndefined();
    expect(scrolledTextContrast(read({ unknown: 'effects' }))).toBeUndefined();
    expect(scrolledTextContrast(read({ background: 'rgba(0, 0, 0, 0.5)' }))).toBeUndefined();
    expect(scrolledTextContrast(read({ color: 'not a colour' }))).toBeUndefined();
  });

  it('drops questions about readable text, keeps low contrast with the measurement', () => {
    const out = settleScrolledContrast(
      [
        question('.extra', 'bgOverlap'),
        question('.faint', 'elmPartiallyObscured'),
        question('.covered', 'bgOverlap'),
        question('.in-view', 'bgOverlap'),
        question('.image', 'bgImage'),
      ],
      new Map<string, ScrolledTextRead | null>([
        ['.extra', read()],
        ['.faint', read({ color: 'rgb(170, 170, 170)' })],
        ['.covered', read({ background: '', unknown: 'covered' })],
        ['.in-view', null],
        ['.image', read()],
      ]),
    );
    expect(out.map((f) => f.target.selector)).toEqual(['.faint', '.covered', '.in-view', '.image']);
    expect(out[0]!.evidence.data?.['scrolledText']).toMatchObject({ required: 4.5 });
    expect(out[0]!.tier).toBe('needs-review');
  });

  it('uses 3:1 for large text', () => {
    const grey = read({ color: 'rgb(130, 130, 130)', fontSizePx: 24 }); // about 3.9:1
    expect(settleScrolledContrast([question('h2', 'bgOverlap')], new Map([['h2', grey]]))).toEqual(
      [],
    );
    expect(
      settleScrolledContrast(
        [question('p', 'bgOverlap')],
        new Map([['p', { ...grey, fontSizePx: 16 }]]),
      ),
    ).toHaveLength(1);
  });
});
