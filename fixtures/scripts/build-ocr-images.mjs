#!/usr/bin/env node
// Builds the PNGs the ocr/ fixture pages use (#174), by drawing each one as an SVG and taking a
// screenshot of it in Playwright's Chromium at device scale 1:
//
//   node fixtures/scripts/build-ocr-images.mjs
//
// Everything in the pictures is ours: flat shapes and words in the browser's sans-serif font. The
// PNGs are committed, and the pages and tests use the committed files. Font rendering differs a
// little between systems, so run this only to change a picture, and check the engine-ocr
// integration test still reads it (`pnpm nx run @clear-a11y/engine-ocr:test-integration`).
//
// - coats-offer-text.png: a banner reading "Winter coats half price this week".
// - free-delivery-text.png: a strip reading "Free delivery on every order".
// - join-newsletter-button.png: a button reading "Join our weekly newsletter".
// - happy-new-year-text.png: a greeting reading "Happy new year to all our customers" (ACT 0va7u6).
// - opening-hours-text.png: "Open every day from eight till six", shown with the same caption.
// - brightside-logo.png: the made-up bakery's wordmark, "Brightside Bakery".
// - loaf-photo.png: a loaf on a board, no words.
// - bakery-shopfront.png: a shopfront with a sign reading "Fresh bread daily".
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, '..', 'site', '_assets', 'ocr');
// Playwright as @clear-a11y/browser resolves it (the fixtures package has no browser of its own).
const browserPkg = join(here, '..', '..', 'packages', 'browser', 'package.json');
const { chromium } = createRequire(browserPkg)('playwright');

const FONT = 'font-family="Arial, Helvetica, sans-serif"';

/** A banner: a flat background with one line of bold words, centred. */
const banner = (width, height, background, color, size, words) => `
  <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="100%" height="100%" fill="${background}"/>
    <text x="50%" y="50%" dominant-baseline="central" text-anchor="middle" ${FONT}
      font-size="${size}" font-weight="700" fill="${color}">${words}</text>
  </svg>`;

const IMAGES = {
  'coats-offer-text.png': banner(
    600,
    150,
    '#1f4e2c',
    '#ffffff',
    34,
    'Winter coats half price this week',
  ),
  'free-delivery-text.png': banner(
    520,
    120,
    '#fdf1c7',
    '#3b2a00',
    34,
    'Free delivery on every order',
  ),
  'join-newsletter-button.png': banner(
    340,
    64,
    '#1a5fb4',
    '#ffffff',
    24,
    'Join our weekly newsletter',
  ),
  'happy-new-year-text.png': banner(
    620,
    140,
    '#7a1f3d',
    '#ffffff',
    32,
    'Happy new year to all our customers',
  ),
  'opening-hours-text.png': banner(
    560,
    110,
    '#eef2f6',
    '#1c2733',
    30,
    'Open every day from eight till six',
  ),
  'brightside-logo.png': `
    <svg xmlns="http://www.w3.org/2000/svg" width="280" height="64">
      <rect width="100%" height="100%" fill="#ffffff"/>
      <circle cx="32" cy="32" r="22" fill="#e0a526"/>
      <text x="64" y="40" ${FONT} font-size="22" font-weight="700" fill="#5a3a12">Brightside Bakery</text>
    </svg>`,
  'loaf-photo.png': `
    <svg xmlns="http://www.w3.org/2000/svg" width="320" height="200">
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#f4ead8"/><stop offset="1" stop-color="#e2cfae"/>
        </linearGradient>
        <radialGradient id="crust" cx="0.45" cy="0.35" r="0.7">
          <stop offset="0" stop-color="#d99a4e"/><stop offset="1" stop-color="#8a5220"/>
        </radialGradient>
      </defs>
      <rect width="320" height="200" fill="url(#sky)"/>
      <rect x="30" y="130" width="260" height="40" rx="6" fill="#9c6b3c"/>
      <ellipse cx="160" cy="118" rx="96" ry="42" fill="url(#crust)"/>
      <path d="M110 105 q12 -14 24 0 M150 100 q12 -14 24 0 M190 105 q12 -14 24 0"
        stroke="#f1d3a1" stroke-width="5" fill="none" stroke-linecap="round"/>
    </svg>`,
  'bakery-shopfront.png': `
    <svg xmlns="http://www.w3.org/2000/svg" width="320" height="240">
      <rect width="320" height="240" fill="#cfe3f3"/>
      <rect x="20" y="60" width="280" height="170" fill="#f3e6d3" stroke="#6b4b2a" stroke-width="4"/>
      <path d="M20 60 L40 30 L280 30 L300 60 Z" fill="#c8402f"/>
      <rect x="50" y="70" width="220" height="44" fill="#ffffff" stroke="#6b4b2a" stroke-width="3"/>
      <text x="160" y="99" text-anchor="middle" ${FONT} font-size="19" font-weight="700"
        fill="#3a2410">FRESH BREAD DAILY</text>
      <rect x="40" y="130" width="90" height="70" fill="#9fc3df" stroke="#6b4b2a" stroke-width="3"/>
      <rect x="190" y="130" width="90" height="70" fill="#9fc3df" stroke="#6b4b2a" stroke-width="3"/>
      <rect x="140" y="140" width="40" height="90" fill="#6b4b2a"/>
      <circle cx="85" cy="175" r="14" fill="#d99a4e"/>
      <circle cx="235" cy="175" r="14" fill="#d99a4e"/>
    </svg>`,
};

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  for (const [name, svg] of Object.entries(IMAGES)) {
    await page.setContent(
      `<!doctype html><html><body style="margin:0">${svg.trim()}</body></html>`,
    );
    const png = await page.locator('svg').first().screenshot({ animations: 'disabled' });
    writeFileSync(join(OUT, name), png);
    console.log(`wrote ${name} (${png.length} bytes)`);
  }
} finally {
  await browser.close();
}
