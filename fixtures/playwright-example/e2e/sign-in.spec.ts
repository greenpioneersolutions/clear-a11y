import { test, expect } from '@clear-a11y/playwright';

test.describe('sign-in flow', () => {
  // Scan every page the test lands on, with the login it has at that moment.
  test.use({ a11yOptions: { autoScan: 'navigation' } });

  test('shows errors, signs in and reaches the account page', async ({ page, a11y }) => {
    await page.goto('login.html');

    // The error state only exists after a failed submit: scan it in place, as the test left it.
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert')).toContainText('Enter your email address');
    await a11y.scan({ state: 'sign-in-errors' });

    await page.getByLabel('Email').fill('ada@example.com');
    await page.getByLabel('Password').fill('correct horse battery staple');
    await page.getByRole('button', { name: 'Sign in' }).click();

    // Only reachable with the session cookie the test just got.
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your account');
    await expect(page).toHaveNoA11yViolations();

    await page.getByRole('button', { name: 'Account menu' }).click();
    await expect(page).toHaveNoA11yViolations({ state: 'account-menu-open' });
  });
});

test.describe('signed in, with the interactive engines', () => {
  // Keyboard, states, visual, at and widgets press keys and resize, so they never run on the
  // test's page: they get a new tab in the same browser context, which has the login cookie.
  test.use({ a11yOptions: { interactive: true } });

  test('the account page passes every engine', async ({ page, context, a11y }) => {
    await page.goto('login.html');
    await page.getByLabel('Email').fill('ada@example.com');
    await page.getByLabel('Password').fill('correct horse battery staple');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/account\.html$/);

    const result = await a11y.scan();
    // The new tab stayed signed in: nothing was found on the sign-in page instead.
    expect(result.findings.filter((f) => !f.page.url.endsWith('account.html'))).toEqual([]);
    expect(result.failing).toEqual([]);
    // The test's own page is where the test left it.
    expect(context.pages()).toEqual([page]);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your account');
  });
});
