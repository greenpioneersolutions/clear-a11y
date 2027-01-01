import { launchBrowser, type BrowserSession, type OpenedPage } from '@clear-a11y/browser';
import { flowStepRisk, parseFlow, type Flow, type FlowControlSeen } from '@clear-a11y/core';
import { replayFlow } from '@clear-a11y/crawler';
import { TEXT_SPACING_CSS } from '@clear-a11y/engine-visual';
import { addReplayStyle } from '../src/replay-style.js';

/**
 * A replay clicks only where the click lands on the target itself (ADR 0035, Amendment 6). A card
 * that is a button of its own holds an icon-only "Delete shipment" button. Without text spacing
 * the card's centre is empty space, so the click opens the card; with the spacing the icon moves
 * under the centre, and Playwright's own hit test would let the click through to it, because the
 * icon is inside the target.
 */
const CARD =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Shipments</title>' +
  '<style>body{margin:0;font:16px/1 sans-serif} p{margin:0 0 4px} .card{text-align:center;width:300px;border:1px solid;cursor:pointer} .spacer{height:60px} :focus-visible{outline:2px solid}</style></head><body><main>' +
  '<div class="card" role="button" tabindex="0" aria-label="Shipment 123" onclick="window.log.push(\'open\')">' +
  '<p>Shipment 123</p><p>Placed today</p>' +
  '<button aria-label="Delete shipment" onclick="event.stopPropagation();window.log.push(\'DELETE\')">&#128465;</button>' +
  '<div class="spacer"></div><p>x</p></div>' +
  '</main><script>window.log=[]</script></body></html>';

/** A button whose centre is a decorative span inside it: not a control of its own. */
const SAFE =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Next</title>' +
  '<style>body{margin:0;font:16px/1 sans-serif} button{padding:16px 24px} :focus-visible{outline:2px solid}</style></head><body><main>' +
  '<button onclick="window.log.push(\'next\')"><span aria-hidden="true">&rarr;</span> <span>Next step</span></button>' +
  '</main><script>window.log=[]</script></body></html>';

let session: BrowserSession;
beforeAll(async () => {
  session = await launchBrowser();
});
afterAll(async () => {
  await session.close();
});

function clickFlow(role: string, name: string): Flow {
  const parsed = parseFlow({
    format: 'clear-a11y-flow',
    version: 1,
    id: 'click-landing',
    name: 'Click landing',
    start: 'https://app.test/',
    steps: [
      { do: 'click', target: { role, name } },
      { do: 'scan', state: 'after' },
    ],
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return parsed.flow;
}

/** A fresh page serving `html` at https://app.test/ (no network), with the spacing or not. */
async function openWith(html: string, spaced: boolean): Promise<OpenedPage> {
  const opened = await session.newPage({ name: 'test', width: 800, height: 600 });
  if (spaced) await addReplayStyle(opened.context, TEXT_SPACING_CSS);
  await opened.page.route('https://app.test/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: html }),
  );
  return opened;
}

async function replay(html: string, spaced: boolean, flow: Flow) {
  const opened = await openWith(html, spaced);
  try {
    const seen: FlowControlSeen[] = [];
    const result = await replayFlow(opened.page, flow, {
      values: new Map(),
      allowedOrigins: ['https://app.test'],
      onScan: async () => undefined,
      onControl: (_i, control) => {
        seen.push(control);
      },
    });
    const log =
      (await opened.page.evaluate(() => (window as unknown as { log: string[] }).log)) ?? [];
    return { result, log, seen };
  } finally {
    await opened.close();
  }
}

describe('replay clicks land on the target itself (ADR 0035, Amendment 6)', () => {
  const card = clickFlow('button', 'Shipment 123');

  it('opens the card when its centre is empty space (a nested control elsewhere is fine)', async () => {
    const { result, log } = await replay(CARD, false, card);
    expect(result).toEqual({ ok: true });
    expect(log).toEqual(['open']);
  });

  it('fails the step instead of pressing a nested "Delete" button that the spacing moved under the centre', async () => {
    const { result, log } = await replay(CARD, true, card);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.step).toBe(0);
      expect(result.reason).toMatch(/another control inside the target/);
    }
    expect(log).not.toContain('DELETE');
    expect(log).toEqual([]);
  });

  it('reads the nested control’s name, so the step counts as commit-like', async () => {
    const { seen } = await replay(CARD, false, card);
    expect(seen[0]?.name).toContain('Delete shipment');
    const click = card.steps[0];
    if (!click) throw new Error('no click step');
    expect(flowStepRisk(click, seen[0])?.kind).toBe('commit');
  });

  it('still clicks a button whose centre is a decorative span inside it, with the spacing on', async () => {
    const { result, log } = await replay(SAFE, true, clickFlow('button', 'Next step'));
    expect(result).toEqual({ ok: true });
    expect(log).toEqual(['next']);
  });
});
