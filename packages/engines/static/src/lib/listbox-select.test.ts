import { createFinding, type Finding, type Tier } from '@clear-a11y/core';
import {
  listboxSelectContrast,
  listboxSelectQuestionSelectors,
  settleListboxSelectQuestions,
  type ListboxOptionRead,
  type ListboxSelectRead,
} from './listbox-select.js';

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

const option = (over: Partial<ListboxOptionRead> = {}): ListboxOptionRead => ({
  color: 'rgb(0, 0, 0)',
  background: 'rgb(255, 255, 255)',
  fontSizePx: 16,
  fontWeight: 400,
  ...over,
});

// What Chrome draws for a plain <select multiple size="4"> with one option chosen: the chosen
// option has the grey selection highlight and near-black text, the others black on white.
const chrome = (): ListboxSelectRead => ({
  plain: true,
  options: [
    option({ color: 'rgb(16, 16, 16)', background: 'rgb(206, 206, 206)' }),
    option(),
    option(),
  ],
});

describe('listboxSelectContrast', () => {
  it("measures the weakest option, the chosen option's highlight included", () => {
    const worst = listboxSelectContrast(chrome());
    expect(worst?.required).toBe(4.5);
    expect(worst?.ratio).toBeGreaterThan(10);
    expect(worst?.option.background).toBe('rgb(206, 206, 206)');
    const grey = listboxSelectContrast({
      plain: true,
      options: [option(), option({ color: 'rgb(170, 170, 170)' })],
    });
    expect(grey?.ratio).toBeLessThan(4.5);
  });

  it('needs 3:1 for large text and blends a translucent text colour', () => {
    expect(
      listboxSelectContrast({ plain: true, options: [option({ fontSizePx: 24 })] })?.required,
    ).toBe(3);
    const half = listboxSelectContrast({
      plain: true,
      options: [option({ color: 'rgba(0, 0, 0, 0.5)' })],
    });
    expect(half?.ratio).toBeGreaterThan(3.5);
    expect(half?.ratio).toBeLessThan(4.5);
  });

  it("can't measure something drawn over it, no options or a background that isn't solid", () => {
    expect(listboxSelectContrast({ ...chrome(), plain: false })).toBeUndefined();
    expect(listboxSelectContrast({ plain: true, options: [] })).toBeUndefined();
    for (const background of ['', 'rgba(0, 0, 0, 0.5)', 'url(x.png)']) {
      expect(
        listboxSelectContrast({ plain: true, options: [option(), option({ background })] }),
      ).toBeUndefined();
    }
  });
});

describe('settleListboxSelectQuestions', () => {
  it('asks only about overlapped contrast questions outside shadow roots', () => {
    expect(
      listboxSelectQuestionSelectors([
        question('#brands', 'bgOverlap'),
        question('#brands', 'bgOverlap'),
        question('#other', 'bgImage'),
        question('#host >>> select', 'bgOverlap'),
        question('#v', 'bgOverlap', { tier: 'violation' }),
        question('#link', 'bgOverlap', { ruleId: 'static/link-in-text-block' }),
      ]),
    ).toEqual(['#brands']);
  });

  it('drops the question when every option has enough contrast (#231)', () => {
    const findings = [question('#brands', 'bgOverlap'), question('#hero', 'bgOverlap')];
    const out = settleListboxSelectQuestions(
      findings,
      new Map<string, ListboxSelectRead | null>([
        ['#brands', chrome()],
        ['#hero', null],
      ]),
    );
    // #hero is not a list-box select: its question stays.
    expect(out.map((f) => f.target.selector)).toEqual(['#hero']);
  });

  it('keeps the question with the measurement when an option is too faint', () => {
    const [kept] = settleListboxSelectQuestions(
      [question('#brands', 'bgOverlap')],
      new Map([
        ['#brands', { plain: true, options: [option(), option({ color: 'rgb(170, 170, 170)' })] }],
      ]),
    );
    expect(kept?.tier).toBe('needs-review');
    expect(kept?.evidence.data?.['listboxSelect']).toMatchObject({
      required: 4.5,
      color: 'rgb(170, 170, 170)',
      background: 'rgb(255, 255, 255)',
    });
  });

  it('keeps questions it cannot measure, and other reasons, as they were', () => {
    const findings = [question('#a', 'bgOverlap'), question('#b', 'bgImage')];
    const out = settleListboxSelectQuestions(
      findings,
      new Map([
        ['#a', { ...chrome(), plain: false }],
        ['#b', chrome()],
      ]),
    );
    expect(out).toEqual(findings);
  });
});
