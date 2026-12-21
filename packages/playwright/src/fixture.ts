import { expect as baseExpect, test as base, type Page } from '@playwright/test';
import type { Tier } from '@clear-a11y/core';
import { scanLivePage } from '@clear-a11y/runner';
import { describeFailures, failingFindings } from './merge.js';
import { resolveOptions, scanConfig, type A11yOptions } from './options.js';
import { A11ySession, type A11y, type A11yScanOptions } from './session.js';
import { announcedStatus, describeStatus, type A11yStatusResult } from './status.js';

/** Sessions by page, so the matcher can record its scan with the test's options. */
const sessions = new WeakMap<Page, A11ySession>();

export interface A11yTestOptions {
  /** Options for the `a11y` fixture. Set in `use` in playwright.config or with `test.use`. */
  a11yOptions: A11yOptions;
}

export interface A11yTestFixtures {
  a11y: A11y;
}

/**
 * Playwright's `test` with Clear A11Y: an `a11y` fixture, automatic scans when `a11yOptions`
 * asks for them, and a failed test when new findings at or above `failOn` turn up.
 */
export const test = base.extend<A11yTestFixtures & A11yTestOptions>({
  a11yOptions: [{}, { option: true }],
  page: [
    async ({ page, a11yOptions }, use, testInfo) => {
      const session = new A11ySession(page, resolveOptions(a11yOptions), testInfo);
      sessions.set(page, session);
      session.start();
      await use(page);
      await session.finish();
    },
    // End-of-test scans and attaching results get their own time, not what the test left over.
    { scope: 'test', timeout: 120_000 },
  ],
  a11y: async ({ page }, use) => {
    const session = sessions.get(page);
    if (!session) throw new Error('Clear A11Y: the page fixture was not set up');
    await use(session.api);
  },
});

/** Options for `toHaveNoA11yViolations`. */
export interface A11yMatcherOptions extends Omit<A11yScanOptions, 'page'> {
  /** Lowest tier that fails the assertion. Default: the fixture's `failOn` (`violation`). */
  failOn?: Tier;
}

/**
 * Playwright's `expect` with `toHaveNoA11yViolations()`, which scans the page now and fails when
 * it finds new findings at or above `failOn` (default `violation`), and
 * `toHaveAnnouncedStatus(expected?)` for the result of `a11y.status()`.
 */
export const expect = baseExpect.extend({
  async toHaveNoA11yViolations(page: Page, options: A11yMatcherOptions = {}) {
    const session = sessions.get(page);
    let failing;
    let failOn: Tier;
    if (session) {
      // Recorded with the test's options and baseline, so the reporter sees it.
      const fixtureFailOn = session.options.failOn;
      failOn = options.failOn ?? (fixtureFailOn === 'off' ? 'violation' : fixtureFailOn);
      const scan = await session.scan({ ...options, failOn });
      failing = scan.failing;
      if (!this.isNot) session.markAsserted(failing);
    } else {
      // A page our `test` didn't create: scan it with the defaults, without recording.
      failOn = options.failOn ?? 'violation';
      const resolved = resolveOptions({
        ...(options.engines ? { engines: options.engines } : {}),
        ...(options.interactive !== undefined ? { interactive: options.interactive } : {}),
      });
      const scan = await scanLivePage(page, {
        config: scanConfig(resolved),
        interactive: resolved.interactive,
        ...(resolved.engines ? { only: resolved.engines } : {}),
        ...(options.state ? { state: options.state } : {}),
      });
      failing = failingFindings(scan.findings, failOn);
    }
    const pass = failing.length === 0;
    const name = 'toHaveNoA11yViolations';
    return {
      name,
      pass,
      expected: 0,
      actual: failing.length,
      message: () =>
        pass
          ? `${this.utils.matcherHint(name, 'page', '', { isNot: this.isNot })}\n\nExpected accessibility findings at "${failOn}" or above, but Clear A11Y found none.`
          : `${this.utils.matcherHint(name, 'page', '', { isNot: this.isNot })}\n\n${describeFailures(failing, failOn)}`,
    };
  },

  /**
   * For the result of `a11y.status()`. With `expected` (a string, matched without regard to case
   * and spacing, or a regular expression): something a screen reader would announce after the
   * action says it. Without: something was announced and no visible message went unannounced.
   */
  toHaveAnnouncedStatus(result: A11yStatusResult, expected?: string | RegExp) {
    const pass = announcedStatus(result, expected);
    const name = 'toHaveAnnouncedStatus';
    const hint = this.utils.matcherHint(name, 'result', expected === undefined ? '' : 'expected', {
      isNot: this.isNot,
    });
    const want =
      expected === undefined
        ? this.isNot
          ? 'Expected the action not to announce its status message.'
          : 'Expected the action to announce its status message, and no message to go unannounced.'
        : `Expected ${this.isNot ? 'no announcement' : 'an announcement'} saying ${this.utils.printExpected(expected)}.`;
    return {
      name,
      pass,
      ...(expected !== undefined ? { expected } : {}),
      actual: result.announcements.map((a) => a.text),
      message: () => `${hint}\n\n${want}\n${describeStatus(result)}`,
    };
  },
});
