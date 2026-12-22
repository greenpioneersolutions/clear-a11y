import { createFinding, type Finding, type Tier } from '@clear-a11y/core';
import {
  settleSvgTextQuestions,
  svgTextContrast,
  svgTextQuestionSelectors,
  type SvgTextRead,
} from './svg-text.js';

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

const read = (over: Partial<SvgTextRead> = {}): SvgTextRead => ({
  fill: 'rgb(68, 68, 68)',
  fillOpacity: 1,
  stroke: false,
  fontSizePx: 12,
  fontWeight: 400,
  plain: true,
  background: 'rgb(255, 255, 255)',
  ...over,
});

describe('svgTextContrast', () => {
  it('measures the fill against the solid colour behind it', () => {
    expect(svgTextContrast(read())).toBeCloseTo(9.74, 1);
    expect(
      svgTextContrast(read({ fill: 'rgb(119, 119, 119)', background: 'rgb(85, 85, 85)' })),
    ).toBeLessThan(2);
  });

  it('blends a translucent fill over the background', () => {
    // Black at 50% over white is a mid grey, about 3.9:1.
    const half = svgTextContrast(read({ fill: 'rgb(0, 0, 0)', fillOpacity: 0.5 }));
    expect(half).toBeGreaterThan(3.5);
    expect(half).toBeLessThan(4.5);
  });

  it("can't measure without a solid background, a plain fill and no translucency", () => {
    expect(svgTextContrast(read({ background: '' }))).toBeUndefined();
    expect(svgTextContrast(read({ background: 'rgba(0, 0, 0, 0.5)' }))).toBeUndefined();
    expect(svgTextContrast(read({ fill: 'url("#gradient")' }))).toBeUndefined();
    expect(svgTextContrast(read({ stroke: true }))).toBeUndefined();
    expect(svgTextContrast(read({ plain: false }))).toBeUndefined();
  });
});

describe('svgTextQuestionSelectors', () => {
  it('picks contrast questions with reasons SVG text causes', () => {
    const findings = [
      question('#a', 'imgNode'),
      question('#b', 'shortTextContent'),
      question('#c', 'bgOverlap'),
      question('#d', 'nonBmp'),
      question('#e', 'imgNode', { tier: 'violation' }),
      question('#f', 'imgNode', { ruleId: 'static/link-in-text-block' }),
      question('host >>> text', 'imgNode'),
      question('#a', 'imgNode'),
    ];
    expect(svgTextQuestionSelectors(findings)).toEqual(['#a', '#b', '#c']);
  });
});

describe('settleSvgTextQuestions', () => {
  it('drops questions about SVG text that meets 1.4.3', () => {
    const out = settleSvgTextQuestions(
      [question('#axis', 'imgNode'), question('#digit', 'shortTextContent')],
      new Map([
        ['#axis', read()],
        ['#digit', read({ fill: 'rgb(255, 255, 255)', background: 'rgb(29, 79, 145)' })],
      ]),
    );
    expect(out).toEqual([]);
  });

  it('keeps low-contrast SVG text as a question, with the measurement', () => {
    const [f] = settleSvgTextQuestions(
      [question('#light', 'imgNode')],
      new Map([['#light', read({ fill: 'rgb(170, 170, 170)' })]]),
    );
    expect(f?.tier).toBe('needs-review');
    expect(f?.evidence.data?.['svgText']).toMatchObject({
      required: 4.5,
      background: 'rgb(255, 255, 255)',
    });
    expect((f?.evidence.data?.['svgText'] as { ratio: number }).ratio).toBeLessThan(2.5);
  });

  it('uses 3:1 for large text as drawn', () => {
    // #777 on white is 4.48:1: under 4.5:1 for body text, enough for 24px text.
    const grey = read({ fill: 'rgb(119, 119, 119)' });
    const q = () => [question('#t', 'imgNode')];
    expect(settleSvgTextQuestions(q(), new Map([['#t', grey]]))).toHaveLength(1);
    expect(settleSvgTextQuestions(q(), new Map([['#t', { ...grey, fontSizePx: 24 }]]))).toEqual([]);
  });

  it("keeps questions it can't answer, and anything that isn't SVG text", () => {
    const findings = [
      question('#overlap', 'imgNode'),
      question('#html', 'imgNode'),
      question('#icon', 'nonBmp'),
    ];
    const out = settleSvgTextQuestions(
      findings,
      new Map<string, SvgTextRead | null>([
        ['#overlap', read({ background: '', unknown: 'overlap' })],
        ['#html', null],
        ['#icon', read()],
      ]),
    );
    expect(out).toEqual(findings);
  });
});
