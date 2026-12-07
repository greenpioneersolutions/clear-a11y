import type { Finding, Rect } from '@clear-a11y/core';
import {
  encodePng,
  type NativeNode,
  type NativeSnapshot,
  type RgbaImage,
  type TextContrast,
} from '@clear-a11y/device';
import {
  button,
  context,
  fillRect,
  node,
  rect,
  root,
  snapshot,
  solidImage,
  text,
} from '../test/visual-helpers.js';
import {
  contrastCheck,
  createContrastCheck,
  failsSpacing,
  isUndersized,
  matchTextNodes,
  orientationLockCheck,
  targetSizeCheck,
  textScalingCheck,
  toHex,
  visualChecks,
  visualRules,
} from './visual.js';

describe('visualRules', () => {
  it('declares the four visual rules with their binding criteria and tiers', () => {
    expect(visualRules.map((r) => [r.id, r.wcag, r.tier, r.engine])).toEqual([
      ['native/target-size', ['2.5.8'], 'likely', 'engine-native'],
      ['native/contrast', ['1.4.3'], 'likely', 'engine-native'],
      ['native/text-scaling', ['1.4.4'], 'likely', 'engine-native'],
      ['native/orientation-lock', ['1.3.4'], 'needs-review', 'engine-native'],
    ]);
    for (const rule of visualRules) {
      expect(rule.title).not.toBe('');
      expect(rule.description).not.toBe('');
      expect(rule.fix).not.toBe('');
    }
  });

  it('runs four checks', () => {
    expect(visualChecks).toHaveLength(4);
    expect(visualChecks).toContain(targetSizeCheck);
    expect(visualChecks).toContain(contrastCheck);
    expect(visualChecks).toContain(textScalingCheck);
    expect(visualChecks).toContain(orientationLockCheck);
  });
});

// ---------------------------------------------------------------------------------------------
// target-size
// ---------------------------------------------------------------------------------------------

describe('isUndersized', () => {
  it('is true when either side is under 24pt, with a small tolerance', () => {
    expect(isUndersized(rect(0, 0, 16, 16))).toBe(true);
    expect(isUndersized(rect(0, 0, 100, 20))).toBe(true);
    expect(isUndersized(rect(0, 0, 20, 100))).toBe(true);
    expect(isUndersized(rect(0, 0, 24, 24))).toBe(false);
    expect(isUndersized(rect(0, 0, 23.995, 24))).toBe(false);
  });
});

describe('failsSpacing', () => {
  const small = rect(100, 100, 16, 16); // center 108,108

  it('fails when the 24pt circle reaches another target box', () => {
    expect(failsSpacing(small, [{ bounds: rect(118, 100, 60, 40), undersized: false }])).toBe(true);
  });

  it('passes when the circle only touches another target box (exactly 12pt away)', () => {
    expect(failsSpacing(small, [{ bounds: rect(120, 100, 60, 40), undersized: false }])).toBe(
      false,
    );
  });

  it("fails when two undersized targets' circles overlap, even if boxes are out of reach", () => {
    expect(failsSpacing(small, [{ bounds: rect(126, 106, 4, 4), undersized: true }])).toBe(true);
  });

  it('ignores circles of targets that are not undersized: only their box counts', () => {
    expect(failsSpacing(small, [{ bounds: rect(126, 106, 4, 4), undersized: false }])).toBe(false);
  });

  it('passes when the circles are exactly 24pt apart', () => {
    expect(failsSpacing(small, [{ bounds: rect(130, 106, 4, 4), undersized: true }])).toBe(false);
  });

  it('passes with no other targets', () => {
    expect(failsSpacing(small, [])).toBe(false);
  });
});

describe('native/target-size', () => {
  const run = (children: NativeNode[]) => {
    const t = context({ default: snapshot(root(children)) });
    return { ...t, findings: targetSizeCheck(t.ctx) };
  };

  it('flags a 16 × 16 button crowded by another control, and records a pass for the large one', () => {
    const { findings, passes } = run([
      button('0/0', rect(100, 100, 16, 16), { id: 'close_small', label: 'Close' }),
      button('0/1', rect(118, 100, 60, 40), { id: 'save', label: 'Save' }),
    ]);
    expect(findings).toHaveLength(1);
    expect(findings).toEqual([
      expect.objectContaining({
        ruleId: 'native/target-size',
        tier: 'likely',
        confidence: 0.85,
        wcag: ['2.5.8'],
        engine: 'engine-native',
        target: { selector: 'id=close_small', role: 'button', name: 'Close' },
        page: { url: 'app://org.example/home', state: 'default', viewport: 'Pixel 8' },
      }),
    ]);
    expect(findings[0]?.evidence.data).toEqual({ width: 16, height: 16 });
    expect(findings[0]?.message).toMatch(/16 × 16 points/);
    expect(passes).toEqual([
      {
        ruleId: 'native/target-size',
        wcag: ['2.5.8'],
        selector: 'id=save',
        evidence: { data: { width: 60, height: 40 } },
      },
    ]);
  });

  it('applies the spacing exception to a small control with room around it', () => {
    const { findings } = run([
      button('0/0', rect(100, 100, 16, 16), { id: 'close_small' }),
      button('0/1', rect(200, 300, 60, 40), { id: 'save' }),
    ]);
    expect(findings).toEqual([]);
  });

  it('flags both of two small controls whose circles overlap', () => {
    const { findings } = run([
      button('0/0', rect(100, 100, 16, 16), { id: 'a' }),
      button('0/1', rect(126, 106, 4, 4), { id: 'b' }),
    ]);
    expect(findings.map((f) => f.target.selector)).toEqual(['id=a', 'id=b']);
  });

  it('passes two small controls whose circles only touch', () => {
    const { findings } = run([
      button('0/0', rect(100, 100, 16, 16), { id: 'a' }),
      button('0/1', rect(130, 106, 4, 4), { id: 'b' }),
    ]);
    expect(findings).toEqual([]);
  });

  it('flags a wide but short control (height under 24pt)', () => {
    const { findings } = run([
      button('0/0', rect(100, 100, 100, 20), { id: 'thin' }),
      button('0/1', rect(100, 121, 100, 40), { id: 'next' }),
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.evidence.data).toEqual({ width: 100, height: 20 });
  });

  it('ignores disabled, invisible, inaccessible and non-actionable small nodes', () => {
    const { findings, passes } = run([
      button('0/0', rect(100, 100, 16, 16), { id: 'disabled', enabled: false }),
      button('0/1', rect(100, 200, 16, 16), { id: 'hidden', visible: false }),
      button('0/2', rect(100, 300, 16, 16), { id: 'inaccessible', accessible: false }),
      text('0/3', 'Note', rect(100, 400, 16, 16), { id: 'label' }),
      button('0/4', rect(118, 100, 60, 40), { id: 'n1' }),
      button('0/5', rect(118, 200, 60, 40), { id: 'n2' }),
      button('0/6', rect(118, 300, 60, 40), { id: 'n3' }),
      button('0/7', rect(118, 400, 60, 40), { id: 'n4' }),
    ]);
    expect(findings).toEqual([]);
    expect(passes.map((p) => p.selector)).toEqual(['id=n1', 'id=n2', 'id=n3', 'id=n4']);
  });

  it('skips an inline link inside a text block (its parent has role text)', () => {
    const { findings } = run([
      text('0/0', 'Read our terms of service', rect(0, 90, 400, 40), {}, [
        button('0/0/0', rect(100, 100, 16, 16), { id: 'terms_link', role: 'link' }),
      ]),
      button('0/1', rect(118, 100, 60, 40), { id: 'save' }),
    ]);
    expect(findings).toEqual([]);
  });

  it('does not compare a control with the actionable row that contains it', () => {
    const { findings, passes } = run([
      button('0/0', rect(0, 90, 400, 40), {
        id: 'row',
        children: [button('0/0/0', rect(100, 100, 16, 16), { id: 'favorite' })],
      }),
    ]);
    expect(findings).toEqual([]);
    expect(passes.map((p) => p.selector)).toEqual(['id=row']);
  });

  it('counts a disabled neighbour as no target at all', () => {
    const { findings } = run([
      button('0/0', rect(100, 100, 16, 16), { id: 'close_small' }),
      button('0/1', rect(118, 100, 60, 40), { id: 'off', enabled: false }),
    ]);
    expect(findings).toEqual([]);
  });

  it('works without a recordPass callback', () => {
    const t = context({
      default: snapshot(root([button('0/0', rect(0, 0, 48, 48), { id: 'ok' })])),
    });
    const { recordPass: _ignored, ...withoutPasses } = t.ctx;
    expect(targetSizeCheck(withoutPasses)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
// contrast
// ---------------------------------------------------------------------------------------------

const PNG = new Uint8Array([137, 80, 78, 71]);
const IMAGE: RgbaImage = { width: 1, height: 1, data: new Uint8Array(4) };
const measured = (ratio: number): TextContrast => ({
  ratio,
  foreground: [170, 170, 170],
  background: [255, 255, 255],
});

/** Fake pixel functions: the contrast of each text region comes from `byArea`. */
function fakePixels(byArea: (area: Rect) => TextContrast | undefined) {
  return {
    decodePng: vi.fn((_bytes: Uint8Array): RgbaImage => IMAGE),
    textContrast: vi.fn((_image: RgbaImage, area: Rect): TextContrast | undefined => byArea(area)),
  };
}

describe('toHex', () => {
  it('formats colors as lowercase #rrggbb, rounding and clamping channels', () => {
    expect(toHex([170, 170, 170])).toBe('#aaaaaa');
    expect(toHex([0, 15, 255])).toBe('#000fff');
    expect(toHex([89.6, -3, 300])).toBe('#5a00ff');
  });
});

describe('native/contrast', () => {
  const lowText = text('0/0', 'Terms apply', rect(10, 10, 40, 20), { id: 'low_contrast_text' });
  const withShot = (children: NativeNode[], over: Partial<NativeSnapshot> = {}) =>
    context({ default: snapshot(root(children), { screenshot: PNG, ...over }) });

  it('flags text under 3:1 as likely, measured on the node in screenshot pixels', () => {
    const pixels = fakePixels(() => measured(2.3235));
    const { ctx } = withShot([lowText]);
    const findings = createContrastCheck(pixels)(ctx);
    expect(findings).toEqual([
      expect.objectContaining({
        ruleId: 'native/contrast',
        tier: 'likely',
        confidence: 0.75,
        wcag: ['1.4.3'],
        target: { selector: 'id=low_contrast_text', role: 'text', name: 'Terms apply' },
      }),
    ]);
    expect(findings[0]?.evidence.data).toEqual({
      ratio: 2.32,
      foreground: '#aaaaaa',
      background: '#ffffff',
    });
    expect(findings[0]?.question).toBeUndefined();
    expect(findings[0]?.message).toContain('2.32:1');
    expect(pixels.decodePng).toHaveBeenCalledWith(PNG);
    // 10,10 40×20 pt at scale 2 → 20,20 80×40 px.
    expect(pixels.textContrast).toHaveBeenCalledWith(IMAGE, rect(20, 20, 80, 40));
  });

  it('asks about text size for ratios from 3:1 up to 4.5:1', () => {
    const { ctx } = withShot([lowText]);
    const findings = createContrastCheck(fakePixels(() => measured(3.8)))(ctx);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      ruleId: 'native/contrast',
      tier: 'needs-review',
      confidence: 0.5,
      question: 'Is this text at least 18pt, or 14pt bold? Then 3:1 is enough.',
    });
    expect(findings[0]?.evidence.data).toMatchObject({ ratio: 3.8 });
  });

  it('puts the boundaries at exactly 3:1 (needs-review) and 4.5:1 (passes)', () => {
    const tierFor = (ratio: number): string[] => {
      const { ctx } = withShot([lowText]);
      return createContrastCheck(fakePixels(() => measured(ratio)))(ctx).map((f) => f.tier);
    };
    expect(tierFor(2.999)).toEqual(['likely']);
    expect(tierFor(3)).toEqual(['needs-review']);
    expect(tierFor(4.499)).toEqual(['needs-review']);
    expect(tierFor(4.5)).toEqual([]);
    expect(tierFor(7)).toEqual([]);
  });

  it('reports nothing when the region has no measurable text', () => {
    const { ctx } = withShot([lowText]);
    expect(createContrastCheck(fakePixels(() => undefined))(ctx)).toEqual([]);
  });

  it('reports nothing and decodes nothing without a screenshot', () => {
    const pixels = fakePixels(() => measured(1.5));
    const { ctx } = context({ default: snapshot(root([lowText])) });
    expect(createContrastCheck(pixels)(ctx)).toEqual([]);
    expect(pixels.decodePng).not.toHaveBeenCalled();
  });

  it('decodes the screenshot once for all text on the screen', () => {
    const pixels = fakePixels(() => measured(2));
    const { ctx } = withShot([
      text('0/0', 'One', rect(10, 10, 40, 20), { id: 'one' }),
      text('0/1', 'Two', rect(10, 40, 40, 20), { id: 'two' }),
      text('0/2', 'Three', rect(10, 70, 40, 20), { id: 'three' }),
    ]);
    const findings = createContrastCheck(pixels)(ctx);
    expect(findings.map((f) => f.target.selector)).toEqual(['id=one', 'id=two', 'id=three']);
    expect(pixels.decodePng).toHaveBeenCalledTimes(1);
    expect(pixels.textContrast).toHaveBeenCalledTimes(3);
  });

  it('checks text and filled text fields only, skipping hidden, disabled, empty and tiny text', () => {
    const pixels = fakePixels(() => measured(2));
    const { ctx } = withShot([
      text('0/0', 'Visible', rect(10, 10, 40, 20), { id: 'checked_text' }),
      node('0/1', {
        role: 'textfield',
        text: 'jane@example.com',
        id: 'checked_field',
        bounds: rect(10, 40, 200, 40),
      }),
      node('0/2', {
        role: 'textfield',
        text: '',
        id: 'empty_field',
        bounds: rect(10, 90, 200, 40),
      }),
      button('0/3', rect(10, 140, 100, 40), { id: 'button', text: 'Buy' }),
      text('0/4', 'Hidden', rect(10, 190, 40, 20), { id: 'hidden', visible: false }),
      text('0/5', 'Off', rect(10, 220, 40, 20), { id: 'disabled', enabled: false }),
      text('0/6', '   ', rect(10, 250, 40, 20), { id: 'blank' }),
      text('0/7', 'Tiny', rect(10, 280, 40, 5.9), { id: 'tiny' }),
      text('0/8', 'Small', rect(10, 300, 40, 6), { id: 'six_points' }),
    ]);
    const findings = createContrastCheck(pixels)(ctx);
    expect(findings.map((f) => f.target.selector)).toEqual([
      'id=checked_text',
      'id=checked_field',
      'id=six_points',
    ]);
  });

  it('does not decode when no text is on the screen', () => {
    const pixels = fakePixels(() => measured(2));
    const { ctx } = withShot([button('0/0', rect(0, 0, 48, 48))]);
    expect(createContrastCheck(pixels)(ctx)).toEqual([]);
    expect(pixels.decodePng).not.toHaveBeenCalled();
  });

  it('logs and reports nothing when the screenshot cannot be decoded', () => {
    const pixels = {
      decodePng: (_bytes: Uint8Array): RgbaImage => {
        throw new Error('bad PNG signature');
      },
      textContrast: vi.fn((): TextContrast | undefined => measured(2)),
    };
    const { ctx, warnings } = withShot([lowText]);
    expect(createContrastCheck(pixels)(ctx)).toEqual([]);
    expect(pixels.textContrast).not.toHaveBeenCalled();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('bad PNG signature');
  });

  it('measures a real PNG screenshot end to end', () => {
    // 100 × 50 pt at scale 2. The text node covers 20,20 80×40 px; a quarter of it is #AAAAAA.
    const image = solidImage(200, 100, [255, 255, 255]);
    fillRect(image, rect(30, 30, 40, 20), [170, 170, 170]);
    const { ctx } = withShot([lowText], {
      screen: { width: 100, height: 50 },
      screenshot: encodePng(image),
    });
    const findings = contrastCheck(ctx);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.tier).toBe('likely');
    expect(findings[0]?.evidence.data).toEqual({
      ratio: 2.32,
      foreground: '#aaaaaa',
      background: '#ffffff',
    });

    const dark = solidImage(200, 100, [255, 255, 255]);
    fillRect(dark, rect(30, 30, 40, 20), [89, 89, 89]);
    const ok = withShot([lowText], {
      screen: { width: 100, height: 50 },
      screenshot: encodePng(dark),
    });
    expect(contrastCheck(ok.ctx)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
// text-scaling
// ---------------------------------------------------------------------------------------------

describe('matchTextNodes', () => {
  const paths = (pairs: ReturnType<typeof matchTextNodes>) =>
    pairs.map((p) => [p.base.path, p.scaled.path]);

  it('matches by id first, even when the text changed', () => {
    const d = [text('d0', 'Sign in', rect(0, 0, 10, 10), { id: 'a' })];
    const s = [text('s0', 'Something else', rect(0, 0, 10, 10), { id: 'a' })];
    expect(paths(matchTextNodes(d, s))).toEqual([['d0', 's0']]);
  });

  it('prefers id matches over text matches for repeated text', () => {
    const d = [
      text('d0', 'Same', rect(0, 0, 10, 10), { id: 'x' }),
      text('d1', 'Same', rect(0, 0, 10, 10), { id: 'y' }),
    ];
    const s = [
      text('s0', 'Same', rect(0, 0, 10, 10), { id: 'y' }),
      text('s1', 'Same', rect(0, 0, 10, 10), { id: 'x' }),
    ];
    expect(paths(matchTextNodes(d, s))).toEqual([
      ['d0', 's1'],
      ['d1', 's0'],
    ]);
  });

  it('falls back to exact text when there is no id', () => {
    const d = [text('d0', 'Footer', rect(0, 0, 10, 10))];
    const s = [text('s0', 'Header', rect(0, 0, 10, 10)), text('s1', 'Footer', rect(0, 0, 10, 10))];
    expect(paths(matchTextNodes(d, s))).toEqual([['d0', 's1']]);
  });

  it('never matches by text across two different ids', () => {
    const d = [text('d0', 'Hello', rect(0, 0, 10, 10), { id: 'x' })];
    const s = [text('s0', 'Hello', rect(0, 0, 10, 10), { id: 'z' })];
    expect(matchTextNodes(d, s)).toEqual([]);
  });

  it('matches truncated text to the full text it starts with', () => {
    const d = [text('d0', 'Terms and conditions apply', rect(0, 0, 10, 10))];
    const s = [text('s0', 'Terms and cond…', rect(0, 0, 10, 10))];
    expect(paths(matchTextNodes(d, s))).toEqual([['d0', 's0']]);
  });

  it('uses each scaled node once', () => {
    const d = [text('d0', 'Dup', rect(0, 0, 10, 10)), text('d1', 'Dup', rect(0, 0, 10, 10))];
    const s = [text('s0', 'Dup', rect(0, 0, 10, 10))];
    expect(paths(matchTextNodes(d, s))).toEqual([['d0', 's0']]);
  });
});

describe('native/text-scaling', () => {
  const scaled = (tree: NativeNode, fontScale = 2): NativeSnapshot => snapshot(tree, { fontScale });
  const texts = (heights: number[]): NativeNode =>
    root(
      heights.map((h, i) =>
        text(`0/${i}`, `Line ${i}`, rect(16, 16 + i * 60, 300, h), { id: `t${i}` }),
      ),
    );
  const run = (base: NativeNode, ...larger: NativeSnapshot[]): Finding[] =>
    textScalingCheck(context({ default: snapshot(base), fontScaled: larger }).ctx);

  it('reports one screen-level finding when most text does not grow', () => {
    const findings = run(texts([20, 20, 20]), scaled(texts([20, 21, 20])));
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      ruleId: 'native/text-scaling',
      tier: 'likely',
      confidence: 0.8,
      wcag: ['1.4.4'],
      target: { selector: 'screen' },
      message: 'Text does not get larger when the user picks a larger text size.',
      page: { viewport: 'Pixel 8 · text 200%' },
    });
    expect(findings[0]?.evidence.data).toEqual({ fontScale: 2, matched: 3, notGrown: 3 });
  });

  it('reports the single text that does not grow when the rest of the screen does', () => {
    const findings = run(texts([20, 20, 20, 20]), scaled(texts([40, 40, 40, 20])));
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      tier: 'likely',
      confidence: 0.7,
      target: { selector: 'id=t3' },
      page: { viewport: 'Pixel 8 · text 200%' },
    });
    expect(findings[0]?.evidence.data).toMatchObject({ defaultHeight: 20, scaledHeight: 20 });
  });

  it('reports per text, not per screen, when fewer than three texts match', () => {
    const findings = run(texts([20, 20]), scaled(texts([20, 20])));
    expect(findings.map((f) => f.target.selector)).toEqual(['id=t0', 'id=t1']);
    expect(findings.every((f) => f.confidence === 0.7)).toBe(true);
  });

  it('treats 15% taller as grown', () => {
    expect(run(texts([20, 20, 20]), scaled(texts([23, 23, 23])))).toEqual([]);
    expect(run(texts([20, 20, 20]), scaled(texts([22.9, 23, 23])))).toHaveLength(1);
  });

  it('reports nothing when all text grows', () => {
    expect(run(texts([20, 20, 20]), scaled(texts([40, 40, 40])))).toEqual([]);
  });

  it('reports nothing without larger-text snapshots', () => {
    expect(run(texts([20, 20, 20]))).toEqual([]);
  });

  it('ignores hidden text and text missing from the larger snapshot', () => {
    const base = root([
      text('0/0', 'Visible', rect(16, 16, 300, 20), { id: 'a' }),
      text('0/1', 'Hidden', rect(16, 80, 300, 20), { id: 'b', visible: false }),
      text('0/2', 'Gone', rect(16, 140, 300, 20), { id: 'c' }),
    ]);
    const large = root([
      text('0/0', 'Visible', rect(16, 16, 300, 40), { id: 'a' }),
      text('0/1', 'Hidden', rect(16, 80, 300, 20), { id: 'b' }),
    ]);
    expect(run(base, scaled(large))).toEqual([]);
  });

  it('checks each larger text size separately', () => {
    const findings = run(
      texts([20, 20, 20]),
      scaled(texts([20, 20, 20]), 1.5),
      scaled(texts([20, 20, 20]), 2),
    );
    expect(findings.map((f) => f.page.viewport)).toEqual([
      'Pixel 8 · text 150%',
      'Pixel 8 · text 200%',
    ]);
    expect(new Set(findings.map((f) => f.id)).size).toBe(2);
  });

  it('skips the no-growth test for text sizes under 130%, but still finds truncation', () => {
    const base = root([
      text('0/0', 'A', rect(16, 16, 300, 20), { id: 'a' }),
      text('0/1', 'B', rect(16, 80, 300, 20), { id: 'b' }),
      text('0/2', 'Terms and conditions apply', rect(16, 140, 300, 20), { id: 'c' }),
    ]);
    const large = root([
      text('0/0', 'A', rect(16, 16, 300, 20), { id: 'a' }),
      text('0/1', 'B', rect(16, 80, 300, 20), { id: 'b' }),
      text('0/2', 'Terms and cond…', rect(16, 140, 300, 20), { id: 'c' }),
    ]);
    const findings = run(base, scaled(large, 1.2));
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ target: { selector: 'id=c' }, confidence: 0.75 });
  });

  describe('truncation', () => {
    it('flags text that ends with an ellipsis only at the larger size (matched by id)', () => {
      const base = root([
        text('0/0', 'Terms and conditions apply', rect(16, 16, 300, 20), {
          id: 'fixed_height_text',
        }),
      ]);
      const large = root([
        text('0/0', 'Terms and cond…', rect(16, 16, 300, 40), { id: 'fixed_height_text' }),
      ]);
      const findings = run(base, scaled(large));
      expect(findings).toHaveLength(1);
      expect(findings[0]).toMatchObject({
        tier: 'likely',
        confidence: 0.75,
        target: { selector: 'id=fixed_height_text' },
        page: { viewport: 'Pixel 8 · text 200%' },
      });
      expect(findings[0]?.message).toMatch(/cut off/);
    });

    it('flags three-dot truncation matched by the start of the text', () => {
      const base = root([text('0/0', 'Terms and conditions apply', rect(16, 16, 300, 20))]);
      const large = root([text('0/0', 'Terms and...', rect(16, 16, 300, 40))]);
      const findings = run(base, scaled(large));
      expect(findings).toHaveLength(1);
      expect(findings[0]?.confidence).toBe(0.75);
    });

    it('does not flag text that already ends with an ellipsis at the default size', () => {
      const base = root([text('0/0', 'Loading...', rect(16, 16, 300, 20), { id: 'l' })]);
      const large = root([text('0/0', 'Loading...', rect(16, 16, 300, 40), { id: 'l' })]);
      expect(run(base, scaled(large))).toEqual([]);
    });

    it('reports one finding per text: truncation wins over no growth', () => {
      const base = root([text('0/0', 'Terms and conditions apply', rect(16, 16, 300, 20))]);
      const large = root([text('0/0', 'Terms and…', rect(16, 16, 300, 20))]);
      const findings = run(base, scaled(large));
      expect(findings).toHaveLength(1);
      expect(findings[0]?.confidence).toBe(0.75);
    });
  });

  describe('clipping', () => {
    const inBox = (textBounds: Rect, over: Partial<NativeNode> = {}): NativeNode =>
      root([
        node('0/0', { bounds: rect(16, 100, 300, 20), ...over }, [
          text('0/0/0', 'Fixed height', textBounds, { id: 'fixed_height_text' }),
        ]),
      ]);

    it('flags text that outgrows its fixed-height container', () => {
      const findings = run(inBox(rect(16, 100, 300, 20)), scaled(inBox(rect(16, 100, 300, 40))));
      expect(findings).toHaveLength(1);
      expect(findings[0]).toMatchObject({
        tier: 'likely',
        confidence: 0.7,
        target: { selector: 'id=fixed_height_text' },
      });
      expect(findings[0]?.evidence.data).toMatchObject({ overflow: 20 });
    });

    it('allows up to 2pt of overflow', () => {
      expect(run(inBox(rect(16, 100, 300, 15)), scaled(inBox(rect(16, 100, 300, 22))))).toEqual([]);
    });

    it('does not compare with a scroll view or list container', () => {
      for (const role of ['scrollview', 'list'] as const) {
        expect(
          run(
            inBox(rect(16, 100, 300, 20), { role }),
            scaled(inBox(rect(16, 100, 300, 40), { role })),
          ),
        ).toEqual([]);
      }
    });

    it('does not compare with a hidden or empty container', () => {
      expect(
        run(
          inBox(rect(16, 100, 300, 20), { visible: false }),
          scaled(inBox(rect(16, 100, 300, 40), { visible: false })),
        ),
      ).toEqual([]);
      expect(
        run(
          inBox(rect(16, 100, 300, 20), { bounds: rect(0, 0, 0, 0) }),
          scaled(inBox(rect(16, 100, 300, 40), { bounds: rect(0, 0, 0, 0) })),
        ),
      ).toEqual([]);
    });

    it('flags text that runs past the screen edge, even inside a scroll view', () => {
      // Heights double, so only the width can produce a finding.
      const tree = (width: number, height: number): NativeNode =>
        root([
          node('0/0', { role: 'scrollview', bounds: rect(0, 0, 400, 800) }, [
            text('0/0/0', 'A long unbreakable line', rect(16, 200, width, height), {
              id: 'wide',
            }),
          ]),
        ]);
      const findings = run(tree(300, 20), scaled(tree(390, 40)));
      expect(findings).toHaveLength(1);
      expect(findings[0]).toMatchObject({ target: { selector: 'id=wide' }, confidence: 0.7 });
      expect(findings[0]?.evidence.data).toMatchObject({ overflow: 6 });
      expect(run(tree(300, 20), scaled(tree(385, 40)))).toEqual([]);
    });

    it('does not blame the larger text size for text already clipped at the default size', () => {
      expect(run(inBox(rect(16, 100, 300, 30)), scaled(inBox(rect(16, 100, 300, 60))))).toEqual([]);
    });
  });
});

// ---------------------------------------------------------------------------------------------
// orientation-lock
// ---------------------------------------------------------------------------------------------

describe('native/orientation-lock', () => {
  const base = snapshot(root([]));
  const run = (landscape?: NativeSnapshot): Finding[] =>
    orientationLockCheck(context({ default: base, ...(landscape ? { landscape } : {}) }).ctx);

  it('asks whether portrait-only is essential when the app refused to rotate', () => {
    const findings = run(snapshot(root([]), { orientation: 'portrait' }));
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      ruleId: 'native/orientation-lock',
      tier: 'needs-review',
      confidence: 0.6,
      wcag: ['1.3.4'],
      target: { selector: 'screen' },
      question: 'Is portrait-only essential for this screen (for example a bank check deposit)?',
      page: { viewport: 'Pixel 8' },
    });
  });

  it('flags a landscape device that still draws a portrait-shaped screen', () => {
    const findings = run(
      snapshot(root([]), { orientation: 'landscape', screen: { width: 400, height: 800 } }),
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]?.page.viewport).toBe('Pixel 8 · landscape');
    expect(findings[0]?.evidence.data).toEqual({
      orientation: 'landscape',
      width: 400,
      height: 800,
    });
  });

  it('passes when the screen rotated', () => {
    expect(
      run(snapshot(root([]), { orientation: 'landscape', screen: { width: 800, height: 400 } })),
    ).toEqual([]);
  });

  it('reports nothing when landscape was not captured', () => {
    expect(run()).toEqual([]);
  });
});
