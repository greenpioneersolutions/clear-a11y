# Playwright tests

Your end-to-end tests already sign in, fill forms and walk through checkouts. `@clear-a11y/playwright` lets Clear A11Y ride along: every page and state your tests reach gets scanned, with the login and data the test has at that moment. No new scripts, no separate login setup, no storage-state files.

```ts
import { test, expect } from '@clear-a11y/playwright';

test('checkout', async ({ page, a11y }) => {
  await page.goto('/cart');
  await page.getByRole('button', { name: 'Check out' }).click();
  await expect(page).toHaveNoA11yViolations();

  await page.getByRole('button', { name: 'Edit address' }).click();
  await a11y.scan({ state: 'address-dialog' });
});
```

## Install

`@clear-a11y/playwright` is not on npm yet. Today it runs from a clone of this repository, in a project inside the pnpm workspace that depends on `"@clear-a11y/playwright": "workspace:*"`. [`fixtures/playwright-example`](../fixtures/playwright-example/README.md) is one, with a sign-in flow; copy it as a starting point and run it with:

```sh
pnpm nx run @clear-a11y/playwright-example:e2e
```

Once it is published, `npm install --save-dev @clear-a11y/playwright` replaces this.

It works with the `@playwright/test` you already have (1.50 or newer). Clear A11Y doesn't launch a browser of its own: it scans the pages your tests open.

## Set up

1. Import `test` and `expect` from `@clear-a11y/playwright` instead of `@playwright/test`. Everything else about them is unchanged, so your existing tests keep working.
2. Add the reporter to `playwright.config.ts` to get one merged report for the whole run:

```ts
import { defineConfig } from '@playwright/test';
import type { A11yTestOptions } from '@clear-a11y/playwright';

export default defineConfig<A11yTestOptions>({
  reporter: [['list'], ['@clear-a11y/playwright/reporter', { outputDir: 'clear-a11y-report' }]],
  use: {
    a11yOptions: { autoScan: 'navigation' },
  },
});
```

Swapping the import changes nothing on its own: by default nothing is scanned until a test asks. Turn on `autoScan` to scan without touching the tests.

## Scanning

| How                                           | When it scans                                                                                          |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `await a11y.scan()`                           | Now, the page exactly as the test left it. Pass `{ state: 'menu-open' }` to name the state in reports. |
| `await expect(page).toHaveNoA11yViolations()` | Now, and fails the assertion right away on findings at or above `failOn`.                              |
| `autoScan: 'navigation'`                      | After each page load and each client-side route change, once per URL in a test.                        |
| `autoScan: 'end'`                             | When the test finishes, the page as the test left it.                                                  |

To check the status message an action shows (4.1.3), wrap the action in `await a11y.status(action)`: see [status messages after an action](#status-messages-after-an-action).

`a11y.scan()` returns `{ url, state, findings, failing, errors }`: every finding at every tier, the ones that fail the test, and any engine that could not finish. `a11y.findings()` lists everything found in the test so far, and `await a11y.settled()` waits for automatic scans that are still running.

To scan a popup or a second tab, pass it: `await a11y.scan({ page: popup })`.

## Which engines run where

Scanning must never change what your test is doing. Engines that only read the page run on it in place. Engines that press keys, click or resize the window would move focus, open menus or submit forms under your test, so they are off by default.

| Engine                                                      | Runs                                       | Default                   |
| ----------------------------------------------------------- | ------------------------------------------ | ------------------------- |
| `static` (axe-core)                                         | In place, on the test's page               | On                        |
| `voice` (voice-control labels)                              | In place                                   | On                        |
| `ai` (AI judges, only with a provider configured)           | In place                                   | Off unless configured     |
| `pdf` (linked PDFs with veraPDF)                            | In place (downloads through the context)   | Off (`engines.pdf`)       |
| `keyboard`, `states`, `visual`, `at`, `widgets`, `personas` | On a new tab in the test's browser context | Off (`interactive: true`) |

With `interactive: true`, after the in-place engines finish, Clear A11Y opens a new tab in the same browser context, loads the page's URL there and runs the interactive engines on that tab. The new tab shares the context's cookies and storage, so it is signed in like your test. Your test's own page is never touched.

What to know about interactive engines:

- They see the page as its URL loads, not the state your test built in memory (an open dialog, a half-filled form). The in-place engines cover that state.
- The new tab shares cookies with your test. The state explorer opens menus and dialogs and submits empty forms to see error messages; point tests with interactive engines at a test environment, not production data.
- They take seconds per page, not milliseconds. Many teams run them in one or two key tests, or on a nightly job:

```ts
test.describe('account pages, every engine', () => {
  test.use({ a11yOptions: { interactive: true } });
  // ...
});
```

## Page titles across a test

Some [2.4.2 Page Titled](https://www.w3.org/WAI/WCAG22/Understanding/page-titled.html) problems only show across page views: a single-page app that changes route but keeps the old title, or different pages that share one title. When `at` is among the engines (it is unless you turn it off or pass `engines` without it), the fixture records each view your test goes through, without `interactive`: after every scan, and with `autoScan: 'navigation'` also on each navigation, including routes it doesn't scan again. Each record is the address, the title, the main heading (the first `<h1>` in `<main>`, else the first `<h1>`), a short hash of the start of the main text (never the text itself) and whether the view came from a new document or a client-side route change. Recording only reads the page.

- **Stale route titles.** When a view came from a client-side route change (no new document) to another route (another path, or a hash route such as `#/orders`), shows another main heading and still has the previous view's title, the test gets [`at/page-title-route-unchanged`](rules/at/page-title-route-unchanged.md) (`likely`) on the page it left. Routers often set the title just after the new view renders, so the fixture reads it again for up to 1.5 seconds first. The finding is in that scan's `findings` and in `a11y.findings()`, and fails the test only with `failOn: 'likely'` or lower.
- **Shared titles.** The reporter compares the titles of every test's pages, as a `clear-a11y scan` compares a crawl's pages: one [`at/page-title-duplicate`](rules/at/page-title-duplicate.md) question (`needs-review`) per title that different pages share while their headings or content differ, and one finding per shared title for the other page-title rules. Pages are taken in address order, so the finding lands on the same page in every run.
- **What other pages call a page.** The first time the fixture records a page, it also reads the address and text of every link the page shows (read-only, nothing is clicked or fetched). The reporter gathers, for each page your tests went through, the text of links on the other pages that point at it, from every test. Each title finding about that page gets those link texts in `evidence.data.incomingLinks`, its question starts with them and its fix suggests a title from them. A page with no other title finding whose title shares no word with its main heading or with any of those link texts gets one [`at/page-title-unlike-links`](rules/at/page-title-unlike-links.md) question (`needs-review`). Only pages your tests reached count, so the reporter can ask only when tests reach a page and at least one page that links to it.

```ts
test('account pages each get their own title', async ({ page, a11y }) => {
  await page.goto('/account/orders');
  await a11y.scan();
  await page.getByRole('link', { name: 'Account settings' }).click(); // a client-side route
  const { findings } = await a11y.scan();
  expect(findings.filter((f) => f.ruleId === 'at/page-title-route-unchanged')).toEqual([]);
});
```

## Repeated blocks and link destinations across tests

A `clear-a11y scan` of several pages runs two more site-wide passes after its last page. The reporter runs the same two passes, with the same runner code, over the pages your tests reached, so a suite that visits several pages gets the same answers as a crawl of those pages. Both need `interactive: true`, because `keyboard` and `at` find the questions they settle.

- **Repeated blocks ([2.4.1 Bypass Blocks](https://www.w3.org/WAI/WCAG22/Understanding/bypass-blocks.html)).** When `keyboard` runs, the interactive scan also reads the names of the page's links and controls once, on its own fresh load of the page, and the test keeps the first read of each page. The reporter compares each [`keyboard/skip-link-missing`](rules/keyboard/skip-link-missing.md) question's block with the pages of every test: a block found on another page of the same site becomes `likely`, with those pages in `evidence.data.repeatedOn`; a block on none of two or more other pages that share a site template is the page's own content, so the question is dropped and listed under `resolved` ([ADR 0003, Amendment 3](adr/0003-engine-pass-records.md)). With only one page of a site, the question stays.
- **Link destinations ([2.4.4 Link Purpose](https://www.w3.org/WAI/WCAG22/Understanding/link-purpose-in-context.html)).** The reporter looks up the destinations of each link finding (`at/link-same-name-different-destination`, `at/link-text-generic`, `at/link-purpose-unclear`) among the page views your tests recorded (see [page titles across a test](#page-titles-across-a-test)) and adds their title and main heading to the evidence and the fix. When links with one name all open one page, the [`at/link-same-name-different-destination`](rules/at/link-same-name-different-destination.md) question is dropped and listed under `resolved`; when each destination has its own main heading, the question stays and names them. Nothing extra is fetched: only pages your tests reached count.

Tests finish in any order, so the reporter takes pages and findings in a fixed order: the same tests give the same report in every run.

## Status messages after an action

When a test clicks "Add to cart", saves a form or signs in with a wrong password, the page often shows a short message: "Added to cart", "Saved", "There is a problem". Sighted users see it. Screen reader users hear it only if the page puts it in a live region (`role="status"`, `role="alert"`, `aria-live`) or moves focus to it ([4.1.3 Status Messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html)). Scans can't reach most of these messages: they come after a successful submit, a sign-in or a checkout, which Clear A11Y's own probes never perform. Your tests do, so wrap the action in `a11y.status()`:

```ts
test('adding to the cart is announced', async ({ page, a11y }) => {
  await page.goto('/products/blue-shirt');
  const add = page.getByRole('button', { name: 'Add to cart' });

  const result = await a11y.status(() => add.click(), { trigger: add });

  expect(result).toHaveAnnouncedStatus('Added to cart');
});
```

`a11y.status(action, options)` installs engine-at's announcement recorder in the page, runs your action, waits until the page settles and returns what happened:

| Field           | What it holds                                                                                                                                            |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `announcements` | What a screen reader would say after the action, in order: `{ politeness, text, selector }`. Live regions that are hidden (`display: none`) say nothing. |
| `unannounced`   | Short messages that appeared on screen and that nothing announced, and focus didn't move to.                                                             |
| `findings`      | The 4.1.3 findings for the action, judged as a scan judges them (see below).                                                                             |
| `failing`       | The findings that fail the test at the current `failOn`.                                                                                                 |
| `leftPage`      | `true` when the action loaded a new page or changed the address: nothing was judged.                                                                     |

`expect(result).toHaveAnnouncedStatus('Added to cart')` passes when an announcement contains that text (case and spacing don't matter); it takes a regular expression too. With no argument, it passes when something was announced and no visible message went unannounced. `.not` works as usual.

The findings are the ones a scan reports for the buttons and fields it tries itself, with the same rule ids and tiers: [`at/status-message-not-announced`](rules/at/status-message-not-announced.md) and [`at/live-region-inserted-with-content`](rules/at/live-region-inserted-with-content.md) (`likely`), and [`at/status-message-politeness`](rules/at/status-message-politeness.md) and [`at/status-message-partial`](rules/at/status-message-partial.md) (`needs-review`). They go into the report like a scan's findings, and fail the test only with `failOn: 'likely'` or lower. `a11y.status()` works without `interactive`: it runs on the test's own page, because the action is the test's own.

| Option    | Default            | What it does                                                                                                                                                                              |
| --------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `trigger` | none               | A locator for the control the action uses. Findings point at it, messages name it, and its own label changing ("Copy" to "Copied") is not taken as a message.                             |
| `action`  | from the `trigger` | `'press'`, `'input'` (typing) or `'change'` (a select, checkbox or radio). After typing or a change, only text that reads like a status message ("12 results", "Sorted by price") counts. |
| `state`   | `'default'`        | The state name in findings.                                                                                                                                                               |
| `failOn`  | the fixture's      | Lowest tier in `failing`.                                                                                                                                                                 |
| `lateMs`  | `3000`             | After the page settles, keep listening this long while a timer the action started is due, so a toast shown after a short delay is caught.                                                 |
| `page`    | the `page` fixture | Check a popup or another tab instead.                                                                                                                                                     |

What to know:

- **It only listens.** Your action runs as you wrote it. A form the page doesn't handle still submits and navigates (the recorder that scans use blocks that; this one doesn't). With `trigger` and `action: 'input'` or `'change'`, the field is focused just before the action, as typing would.
- **Wait inside the action for slow messages.** The check waits for the page to stop changing (250 ms of quiet, 1.5 s at most) and for timers the action started. A message that waits on a slow network response can come later: put the wait in the action, `a11y.status(async () => { await save.click(); await expect(page.getByText('Saved')).toBeVisible(); })`.
- **Focus counts, but isn't an announcement.** A message that gets focus (an error summary focused after a submit) is read by a screen reader, so it is not in `unannounced`; it is not in `announcements` either. Check it with `await expect(summary).toBeFocused()`.
- **Leaving the page ends the check.** When the action loads a new page or changes the address (a client-side route), `leftPage` is `true` and nothing is judged. Scan the new page instead.

A failed sign-in whose errors are announced is in the example project: [`e2e/status-messages.spec.ts`](../fixtures/playwright-example/e2e/status-messages.spec.ts).

## Failing tests

By default a test fails when a scan in it finds a new `violation`, the tier that is deterministic and safe for CI. The scan doesn't throw: the test keeps going, and it fails at the end with every finding listed. The matcher fails at the line that called it.

```text
Error: expect(page).toHaveNoA11yViolations()

Clear A11Y found 1 accessibility violation:
  - [violation] static/button-name (WCAG 4.1.2) #close-notice
    Buttons must have discernible text: ...
    on http://127.0.0.1:4173/static/button-no-name.html
```

Change the threshold with `failOn`:

| `failOn`         | Fails on                            |
| ---------------- | ----------------------------------- |
| `'violation'`    | `violation` (default)               |
| `'likely'`       | `violation` and `likely`            |
| `'needs-review'` | every finding                       |
| `'off'`          | nothing: findings are only reported |

The matcher takes its own threshold too: `await expect(page).toHaveNoA11yViolations({ failOn: 'likely' })`.

### Only new findings fail (baseline)

On an existing site you may not be able to fix everything before turning this on. Keep a baseline so only new findings fail:

1. Run your suite once with `failOn: 'off'` and the reporter.
2. Save `clear-a11y-report/report.json` as, say, `a11y-baseline.json` and commit it.
3. Set `a11yOptions: { baseline: 'a11y-baseline.json' }` (relative to the Playwright config).

Findings already in the baseline are still in the report, but they don't fail tests. A finding is matched by its stable id: rule, element selector, URL, state and viewport. Use a fixed `baseURL` port so URLs match between runs. Refresh the baseline as you fix things, so fixed issues can't come back unnoticed.

## Options

Set them for the whole run in `use: { a11yOptions: { ... } }`, or per file or `describe` with `test.use({ a11yOptions: { ... } })`.

| Option        | Default       | What it does                                                                                               |
| ------------- | ------------- | ---------------------------------------------------------------------------------------------------------- |
| `autoScan`    | `'off'`       | `'navigation'` scans each page the test lands on; `'end'` scans the page as the test leaves it.            |
| `failOn`      | `'violation'` | Lowest tier that fails the test, or `'off'`.                                                               |
| `baseline`    | none          | A previous `report.json`; its findings never fail a test.                                                  |
| `interactive` | `false`       | Also run the interactive engines on a new tab in the same context.                                         |
| `engines`     | all enabled   | Limit to these engine keys, e.g. `['static']`.                                                             |
| `screenshots` | `false`       | Capture screenshot crops as evidence. Off by default: taking one fast-forwards CSS animations on the page. |
| `config`      | `{}`          | A Clear A11Y config, as in a config file: engine toggles and options, AI provider, `timeoutMs`.            |

`a11y.scan()` and the matcher accept `state`, `interactive`, `engines` and `failOn` for one call.

## The report

The reporter collects the scans of every test (each test attaches its results; nothing is shared between workers), merges them and writes `report.json`, `report.sarif` and `report.html` when the run ends. A finding several tests hit is reported once (deduplicated by its stable id); a page several tests scanned is one page with every state they saw. Then it runs the site-wide passes a multi-page `clear-a11y scan` runs, over every test's pages: [page titles](#page-titles-across-a-test), then [repeated blocks and link destinations](#repeated-blocks-and-link-destinations-across-tests).

```text
Clear A11Y: 7 findings (6 violation, 1 likely, 0 needs-review, 1 already in the baseline) on 5 pages. Report: clear-a11y-report/report.html
```

| Reporter option | Default                     | What it does                                                                                                                      |
| --------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `outputDir`     | `clear-a11y-report`         | Report folder, relative to the Playwright config.                                                                                 |
| `formats`       | `['json', 'sarif', 'html']` | Which files to write.                                                                                                             |
| `summary`       | `true`                      | Print the one-line summary at the end.                                                                                            |
| `analytics`     | none                        | Opt-in [run analytics](self-hosting.md#run-analytics) to your own server, same shape as the `analytics` section of a config file. |
| `index`         | on                          | The local scan index, same shape as the `index` section of a config file (see below).                                             |

**Run analytics (opt-in).** With `analytics: { endpoint, tokenEnv }`, the reporter sends one summary event (source `playwright`) to your own Clear A11Y server after it writes the reports: counts, finding ids, rule ids and tiers, never URLs or page text. The run counts as `partial`, because tests visit only some pages and the fixture runs only some engines, so findings missing from it are never counted as fixed by it. For the same reason it sends no page hashes, even with `pageHashes` on. Invalid options are ignored with a warning, a failed send prints one line to stderr and never fails the run, and `DO_NOT_TRACK=1` turns sending off.

```ts
reporter: [
  ['list'],
  [
    '@clear-a11y/playwright/reporter',
    {
      analytics: {
        endpoint: 'https://a11y.internal.example.com/runs',
        tokenEnv: 'CLEAR_A11Y_ANALYTICS_TOKEN',
      },
    },
  ],
],
```

**Scan index.** Each run that scanned pages adds one line to the project's scan index, `.clear-a11y/index.jsonl` in the Playwright config's folder ([RFC 0002](rfcs/0002-scan-index-and-coverage.md)): source `playwright`, the page views the tests scanned, finding counts and the path of `report.json`. The entry is marked as narrowed to some engines, because the fixture runs only the in-place engines by default, so it never claims a page was fully checked. The index stays on your machine and lists URLs, so keep `.clear-a11y/` out of version control. `index: { path: 'a11y/index.jsonl' }` moves it (relative to the Playwright config's folder), `index: { enabled: false }` turns it off, and it needs the `json` format. A failed write prints one warning and never fails the run.

The report is the same canonical format `clear-a11y scan` writes, so `clear-a11y diff`, `clear-a11y retest`, the [GitHub Action](github-action.md)'s SARIF upload and the [report guide](reports.md) all work with it.

## Content Security Policy

Your test's browser context enforces the site's Content-Security-Policy. When the policy blocks inline scripts, Clear A11Y evaluates axe-core in the page directly instead of adding a script tag, so the in-place engines work on strict-CSP sites. Some interactive engines add helper scripts to their tab; if they report errors on a strict-CSP site, set `bypassCSP: true` in `use` for those tests.

## Limits

- Clear A11Y is tested with Chromium, and some engines use Chromium's DevTools protocol. Run your accessibility tests in a Chromium project.
- Automatic scans run alongside your test: they don't block it, and a scan that a fast test navigates away from keeps what finished and drops the errors the navigation caused.
- Titles are recorded at scans and (with `autoScan: 'navigation'`) navigations, not continuously: a route the test passes through without either is not compared. A view the test navigates away from before its title is read is not recorded.
- Status checks listen only while `a11y.status()` runs: a message from an action outside it, or a timed message no action starts (a session warning), is not checked.
- Cypress is not supported yet (planned; see the [roadmap](ROADMAP.md)).

A complete example, a sign-in flow whose account page is only reachable after signing in, is in [fixtures/playwright-example](../fixtures/playwright-example/README.md).
