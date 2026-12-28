# @clear-a11y/playwright

Run [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y) inside the Playwright tests you already have. Every page and state your tests reach gets scanned, with the login and data the test has at that moment: no new scripts, no storage-state files.

- An `a11y` fixture: `await a11y.scan()` scans the page as the test left it.
- Automatic scans after each navigation or at the end of each test.
- `await expect(page).toHaveNoA11yViolations()`.
- Status-message checks around your own actions (WCAG 4.1.3): `await a11y.status(() => button.click())` records what a screen reader would announce and the messages nothing announced, and `expect(result).toHaveAnnouncedStatus('Saved')` asserts on it.
- Tests fail on new `violation`s by default; pick another tier with `failOn`, or keep known findings from failing with a `baseline` report.
- A reporter that merges every test's findings (deduplicated by id) into `report.json`, `report.sarif` and `report.html`. When an engine did not finish a page, `report.json` also lists it in `incompletePages` (and `incompleteFamilies` for opt-in families).

## Install

```sh
npm install --save-dev @clear-a11y/playwright
```

Needs `@playwright/test` (a peer dependency) and Node.js 22.13 or newer.

## Usage

```ts
// checkout.spec.ts: import test and expect from here instead of @playwright/test
import { test, expect } from '@clear-a11y/playwright';

test('checkout', async ({ page, a11y }) => {
  await page.goto('/cart');
  await expect(page).toHaveNoA11yViolations();

  await page.getByRole('button', { name: 'Edit address' }).click();
  await a11y.scan({ state: 'address-dialog' });
});
```

```ts
// playwright.config.ts
import { defineConfig } from '@playwright/test';
import type { A11yTestOptions } from '@clear-a11y/playwright';

export default defineConfig<A11yTestOptions>({
  reporter: [['list'], ['@clear-a11y/playwright/reporter', { outputDir: 'clear-a11y-report' }]],
  use: { a11yOptions: { autoScan: 'navigation' } },
});
```

## Status messages

Successful submits, sign-ins and checkouts happen in your tests, never in a scan. Wrap the action to check the message it shows:

```ts
test('adding to the cart is announced', async ({ page, a11y }) => {
  await page.goto('/products/blue-shirt');
  const add = page.getByRole('button', { name: 'Add to cart' });
  const result = await a11y.status(() => add.click(), { trigger: add });
  expect(result).toHaveAnnouncedStatus('Added to cart');
});
```

`a11y.status()` uses engine-at's announcement recorder on the test's own page (no `interactive` needed) and only listens: the action runs as written, and a native form submit still navigates. It returns `{ announcements, unannounced, findings, failing, leftPage }`. The findings are engine-at's 4.1.3 rules (`at/status-message-not-announced` and the others, `likely` or `needs-review`), added to the report. Options: `trigger` (a locator for the control), `action` (`'press'`, `'input'` or `'change'`), `state`, `failOn`, `lateMs` and `page`. See [status messages after an action](../../docs/playwright.md#status-messages-after-an-action).

## Options (`a11yOptions`)

| Option        | Default       | What it does                                                                              |
| ------------- | ------------- | ----------------------------------------------------------------------------------------- |
| `autoScan`    | `'off'`       | `'navigation'`: scan each page the test lands on. `'end'`: scan the page the test leaves. |
| `failOn`      | `'violation'` | Lowest tier that fails the test (`violation`, `likely`, `needs-review`), or `'off'`.      |
| `baseline`    | none          | A previous `report.json`; findings already in it never fail a test.                       |
| `interactive` | `false`       | Also run the interactive engines, on a new tab in the test's browser context.             |
| `engines`     | all enabled   | Limit to these engine keys, e.g. `['static']`.                                            |
| `screenshots` | `false`       | Capture screenshot crops as evidence.                                                     |
| `config`      | `{}`          | A Clear A11Y config (engine options, AI provider, `timeoutMs`).                           |

## Reporter options

| Option      | Default                     | What it does                                                                                    |
| ----------- | --------------------------- | ----------------------------------------------------------------------------------------------- |
| `outputDir` | `clear-a11y-report`         | Report folder, relative to the Playwright config.                                               |
| `formats`   | `['json', 'sarif', 'html']` | Which files to write.                                                                           |
| `summary`   | `true`                      | Print the one-line summary at the end.                                                          |
| `analytics` | none                        | Opt-in run analytics, same shape as the `analytics` section of a Clear A11Y config (see below). |
| `index`     | on                          | The local scan index, same shape as the `index` section of a Clear A11Y config (see below).     |

With `analytics: { endpoint: 'https://a11y.internal.example.com/runs', tokenEnv: 'CLEAR_A11Y_ANALYTICS_TOKEN' }`, the reporter sends one summary event (source `playwright`, scope `partial`) to your own Clear A11Y server after the reports are written: counts and finding ids, never URLs or page text. Nothing is sent without an `endpoint`, `DO_NOT_TRACK=1` always turns it off, and a failed send never fails the run. See [run analytics](https://greenpioneersolutions.github.io/clear-a11y/guides/self-hosting/#run-analytics).

Each run that scanned pages also adds one line to the project's scan index, `.clear-a11y/index.jsonl` next to the Playwright config ([RFC 0002](https://github.com/greenpioneersolutions/clear-a11y/blob/main/docs/rfcs/0002-scan-index-and-coverage.md)): source `playwright`, the page views scanned and the path of `report.json`. The entry is marked as narrowed to some engines, because the fixture runs only the in-place engines by default. It stays on your machine; keep `.clear-a11y/` out of version control. `index: { path: 'a11y/index.jsonl' }` moves it (relative to the Playwright config's folder), `index: { enabled: false }` turns it off, and it needs the `json` format. A failed write prints one warning and never fails the run.

## Which engines run where

Only engines that read the page run on your test's page: `static` (axe-core), `voice`, `pdf` when turned on (`engines.pdf`, needs veraPDF) and, if you configured an AI provider, `ai`. The engines that press keys, click or resize (`keyboard`, `states`, `visual`, `at`, `widgets`, `personas`) are off by default. With `interactive: true` they run on a new tab in the same browser context, so they are signed in like your test but never touch its page.

With `at` among the engines (the default), the fixture also records the title of each view the test goes through, read-only: after every scan and, with `autoScan: 'navigation'`, on every navigation. A client-side route change that keeps the previous view's title is reported as `at/page-title-route-unchanged`, and the reporter asks one `at/page-title-duplicate` question per title shared by different pages across all tests (WCAG 2.4.2). The first time it records a page, the fixture also reads the address and text of the links the page shows. The reporter gathers the text of links on every test's pages that point at each page: it adds them to each title finding as evidence, and asks `at/page-title-unlike-links` when a page's title shares no word with its main heading or with any of those links. See [page titles across a test](../../docs/playwright.md#page-titles-across-a-test).

With `interactive: true`, the reporter also runs the two other site-wide passes of a multi-page `clear-a11y scan` over every test's pages, using the same runner code. Repeated blocks (WCAG 2.4.1): each interactive scan with `keyboard` reads the names of the page's links and controls once, and the reporter raises a `keyboard/skip-link-missing` question to `likely` when its block is on another page the tests reached, or settles it when the block is on none of the other pages of the site. Link destinations (WCAG 2.4.4): link findings get the title and main heading of the destinations the tests reached, and an `at/link-same-name-different-destination` question is settled when its links open one page. See [repeated blocks and link destinations across tests](../../docs/playwright.md#repeated-blocks-and-link-destinations-across-tests).

Full guide: [Playwright tests](https://greenpioneersolutions.github.io/clear-a11y/guides/playwright/) ([source](../../docs/playwright.md)). Example project: [fixtures/playwright-example](../../fixtures/playwright-example/README.md). Design: [ADR 0021](../../docs/adr/0021-playwright-fixture.md).
