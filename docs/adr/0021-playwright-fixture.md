# ADR 0021: Scanning inside a user's Playwright tests

- Status: Accepted
- Date: 2026-12-05

## Context

Teams' end-to-end tests already sign in, fill forms and walk through checkouts. A crawler scan sees none of that unless someone records a storage-state file or a flow. If Clear A11Y rides along inside those tests, every page and state a test reaches is scanned with the login and data the test has at that moment, with no new scripts. Commercial tools sell this as SDKs.

The constraint that shapes everything: scanning must never change what the test is doing. A test that fails because the scanner moved focus, opened a menu, resized the window or submitted a form is worse than no scan. Our engines already declare whether they mutate the page (`Engine.mutatesPage`, ADR 0001 amendment): the runner runs read-only engines on a shared page load and gives every other engine a fresh load.

Other constraints: apps and adapters hold no detection logic (AGENTS.md), engines never import each other, the Finding schema is a public API, and Playwright runs tests in separate worker processes.

## Decision

### Where the logic lives

`scanLivePage(page, options)` in `@clear-a11y/runner` scans a page someone else is driving. The new public package `@clear-a11y/playwright` (`type:feature`, `publish:public`) only adapts it to Playwright: a fixture, a matcher and a reporter. `@playwright/test` is a peer dependency; Clear A11Y never launches a browser for the tests.

### Which engines run where

- **In place, on the test's page:** engines with `mutatesPage: false` (today `static`, `voice` and, with a provider configured, `ai`). They read the page as the test left it: its state, its login, its in-memory data.
- **On a new tab in the same browser context, opt-in (`interactive: true`):** every other engine (`keyboard`, `states`, `visual`, `at`, `widgets`, `personas`). The runner's own scanner runs them through a `BrowserSession` adapter whose `newPage` opens a tab in the test's context, so cookies and storage (the login) carry over. The tab loads the live page's URL; state discovery and replay work as in a CLI scan. The test's page is never touched.

An engine that doesn't declare `mutatesPage: false` is treated as interactive. Interactive engines are off by default: they take seconds per page, and the state explorer submits forms in a context that shares cookies with the test.

### The fixture

- `import { test, expect } from '@clear-a11y/playwright'` overrides `page` to attach a per-page session and adds an `a11y` fixture (`scan`, `findings`, `settled`) and an `a11yOptions` option fixture.
- `autoScan`: `off` (default, so swapping the import changes nothing), `navigation` (after each main-frame navigation, including history API route changes, once per URL per test) or `end` (the page as the test leaves it).
- Scans in one test run one at a time. An automatic scan that the test overtakes by navigating again keeps the findings that finished and drops the errors the navigation caused.
- `failOn` (default `violation`): at the end of the test, findings at or above it fail the test, listed in the error. `expect(page).toHaveNoA11yViolations()` fails at its own line; findings it already reported don't fail the test a second time.
- `baseline`: a previous `report.json`. Findings whose stable id is in it are reported but never fail.
- Screenshot crops are off by default, because Playwright's screenshot fast-forwards CSS animations on the page.

### Getting results out of workers

Each test attaches one JSON payload (`clear-a11y-scan`: findings, pages, errors, resolved and checked records, baseline-known ids, base64 screenshot crops) to its result. `@clear-a11y/playwright/reporter` reads the attachments in the main process, merges them (findings by id with `finalizeFindings`, pages by URL and viewport with every state), and writes the canonical `ScanResult` as JSON, SARIF and HTML at the end of the run. No files are shared between workers.

### A strict CSP no longer stops axe-core

A test's context has no `bypassCSP`, so a strict Content-Security-Policy refused the inline script tag that adds axe-core. `engine-static` now evaluates the axe-core source in the page when the script tag is blocked.

## Consequences

- Teams get user-flow coverage (signed-in pages, error states, multi-step flows) without new scripts or login setup, in the canonical report format, so `diff`, `retest`, SARIF upload and the HTML report all work.
- By default only the in-place engines run, so inside tests Clear A11Y finds less than a full CLI scan of the same page: the keyboard, visual, state and accessibility-tree layers need `interactive: true`. The docs say which engine runs where.
- Interactive engines see the URL's fresh load, not in-memory state the test built.
- Finding ids include the URL, so baselines need a fixed `baseURL` port.
- New public API: `scanLivePage`, `contextSession`, `splitEngines`, `runEngine` in the runner and the `@clear-a11y/playwright` package. No Finding schema change.
- A new project tag `type:example` for example consumers such as `fixtures/playwright-example`, allowed to depend on feature, engine, data-access and util projects.
- Follow-ups: a Cypress adapter; making `engine-at`'s read-only checks (tree, names, roles) runnable in place by splitting them from its probes.

## Alternatives considered

- **Run every engine on the test's page between steps.** Rejected: keyboard walks, state exploration and resizing change focus, open UI and can submit forms under the test.
- **A new browser context with the test's storage state for interactive engines.** It would isolate cookie changes, but it loses context options the test set (HTTP credentials, extra headers, locale, geolocation, permissions) that a new tab in the same context keeps. Kept as a possible option if teams need the isolation.
- **Fail as soon as `a11y.scan()` finds something.** Rejected: one scan would hide the rest of the test's findings. Failing at the end lists everything; the matcher is there for an immediate assertion.
- **Write one report per worker and merge files afterwards.** Rejected: attachments are Playwright's own channel from workers to reporters and need no shared folder.
- **Patch Playwright's page methods to scan after every action.** Rejected: fragile across Playwright versions and slow; navigation and end-of-test scans cover pages and states with a clear contract.
