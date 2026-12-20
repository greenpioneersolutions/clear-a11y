## 2026-10-31: `scanRepo` lives in `@clear-a11y/repo`; the CLI calls it directly

- **Decision:** `scanRepo({ path, config, toolVersion })` is exported by `@clear-a11y/repo` and returns `{ result: ScanResult, detection, notices }`; the CLI (`type:app`, may depend on `type:feature`) calls it when `scan`'s single target is an existing directory, URLs go to the runner as before, anything else is a usage error. The runner depends on `repo` only for the benchmark. Coverage gaps (Angular not linted, Svelte, file limits) are added to `result.errors` so `--json` users see them too.
- **Why:** Coordinator brief; keeps the runner free of repo logic until S10 wires runtime scanning. Extra fields (`detection`, `notices`) stay outside the canonical `ScanResult`, so the schema is unchanged.
- **Alternatives:** `runner/src/repo.ts` wrapper (slice text); adds an indirection with no logic yet. S10 may add one when it orchestrates static + runtime.
