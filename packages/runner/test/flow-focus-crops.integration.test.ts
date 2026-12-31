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

/**
 * A page with `style` and `body` (inside `<main>`), and the email typed into `#e` when the page
 * has it. The typed text and `#who` are pure red: a red pixel in a crop is an unmasked piece.
 */
async function pageWith(style: string, body: string): Promise<Page> {
  const { page } = await session.newPage(VIEWPORT);
  await page.setContent(
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Focus crop test</title><style>' +
      'body { margin: 40px; background: #fff; color: #1a1a1a; font: 16px/1.5 sans-serif; }' +
      '.row { display: flex; align-items: center; gap: 4px; }' +
      '#e { width: 180px; padding: 6px; text-align: right; color: #ff0000; }' +
      '#who { color: #ff0000; white-space: nowrap; }' +
      `${style}</style></head><body><main><h1>Checkout</h1>${body}</main></body></html>`,
  );
  if (await page.locator('#e').count()) await page.fill('#e', EMAIL);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  return page;
}

/**
 * Runs engine-keyboard as a masked flow step and checks that every image it handed to the sink
 * was taken with the mask, and that none was dropped (no measured capture reached the sink).
 */
async function maskedScan(page: Page) {
  const masking = flowScreenshotMasking(redaction);
  const store = memoryArtifactSink();
  const handed = recording(maskedArtifactSink(store, masking));
  const findings = await scanStep(page, handed, masking);
  for (const { name, data } of handed.seen) expect(masking.isMasked(data), name).toBe(true);
  expect(masking.stats.dropped.filter((n) => n.startsWith('keyboard-'))).toEqual([]);
  /** The stored bytes of `f`'s screenshot, which must be a masked capture. */
  const stored = (f: Finding): Uint8Array => {
    expect(f.evidence.screenshot, f.ruleId).toBeDefined();
    const data = store.files.get(f.evidence.screenshot as string);
    expect(data).toBeDefined();
    expect(masking.isMasked(data as Uint8Array)).toBe(true);
    expect(f.evidence.data?.screenshotMasked).toBe(true);
    return data as Uint8Array;
  };
  return { findings, masking, handed, stored };
}

/** Pixels inside `box` (crop pixels, 2 px in from each edge) that aren't the black mask. */
function notBlack(png: Uint8Array, box: Box): number {
  const img = decodePng(png);
  let bad = 0;
  let seen = 0;
  for (let y = Math.ceil(box.y) + 2; y < Math.floor(box.y + box.height) - 2; y++) {
    for (let x = Math.ceil(box.x) + 2; x < Math.floor(box.x + box.width) - 2; x++) {
      if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
      const i = (y * img.width + x) * 4;
      seen++;
      if ((img.data[i] ?? 255) > 8 || (img.data[i + 1] ?? 255) > 8 || (img.data[i + 2] ?? 255) > 8)
        bad++;
    }
  }
  return seen === 0 ? Number.NaN : bad;
}

/** The viewport box of `selector`, in `clip`'s crop coordinates; fails when it isn't in the crop. */
async function boxInCrop(page: Page, selector: string, clip: Box): Promise<Box> {
  const box = await page.locator(selector).boundingBox();
  expect(box, selector).toBeTruthy();
  const inCrop = box ? inClip(box, clip) : null;
  expect(inCrop?.width ?? 0, selector).toBeGreaterThan(10);
  return inCrop as Box;
}

const ROW =
  '<div class="row"><input id="e" aria-label="Email">CONTROL<span id="who">' +
  EMAIL +
  '</span></div>';
const row = (control: string) => ROW.replace('CONTROL', control);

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

  it('masks the whole-viewport crop of a hidden stop', async () => {
    const page = await pageWith(
      '.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;' +
        ' overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }',
      '<a id="skip" class="sr-only" href="#c">Skip to content</a>' +
        row('') +
        '<p id="c">Pay now.</p>',
    );
    const { findings, stored } = await maskedScan(page);
    const f = findings.find(
      (x) => x.ruleId === 'keyboard/focus-not-visible' && x.target.selector === '#skip',
    );
    expect(f, JSON.stringify(findings.map((x) => x.ruleId))).toBeDefined();
    if (!f) return;
    expect(f.evidence.data?.hidden).toBe('clipped');
    const png = stored(f);
    expect(decodePng(png).width).toBe(VIEWPORT.width);
    expect(redPixels(png)).toBe(0);
    const whole = { x: 0, y: 0, width: VIEWPORT.width, height: VIEWPORT.height };
    expect(notBlack(png, await boxInCrop(page, '#e', whole))).toBe(0);
    expect(notBlack(png, await boxInCrop(page, '#who', whole))).toBe(0);
  }, 120_000);

  it('keeps the mask black on the crop taken in forced colors', async () => {
    const page = await pageWith(
      '.btn { font: inherit; margin: 0 10px; padding: 6px 16px; border: 1px solid #1a5fb4; border-radius: 6px;' +
        ' background: #1a5fb4; color: #ffffff; }' +
        '.btn:focus { outline: none; } .btn:focus-visible { box-shadow: 0 0 0 2px #ffffff, 0 0 0 5px #1a1a1a; }',
      row('<button id="save" class="btn" type="button">Save</button>'),
    );
    const { findings, stored } = await maskedScan(page);
    const f = findings.find(
      (x) =>
        x.ruleId === 'keyboard/focus-not-visible-forced-colors' && x.target.selector === '#save',
    );
    expect(f, JSON.stringify(findings.map((x) => x.ruleId))).toBeDefined();
    if (!f) return;
    const png = stored(f);
    const clip = f.evidence.data?.clip as Box;
    // Painted in the mask colour, not the forced-colors theme's background.
    expect(notBlack(png, await boxInCrop(page, '#e', clip))).toBe(0);
    expect(notBlack(png, await boxInCrop(page, '#who', clip))).toBe(0);
  }, 120_000);

  it('masks the crop of a focus-indicator-contrast finding', async () => {
    const page = await pageWith(
      '#go { font: inherit; margin: 0 10px; padding: 6px 12px; border: 2px solid #1a1a1a; background: #fff; color: #1a1a1a; }' +
        '#go:focus { outline: none; } #go:focus-visible { outline: 3px solid #cccccc; outline-offset: 2px; }',
      row('<button id="go" type="button">Go</button>'),
    );
    const { findings, stored } = await maskedScan(page);
    const f = findings.find(
      (x) => x.ruleId === 'keyboard/focus-indicator-contrast' && x.target.selector === '#go',
    );
    expect(f, JSON.stringify(findings.map((x) => x.ruleId))).toBeDefined();
    if (!f) return;
    const png = stored(f);
    const clip = f.evidence.data?.clip as Box;
    expect(redPixels(png)).toBe(0);
    expect(notBlack(png, await boxInCrop(page, '#e', clip))).toBe(0);
    expect(notBlack(png, await boxInCrop(page, '#who', clip))).toBe(0);
  }, 120_000);

  it('takes no 4th masked focus crop on a step', async () => {
    const buttons = ['b1', 'b2', 'b3', 'b4'];
    const colors = ['#1a1a1a', '#5c3c00', '#003d5c', '#4a004a'];
    const page = await pageWith(
      buttons
        .map(
          (id, i) =>
            `.${id} { font: inherit; padding: 6px 12px; border: 2px solid ${colors[i]}; background: #fff; color: ${colors[i]}; }` +
            `.${id}:focus { outline: none; }`,
        )
        .join(''),
      row('') +
        buttons
          .map((id) => `<p><button id="${id}" class="${id}" type="button">Step ${id}</button></p>`)
          .join(''),
    );
    const { findings, handed } = await maskedScan(page);
    const shots = buttons.map((id) => {
      const f = findings.find(
        (x) => x.ruleId === 'keyboard/focus-not-visible' && x.target.selector === `#${id}`,
      );
      expect(f, `${id}: ${JSON.stringify(findings.map((x) => x.target.selector))}`).toBeDefined();
      return f?.evidence.screenshot !== undefined;
    });
    // Walk order: the first three get a masked crop, the fourth keeps its finding without one.
    expect(shots).toEqual([true, true, true, false]);
    expect(handed.seen.filter((x) => x.name === 'keyboard-focus-not-visible')).toHaveLength(3);
  }, 120_000);

  it('masks a typed value the page shows only while a control has focus', async () => {
    // The value appears next to the button only while it has focus, in a faint colour, so the
    // focus change is weak and becomes a finding.
    const page = await pageWith(
      '#show { font: inherit; padding: 6px 12px; border: 2px solid #1a1a1a; background: #fff; color: #1a1a1a; }' +
        '#show:focus { outline: none; }' +
        '#reveal { display: inline-block; width: 220px; min-height: 24px; color: #ececec; white-space: nowrap; }',
      '<div class="row"><button id="show" type="button">Show email</button><span id="reveal"></span></div>' +
        '<script>const b = document.getElementById("show"); const r = document.getElementById("reveal");' +
        'b.addEventListener("focus", () => { r.textContent = ["reader", "example.test"].join("@"); });' +
        'b.addEventListener("blur", () => { r.textContent = ""; });</script>',
    );
    const { findings, stored } = await maskedScan(page);
    const f = findings.find(
      (x) =>
        (x.ruleId === 'keyboard/focus-not-visible' ||
          x.ruleId === 'keyboard/focus-indicator-contrast') &&
        x.target.selector === '#show',
    );
    expect(
      f,
      JSON.stringify(findings.map((x) => `${x.ruleId} ${x.target.selector}`)),
    ).toBeDefined();
    if (!f) return;
    const png = stored(f);
    const clip = f.evidence.data?.clip as Box;
    await page.focus('#show');
    expect(await page.locator('#reveal').textContent()).toBe(EMAIL);
    // The value was on screen when the masked crop was taken: its element is painted over.
    expect(notBlack(png, await boxInCrop(page, '#reveal', clip))).toBe(0);
  }, 120_000);

  it('keeps a closed shadow host in forced colors: its removed ring stays removed in the crop', async () => {
    // A focusable host of a closed shadow root whose only focus ring is a box shadow. Forced
    // colors drop it. The host is masked whole; the crop must not bring the ring back outside it.
    const page = await pageWith(
      'x-pay { display: inline-block; margin: 0 12px; padding: 6px 14px; border: 1px solid #1a5fb4;' +
        ' border-radius: 6px; background: #1a5fb4; color: #ffffff; }' +
        'x-pay:focus { outline: none; } x-pay:focus-visible { box-shadow: 0 0 0 2px #ffffff, 0 0 0 6px #1a1a1a; }',
      row('<x-pay id="pay" tabindex="0" role="button"></x-pay>') +
        "<script>const r = document.getElementById('pay').attachShadow({ mode: 'closed' });" +
        "r.append('Pay');</script>",
    );
    const { findings, stored } = await maskedScan(page);
    const f = findings.find(
      (x) =>
        x.ruleId === 'keyboard/focus-not-visible-forced-colors' && x.target.selector === '#pay',
    );
    expect(
      f,
      JSON.stringify(findings.map((x) => `${x.ruleId} ${x.target.selector}`)),
    ).toBeDefined();
    if (!f) return;
    const png = stored(f);
    const clip = f.evidence.data?.clip as Box;
    const host = await boxInCrop(page, '#pay', clip);
    // The band 3 to 5 px below the host, where the shadow's dark ring would be drawn.
    const img = decodePng(png);
    let dark = 0;
    for (
      let y = Math.ceil(host.y + host.height) + 3;
      y <= Math.floor(host.y + host.height) + 5;
      y++
    ) {
      for (let x = Math.ceil(host.x) + 4; x < Math.floor(host.x + host.width) - 4; x++) {
        if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
        const i = (y * img.width + x) * 4;
        const [r = 255, g = 255, b = 255] = img.data.subarray(i, i + 3);
        if (r < 100 && g < 100 && b < 100) dark++;
      }
    }
    expect(dark).toBe(0);
    // The host itself and the field are painted over.
    expect(notBlack(png, host)).toBe(0);
    expect(notBlack(png, await boxInCrop(page, '#e', clip))).toBe(0);
  }, 120_000);

  it("counts the cap across the step's pages: a replay gets only what is left", async () => {
    const two = (prefix: string) =>
      pageWith(
        ['1', '2']
          .map(
            (n, i) =>
              `.${prefix}${n} { font: inherit; padding: 6px 12px; border: 2px solid ${i ? '#5c3c00' : '#003d5c'}; background: #fff; color: #1a1a1a; }` +
              `.${prefix}${n}:focus { outline: none; }`,
          )
          .join(''),
        row('') +
          ['1', '2']
            .map(
              (n) =>
                `<p><button id="${prefix}${n}" class="${prefix}${n}" type="button">Step ${prefix}${n}</button></p>`,
            )
            .join(''),
      );
    // One masking for the step, as the runner passes to the live page and each replay.
    const masking = flowScreenshotMasking(redaction);
    const store = memoryArtifactSink();
    const handed = recording(maskedArtifactSink(store, masking));
    const live = await scanStep(await two('a'), handed, masking);
    const replay = await scanStep(await two('b'), handed, masking);
    const shot = (findings: Finding[], id: string) => {
      const f = findings.find(
        (x) => x.ruleId === 'keyboard/focus-not-visible' && x.target.selector === `#${id}`,
      );
      expect(f, id).toBeDefined();
      return f?.evidence.screenshot !== undefined;
    };
    expect([shot(live, 'a1'), shot(live, 'a2'), shot(replay, 'b1'), shot(replay, 'b2')]).toEqual([
      true,
      true,
      true,
      false,
    ]);
    for (const { name, data } of handed.seen) expect(masking.isMasked(data), name).toBe(true);
    expect(masking.stats.dropped.filter((n) => n.startsWith('keyboard-'))).toEqual([]);
  }, 120_000);
});
