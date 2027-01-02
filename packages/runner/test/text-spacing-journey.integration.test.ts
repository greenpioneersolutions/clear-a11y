import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Engine, Logger } from '@clear-a11y/browser';
import { ScanResultSchema } from '@clear-a11y/core';
import { expectFinding, fixtureHarness, fixturesDir } from '@clear-a11y/test-utils';
import { scan } from '../src/index.js';

/**
 * The text spacing journey check (ADR 0035, Amendment 6) on the fixture flows
 * `fixtures/flows/permit-renewal.flow.json` (seeded: the Continue link is covered under WCAG text
 * spacing) and `permit-renewal-ok.flow.json` (correct pattern). The benchmark has no per-page
 * config and the check needs a raised `flows.maxReplaysPerScan`, so it is checked here.
 */

const harness = fixtureHarness();
afterAll(() => harness.close());

// Made-up values for the local fixture site, set by the test (ADR 0036, section 5).
const USER = 'driver@example.test';
const PASSWORD = 'fixture-pass-3b8e51';
const VEHICLE = 'KX19-PLATE-7731';
const env = {
  CLEAR_A11Y_FLOW_PERMIT_USER: USER,
  CLEAR_A11Y_FLOW_PERMIT_PASSWORD: PASSWORD,
  CLEAR_A11Y_FLOW_PERMIT_VEHICLE: VEHICLE,
};
const RULE = 'visual/text-spacing-step-blocked';

/** A fixture flow, started on this run's fixture server instead of the dev port. */
async function permitFlow(file: string): Promise<Record<string, unknown>> {
  const flow = JSON.parse(readFileSync(join(fixturesDir(), 'flows', file), 'utf-8')) as Record<
    string,
    unknown
  >;
  return { ...flow, start: new URL('flow/permit-sign-in.html', await harness.baseUrl()).href };
}

function memoryLog(): Logger & { lines: string[] } {
  const lines: string[] = [];
  const push = (m: string, d?: Record<string, unknown>) =>
    lines.push(`${m} ${JSON.stringify(d ?? {})}`);
  return { lines, debug: push, info: push, warn: push, error: push };
}

/**
 * engine-visual's name turns the check on; a stand-in that finds nothing keeps the test about the
 * journey. Like engine-visual it changes the page and runs on flow steps, so it takes the step's
 * first replay, ahead of the check.
 */
const visualStandIn = (): Engine => ({
  name: 'engine-visual',
  mutatesPage: true,
  runsOnFlowSteps: true,
  run: async () => [],
});

async function run(maxReplaysPerScan?: number) {
  const base = await harness.baseUrl();
  const log = memoryLog();
  const result = await scan({
    targets: [new URL('flow/ok.html', base).href],
    engines: [visualStandIn()],
    states: false,
    flows: [
      await permitFlow('permit-renewal.flow.json'),
      await permitFlow('permit-renewal-ok.flow.json'),
    ],
    flowEnv: env,
    log,
    config: {
      output: { screenshots: false },
      ...(maxReplaysPerScan !== undefined ? { flows: { maxReplaysPerScan } } : {}),
    },
  });
  return { result, log, base };
}

/** The typed values appear nowhere: not in the result, not in the log. */
function expectNoTypedValues(result: unknown, log: { lines: string[] }): void {
  const text = JSON.stringify(result);
  const logged = log.lines.join('\n');
  for (const value of [USER, PASSWORD, VEHICLE]) {
    expect(text).not.toContain(value);
    expect(logged).not.toContain(value);
  }
}

describe('text spacing journey check (integration)', () => {
  it('finds the step that fails only with text spacing, and nothing on the correct-pattern flow', async () => {
    const { result, log, base } = await run(4);
    expect(ScanResultSchema.parse(result).flows).toHaveLength(2);
    const seeded = result.flows?.find((f) => f.id === 'permit');
    const ok = result.flows?.find((f) => f.id === 'permit-ok');
    // The live runs have no spacing: both journeys complete.
    expect(seeded).toMatchObject({ status: 'completed' });
    expect(ok).toMatchObject({ status: 'completed' });

    const review = seeded?.scans.find((s) => s.state === 'permit/review');
    expect(review?.status).toBe('scanned');
    expect(review?.enginesNotRun ?? []).not.toContain('text-spacing-journey');
    // The stand-in's replay, the spacing replay (stopped at the Continue step) and the control.
    expect(review?.replays).toEqual({ limit: 4, used: 3, failed: 1 });

    const found = expectFinding(
      result.findings.filter((f) => f.ruleId === RULE),
      { ruleId: RULE, selector: '#continue' },
    );
    expect(found).toMatchObject({
      wcag: ['1.4.12'],
      tier: 'likely',
      engine: 'runner',
      page: {
        url: new URL('flow/permit-details.html', base).href,
        state: 'permit/review>text-spacing#step-6',
        viewport: 'desktop',
      },
      target: { selector: '#continue', role: 'link', name: 'Continue' },
      evidence: {
        data: {
          flow: 'permit',
          step: 6,
          action: 'click link "Continue"',
          reason: 'covered',
          coveredBy: '#permit-note',
        },
      },
    });
    // No screenshot is taken on either replay.
    expect(found.evidence.screenshot).toBeUndefined();

    // The correct-pattern flow: the journey completes with the spacing, so nothing is reported
    // and the check took one replay.
    const okReview = ok?.scans.find((s) => s.state === 'permit-ok/review');
    expect(okReview?.status).toBe('scanned');
    expect(okReview?.enginesNotRun ?? []).not.toContain('text-spacing-journey');
    expect(okReview?.replays).toEqual({ limit: 4, used: 2, failed: 0 });
    expect(result.findings.filter((f) => f.page.state.startsWith('permit-ok/'))).toEqual([]);
    expect(
      (result.incompletePages ?? []).filter(
        (e) => e.ruleId === RULE && e.state.startsWith('permit-ok/'),
      ),
    ).toEqual([]);

    expectNoTypedValues(result, log);
  }, 180_000);

  it('never takes a replay at the default limit, and lists the check as not run', async () => {
    const { result, log } = await run();
    expect(result.findings.filter((f) => f.ruleId === RULE)).toEqual([]);
    for (const state of ['permit/review', 'permit-ok/review']) {
      const flowId = state.split('/')[0];
      const scanned = result.flows
        ?.find((f) => f.id === flowId)
        ?.scans.find((s) => s.state === state);
      expect(scanned?.status, state).toBe('scanned');
      expect(scanned?.enginesNotRun, state).toContain('text-spacing-journey');
      // Only the stand-in's replay: the check spent none of the default 3.
      expect(scanned?.replays, state).toEqual({ limit: 3, used: 1, failed: 0 });
      expect(result.incompletePages).toContainEqual(
        expect.objectContaining({ state, engine: 'runner', ruleId: RULE, reason: 'incomplete' }),
      );
    }
    expectNoTypedValues(result, log);
  }, 180_000);
});
