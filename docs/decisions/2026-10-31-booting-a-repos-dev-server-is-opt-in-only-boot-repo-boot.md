<!-- From slice S10 (repo runtime) -->

## 2026-10-31: Booting a repo's dev server is opt-in only (`--boot` / `repo.boot`)

- **Decision:** The runtime layer never starts repo code on the host unless the user passes `--boot` (or sets `repo.boot: true`). Default for a repo scan is static lint plus, when a built `storybook-static/` exists, scanning its stories in the headless browser. `--boot` is ignored (with a note) when a Storybook is available. Flag name follows the coordinator brief (`--boot`) rather than the slice draft (`--run-dev-server`); `repo.runtime: false` turns the runtime layer off entirely.
- **Why:** A dev script runs arbitrary code (bundler config, plugins, server code) with the user's permissions; scanning an untrusted repo must never do that implicitly (AGENTS.md: repo content is untrusted). A built Storybook is static files: we serve them ourselves from 127.0.0.1 and their JavaScript runs only inside the browser sandbox, like any website we scan, so it is a safe default.
- **Alternatives:** Auto-boot when no Storybook is found (rejected: executes untrusted code by surprise); running the dev server in a Docker sandbox (out of scope; recorded as a follow-up idea).
