## 2026-10-31: Stories are scanned as pages from a local server

- **Decision:** With `storybook-static`, the action serves it with `startStaticServer` and scans each matched story's `iframe.html?id=<id>&viewMode=story` in the same `runner.scan` call as the routes (one browser session, capped by `max-pages`). Runtime findings are not source-mapped by the action.
- **Why:** S10 (the Storybook runtime layer in `@clear-a11y/repo`) is being built in parallel; this works today with the existing engines and can be swapped for S10's story scanner (plus `mapFindingsToSource`) at merge without changing inputs.
- **Alternatives:** Waiting for S10 (blocks the action), or skipping stories.
