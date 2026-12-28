import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Logger } from '@clear-a11y/browser';
import { ScanResultSchema } from '@clear-a11y/core';
import { expectFinding, fixtureHarness, fixturesDir } from '@clear-a11y/test-utils';
import { scan } from '../src/index.js';

const harness = fixtureHarness();
afterAll(() => harness.close());

// Made-up values for the local fixture site, set by the test (ADR 0036, section 5).
const USER = 'reader@example.test';
const PASSWORD = 'fixture-pass-7d1c9e';
const env = { CLEAR_A11Y_FLOW_SHOP_USER: USER, CLEAR_A11Y_FLOW_SHOP_PASSWORD: PASSWORD };

/** The fixture flow, started on this run's fixture server instead of the dev port. */
async function shopFlow(): Promise<Record<string, unknown>> {
  const flow = JSON.parse(
    readFileSync(join(fixturesDir(), 'flows', 'shop-checkout.flow.json'), 'utf-8'),
  ) as Record<string, unknown>;
  return { ...flow, start: new URL('flow/shop-sign-in.html', await harness.baseUrl()).href };
}

function memoryLog(): Logger & { lines: string[] } {
  const lines: string[] = [];
  const push = (m: string, d?: Record<string, unknown>) =>
    lines.push(`${m} ${JSON.stringify(d ?? {})}`);
  return { lines, debug: push, info: push, warn: push, error: push };
}

describe('recorded flows (integration)', () => {
  it('replays sign-in, basket and checkout, scanning each step as a page state', async () => {
    const base = await harness.baseUrl();
    const log = memoryLog();
    const result = await scan({
      targets: [new URL('flow/ok.html', base).href],
      only: ['static', 'states'],
      flows: [await shopFlow()],
      flowEnv: env,
      log,
      config: { output: { screenshots: false } },
    });
    expect(ScanResultSchema.parse(result).flows).toHaveLength(1);
    const run = result.flows?.[0];
    expect(run).toMatchObject({ id: 'shop', viewport: 'desktop', status: 'completed' });
    expect(run?.scans.map((s) => [s.state, s.status])).toEqual([
      ['shop/sign-in', 'scanned'],
      ['shop/basket', 'scanned'],
      ['shop/checkout', 'scanned'],
    ]);
    // Steps are listed with their placeholders.
    expect(run?.steps.map((s) => s.description)).toContain(
      'type into label "Password": ${env:CLEAR_A11Y_FLOW_SHOP_PASSWORD}',
    );

    // The seeded barrier on the checkout step, with the flow's page state.
    expectFinding(
      result.findings.filter((f) => f.page.state === 'shop/checkout'),
      { ruleId: 'static/label', selector: '#gift-message' },
    );
    // The sign-in and basket steps are correct patterns.
    expect(
      result.findings.filter(
        (f) => f.page.state === 'shop/sign-in' || f.page.state === 'shop/basket',
      ),
    ).toEqual([]);

    // The explorer never presses "Place order" on a flow page, and the report says so.
    const checkout = run?.scans.find((s) => s.state === 'shop/checkout');
    expect(checkout?.skippedControls?.map((c) => c.name)).toContain('Place order');
    // Engines that need a fresh load of the page didn't run there, and the gap is recorded.
    expect(checkout?.enginesNotRun).toContain('engine-states');
    expect(result.incompletePages).toContainEqual(
      expect.objectContaining({
        state: 'shop/checkout',
        engine: 'engine-states',
        reason: 'incomplete',
      }),
    );
    expect(result.pages.map((p) => p.states[0])).toEqual(
      expect.arrayContaining(['shop/sign-in', 'shop/basket', 'shop/checkout']),
    );

    // The typed password appears nowhere: not in the result, not in the log.
    expect(JSON.stringify(result)).not.toContain(PASSWORD);
    expect(log.lines.join('\n')).not.toContain(PASSWORD);
  }, 120_000);

  it('does not start a flow whose placeholder is missing, and names the placeholder', async () => {
    const base = await harness.baseUrl();
    const result = await scan({
      targets: [new URL('flow/ok.html', base).href],
      only: ['static'],
      flows: [await shopFlow()],
      flowEnv: { CLEAR_A11Y_FLOW_SHOP_USER: USER },
      config: { output: { screenshots: false } },
    });
    expect(result.flows?.[0]).toMatchObject({ status: 'not-started' });
    expect(result.flows?.[0]?.scans.every((s) => s.status === 'not-scanned')).toBe(true);
    const error = result.errors.find((e) => e.engine === 'flow');
    expect(error?.message).toContain('${env:CLEAR_A11Y_FLOW_SHOP_PASSWORD}');
    expect(result.findings.some((f) => f.page.state.startsWith('shop/'))).toBe(false);
  }, 60_000);

  it('stops at a step that would leave the scan’s origins and keeps earlier scan steps', async () => {
    const base = await harness.baseUrl();
    // localhost is a different origin from the fixture server's 127.0.0.1.
    const offOrigin = new URL('flow/shop-basket.html', base).href.replace('127.0.0.1', 'localhost');
    const result = await scan({
      targets: [new URL('flow/ok.html', base).href],
      only: ['static'],
      flows: [
        {
          format: 'clear-a11y-flow',
          version: 1,
          id: 'leave',
          name: 'Leaves the site',
          start: new URL('flow/shop-basket.html', base).href,
          steps: [
            { do: 'scan', state: 'basket' },
            { do: 'go', url: offOrigin },
            { do: 'scan', state: 'elsewhere' },
          ],
        },
      ],
      flowEnv: {},
      config: { output: { screenshots: false } },
    });
    const run = result.flows?.[0];
    expect(run).toMatchObject({ status: 'stopped', stopped: { step: 2 } });
    expect(run?.stopped?.reason).toContain('localhost');
    expect(run?.scans.map((s) => s.status)).toEqual(['scanned', 'not-scanned']);
    expect(result.errors.some((e) => e.engine === 'flow' && e.message.includes('step 2'))).toBe(
      true,
    );
  }, 60_000);

  it('refuses to type literal text into a password field', async () => {
    const base = await harness.baseUrl();
    const result = await scan({
      targets: [new URL('flow/ok.html', base).href],
      only: ['static'],
      flows: [
        {
          format: 'clear-a11y-flow',
          version: 1,
          id: 'literal',
          name: 'Literal password',
          start: new URL('flow/shop-sign-in.html', base).href,
          steps: [
            { do: 'type', target: { label: 'Password' }, value: 'not-a-placeholder' },
            { do: 'scan', state: 'after' },
          ],
        },
      ],
      flowEnv: {},
      config: { output: { screenshots: false } },
    });
    expect(result.flows?.[0]).toMatchObject({ status: 'stopped', stopped: { step: 1 } });
    expect(result.flows?.[0]?.stopped?.reason).toContain('placeholder');
  }, 60_000);
});
