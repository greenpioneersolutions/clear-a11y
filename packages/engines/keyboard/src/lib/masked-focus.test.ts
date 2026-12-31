import type { Page, ScreenshotMasking } from '@clear-a11y/browser';
import { describe, expect, it, vi } from 'vitest';
import {
  claimMaskedFocusCrop,
  focusEvidenceShot,
  MAX_MASKED_FOCUS_CROPS_PER_STEP,
  MASK_FORCED_COLORS_STYLE,
  maskedFocusCropper,
  samePlace,
  takeMaskedFocusCrop,
  type FocusPlace,
  type MaskedFocusCropper,
} from './masked-focus.js';
import { decodePng } from './png.js';
import type { FocusMeasure } from './screenshot.js';

const place = (over: Partial<FocusPlace> = {}): FocusPlace => ({
  focused: true,
  scroll: { x: 0, y: 400 },
  rect: { x: 20, y: 30, width: 80, height: 24 },
  ...over,
});

/** A stand-in for the step's masking: only its identity matters to the cap. */
const masking = () => ({}) as ScreenshotMasking;

/** A page whose `evaluate` only waits (nextFrames); places come from the cropper. */
const page = { evaluate: vi.fn(async () => undefined) } as unknown as Page;

const clip = { x: 12, y: 22, width: 96, height: 40 };

/** A cropper whose `place` returns `places` in turn and whose capture returns `png`. */
function cropper(
  places: FocusPlace[],
  png: Buffer | Error = Buffer.from('masked'),
  claim = () => true,
): MaskedFocusCropper & { capture: ReturnType<typeof vi.fn> } {
  const queue = [...places];
  return {
    place: vi.fn(async () => queue.shift() ?? place({ focused: false })),
    claim: vi.fn(claim),
    capture: vi.fn(async () => {
      if (png instanceof Error) throw png;
      return png;
    }),
  };
}

const rgba = (width: number, height: number, v: number) => ({
  width,
  height,
  data: new Uint8Array(width * height * 4).fill(v),
});

const measure = (over: Partial<FocusMeasure> = {}): FocusMeasure => ({
  indicator: 'none',
  change: { total: 12, changed: 0, ratio: 0, bbox: null, strong: 0, maxContrast: 1 },
  focusedPng: Buffer.from('unmasked focused crop'),
  clip,
  crops: { unfocused: rgba(4, 3, 255), focused: rgba(4, 3, 250) },
  ...over,
});

describe('samePlace (masked focus crops, ADR 0035 Amendment 4)', () => {
  it('accepts the same focus, scroll and box, with sub-pixel rounding', () => {
    expect(samePlace(place(), place())).toBe(true);
    expect(
      samePlace(
        place(),
        place({ scroll: { x: 0, y: 400.4 }, rect: { x: 20.3, y: 30, width: 80, height: 24 } }),
      ),
    ).toBe(true);
  });

  it('refuses when focus moved away, before or now', () => {
    expect(samePlace(place(), place({ focused: false }))).toBe(false);
    expect(samePlace(place({ focused: false }), place())).toBe(false);
  });

  it('refuses when the window scrolled', () => {
    expect(samePlace(place(), place({ scroll: { x: 0, y: 401 } }))).toBe(false);
    expect(samePlace(place(), place({ scroll: { x: 3, y: 400 } }))).toBe(false);
  });

  it('refuses when the element moved, resized or is gone', () => {
    expect(samePlace(place(), place({ rect: { x: 20, y: 31, width: 80, height: 24 } }))).toBe(
      false,
    );
    expect(samePlace(place(), place({ rect: { x: 20, y: 30, width: 90, height: 24 } }))).toBe(
      false,
    );
    expect(samePlace(place(), place({ rect: null }))).toBe(false);
    expect(samePlace(place({ rect: null }), place({ rect: null }))).toBe(false);
  });
});

describe('claimMaskedFocusCrop', () => {
  it(`allows ${MAX_MASKED_FOCUS_CROPS_PER_STEP} masked focus crops per step`, () => {
    const step = masking();
    const claims = Array.from({ length: MAX_MASKED_FOCUS_CROPS_PER_STEP + 2 }, () =>
      claimMaskedFocusCrop(step),
    );
    expect(claims.filter(Boolean)).toHaveLength(MAX_MASKED_FOCUS_CROPS_PER_STEP);
    expect(claims.slice(MAX_MASKED_FOCUS_CROPS_PER_STEP)).toEqual([false, false]);
  });

  it('counts each step on its own', () => {
    const a = masking();
    const b = masking();
    expect(claimMaskedFocusCrop(a, 1)).toBe(true);
    expect(claimMaskedFocusCrop(a, 1)).toBe(false);
    expect(claimMaskedFocusCrop(b, 1)).toBe(true);
  });

  it('keeps the cap small', () => {
    expect(MAX_MASKED_FOCUS_CROPS_PER_STEP).toBeGreaterThan(0);
    expect(MAX_MASKED_FOCUS_CROPS_PER_STEP).toBeLessThanOrEqual(5);
  });
});

describe('maskedFocusCropper', () => {
  const config = (screenshots: boolean) =>
    ({ output: { screenshots } }) as Parameters<typeof maskedFocusCropper>[0]['config'];

  it('is undefined off masked flow steps, so focus crops are stored as before', () => {
    expect(maskedFocusCropper({ page, config: config(true) })).toBeUndefined();
  });

  it('is undefined when screenshots are off', () => {
    expect(
      maskedFocusCropper({ page, config: config(false), screenshotMasking: masking() }),
    ).toBeUndefined();
  });

  it('is defined on a masked flow step with screenshots on', () => {
    expect(
      maskedFocusCropper({ page, config: config(true), screenshotMasking: masking() }),
    ).toBeDefined();
  });
});

describe('the masked capture', () => {
  it('keeps the mask black in forced colors and never captures the full page', async () => {
    const screenshot = vi.fn(async () => Buffer.from('masked'));
    const shotPage = { screenshot } as unknown as Page;
    const step = {
      color: '#000000',
      stats: { masked: 0, failed: 0, dropped: [] as string[] },
      prepare: async () => ({
        locators: [],
        verify: async () => true,
        checkImage: async () => ({ ok: true }),
        cleanup: async () => undefined,
      }),
      vouch: vi.fn(),
      isMasked: () => true,
    } as unknown as ScreenshotMasking;
    const c = maskedFocusCropper({
      page: shotPage,
      config: { output: { screenshots: true } } as Parameters<
        typeof maskedFocusCropper
      >[0]['config'],
      screenshotMasking: step,
    });
    await c?.capture(shotPage, clip);
    const options = (screenshot.mock.calls[0] as unknown as [Record<string, unknown>])[0];
    expect(options).toMatchObject({ clip, maskColor: '#000000', style: MASK_FORCED_COLORS_STYLE });
    expect(options.fullPage).toBeUndefined();
    expect(MASK_FORCED_COLORS_STYLE).toContain('x-pw-glass');
    // Never the mark page elements carry: they keep their forced-colors rendering.
    expect(MASK_FORCED_COLORS_STYLE).not.toContain('data-clear-a11y-mask');
    expect(MASK_FORCED_COLORS_STYLE).toContain('forced-color-adjust: none !important');
  });
});

describe('takeMaskedFocusCrop', () => {
  it('returns the masked capture while focus and layout stay put', async () => {
    const png = Buffer.from('masked');
    const c = cropper([place(), place()], png);
    const got = await takeMaskedFocusCrop(page, '#go', place(), clip, c);
    expect(got).toBe(png);
    expect(c.capture).toHaveBeenCalledWith(page, clip);
  });

  it('takes nothing when focus moved before the masked crop', async () => {
    const c = cropper([place({ focused: false })]);
    expect(await takeMaskedFocusCrop(page, '#go', place(), clip, c)).toBeUndefined();
    expect(c.claim).not.toHaveBeenCalled();
    expect(c.capture).not.toHaveBeenCalled();
  });

  it('takes nothing when the page scrolled before the masked crop', async () => {
    const c = cropper([place({ scroll: { x: 0, y: 0 } })]);
    expect(await takeMaskedFocusCrop(page, '#go', place(), clip, c)).toBeUndefined();
    expect(c.capture).not.toHaveBeenCalled();
  });

  it('takes nothing once the step cap is spent', async () => {
    const c = cropper([place()], Buffer.from('masked'), () => false);
    expect(await takeMaskedFocusCrop(page, '#go', place(), clip, c)).toBeUndefined();
    expect(c.capture).not.toHaveBeenCalled();
  });

  it('drops the capture when focus or layout moved while it was taken', async () => {
    const moved = cropper([place(), place({ rect: { x: 20, y: 60, width: 80, height: 24 } })]);
    expect(await takeMaskedFocusCrop(page, '#go', place(), clip, moved)).toBeUndefined();
    const blurred = cropper([place(), place({ focused: false })]);
    expect(await takeMaskedFocusCrop(page, '#go', place(), clip, blurred)).toBeUndefined();
  });

  it('gives nothing when masking refuses the shot', async () => {
    const c = cropper([place(), place()], new Error("the mask can't be computed"));
    expect(await takeMaskedFocusCrop(page, '#go', place(), clip, c)).toBeUndefined();
  });
});

describe('focusEvidenceShot', () => {
  it('off masked steps: the three panels when both crops were kept', () => {
    const shot = focusEvidenceShot(measure(), false);
    expect(shot?.panels).toBe(true);
    expect(shot?.masked).toBe(false);
    expect(decodePng(shot?.png as Buffer).width).toBe(4 * 3 + 8 * 2);
  });

  it('off masked steps: the focused crop alone without crops', () => {
    const m = measure({ crops: undefined });
    expect(focusEvidenceShot(m, false)).toEqual({
      png: m.focusedPng,
      panels: false,
      masked: false,
    });
  });

  it('on a masked step: only the masked crop, never a measured one', () => {
    const maskedPng = Buffer.from('masked crop');
    const m = measure({ maskedPng });
    const shot = focusEvidenceShot(m, true);
    expect(shot?.png).toBe(maskedPng);
    expect(shot).toEqual({ png: maskedPng, panels: false, masked: true });
  });

  it('on a masked step without a masked crop: no image at all', () => {
    expect(focusEvidenceShot(measure(), true)).toBeNull();
    expect(focusEvidenceShot(measure({ crops: undefined, indicator: 'hidden' }), true)).toBeNull();
  });
});
