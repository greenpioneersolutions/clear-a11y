## 2026-10-31: MCP scan_repo uses the runner's combined scanRepo

- **Decision:** At the S13 merge, `apps/mcp` `scan_repo` calls `scanRepo` from `@clear-a11y/runner` (S10: static + Storybook + opt-in dev server). `runDevServer: true` maps to `repo.boot: true`; when no runtime layer ran, the notice includes S10's reason. `@clear-a11y/repo` is no longer a direct dependency of the MCP app.
- **Why:** S13 was built in parallel against the static-only `scanRepo`; S10 moved the combined entry point into the runner.
