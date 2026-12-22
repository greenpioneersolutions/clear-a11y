import { createFinding, type Finding, type Tier } from '@clear-a11y/core';
import {
  controlsQuestionSelectors,
  controlsSettled,
  coveredByOwnPopup,
  ownTextContrast,
  ownTextSettled,
  popupOverlapSelectors,
  requiredRatio,
  settleControlsQuestions,
  settlePopupOverlaps,
  solidPopupBackground,
  type ControlsRead,
  type OwnText,
  type PaintLayer,
  type PopupCover,
} from './popup-questions.js';

const STATE = 'menu:open#region-list';

const question = (
  ruleId: string,
  selector: string,
  axeReason: string | undefined,
  { tier = 'needs-review' as Tier, state = STATE } = {},
): Finding =>
  createFinding({
    ruleId,
    wcag: ruleId === 'static/color-contrast' ? ['1.4.3'] : ['4.1.2'],
    tier,
    confidence: tier === 'violation' ? 0.95 : 0.5,
    engine: 'engine-static',
    page: { url: 'http://127.0.0.1/x.html', state, viewport: 'desktop' },
    target: { selector },
    message: 'axe could not decide',
    evidence: {
      data: { axeRule: ruleId.slice('static/'.length), ...(axeReason ? { axeReason } : {}) },
    },
    ...(tier === 'needs-review' ? { question: 'Does it pass?' } : {}),
  });

const contrast = (
  selector: string,
  reason = 'bgOverlap',
  opts: { tier?: Tier; state?: string } = {},
) => question('static/color-contrast', selector, reason, opts);

const cover = (over: Partial<PopupCover> = {}): PopupCover => ({
  insidePopup: false,
  under: ['popup'],
  lines: ['popup', 'self'],
  ...over,
});

describe('coveredByOwnPopup', () => {
  it('is true when only the open popup is drawn over the element', () => {
    expect(coveredByOwnPopup(cover())).toBe(true);
    // The overlap is below the fold: geometry says the popup is there, the point can't be read.
    expect(coveredByOwnPopup(cover({ under: ['unknown'], lines: ['unknown'] }))).toBe(true);
  });

  it("is false for the popup's own text, which the state shows", () => {
    expect(coveredByOwnPopup(cover({ insidePopup: true }))).toBe(false);
  });

  it('is false when no open popup overlaps the element', () => {
    expect(coveredByOwnPopup(cover({ under: [] }))).toBe(false);
  });

  it('is false when the element is drawn over the popup, not under it', () => {
    expect(coveredByOwnPopup(cover({ under: ['self'] }))).toBe(false);
  });

  it('is false when something else covers the overlap or a line of the text', () => {
    expect(coveredByOwnPopup(cover({ under: ['other'] }))).toBe(false);
    expect(coveredByOwnPopup(cover({ lines: ['popup', 'other'] }))).toBe(false);
  });

  it('is false when the page could not be read', () => {
    expect(coveredByOwnPopup(null)).toBe(false);
    expect(coveredByOwnPopup(undefined)).toBe(false);
  });
});

const layer = (over: Partial<PaintLayer> = {}): PaintLayer => ({
  backgroundColor: 'rgba(0, 0, 0, 0)',
  backgroundImage: 'none',
  opacity: '1',
  filter: 'none',
  mixBlendMode: 'normal',
  inPopup: false,
  ...over,
});

/** The tooltip of visual/hover-content-not-persistent-ok.html: #fff on #1a1a1a, 16px. */
const tipText = (over: Partial<OwnText> = {}): OwnText => ({
  color: 'rgb(255, 255, 255)',
  fontSizePx: 16,
  fontWeight: 400,
  layers: [
    layer({ backgroundColor: 'rgb(26, 26, 26)', inPopup: true }),
    layer(),
    layer({ backgroundColor: 'rgb(255, 255, 255)' }),
  ],
  hits: ['popup', 'popup', 'popup'],
  ...over,
});

const ownCover = (own: OwnText): PopupCover => ({
  insidePopup: true,
  under: [],
  lines: ['popup'],
  own,
});

describe('solidPopupBackground', () => {
  it("finds the popup's own opaque background", () => {
    expect(solidPopupBackground(tipText().layers)).toEqual({ r: 26, g: 26, b: 26, a: 1 });
    // The text sits in a transparent span inside the popup.
    expect(solidPopupBackground([layer({ inPopup: true }), ...tipText().layers])).toEqual({
      r: 26,
      g: 26,
      b: 26,
      a: 1,
    });
  });

  it('is undefined when what is under the popup can show through', () => {
    const [bg, ...rest] = tipText().layers;
    // A translucent background, or none: the page under the popup is behind the text.
    expect(
      solidPopupBackground([{ ...bg!, backgroundColor: 'rgba(26, 26, 26, 0.8)' }, ...rest]),
    ).toBeUndefined();
    expect(solidPopupBackground([layer({ inPopup: true }), ...rest])).toBeUndefined();
    // Translucent, filtered or blended anywhere up the tree.
    expect(
      solidPopupBackground([bg!, layer({ opacity: '0.9' }), ...rest.slice(1)]),
    ).toBeUndefined();
    expect(solidPopupBackground([{ ...bg!, filter: 'blur(1px)' }, ...rest])).toBeUndefined();
    expect(solidPopupBackground([{ ...bg!, mixBlendMode: 'multiply' }, ...rest])).toBeUndefined();
  });

  it('is undefined for a background image or a colour it cannot read', () => {
    const [bg, ...rest] = tipText().layers;
    expect(
      solidPopupBackground([{ ...bg!, backgroundImage: 'linear-gradient(red, blue)' }, ...rest]),
    ).toBeUndefined();
    expect(solidPopupBackground([{ ...bg!, backgroundColor: 'canvas' }, ...rest])).toBeUndefined();
  });
});

describe('requiredRatio', () => {
  it('asks 3:1 of large text and 4.5:1 of the rest (1.4.3)', () => {
    expect(requiredRatio(16, 400)).toBe(4.5);
    expect(requiredRatio(24, 400)).toBe(3);
    expect(requiredRatio(18.67, 700)).toBe(3);
    expect(requiredRatio(18.67, 400)).toBe(4.5);
  });
});

describe('ownTextContrast', () => {
  it('measures the text colour on the popup background', () => {
    expect(ownTextContrast(tipText())).toBeCloseTo(17.4, 1);
  });

  it('blends a translucent text colour over the background', () => {
    const half = ownTextContrast(tipText({ color: 'rgba(255, 255, 255, 0.5)' }));
    expect(half).toBeGreaterThan(1);
    expect(half).toBeLessThan(17.4);
  });
});

describe('ownTextSettled', () => {
  it('settles readable text on a popup that is on top and paints its own background', () => {
    expect(ownTextSettled(ownCover(tipText()))).toBe(true);
  });

  it('keeps the question for low-contrast popup text (#777 on #888)', () => {
    const low = tipText({
      color: 'rgb(119, 119, 119)',
      layers: [layer({ backgroundColor: 'rgb(136, 136, 136)', inPopup: true }), layer()],
    });
    expect(ownTextSettled(ownCover(low))).toBe(false);
    // Large text needs only 3:1, and 1.3:1 is still below it.
    expect(ownTextSettled(ownCover({ ...low, fontSizePx: 32 }))).toBe(false);
  });

  it('keeps the question when something is drawn over the popup text', () => {
    expect(ownTextSettled(ownCover(tipText({ hits: ['popup', 'other', 'popup'] })))).toBe(false);
    expect(ownTextSettled(ownCover(tipText({ hits: ['popup', 'unknown'] })))).toBe(false);
    expect(ownTextSettled(ownCover(tipText({ hits: [] })))).toBe(false);
  });

  it('keeps the question when the background is not the popup own solid colour', () => {
    const seeThrough = tipText({
      layers: [layer({ inPopup: true }), layer({ backgroundColor: 'rgb(26, 26, 26)' })],
    });
    expect(ownTextSettled(ownCover(seeThrough))).toBe(false);
  });

  it('is false for text outside the popup and when nothing was read', () => {
    expect(ownTextSettled({ ...ownCover(tipText()), insidePopup: false })).toBe(false);
    expect(ownTextSettled({ insidePopup: true, under: [], lines: [] })).toBe(false);
    expect(ownTextSettled(null)).toBe(false);
    expect(ownTextSettled(undefined)).toBe(false);
  });
});

describe('popupOverlapSelectors', () => {
  it('lists contrast questions caused by an overlap, in a state', () => {
    const findings = [
      contrast('#stores > li:nth-child(1)'),
      contrast('#size-label', 'elmPartiallyObscuring'),
      contrast('#size-label', 'elmPartiallyObscuring'),
      contrast('#hero', 'bgImage'),
      contrast('#fine-print', 'bgOverlap', { tier: 'violation' }),
      contrast('my-card >>> p'),
      question('static/aria-valid-attr-value', '#region', 'controlsWithinPopup'),
    ];
    expect(popupOverlapSelectors(findings, STATE)).toEqual([
      '#stores > li:nth-child(1)',
      '#size-label',
    ]);
  });

  it('lists nothing in the default state, where the explorer opened nothing', () => {
    expect(
      popupOverlapSelectors(
        [contrast('#size-label', 'bgOverlap', { state: 'default' })],
        'default',
      ),
    ).toEqual([]);
  });
});

describe('settlePopupOverlaps', () => {
  it("drops the questions the state's own popup causes and keeps the rest", () => {
    const covered = contrast('#size-41');
    const byOther = contrast('#banner-text');
    const inside = contrast('#region-flanders');
    const image = contrast('#hero', 'bgImage');
    const out = settlePopupOverlaps(
      [covered, byOther, inside, image],
      new Map<string, PopupCover | null>([
        ['#size-41', cover()],
        ['#banner-text', cover({ lines: ['other'] })],
        ['#region-flanders', cover({ insidePopup: true })],
        ['#hero', cover()],
      ]),
    );
    expect(out).toEqual([byOther, inside, image]);
  });

  it("drops the partial-overlap question about a popup's own readable text (#188)", () => {
    const tip = contrast('#password-tip', 'elmPartiallyObscuring');
    const low = contrast('#low-tip', 'elmPartiallyObscuring');
    // Text under a popup is #255's case; a bgOverlap question inside the popup stays.
    const underOwn = contrast('#password-tip', 'bgOverlap');
    const covers = new Map<string, PopupCover | null>([
      ['#password-tip', ownCover(tipText())],
      ['#low-tip', ownCover(tipText({ color: 'rgb(60, 60, 60)' }))],
    ]);
    expect(settlePopupOverlaps([tip, low, underOwn], covers)).toEqual([low, underOwn]);
  });

  it('keeps every question when the page could not be read', () => {
    const list = [contrast('#size-41')];
    expect(settlePopupOverlaps(list, new Map())).toEqual(list);
    expect(settlePopupOverlaps(list, new Map([['#size-41', null]]))).toEqual(list);
  });

  it('never drops a violation', () => {
    const v = contrast('#size-41', 'bgOverlap', { tier: 'violation' });
    expect(settlePopupOverlaps([v], new Map([['#size-41', cover()]]))).toEqual([v]);
  });
});

const read = (over: Partial<ControlsRead> = {}): ControlsRead => ({
  haspopup: 'listbox',
  controls: [{ id: 'region-list', exists: true, role: 'listbox' }],
  ...over,
});

describe('controlsSettled', () => {
  it('is true when the popup exists and has the role aria-haspopup promises', () => {
    expect(controlsSettled(read())).toBe(true);
    expect(
      controlsSettled(
        read({ haspopup: 'true', controls: [{ id: 'm', exists: true, role: 'menu' }] }),
      ),
    ).toBe(true);
    expect(
      controlsSettled(
        read({ haspopup: 'dialog', controls: [{ id: 'd', exists: true, role: 'dialog' }] }),
      ),
    ).toBe(true);
  });

  it('is true when one of several controlled elements is the popup', () => {
    expect(
      controlsSettled(
        read({
          controls: [
            { id: 'status', exists: true, role: 'status' },
            { id: 'region-list', exists: true, role: 'listbox' },
          ],
        }),
      ),
    ).toBe(true);
  });

  it('is false when an id names nothing on the page (the popup may be added on open)', () => {
    expect(
      controlsSettled(
        read({
          controls: [
            { id: 'region-list', exists: true, role: 'listbox' },
            { id: 'missing', exists: false },
          ],
        }),
      ),
    ).toBe(false);
    expect(controlsSettled(read({ controls: [] }))).toBe(false);
  });

  it('is false when the controlled element is not the promised kind of popup', () => {
    expect(controlsSettled(read({ controls: [{ id: 'x', exists: true, role: 'menu' }] }))).toBe(
      false,
    );
    expect(controlsSettled(read({ controls: [{ id: 'x', exists: true }] }))).toBe(false);
  });

  it('is false for an aria-haspopup value it does not know, and when nothing was read', () => {
    expect(controlsSettled(read({ haspopup: 'yes' }))).toBe(false);
    expect(controlsSettled(read({ haspopup: '' }))).toBe(false);
    expect(controlsSettled(null)).toBe(false);
  });
});

describe('settleControlsQuestions', () => {
  it("drops axe's aria-controls question when the popup is on the page", () => {
    const region = question('static/aria-valid-attr-value', '#region', 'controlsWithinPopup');
    const empty = question('static/aria-valid-attr-value', '#tabs', 'empty');
    const invalid = question('static/aria-valid-attr-value', '#mute', undefined, {
      tier: 'violation',
    });
    const findings = [region, empty, invalid];
    expect(controlsQuestionSelectors(findings)).toEqual(['#region']);
    expect(settleControlsQuestions(findings, new Map([['#region', read()]]))).toEqual([
      empty,
      invalid,
    ]);
  });

  it('keeps the question when the popup is missing or could not be read', () => {
    const region = question('static/aria-valid-attr-value', '#region', 'controlsWithinPopup');
    const missing = read({ controls: [{ id: 'region-list', exists: false }] });
    expect(settleControlsQuestions([region], new Map([['#region', missing]]))).toEqual([region]);
    expect(settleControlsQuestions([region], new Map())).toEqual([region]);
  });
});
