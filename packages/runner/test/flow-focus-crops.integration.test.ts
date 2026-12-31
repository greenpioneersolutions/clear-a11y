import {
  createPageContext,
  launchBrowser,
  maskedArtifactSink,
  memoryArtifactSink,
  type ArtifactSink,
  type BrowserSession,
  type Page,
  type ScreenshotMasking,
} from '@clear-a11y/browser';
import { createRedactionSet, resolveConfig, type Finding } from '@clear-a11y/core';
import { createKeyboardEngine } from '@clear-a11y/engine-keyboard';
import { decodePng } from '@clear-a11y/engine-visual';
import { flowScreenshotMasking } from '../src/flow-screenshots.js';

/**
 * engine-keyboard's focus crops on a masked flow step (ADR 0035 Amendment 4): the indicator is
 * measured from captures without the mask that are never saved, and the crop stored as evidence is
 * a separate capture taken with the step's mask.
 */

// Made-up value (ADR 0036, section 5).
const EMAIL = 'reader@example.test';
const redaction = createRedactionSet([
  { placeholder: '${env:CLEAR_A11Y_FLOW_USER}', value: EMAIL },
]);

const VIEWPORT = { name: 'test', width: 800, height: 600 };
// Wide enough that the crop around the button takes in the typed field and the shown value.
const PAD = 40;

let session: BrowserSession;
beforeAll(async () => {
  session = await launchBrowser();
});
afterAll(async () => {
  await session.close();
});

type Box = { x: number; y: number; width: number; height: number };

/**
 * A row with a field holding the typed email, a button whose focus shows nothing, and text that
 * shows the email. The typed text and the shown text are pure red, and nothing else on the page
 * is, so a red pixel in a crop is an unmasked piece of them.
 */
async function checkoutRow(extra = ''): Promise<Page> {
  const { page } = await session.newPage(VIEWPORT);
  await page.setContent(
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Focus crop test</title><style>' +
      'body { margin: 40px; background: #fff; color: #1a1a1a; font: 16px/1.5 sans-serif; }' +
      '.row { display: flex; align-items: center; gap: 4px; }' +
      '#e { width: 180px; padding: 6px; text-align: right; color: #ff0000; }' +
      '#go { font: inherit; padding: 6px 12px; border: 2px solid #1a1a1a; background: #fff; color: #1a1a1a; }' +
      '#go:focus { outline: none; }' +
      '#who { color: #ff0000; white-space: nowrap; }' +
      '</style></head><body><main><h1>Checkout</h1><div class="row">' +
      '<input id="e" aria-label="Email"><button id="go" type="button">Go</button>' +
      `<span id="who">${EMAIL}</span></div>${extra}</main></body></html>`,
  );
  await page.fill('#e', EMAIL);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  return page;
}

/** Runs engine-keyboard on `page` as a flow step, with `masking` when given. */
async function scanStep(
  page: Page,
  artifacts: ArtifactSink,
  masking?: ScreenshotMasking,
): Promise<Finding[]> {
  const ctx = createPageContext({
    page,
    url: page.url(),
    viewport: VIEWPORT,
    config: resolveConfig({
      output: { screenshots: true },
      keyboard: { focusCropPadding: PAD },
    }),
    state: 'flow:checkout#1',
    stateMeta: { kind: 'flow' },
    artifacts,
    ...(masking ? { screenshotMasking: masking } : {}),
    flowStep: true,
  });
  return createKeyboardEngine().run(ctx);
}

const focusFinding = (findings: Finding[]) =>
  findings.find((f) => f.ruleId === 'keyboard/focus-not-visible' && f.target.selector === '#go');

/** Pure red pixels in `png` inside `box` (crop pixels), or in all of it. */
function redPixels(png: Uint8Array, box?: Box): number {
  const img = decodePng(png);
  const x0 = Math.max(0, Math.floor(box?.x ?? 0));
  const y0 = Math.max(0, Math.floor(box?.y ?? 0));
  const x1 = Math.min(img.width, Math.ceil(box ? box.x + box.width : img.width));
  const y1 = Math.min(img.height, Math.ceil(box ? box.y + box.height : img.height));
  let red = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * img.width + x) * 4;
      const [r = 0, g = 0, b = 0] = img.data.subarray(i, i + 3);
      if (r > 180 && g < 90 && b < 90) red++;
    }
  }
  return red;
}

/** `box` (viewport) intersected with `clip`, in the crop's own coordinates, or null. */
function inClip(box: Box, clip: Box): Box | null {
  const x = Math.max(box.x, clip.x);
  const y = Math.max(box.y, clip.y);
  const right = Math.min(box.x + box.width, clip.x + clip.width);
  const bottom = Math.min(box.y + box.height, clip.y + clip.height);
  if (right <= x || bottom <= y) return null;
  return { x: x - clip.x, y: y - clip.y, width: right - x, height: bottom - y };
}

/** A sink that records every image handed to it, then passes it on. */
function recording(
  inner: ArtifactSink,
): ArtifactSink & { seen: { name: string; data: Uint8Array }[] } {
  const seen: { name: string; data: Uint8Array }[] = [];
  return {
    seen,
    save(name, data, ext) {
      seen.push({ name, data });
      return inner.save(name, data, ext);
    },
  };
}

describe('focus crops on masked flow steps (integration, ADR 0035 Amendment 4)', () => {
  it('stores only a masked crop of the focused button; the field and the shown value are black', async () => {
    const page = await checkoutRow();
    const masking = flowScreenshotMasking(redaction);
    const store = memoryArtifactSink();
    // What the engine hands to ctx.artifacts, before the step's masked sink filters it.
    const handed = recording(maskedArtifactSink(store, masking));
    const findings = await scanStep(page, handed, masking);

    const f = focusFinding(findings);
    expect(f, JSON.stringify(findings.map((x) => x.ruleId))).toBeDefined();
    if (!f) return;
    expect(f.tier).toBe('violation');
    // The measurement came from the unmasked captures, as off flow steps.
    expect(f.evidence.focusPath?.length).toBeGreaterThan(0);
    expect(f.evidence.data?.changedPixels).toBeDefined();
    expect(f.evidence.data?.screenshotMasked).toBe(true);
    expect(f.evidence.data?.screenshotFocusPanels).toBeUndefined();
    expect(f.evidence.screenshot).toBeDefined();

    // Every image the engine handed to the sink was taken with the mask: the measured captures
    // never reached it (none dropped), and only masked bytes were stored.
    expect(handed.seen.length).toBeGreaterThan(0);
    for (const { name, data } of handed.seen) expect(masking.isMasked(data), name).toBe(true);
    expect(masking.stats.dropped.filter((n) => n.startsWith('keyboard-'))).toEqual([]);
    const stored = store.files.get(f.evidence.screenshot as string);
    expect(stored).toBeDefined();
    if (!stored) return;
    expect(masking.isMasked(stored)).toBe(true);

    // The crop's region does show the typed field and the shown value without the mask...
    const clip = f.evidence.data?.clip as Box;
    const field = await page.locator('#e').boundingBox();
    const shown = await page.locator('#who').boundingBox();
    expect(field && shown).toBeTruthy();
    if (!field || !shown) return;
    const fieldInCrop = inClip(field, clip);
    const shownInCrop = inClip(shown, clip);
    expect(fieldInCrop?.width).toBeGreaterThan(10);
    expect(shownInCrop?.width).toBeGreaterThan(10);
    await page.focus('#go');
    const unmasked = await page.screenshot({ clip, scale: 'css', animations: 'disabled' });
    expect(redPixels(unmasked)).toBeGreaterThan(0);

    // ...and none of it is in the stored crop: both are painted over.
    expect(redPixels(stored)).toBe(0);
    if (fieldInCrop) expect(redPixels(stored, fieldInCrop)).toBe(0);
    if (shownInCrop) expect(redPixels(stored, shownInCrop)).toBe(0);
    // A crop of the clip, not the whole viewport.
    expect(decodePng(stored).width).toBeLessThan(VIEWPORT.width);
  }, 120_000);

  it('keeps the finding without a crop when masking refuses the shot', async () => {
    // A closed component draws the typed email outside its host: every masked shot is refused.
    const page = await checkoutRow(
      '<div id="host" style="position: relative; width: 240px; height: 30px"></div>' +
        "<script>const r = document.getElementById('host').attachShadow({ mode: 'closed' });" +
        "const l = document.createElement('div'); l.textContent = 'Suggestion: ' + 'reader@' + 'example.test';" +
        "l.style.cssText = 'position: absolute; top: 40px; left: 0; width: 300px'; r.append(l);</script>",
    );
    const masking = flowScreenshotMasking(redaction);
    const store = memoryArtifactSink();
    const handed = recording(maskedArtifactSink(store, masking));
    const findings = await scanStep(page, handed, masking);

    const f = focusFinding(findings);
    expect(f).toBeDefined();
    if (!f) return;
    expect(f.tier).toBe('violation');
    expect(f.evidence.screenshot).toBeUndefined();
    expect(f.evidence.data?.screenshotMasked).toBeUndefined();
    expect(f.evidence.focusPath?.length).toBeGreaterThan(0);
    expect(f.evidence.data?.changedPixels).toBeDefined();
    expect(f.evidence.data?.clip).toBeDefined();
    expect(masking.stats.failed).toBeGreaterThan(0);
    // The measured captures were not handed to the sink as a fallback.
    expect(handed.seen.filter((s) => s.name.startsWith('keyboard-focus'))).toEqual([]);
    expect(masking.stats.dropped.filter((n) => n.startsWith('keyboard-'))).toEqual([]);
  }, 120_000);

  it('stores the unmasked before-and-after panels as before off masked steps', async () => {
    const page = await checkoutRow();
    const store = memoryArtifactSink();
    const findings = await scanStep(page, store);
    const f = focusFinding(findings);
    expect(f).toBeDefined();
    if (!f) return;
    expect(f.evidence.screenshot).toBeDefined();
    expect(f.evidence.data?.screenshotFocusPanels).toBe(true);
    expect(f.evidence.data?.screenshotMasked).toBeUndefined();
  }, 120_000);
});
