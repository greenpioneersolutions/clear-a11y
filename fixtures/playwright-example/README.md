# Playwright example: a sign-in flow

A small Playwright project that uses [`@clear-a11y/playwright`](../../packages/playwright/README.md) the way your project would. Its site (`site/`) has a sign-in page and an account page that redirects to sign-in unless the browser has the session cookie, so a plain URL scan never sees it.

[`e2e/sign-in.spec.ts`](e2e/sign-in.spec.ts) shows:

- `autoScan: 'navigation'`: every page the test lands on is scanned, signed in or not.
- `a11y.scan({ state: 'sign-in-errors' })`: the error messages after an empty submit, scanned in place. That state only exists in the test's page.
- `await expect(page).toHaveNoA11yViolations()` on the account page, behind the login, and again with the account menu open.
- `interactive: true`: the keyboard, states, visual, at and widgets engines run on a new tab in the same browser context. It keeps the login, and the test's page is left alone.

[`playwright.config.ts`](playwright.config.ts) adds the reporter, which writes `clear-a11y-report/report.{json,sarif,html}` for the whole run, and serves `site/` with `fixtures/scripts/serve.mjs`.

## Run it

```sh
pnpm exec playwright install chromium
pnpm nx run @clear-a11y/playwright-example:e2e
```

```text
  ✓  1 [chromium] › e2e/sign-in.spec.ts:7:3 › sign-in flow › shows errors, signs in and reaches the account page
  ✓  2 [chromium] › e2e/sign-in.spec.ts:33:3 › signed in, with the interactive engines › the account page passes every engine
  2 passed
Clear A11Y: 0 findings (0 violation, 0 likely, 0 needs-review) on 2 pages. Report: clear-a11y-report/report.html
```

Break something to see a test fail: add `<img src="style.css" width="40" height="40" />` (an image with no text alternative) under the heading in `site/account.html` and run it again. The matcher fails at its line:

```text
Error: expect(page).toHaveNoA11yViolations()

Clear A11Y found 1 accessibility violation:
  - [violation] static/image-alt (WCAG 1.1.1) body > main > img
    Images must have alternative text: ...
    on http://127.0.0.1:4180/account.html
```

This project is not part of the benchmark: its pages are not under `fixtures/site/`.
