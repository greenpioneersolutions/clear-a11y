import { test, expect } from '@clear-a11y/playwright';

test.describe('status messages (WCAG 4.1.3)', () => {
  test('a failed sign-in tells screen reader users what went wrong', async ({ page, a11y }) => {
    await page.goto('login.html');
    const signIn = page.getByRole('button', { name: 'Sign in' });

    // Listens while the click runs: what a screen reader would announce, and any message that
    // shows up on screen without being announced. The click itself is the test's own.
    const result = await a11y.status(() => signIn.click(), { trigger: signIn });

    // The error summary is a role="alert" region that was on the page from the start.
    expect(result).toHaveAnnouncedStatus('There is a problem');
    // The messages next to the fields say the same thing, so none of them went unannounced.
    expect(result.unannounced).toEqual([]);
  });

  test('a successful sign-in leaves the page, so there is no status message to check', async ({
    page,
    a11y,
  }) => {
    await page.goto('login.html');
    await page.getByLabel('Email').fill('ada@example.com');
    await page.getByLabel('Password').fill('correct horse battery staple');

    const result = await a11y.status(() => page.getByRole('button', { name: 'Sign in' }).click());

    // The check never blocks the test's navigation: the account page loads as usual.
    expect(result.leftPage).toBe(true);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your account');
  });
});
