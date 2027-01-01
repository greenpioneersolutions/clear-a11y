import type { Engine } from '@clear-a11y/browser';
import { DARK_SCHEME_STATE, type ClearA11yConfigInput } from '@clear-a11y/core';
import { expectFinding, expectNoFinding, fixtureHarness } from '@clear-a11y/test-utils';
import { scan } from '../src/index.js';

const harness = fixtureHarness();
afterAll(() => harness.close());

/**
 * The dark colour-scheme pass (#504). Its seeded page (visual/contrast-dark-scheme.html) fails
 * only in the dark palette, so the benchmark, which scans light only and has no per-page config,
 * doesn't score it (NOT_SCORED in fixtures/src/fixtures.test.ts): it is covered here.
 */
const scanPage = async (page: string, config: ClearA11yConfigInput = {}, engines?: Engine[]) =>
  scan({
    targets: [new URL(page, await harness.baseUrl()).href],
    ...(engines ? { engines } : { only: ['static', 'keyboard', 'visual'] }),
    states: false,
    config: { output: { screenshots: false }, ...config },
  });

const dark: ClearA11yConfigInput = { colorSchemes: ['light', 'dark'] };

describe('dark colour-scheme pass (integration, #504)', () => {
  it('scans light only by default: the dark-only barriers are not found and nothing runs in dark', async () => {
    const result = await scanPage('visual/contrast-dark-scheme.html');
    expect(result.pages[0]?.states).toEqual(['default']);
    expect(result.findings.filter((f) => f.page.state === DARK_SCHEME_STATE)).toEqual([]);
    expectNoFinding(result.findings, { selector: '#delivery-note' });
    expectNoFinding(result.findings, { selector: '#hours-link' });
  });

  it('finds the dark-only contrast and focus barriers with the option on, in the state color-scheme:dark', async () => {
    const result = await scanPage('visual/contrast-dark-scheme.html', dark);
    expect(result.pages[0]?.states).toEqual(['default', DARK_SCHEME_STATE]);
    const inDark = result.findings.filter((f) => f.page.state === DARK_SCHEME_STATE);
    const contrast = expectFinding(inDark, { wcag: '1.4.3', selector: '#delivery-note' });
    expect(contrast.tier).toBe('violation');
    const focus = expectFinding(inDark, {
      ruleId: 'keyboard/focus-not-visible',
      selector: '#hours-link',
    });
    // The outline turns the page's own colour: no pixel changes (violation), or too little to be
    // sure (needs-review) if the browser draws a trace of it.
    expect(['violation', 'needs-review']).toContain(focus.tier);
    // The light pass still finds nothing there.
    const inLight = result.findings.filter((f) => f.page.state !== DARK_SCHEME_STATE);
    expectNoFinding(inLight, { selector: '#delivery-note' });
    expectNoFinding(inLight, { selector: '#hours-link' });
    // Only colour criteria come from the dark pass.
    const colour = ['1.4.1', '1.4.3', '1.4.6', '1.4.11', '2.4.7', '2.4.13'];
    for (const f of inDark)
      expect(
        f.wcag.some((sc) => colour.includes(sc)),
        f.ruleId,
      ).toBe(true);
  });

  it('keeps the correct pattern clean in both schemes', async () => {
    const result = await scanPage('visual/contrast-dark-scheme-ok.html', dark);
    expect(result.pages[0]?.states).toEqual(['default', DARK_SCHEME_STATE]);
    expect(result.errors).toEqual([]);
    expectNoFinding(result.findings);
  });

  it('emulates the dark scheme for the colour engines only', async () => {
    const seen: string[] = [];
    const probe = (name: string, mutatesPage: boolean): Engine => ({
      name,
      mutatesPage,
      async run(ctx) {
        const isDark = await ctx.page.evaluate(
          () => window.matchMedia('(prefers-color-scheme: dark)').matches,
        );
        seen.push(`${name} ${ctx.state} ${isDark ? 'dark' : 'light'}`);
        return [];
      },
    });
    await scanPage('visual/contrast-dark-scheme-ok.html', dark, [
      probe('engine-static', false),
      probe('engine-at', false),
      probe('engine-keyboard', true),
    ]);
    expect(seen.sort()).toEqual(
      [
        'engine-at default light',
        'engine-keyboard default light',
        `engine-keyboard ${DARK_SCHEME_STATE} dark`,
        'engine-static default light',
        `engine-static ${DARK_SCHEME_STATE} dark`,
      ].sort(),
    );
  });
});
