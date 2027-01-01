import { crc32, deflateSync } from 'node:zlib';
import {
  captureElement,
  captureElementPng,
  launchBrowser,
  maskedArtifactSink,
  silentLogger,
  takeScreenshot,
  type ArtifactSink,
  type BrowserSession,
  type Page,
  type PageContext,
  type ScreenshotMasking,
} from '@clear-a11y/browser';
import { createRedactionSet, resolveConfig } from '@clear-a11y/core';
import { decodePng } from '@clear-a11y/engine-visual';
import { flowScreenshotMasking } from '../src/flow-screenshots.js';

// Made-up values (ADR 0036, section 5).
const EMAIL = 'reader@example.test';
const CARD = '4242424242424242';
const redaction = createRedactionSet([
  { placeholder: '${env:CLEAR_A11Y_FLOW_USER}', value: EMAIL },
  { placeholder: '${env:CLEAR_A11Y_FLOW_CARD}', value: CARD },
]);

let session: BrowserSession;
beforeAll(async () => {
  session = await launchBrowser();
});
afterAll(async () => {
  await session.close();
});

type Box = { x: number; y: number; width: number; height: number };
type Image = ReturnType<typeof decodePng>;

/** The page with `body`, on a fresh page at 800 × 600. */
async function pageWith(body: string): Promise<Page> {
  const { page } = await session.newPage({ name: 'test', width: 800, height: 600 });
  await page.setContent(
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Mask test</title>' +
      '<style>body { margin: 8px; background: #fff; color: #1a1a1a; font: 16px/1.5 sans-serif; }</style></head>' +
      `<body>${body}</body></html>`,
  );
  return page;
}

/** A page context on a masked flow step with screenshots on. */
function flowCtx(page: Page, masking: ScreenshotMasking): PageContext {
  return {
    page,
    url: page.url(),
    state: 'test',
    viewport: { name: 'test', width: 800, height: 600 },
    config: resolveConfig({ output: { screenshots: true } }),
    artifacts: { save: async () => '' },
    log: silentLogger,
    screenshotMasking: masking,
  } as PageContext;
}

/**
 * Where the element's text is drawn, in page coordinates: the client rects of a range over its
 * contents, or its own box when it has no text nodes (a button's value, an image's alt text).
 */
async function textBoxes(page: Page, selector: string): Promise<Box[]> {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return [];
    const range = document.createRange();
    range.selectNodeContents(el);
    const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0 && r.height > 0);
    if (rects.length === 0) rects.push(el.getBoundingClientRect());
    return rects.map((r) => ({
      x: r.x + window.scrollX,
      y: r.y + window.scrollY,
      width: r.width,
      height: r.height,
    }));
  }, selector);
}

/** Pixels inside `box` (image pixels, 2 px in from each edge) that aren't the mask colour. */
function unmaskedPixels(img: Image, box: Box): number {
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

const hasLight = (img: Image) => img.data.some((v, i) => i % 4 === 0 && v > 200);

/** A masked screenshot of the viewport; each selector's text boxes must be painted over. */
async function expectMasked(
  page: Page,
  selectors: string[],
  options: Parameters<typeof takeScreenshot>[1] = {},
): Promise<void> {
  const boxes = new Map<string, Box[]>();
  for (const sel of selectors) boxes.set(sel, await textBoxes(page, sel));
  const masking = flowScreenshotMasking(redaction);
  const png = await takeScreenshot({ page, screenshotMasking: masking }, options);
  const img = decodePng(png);
  const view = await page.evaluate(() => ({
    width: window.innerWidth,
    sx: window.scrollX,
    sy: window.scrollY,
  }));
  const scale = img.width / view.width;
  for (const [sel, list] of boxes) {
    expect(list.length, sel).toBeGreaterThan(0);
    for (const b of list) {
      const scaled = {
        x: (b.x - view.sx) * scale,
        y: (b.y - view.sy) * scale,
        width: b.width * scale,
        height: b.height * scale,
      };
      expect(unmaskedPixels(img, scaled), `${sel} ${JSON.stringify(b)}`).toBe(0);
    }
  }
  expect(hasLight(img)).toBe(true);
  expect(masking.isMasked(png)).toBe(true);
  // Nothing of the mask is left on the page.
  expect(
    await page.evaluate(
      () =>
        document.querySelectorAll('[data-clear-a11y-mask], [data-clear-a11y-mask-layer]').length,
    ),
  ).toBe(0);
}

describe('flow-step screenshot masking (integration)', () => {
  it('covers the text of an element shown with display: contents, which has no box', async () => {
    const page = await pageWith(`<p id="who" style="display: contents">Signed in as ${EMAIL}</p>`);
    await expectMasked(page, ['#who']);
  }, 60_000);

  it('covers text that runs past a narrow nowrap box', async () => {
    const page = await pageWith(
      `<div id="who" style="width: 40px; white-space: nowrap">Hello ${EMAIL}</div>`,
    );
    await expectMasked(page, ['#who']);
  }, 60_000);

  it('covers the part of a split value inside an absolutely positioned child', async () => {
    const page = await pageWith(
      '<p id="who" style="position: relative">Account: reader@' +
        '<span id="rest" style="position: absolute; left: 300px; top: 80px">example.test</span></p>',
    );
    await expectMasked(page, ['#who', '#rest']);
  }, 60_000);

  it('keeps the boxes over text outside its element black in forced colors', async () => {
    const page = await pageWith(
      `<div id="who" style="width: 40px; white-space: nowrap">Hello ${EMAIL}</div>`,
    );
    await page.emulateMedia({ forcedColors: 'active' });
    // The mask boxes set forced-color-adjust: none inline; page elements keep their forced colours.
    await expectMasked(page, ['#who']);
  }, 60_000);

  it('covers a card number the page shows in groups', async () => {
    const page = await pageWith('<p id="card">Card: 4242 4242 4242 4242</p>');
    await expectMasked(page, ['#card']);
  }, 60_000);

  it('covers a button whose label is a value and an image whose alt text is one', async () => {
    const page = await pageWith(
      `<p><input id="btn" type="submit" value="${EMAIL}"></p>` +
        `<p><img id="img" alt="${EMAIL}" src="missing.png" width="220" height="30"></p>`,
    );
    await expectMasked(page, ['#btn', '#img']);
  }, 60_000);

  it('covers fields and text inside a modal dialog, in the top layer', async () => {
    const page = await pageWith(
      '<dialog id="dlg"><p><label for="e">Email</label> <input id="e" style="width: 200px"></p>' +
        `<div id="who" style="width: 30px; white-space: nowrap">Hi ${EMAIL}</div></dialog>` +
        "<script>document.getElementById('dlg').showModal();</script>",
    );
    await page.fill('#e', EMAIL);
    await expectMasked(page, ['#who', '#e']);
  }, 60_000);

  it('masks the host of a closed shadow root whole', async () => {
    const page = await pageWith(
      '<div id="host" style="display: block; width: 240px"></div>' +
        "<script>const r = document.getElementById('host').attachShadow({ mode: 'closed' });" +
        "const i = document.createElement('input'); i.value = 'typed in a closed root'; r.append(i);</script>",
    );
    await expectMasked(page, ['#host']);
  }, 60_000);

  it('refuses a shot when a closed shadow root draws content outside its host', async () => {
    // An autocomplete list inside a closed component, showing the typed email below the host.
    const page = await pageWith(
      '<div id="host" style="position: relative; width: 240px; height: 30px"></div>' +
        "<script>const r = document.getElementById('host').attachShadow({ mode: 'closed' });" +
        "const l = document.createElement('div'); l.textContent = 'Suggestion: ' + 'reader@' + 'example.test';" +
        "l.style.cssText = 'position: absolute; top: 40px; left: 0; width: 300px'; r.append(l);</script>",
    );
    const masking = flowScreenshotMasking(redaction);
    await expect(takeScreenshot({ page, screenshotMasking: masking })).rejects.toThrow(
      /closed shadow root can't be masked: it draws content outside its host/,
    );
    expect(masking.stats.failed).toBe(1);
    expect(
      await page.evaluate(() => document.querySelectorAll('[data-clear-a11y-mask]').length),
    ).toBe(0);
  }, 60_000);

  it('refuses a shot when a 0×0 closed shadow host renders positioned children', async () => {
    const page = await pageWith(
      '<div id="host" style="position: relative; width: 0; height: 0"></div>' +
        "<script>const r = document.getElementById('host').attachShadow({ mode: 'closed' });" +
        "const i = document.createElement('input'); i.value = 'typed in a closed root';" +
        "i.style.cssText = 'position: absolute; top: 10px; left: 10px'; r.append(i);</script>",
    );
    const masking = flowScreenshotMasking(redaction);
    await expect(takeScreenshot({ page, screenshotMasking: masking })).rejects.toThrow(
      /closed shadow root/,
    );
  }, 60_000);

  it('masks a sticky header and overflowing text in an element crop of a scrolled page', async () => {
    // The secret text is pure red and nothing else on the page is, so any red pixel in the crop is
    // an unmasked piece of it. A blue square in the header proves the header is in the crop.
    const page = await pageWith(
      '<header style="position: sticky; top: 0; z-index: 1; background: #fff; padding: 4px">' +
        '<span style="display: inline-block; width: 20px; height: 20px; background: #0000ff"></span> ' +
        `<span id="who" style="color: #ff0000">Signed in as ${EMAIL}</span></header>` +
        '<div style="height: 1500px"></div>' +
        '<div id="t" style="width: 300px; height: 540px; border: 1px solid #888">' +
        `<div style="width: 40px; white-space: nowrap; color: #ff0000; margin-top: 480px">Hi ${EMAIL}</div>` +
        '</div><div style="height: 800px"></div>',
    );
    await page.evaluate(() => window.scrollTo(0, 1200));
    const masking = flowScreenshotMasking(redaction);
    const ctx = {
      page,
      url: page.url(),
      state: 'test',
      viewport: { name: 'test', width: 800, height: 600 },
      config: resolveConfig({ output: { screenshots: true } }),
      artifacts: { save: async () => '' },
      log: silentLogger,
      screenshotMasking: masking,
    } as PageContext;
    const png = await captureElementPng(ctx, '#t');
    expect(png).toBeDefined();
    if (!png) return;
    const img = decodePng(png);
    let red = 0;
    let blue = 0;
    for (let i = 0; i < img.data.length; i += 4) {
      const [r = 0, g = 0, b = 0] = img.data.subarray(i, i + 3);
      if (r > 180 && g < 90 && b < 90) red++;
      if (b > 180 && r < 90 && g < 90) blue++;
    }
    expect(blue).toBeGreaterThan(0);
    expect(red).toBe(0);
    expect(masking.isMasked(png)).toBe(true);
    // The page's own scroll position is put back.
    expect(await page.evaluate(() => window.scrollY)).toBe(1200);
  }, 60_000);

  it('masks a field below the fold in an element crop of a page already scrolled', async () => {
    const page = await pageWith(
      '<div style="height: 1500px"></div><label for="f">Email</label> ' +
        '<input id="f" style="width: 200px; padding: 6px"><div style="height: 800px"></div>',
    );
    await page.fill('#f', EMAIL);
    await page.evaluate(() => window.scrollTo(0, 1200));
    const box = await page.locator('#f').boundingBox();
    const masking = flowScreenshotMasking(redaction);
    const ctx = {
      page,
      url: page.url(),
      state: 'test',
      viewport: { name: 'test', width: 800, height: 600 },
      config: resolveConfig({ output: { screenshots: true } }),
      artifacts: { save: async () => '' },
      log: silentLogger,
      screenshotMasking: masking,
    } as PageContext;
    const png = await captureElementPng(ctx, '#f');
    expect(png).toBeDefined();
    if (!png || !box) return;
    const img = decodePng(png);
    // The crop pads the field by 16 px on each side; the field is in the middle.
    const scale = img.width / (box.width + 32);
    const field = {
      x: 16 * scale,
      y: 16 * scale,
      width: box.width * scale,
      height: box.height * scale,
    };
    expect(unmaskedPixels(img, field)).toBe(0);
    expect(hasLight(img)).toBe(true);
    expect(masking.isMasked(png)).toBe(true);
  }, 60_000);
  it('passes the image check at device pixel ratio 2, for a field and overflowing text in a crop', async () => {
    const context = await session.browser.newContext({
      viewport: { width: 800, height: 600 },
      deviceScaleFactor: 2,
    });
    try {
      const page = await context.newPage();
      await page.setContent(
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Mask test</title></head>' +
          '<body style="margin: 8px; font: 16px/1.5 sans-serif">' +
          '<div id="box" style="padding: 12px"><label for="e">Email</label> ' +
          '<input id="e" style="width: 180px">' +
          `<div style="width: 40px; white-space: nowrap">Hi ${EMAIL}</div></div></body></html>`,
      );
      await page.fill('#e', EMAIL);
      const masking = flowScreenshotMasking(redaction);
      const png = await captureElementPng(flowCtx(page, masking), '#box');
      expect(png).toBeDefined();
      if (!png) return;
      expect(decodePng(png).width).toBeGreaterThan(800);
      expect(masking.isMasked(png)).toBe(true);
      expect(masking.stats.failed).toBe(0);
    } finally {
      await context.close();
    }
  }, 60_000);

  // The frozen-page capture (ADR 0035, Amendment 5): the typed value is pure red and nothing else
  // on these pages is, so a red pixel in a stored image is a leak.
  const FIELD =
    '<p><label for="e">Email</label> <input id="e" style="width: 220px; color: #ff0000"></p>' +
    `<div id="who" style="width: 40px; white-space: nowrap; color: #ff0000">Hi ${EMAIL}</div>`;

  /**
   * Takes a masked shot of a page with `css` and `body` through an element crop, as engines do,
   * and returns what reached the step's masked sink, how many red pixels the stored images have,
   * and the masking's stats.
   */
  async function shotThroughSink(
    css: string,
    body = FIELD,
    setup = async (page: Page) => {
      if (await page.$('#e')) await page.fill('#e', EMAIL);
    },
  ) {
    const page = await pageWith(`<style>${css}</style>${body}`);
    await setup(page);
    const masking = flowScreenshotMasking(redaction);
    const stored: Uint8Array[] = [];
    const inner: ArtifactSink = {
      save: async (name, data) => {
        stored.push(data);
        return `stored:${name}`;
      },
    };
    const ctx = { ...flowCtx(page, masking), artifacts: maskedArtifactSink(inner, masking) };
    const path = await captureElement(ctx, 'body', 'crop');
    let red = 0;
    for (const png of stored) {
      const img = decodePng(png);
      for (let i = 0; i < img.data.length; i += 4) {
        const [r = 0, g = 0, b = 0] = img.data.subarray(i, i + 3);
        if (r > 180 && g < 90 && b < 90) red++;
      }
    }
    const left = await page.evaluate(
      () =>
        document.querySelectorAll('[data-clear-a11y-mask], [data-clear-a11y-mask-layer]').length,
    );
    return { page, path, stored, red, stats: masking.stats, left };
  }

  it('stores no value under the move-and-return CSS from the security review', async () => {
    // The review's CSS, aimed at our own mask layer: it moves the field once the layer is shown
    // and back once it is gone. The page's animations are paused, so the transition never runs.
    const css =
      'html:has(> [data-clear-a11y-mask-layer]) input, ' +
      'html:has(> [data-clear-a11y-mask-layer]) [data-clear-a11y-mask] ' +
      '{ translate: 0 300px; transition: translate 0s 30ms; }';
    const got = await shotThroughSink(css);
    expect(got.red).toBe(0);
    if (got.path) expect(got.stored).toHaveLength(1);
    else expect(got.stats.failed).toBe(1);
    expect(got.left).toBe(0);
  }, 60_000);

  it('stores no value when the same CSS reacts to the mask layer: the paused transition never runs', async () => {
    const css =
      'html:has(> :popover-open) input, html:has(> :popover-open) [data-clear-a11y-mask] ' +
      '{ translate: 0 300px; transition: translate 0s 30ms; }';
    const got = await shotThroughSink(css);
    expect(got.red).toBe(0);
    if (got.path) expect(got.stored).toHaveLength(1);
    else expect(got.stats.failed).toBe(1);
    // The animation timeline runs again after the shot.
    const advanced = await got.page.evaluate(async () => {
      const start = Number(document.timeline.currentTime);
      await new Promise((resolve) => setTimeout(resolve, 200));
      return Number(document.timeline.currentTime) - start;
    });
    expect(advanced).toBeGreaterThan(50);
  }, 60_000);

  it('refuses the shot when CSS moves a field at once as the mask layer opens', async () => {
    const got = await shotThroughSink('html:has(> :popover-open) input { translate: 0 300px; }');
    expect(got.path).toBeUndefined();
    expect(got.stored).toEqual([]);
    expect(got.stats).toMatchObject({ masked: 0, failed: 1 });
    expect(got.left).toBe(0);
  }, 60_000);

  it('refuses the shot when page CSS paints over the mask boxes (the image check)', async () => {
    // Pseudo-elements of our boxes can't be styled inline: a striped one leaves gaps in the mask.
    const got = await shotThroughSink(
      ':popover-open > div::after { content: ""; position: absolute; inset: 0; ' +
        'background: repeating-linear-gradient(90deg, transparent 0 1px, #fff 1px 4px); }',
    );
    expect(got.path).toBeUndefined();
    expect(got.stored).toEqual([]);
    expect(got.stats.failed).toBe(1);
  }, 60_000);

  it.each([
    [
      'a striped mask-image on the mask layer',
      ':popover-open, :popover-open * { mask-image: repeating-linear-gradient(90deg, #000 0 1px, transparent 1px 4px) !important; -webkit-mask-image: repeating-linear-gradient(90deg, #000 0 1px, transparent 1px 4px) !important; }',
    ],
    [
      'the mask layer hidden',
      '[popover] { display: none !important; } :popover-open > * { opacity: 0 !important; }',
    ],
    [
      'the mask boxes recoloured and rounded',
      ':popover-open > * { background: #fff !important; border-radius: 50% !important; }',
    ],
    [
      'the mask layer hidden by its attribute',
      '[data-clear-a11y-mask-layer] { display: none !important; visibility: hidden !important; } ' +
        '[data-clear-a11y-mask-layer] > * { opacity: 0 !important; }',
    ],
  ])(
    'stores no value with %s',
    async (_name, css) => {
      const got = await shotThroughSink(css);
      expect(got.red).toBe(0);
      if (got.path) expect(got.stored).toHaveLength(1);
      else expect(got.stats.failed).toBe(1);
    },
    60_000,
  );

  // Paint effects that draw a copy of the value outside the masked boxes (the second security
  // review). Each copy is red, 80 to 120 px below the field; the body is tall enough to hold it.
  const OFFSET_FILTERS =
    '<svg width="0" height="0" style="position: absolute" aria-hidden="true">' +
    '<filter id="copy" x="-0.2" y="-0.2" width="1.4" height="6">' +
    '<feOffset in="SourceGraphic" dy="120" result="moved"/>' +
    '<feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="moved"/></feMerge></filter>' +
    '<filter id="offset" x="-0.2" y="-0.2" width="1.4" height="3"><feOffset dy="100"/></filter>' +
    '</svg>';
  it.each([
    [
      'an SVG filter (feOffset) on an ancestor',
      '',
      `<div style="filter: url(#copy)">${FIELD}</div>`,
    ],
    [
      'a drop-shadow filter on an ancestor, over a field with no background',
      'input { background: transparent; }',
      `<div style="filter: drop-shadow(0 100px 0 #ff0000)">${FIELD}</div>`,
    ],
    ['-webkit-box-reflect on the field', 'input { -webkit-box-reflect: below 100px; }', FIELD],
    ['a text-shadow on the text showing a value', '#who { text-shadow: 0 80px 0 #ff0000; }', FIELD],
    [
      'a backdrop-filter on an element over the field',
      '',
      FIELD +
        '<div style="position: absolute; left: 0; top: 0; width: 500px; height: 300px; ' +
        'backdrop-filter: url(#offset)"></div>',
    ],
    [
      "a backdrop filter on the mask layer's ::backdrop",
      '[data-clear-a11y-mask-layer]::backdrop { backdrop-filter: url(#offset); }',
      FIELD,
    ],
    ['a plain ::backdrop rule', '::backdrop { background: rgb(255 255 255 / 1%); }', FIELD],
  ])(
    'refuses the shot, or stores no value, with %s',
    async (_name, css, body) => {
      const got = await shotThroughSink(
        `body { min-height: 420px; } ${css}`,
        OFFSET_FILTERS + body,
      );
      expect(got.red).toBe(0);
      if (got.path) expect(got.stored).toHaveLength(1);
      else expect(got.stats).toMatchObject({ masked: 0, failed: 1 });
      expect(got.left).toBe(0);
    },
    60_000,
  );

  it('stores no value when a SMIL animation moves a field in an SVG foreignObject', async () => {
    // SMIL runs on its own clock, which the paused animation timeline doesn't stop; the capture
    // pauses the SVG's animations too.
    const got = await shotThroughSink(
      'body { min-height: 420px; }',
      '<svg width="400" height="250" aria-label="Form"><g>' +
        '<animateTransform attributeName="transform" type="translate" values="0 0; 0 120" ' +
        'dur="0.05s" repeatCount="indefinite" calcMode="discrete"/>' +
        '<foreignObject width="300" height="40">' +
        '<input id="e" aria-label="Email" style="color: #ff0000"></foreignObject></g></svg>',
    );
    expect(got.red).toBe(0);
    if (got.path) expect(got.stored).toHaveLength(1);
    else expect(got.stats.failed).toBe(1);
    expect(got.left).toBe(0);
    // The SVG's animations run again afterwards.
    expect(await got.page.evaluate(() => document.querySelector('svg')?.animationsPaused())).toBe(
      false,
    );
  }, 60_000);

  it('stores a focused field with its focus ring, and puts the page back as it was', async () => {
    // Hiding the value for the second capture keeps the field's box and ring, so nothing changes
    // outside the masked boxes and the shot is kept.
    const got = await shotThroughSink(
      'input:focus { outline: 3px solid #1a5fb4; outline-offset: 3px; }',
      FIELD + '<script>document.getElementById("e").focus();</script>',
    );
    expect(got.red).toBe(0);
    expect(got.stored).toHaveLength(1);
    expect(got.stats).toMatchObject({ masked: 1, failed: 0 });
    const after = await got.page.evaluate(() => ({
      styled: document.querySelectorAll('[style=""]').length,
      color: getComputedStyle(document.getElementById('e') as Element).color,
    }));
    expect(after).toEqual({ styled: 0, color: 'rgb(255, 0, 0)' });
  }, 60_000);

  /**
   * An animated PNG of changing pixels (`frames` frames of `delayMs` each, looping), as a data URL:
   * content the paused animation timeline doesn't stop. Deterministic noise.
   */
  function noiseApng(width: number, height: number, frames: number, delayMs: number): string {
    const chunk = (type: string, body: Buffer) => {
      const head = Buffer.alloc(8);
      head.writeUInt32BE(body.length, 0);
      head.write(type, 4, 'ascii');
      const tail = Buffer.alloc(4);
      tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])) >>> 0, 0);
      return Buffer.concat([head, body, tail]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8;
    ihdr[9] = 6;
    const actl = Buffer.alloc(8);
    actl.writeUInt32BE(frames, 0);
    const parts = [
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', ihdr),
      chunk('acTL', actl),
    ];
    let seed = 12345;
    let seq = 0;
    for (let f = 0; f < frames; f++) {
      const raw = Buffer.alloc((width * 4 + 1) * height);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const o = y * (width * 4 + 1) + 1 + x * 4;
          for (let c = 0; c < 3; c++) {
            seed = (seed * 1103515245 + 12345) % 2147483648;
            raw[o + c] = seed % 256;
          }
          raw[o + 3] = 255;
        }
      }
      const fctl = Buffer.alloc(26);
      fctl.writeUInt32BE(seq++, 0);
      fctl.writeUInt32BE(width, 4);
      fctl.writeUInt32BE(height, 8);
      fctl.writeUInt16BE(delayMs, 20);
      fctl.writeUInt16BE(1000, 22);
      parts.push(chunk('fcTL', fctl));
      const data = deflateSync(raw);
      if (f === 0) parts.push(chunk('IDAT', data));
      else {
        const n = Buffer.alloc(4);
        n.writeUInt32BE(seq++, 0);
        parts.push(chunk('fdAT', Buffer.concat([n, data])));
      }
    }
    parts.push(chunk('IEND', Buffer.alloc(0)));
    return `data:image/png;base64,${Buffer.concat(parts).toString('base64')}`;
  }
  const NOISE = noiseApng(32, 32, 60, 20);

  it.each([
    [
      'a reflection of the field',
      '#e { position: absolute; left: 20px; top: 20px; height: 24px; width: 220px; box-sizing: border-box; ' +
        'color: #ff0000; border: 1px solid #888; -webkit-box-reflect: below 100px; } ' +
        '#n { position: absolute; left: 22px; top: 146px; width: 170px; height: 20px; opacity: 0.25; }',
      `<label for="e">Email</label><input id="e"><img id="n" alt="" src="${NOISE}">`,
    ],
    [
      'a text-shadow of the text showing a value',
      '#who { position: absolute; left: 20px; top: 80px; color: #1a1a1a; text-shadow: 0 120px 0 #ff0000; } ' +
        '#n { position: absolute; left: 20px; top: 200px; width: 185px; height: 22px; opacity: 0.25; }',
      `<label for="e">Email</label> <input id="e"><div id="who">Hi ${EMAIL}</div>` +
        `<img id="n" alt="" src="${NOISE}">`,
    ],
  ])(
    'stores no value when %s lies under a faint animated image (the copy is painted over or refused)',
    async (_name, css, body) => {
      const got = await shotThroughSink(`body { min-height: 420px; } ${css}`, body);
      expect(got.red).toBe(0);
      if (got.path) expect(got.stored).toHaveLength(1);
      else expect(got.stats).toMatchObject({ masked: 0, failed: 1 });
      expect(got.left).toBe(0);
    },
    60_000,
  );

  it.each([
    [
      'a select and a field with a box-shadow',
      'select, input { box-shadow: 0 1px 2px rgba(0, 0, 0, 0.15); border: 1px solid #ccc; border-radius: 6px; } ' +
        '#e { color: #ff0000; }',
      '<p><label for="e">Email</label> <input id="e"></p>' +
        '<p><label for="c">Country</label> <select id="c"><option>France</option><option>Spain</option></select></p>',
    ],
    [
      'a date field with a box-shadow',
      'input { box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2); } #e { color: #ff0000; }',
      '<p><label for="e">Email</label> <input id="e"></p>' +
        '<p><label for="d">Date</label> <input id="d" type="date" value="2026-12-31"></p>',
    ],
    [
      'an iframe with a box-shadow',
      'iframe { box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2); border: 0; } #e { color: #ff0000; }',
      '<p><label for="e">Email</label> <input id="e"></p>' +
        '<iframe title="Map" srcdoc="<p>Map</p>" width="200" height="80"></iframe>',
    ],
    [
      'a list item showing the value',
      '#e { color: #ff0000; } li { color: #ff0000; }',
      `<p><label for="e">Email</label> <input id="e"></p><ul><li>${EMAIL}</li></ul>`,
    ],
    [
      'a focused field with a page-wide ::selection colour',
      '::selection { background: #036; color: #fff; } ' +
        'input:focus { outline: 2px solid #1a5fb4; outline-offset: 2px; } #e { color: #ff0000; }',
      '<p><label for="e">Email</label> <input id="e"></p>' +
        '<script>document.getElementById("e").focus();</script>',
    ],
  ])(
    'stores the shot, with the value hidden, for %s',
    async (_name, css, body) => {
      const got = await shotThroughSink(css, body);
      expect(got.stats).toMatchObject({ masked: 1, failed: 0 });
      expect(got.stored).toHaveLength(1);
      expect(got.red).toBe(0);
      expect(got.left).toBe(0);
    },
    60_000,
  );

  // Waits until the transition the page kept in `window.__vt` shows its snapshots (`ready`), so
  // the scan runs while the old page is on screen; fails if the browser skipped the transition.
  const transitionShown = async (page: Page) => {
    const state = await page.evaluate(async () => {
      const vt = (window as unknown as { __vt?: { ready: Promise<unknown> } }).__vt;
      if (!vt) return 'no transition started';
      try {
        await vt.ready;
        return 'ready';
      } catch (err) {
        return `skipped: ${String(err)} (page ${document.visibilityState})`;
      }
    });
    expect(state).toBe('ready');
  };

  // What the page says about view transitions, for failure messages: the document's
  // `activeViewTransition`, `:active-view-transition`, and the running view-transition animations.
  const transitionState = (page: Page) =>
    page.evaluate(() => {
      const active = (document as Document & { activeViewTransition?: unknown })
        .activeViewTransition;
      let selector: string;
      try {
        selector = String(document.querySelector(':active-view-transition') !== null);
      } catch {
        selector = 'unsupported';
      }
      const animations = document.getAnimations().map((animation) => {
        const effect = animation.effect as KeyframeEffect | null;
        return `${effect?.pseudoElement ?? ''} ${animation.playState} ${Math.round(Number(animation.currentTime))}ms`;
      });
      return JSON.stringify({
        activeViewTransition: active === undefined ? 'unsupported' : active ? 'set' : 'none',
        selector,
        animations,
      });
    });

  // A same-document view transition: the browser draws a snapshot of the old page, the typed
  // value included, above the new one until it finishes. Hiding the field doesn't change it.
  // The update replaces only the form: the <style> setting the duration is in the body and must
  // stay, or the transition runs for the default 0.25 s and is over before the scan.
  const viewTransition = async (duration: string) => {
    let before = '';
    const got = await shotThroughSink(
      '::view-transition-group(*), ::view-transition-old(*), ::view-transition-new(*) ' +
        `{ animation-duration: ${duration}; } #e { color: #ff0000; font-size: 24px; }`,
      '<form><label for="e">Email</label> <input id="e"> <button>Next</button></form>' +
        '<script>document.querySelector("form").addEventListener("submit", (event) => {' +
        ' event.preventDefault();' +
        ' window.__vt = document.startViewTransition(() => {' +
        ' const h = document.createElement("h1"); h.textContent = "Welcome";' +
        ' document.querySelector("form").replaceWith(h);' +
        ' }); });</script>',
      async (page) => {
        // A browser skips the transitions of a hidden page.
        await page.bringToFront();
        await page.fill('#e', EMAIL);
        await page.click('button');
        await transitionShown(page);
        before = await transitionState(page);
      },
    );
    return { ...got, before, after: await transitionState(got.page) };
  };

  it('refuses the shot while a long view transition shows the old page', async () => {
    const got = await viewTransition('1000s');
    const states = `before the scan: ${got.before}; after: ${got.after}`;
    expect(got.before, states).toContain('"activeViewTransition":"set"');
    expect(got.red, states).toBe(0);
    expect(got.stored, states).toEqual([]);
    expect(got.stats).toMatchObject({ masked: 0, failed: 1 });
    expect(got.left).toBe(0);
  }, 60_000);

  it('waits for a short view transition to finish, then stores the new page', async () => {
    const got = await viewTransition('0.3s');
    expect(got.stats).toMatchObject({ masked: 1, failed: 0 });
    expect(got.stored).toHaveLength(1);
    expect(got.red).toBe(0);
  }, 60_000);

  it('refuses the shot while a scoped view transition inside an open shadow root shows the old form', async () => {
    // A web component runs the transition on an element in its shadow root; the old snapshot
    // holds the typed value.
    const got = await shotThroughSink(
      '',
      '<h1>Sign in</h1><div id="host"></div><script>' +
        'const root = document.getElementById("host").attachShadow({ mode: "open" });' +
        'const style = document.createElement("style");' +
        'style.textContent = "#box { contain: layout; width: 600px; height: 200px; } ' +
        'input { color: #ff0000; font-size: 24px; } #box::view-transition-group(*), ' +
        '#box::view-transition-old(*), #box::view-transition-new(*) { animation-duration: 1000s; }";' +
        'const box = document.createElement("div"); box.id = "box";' +
        'const form = document.createElement("form");' +
        'const label = document.createElement("label"); label.htmlFor = "e"; label.textContent = "Email";' +
        'const input = document.createElement("input"); input.id = "e";' +
        'const button = document.createElement("button"); button.textContent = "Next";' +
        'form.append(label, input, button); box.append(form); root.append(style, box);' +
        'form.addEventListener("submit", (event) => { event.preventDefault();' +
        ' window.__vt = box.startViewTransition(() => { box.textContent = "Welcome back."; }); });' +
        '</script>',
      async (page) => {
        // A browser skips the transitions of a hidden page.
        await page.bringToFront();
        await page.fill('#e', EMAIL);
        await page.click('button');
        await transitionShown(page);
      },
    );
    expect(got.red).toBe(0);
    expect(got.stored).toEqual([]);
    expect(got.stats).toMatchObject({ masked: 0, failed: 1 });
    expect(got.left).toBe(0);
  }, 60_000);

  it('paints over the focus ring and shadow of children of an element hidden whole', async () => {
    // A focused "Sign out" link and a badge inside the text showing the value.
    const got = await shotThroughSink(
      'a:focus-visible { outline: 2px solid #1a5fb4; outline-offset: 4px; } ' +
        '.badge { display: inline-block; padding: 2px 6px; border-radius: 8px; background: #eef; ' +
        'box-shadow: 0 2px 6px rgba(0, 0, 0, 0.3); } #who { margin: 40px 0; color: #ff0000; }',
      '<p><label for="e">Email</label> <input id="e" style="color: #ff0000"></p>' +
        `<p id="who">Signed in as ${EMAIL} <span class="badge">Pro</span> <a id="out" href="#top">Sign out</a></p>`,
      async (page) => {
        await page.fill('#e', EMAIL);
        await page.focus('#out');
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Tab');
      },
    );
    expect(got.stats).toMatchObject({ masked: 1, failed: 0 });
    expect(got.stored).toHaveLength(1);
    expect(got.red).toBe(0);
  }, 60_000);

  it('stores no value when the page replaces getBoundingClientRect', async () => {
    // The boxes are read in an isolated world, where the page's own scripts can't reach.
    const got = await shotThroughSink(
      '',
      FIELD +
        '<script>Element.prototype.getBoundingClientRect = function () { return new DOMRect(0, 0, 0, 0); };</script>',
    );
    expect(got.red).toBe(0);
    if (got.path) expect(got.stored).toHaveLength(1);
    else expect(got.stats.failed).toBe(1);
  }, 60_000);
});
