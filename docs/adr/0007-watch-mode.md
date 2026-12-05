# ADR 0007: Watch mode for local development

- Status: Accepted
- Date: 2026-12-04

## Context

Accessibility checks should reach developers while they edit, not only in CI. Storybook's a11y addon and TanStack's devtools already run axe-core inside the page. What they cannot do is what Clear A11Y's engines do in Playwright: walk the keyboard, open hidden states, reflow at 320 px, measure real pixels and read the accessibility tree. A full scan of a site takes minutes, so a useful loop must scan only what an edit affects.

The pieces exist: `targetsForChanges` in `@clear-a11y/repo` maps changed files to routes (route map, Next.js conventions, fallbacks) for the GitHub Action; `planDevServer`/`startDevServer` start a repo's dev script for `scan --boot`; ADR 0006 compares runs.

## Decision

- `watchRepo(options)` in `@clear-a11y/runner` owns the loop; `clear-a11y watch [repo]` only parses flags and renders events (`ready`, `scanning`, `scanned`, `skipped`, `error`).
- **Localhost only.** The base URL (from `--url`, or the dev server `--boot` started) must be a loopback host (`localhost`, `*.localhost`, 127.0.0.0/8, `::1`); anything else is refused with a `WatchTargetError`. Routes are resolved against that base URL with `resolveRoute`, which refuses other origins, and crawling is forced off.
- **What to scan:** changed files go through `targetsForChanges` with the route map (`--routes`, the Action's JSON format), Next.js conventions when Next.js is detected, and `--route` (default `/`) as the fallback when nothing maps. At start, every route the configuration names is scanned once, so every later change has a baseline.
- **What to watch:** `fs.watch(dir, { recursive: true })` on the detected source folders (or `--watch`), never the whole repo by default, so `node_modules` is not walked on Linux. Paths in `IGNORED_DIRS`, dot-folders, editor swap files and the report folder are ignored. Changes are debounced (`--debounce`, 300 ms); changes that arrive during a scan are batched into the next run, and only one scan runs at a time.
- **Comparing:** a `WatchState` keeps the latest result per URL. Each run is compared with `diffScans` against the previous state of just the URLs it re-scanned, so findings on other routes are neither fixed nor unverified.
- **Speed:** one browser is kept open across runs; screenshots are off unless `--screenshots`. The latest state of every route is written to `<out>/report.json` after each run.
- **No in-page overlay or injected script.** Watch mode reports in the terminal (or as JSON lines with `--json`).

## Consequences

- A developer gets the behavioural engines on every save, scoped to the routes they touched, in seconds rather than minutes.
- The route map format is shared by the Action and watch mode; Next.js projects work without one.
- `scanUrls(scanner, urls)` is now exported from `@clear-a11y/runner` (used by `scan` and `watchRepo`), together with the watch API (`watchRepo`, `WatchState`, `assertLoopbackUrl`, `isWatchedPath`, `createChangeBatcher`, `parseRouteMap`).
- Redirects from the dev server to another host are not blocked at the network level here; the browser-level request guard (Phase E of this work) covers that for the server.

## Alternatives considered

- **An in-page overlay or browser extension.** Storybook and TanStack already put axe in the page; our value is the Playwright engines, which need a controlled browser.
- **Re-scan everything on each save.** Too slow to be used.
- **Watch the whole repo recursively.** On Linux Node walks every folder, including `node_modules`, which is slow and can exhaust inotify watches.
- **A third-party watcher (chokidar).** Node's recursive `fs.watch` covers macOS, Windows and Linux on our supported Node versions; one less dependency.
- **Allow remote URLs in watch mode.** Watch mode is for a developer's own dev server; scheduled scans on the self-hosted server cover shared environments, with the SSRF guard.
