## 2026-10-31: Choice order and Storybook details

- **Decision:** `chooseRuntime`: explicit `storybookUrl` → built Storybook (`storybookStatic` or detected `storybook-static/`) → dev server if `boot` → none (with a reason telling the user how to enable runtime checks; not reported as a scan error). Defaults: `maxStories` 50 (coordinator brief; slice draft said 200), `storyFilter` globs on id/title with `!` exclusions, `runtimeTimeoutMs` 600 s total budget, `bootTimeoutMs` 120 s. `index.json` v4/v5 and legacy `stories.json` v3 are read; `docs` entries are skipped. A story that shows Storybook's error display is recorded as a `repo-runtime` error. Storybook URLs must be localhost.
- **Why:** An explicit flag should win over a possibly stale build; a "runtime skipped" hint is not an error and would add noise to every static-only scan.
- **Alternatives:** Static first (slice draft order): surprising when the user explicitly passes a URL.
