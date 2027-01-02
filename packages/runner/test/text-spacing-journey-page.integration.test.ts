import { launchBrowser, type BrowserSession, type OpenedPage } from '@clear-a11y/browser';
import { parseFlow, type FlowStep } from '@clear-a11y/core';
import { addReplayStyle, REPLAY_STYLE_ID } from '../src/replay-style.js';
import { identifyStepTarget, measureStepTarget } from '../src/text-spacing-journey-page.js';

// What a hostile page answers for its own `__clearA11y`: it must never reach a finding.
const PLANTED = 'planted-by-the-page';

let session: BrowserSession;
beforeAll(async () => {
  session = await launchBrowser();
});
afterAll(async () => {
  await session.close();
});

/** A page whose Continue link is covered by a positioned note, and which defines its own helpers. */
const HOSTILE =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Hostile helpers</title>' +
  '<style>body{margin:8px;font:16px/1.5 sans-serif}#note{position:absolute;top:0;left:0;width:400px;height:200px;background:#fff;z-index:1}</style>' +
  '<script>Object.defineProperty(window, "__clearA11y", { value: { labelPieces: () => [], selector: () => "' +
  PLANTED +
  '" }, configurable: true });</script></head>' +
  '<body><main><p id="note">A note over the link.</p><a id="continue" href="#next">Continue</a></main></body></html>';

const clickContinue = (): FlowStep => {
  const parsed = parseFlow({
    format: 'clear-a11y-flow',
    version: 1,
    id: 'hostile',
    name: 'Hostile helpers',
    start: 'https://example.test/',
    steps: [
      { do: 'click', target: { role: 'link', name: 'Continue' } },
      { do: 'scan', state: 'next' },
    ],
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  const step = parsed.flow.steps[0];
  if (!step) throw new Error('no step');
  return step;
};

/** A fresh page that loads `html` from a made-up address (fulfilled here, no network). */
async function pageWith(html: string, before?: (opened: OpenedPage) => Promise<void>) {
  const opened = await session.newPage({ name: 'test', width: 800, height: 600 });
  await before?.(opened);
  await opened.page.route('https://example.test/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: html }),
  );
  await opened.page.goto('https://example.test/');
  return opened;
}

describe('text spacing journey page reads (ADR 0035, Amendment 6)', () => {
  it('builds selectors itself, never from helpers the page defined', async () => {
    const opened = await pageWith(HOSTILE);
    const page = opened.page;
    try {
      const state = await measureStepTarget(page, clickContinue());
      expect(state?.measure?.hit).toBe('other');
      expect(state?.measure?.coveredBy).toBe('#note');
      const identity = await identifyStepTarget(page, clickContinue(), 0);
      expect(identity).toEqual({ selector: '#continue', role: 'link', name: 'Continue' });
      expect(JSON.stringify([state, identity])).not.toContain(PLANTED);
    } finally {
      await opened.close();
    }
  });

  it('applies the replay style sheet even when a page element already uses its id', async () => {
    const opened = await pageWith(
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Same id</title></head>' +
        `<body><iframe id="${REPLAY_STYLE_ID}" title="Empty frame"></iframe><p>Spaced text</p></body></html>`,
      (o) => addReplayStyle(o.context, 'p{letter-spacing:10px!important}'),
    );
    try {
      const spacing = await opened.page
        .locator('p')
        .evaluate((p) => getComputedStyle(p).letterSpacing);
      expect(spacing).toBe('10px');
      // The page's iframe stays where it was.
      expect(await opened.page.locator(`body > iframe#${REPLAY_STYLE_ID}`).count()).toBe(1);
    } finally {
      await opened.close();
    }
  });
});
