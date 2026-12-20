## 2026-10-31: Story findings use a stable repo-relative URL for built Storybooks

- **Decision:** A built Storybook is served on a random local port; story findings, pages and errors are rebased to `repo:<storybook-static dir>/iframe.html?id=<id>&viewMode=story` (ids recomputed with `findingId`). With `--storybook-url` the real URL is kept. `page.state` stays the engine state (`default`, `dialog:open#…`) rather than `story:<id>`; the story id is in the URL (`storyIdFromUrl`).
- **Why:** `findingId` hashes `page.url`; a random port would change every id on every run and break baselines and SARIF fingerprints. Keeping engine states intact keeps state dedupe and state replay working unchanged.
- **Alternatives:** Real ephemeral URL (unstable ids); `page.state = "story:<id>"` as in the slice draft (would collide with real states such as an open dialog inside a story). Dev-server findings keep their real URL (port changes between runs): noted as a limitation.
