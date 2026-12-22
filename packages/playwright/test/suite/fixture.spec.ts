import { test, expect } from '../../src/index.js';

const baseline = process.env['A11Y_BASELINE'];

// The integration test runs `@seed` first, keeps its report as the baseline, then runs the rest.
test.describe('@seed', () => {
  test.use({ a11yOptions: { failOn: 'off' } });
  test('a page with a barrier, reported without failing', async ({ page, a11y }) => {
    await page.goto('static/button-no-name.html');
    const result = await a11y.scan();
    expect(result.findings.map((f) => f.ruleId)).toContain('static/button-name');
  });
});

test('a correct page passes', async ({ page, a11y }) => {
  await page.goto('static/ok.html');
  const result = await a11y.scan();
  expect(result.failing).toEqual([]);
});

test('a violation fails the test at the end by default', async ({ page, a11y }) => {
  test.fail();
  await page.goto('static/button-no-name.html');
  const result = await a11y.scan({ state: 'first-visit' });
  // The scan itself doesn't throw: the test keeps going and fails when it ends.
  expect(result.failing.map((f) => f.target.selector)).toContain('#close-notice');
});

test('toHaveNoA11yViolations passes on a correct page', async ({ page }) => {
  await page.goto('static/ok.html');
  await expect(page).toHaveNoA11yViolations();
});

test('toHaveNoA11yViolations fails on a violation', async ({ page }) => {
  test.fail();
  await page.goto('static/button-no-name.html');
  await expect(page).toHaveNoA11yViolations();
});

test('scans the page as the test changed it, in place', async ({ page, a11y }) => {
  test.fail();
  await page.goto('static/ok.html');
  await page.evaluate(() => {
    document.querySelector('main')?.insertAdjacentHTML('beforeend', '<button id="added"></button>');
  });
  const result = await a11y.scan({ state: 'button-added' });
  expect(result.failing.map((f) => `${f.ruleId} ${f.target.selector}`)).toEqual([
    'static/button-name #added',
  ]);
  // Nothing navigated or replaced the page under the test.
  expect(await page.locator('#added').count()).toBe(1);
});

test.describe('failOn off', () => {
  test.use({ a11yOptions: { failOn: 'off' } });
  test('reports violations without failing', async ({ page, a11y }) => {
    await page.goto('static/button-no-name.html');
    expect((await a11y.scan()).findings.length).toBeGreaterThan(0);
  });
});

test.describe('baseline', () => {
  test.use({ a11yOptions: { baseline: baseline ?? 'unused.json' } });

  test('findings already in the baseline do not fail', async ({ page }) => {
    await page.goto('static/button-no-name.html');
    await expect(page).toHaveNoA11yViolations();
  });

  test('a new finding still fails', async ({ page, a11y }) => {
    test.fail();
    await page.goto('static/button-no-name.html');
    await page.evaluate(() => {
      document.body.insertAdjacentHTML('beforeend', '<img id="new-image" src="data:,">');
    });
    const result = await a11y.scan();
    expect(result.failing.map((f) => f.target.selector)).toEqual(['#new-image']);
  });
});

test.describe('autoScan navigation', () => {
  test.use({ a11yOptions: { autoScan: 'navigation', failOn: 'off' } });
  test('scans each page the test lands on', async ({ page, a11y }) => {
    await page.goto('static/ok.html');
    await page.goto('static/img-missing-alt.html');
    await a11y.settled();
    const urls = new Set(a11y.findings().map((f) => new URL(f.page.url).pathname));
    expect(urls).toContain('/static/img-missing-alt.html');
    expect(a11y.findings().map((f) => f.ruleId)).toContain('static/image-alt');
  });

  test('scans client-side route changes', async ({ page, a11y }) => {
    await page.goto('static/ok.html');
    await a11y.settled();
    await page.evaluate(() => {
      document
        .querySelector('main')
        ?.insertAdjacentHTML('beforeend', '<img id="step-two" src="data:,">');
      history.pushState({}, '', '?step=2');
    });
    await a11y.settled();
    const found = a11y.findings().find((f) => f.target.selector === '#step-two');
    expect(found?.page.url).toMatch(/\/static\/ok\.html\?step=2$/);
  });

  test('records titles across client-side route changes', async ({ page, a11y }) => {
    await page.goto('at/page-title-route-unchanged.html');
    await a11y.settled();
    // The app's router changes the address and the heading, but never the title.
    await page.getByRole('link', { name: 'Account settings' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Account settings');
    await a11y.settled();
    const stale = a11y.findings().filter((f) => f.ruleId === 'at/page-title-route-unchanged');
    expect(stale.map((f) => new URL(f.page.url).pathname)).toEqual([
      '/at/page-title-route-unchanged.html',
    ]);
    expect(stale[0]?.evidence.data?.['to']).toMatch(/\/at\/page-title-route-unchanged\/settings$/);
  });

  test('records the links each page shows, for the title checks across tests', async ({
    page,
    a11y,
  }) => {
    await page.goto('at/page-title-unlike-links/index.html');
    await a11y.settled();
    await page.getByRole('link', { name: 'Delivery', exact: true }).click();
    await expect(page).toHaveTitle('Delivery – Northwind Gardens');
    await a11y.settled();
    await page.getByRole('link', { name: 'Returns and refunds', exact: true }).click();
    await expect(page).toHaveTitle('Our promise – Northwind Gardens');
    await a11y.settled();
    // Links on other pages are compared with each title across every test, in the reporter.
    expect(a11y.findings().some((f) => f.ruleId === 'at/page-title-unlike-links')).toBe(false);
  });
});

test.describe('autoScan end', () => {
  test.use({ a11yOptions: { autoScan: 'end' } });
  test('scans the page as the test leaves it and fails on a violation', async ({ page }) => {
    test.fail();
    await page.goto('static/low-contrast.html');
  });
});

test.describe('interactive engines', () => {
  test.use({ a11yOptions: { interactive: true, engines: ['keyboard'], failOn: 'off' } });
  test('run on a new tab of the same context, never on the test page', async ({
    page,
    context,
    a11y,
  }) => {
    await page.goto('keyboard/focus-order-backward.html');
    await page.focus('#last-name');
    const result = await a11y.scan();
    expect(result.findings.map((f) => f.ruleId)).toContain('keyboard/focus-order-backward');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('last-name');
    expect(context.pages()).toEqual([page]);
  });
});

test.describe('status messages', () => {
  test('a message written into a status region is announced', async ({ page, a11y }) => {
    await page.goto('at/status-message-not-announced-ok.html');
    const save = page.getByRole('button', { name: 'Save draft' });
    const result = await a11y.status(() => save.click(), { trigger: save });
    expect(result).toHaveAnnouncedStatus('draft saved');
    expect(result).toHaveAnnouncedStatus();
    expect(result.announcements.map((a) => `${a.politeness}: ${a.text}`)).toEqual([
      'polite: Draft saved.',
    ]);
    expect(result.findings).toEqual([]);
  });

  test('a message shown without an announcement is reported as likely', async ({ page, a11y }) => {
    await page.goto('at/status-message-not-announced.html');
    const save = page.getByRole('button', { name: 'Save draft' });
    const result = await a11y.status(() => save.click(), { trigger: save });
    expect(result).not.toHaveAnnouncedStatus();
    expect(result.unannounced).toEqual(['Draft saved.']);
    expect(result.findings.map((f) => `${f.ruleId} ${f.tier} ${f.target.selector}`)).toEqual([
      'at/status-message-not-announced likely #save-status',
    ]);
    // `likely` fails the test only with failOn: 'likely' or lower.
    expect(result.failing).toEqual([]);
    // The check only listened: the page is as the action left it.
    await expect(page.getByText('Draft saved.')).toBeVisible();
  });

  test('toHaveAnnouncedStatus fails when nothing said the message', async ({ page, a11y }) => {
    test.fail();
    await page.goto('at/status-message-not-announced.html');
    const result = await a11y.status(() =>
      page.getByRole('button', { name: 'Save draft' }).click(),
    );
    expect(result).toHaveAnnouncedStatus('Draft saved');
  });
});
