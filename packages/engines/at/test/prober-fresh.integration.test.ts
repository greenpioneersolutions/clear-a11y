import { resolveConfig } from '@clear-a11y/core';
import {
  createPageContext,
  launchBrowser,
  VIEWPORTS,
  type BrowserSession,
} from '@clear-a11y/browser';
import { parseAtConfig } from '../src/lib/config.js';
import { Prober } from '../src/lib/probes.js';

// A page that loads itself again (with a query) a little while after its field changes, like
// states/context-change-on-input-coincidental.html (3.2.2). Served from a route, no fixture file.
const ORIGIN = 'http://prober-fresh.test';
const URL_UNDER_TEST = `${ORIGIN}/shop.html`;

const shopHtml = (delayMs: number) => `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8" /><title>Shop</title></head>
  <body>
    <main>
      <h1>Shop</h1>
      <label for="q">Search</label>
      <input id="q" type="text" />
    </main>
    <script>
      document.getElementById('q').addEventListener('input', () => {
        setTimeout(() => { window.location.href = 'shop.html?moved=1'; }, ${delayMs});
      });
    </script>
  </body>
</html>`;

describe('Prober.fresh while the page navigates itself', () => {
  let session: BrowserSession;
  beforeAll(async () => {
    session = await launchBrowser();
  });
  afterAll(async () => {
    await session?.close();
  });

  // The page's navigation fires 50-200 ms after the input, and its response takes a while, so it
  // is still in flight (the address not yet changed) when the reset starts going to about:blank.
  it.each([
    [50, 0],
    [50, 40],
    [100, 20],
    [150, 40],
    [200, 0],
    [200, 60],
  ])(
    'loads a fresh copy when the navigation fires %i ms after an input (response after %i ms)',
    async (delayMs, responseMs) => {
      const { page: tab, close } = await session.newPage(VIEWPORTS.desktop);
      try {
        await tab.route(`${ORIGIN}/**`, async (route) => {
          const moved = new URL(route.request().url()).searchParams.has('moved');
          if (moved && responseMs > 0) await new Promise((r) => setTimeout(r, responseMs));
          // The reset may have cancelled the page's navigation while its response waited.
          await route
            .fulfill({ status: 200, contentType: 'text/html', body: shopHtml(delayMs) })
            .catch(() => undefined);
        });
        const ctx = createPageContext({
          page: tab,
          url: URL_UNDER_TEST,
          viewport: VIEWPORTS.desktop,
          config: resolveConfig(),
        });
        const prober = new Prober(ctx, parseAtConfig({}));
        await prober.install();
        await prober.fresh(false);

        for (let round = 0; round < 3; round += 1) {
          // Starts the page's navigation the way a probe's typing does, then resets as soon as the
          // page asks for the new document.
          const asked = tab.waitForRequest((r) => r.url().includes('moved=1'), { timeout: 5_000 });
          await tab.locator('#q').fill(`teapot ${round}`);
          await asked;
          await prober.fresh(false);
          expect(tab.url()).toBe(URL_UNDER_TEST);
          expect(await tab.evaluate(() => typeof window.__clearA11yAt)).toBe('object');
        }
      } finally {
        await close();
      }
    },
  );
});
