<!-- From slice S08 (personas) -->
<!-- From slice S08 (personas) -->

## 2026-10-31: Personas are a registry engine, not a separate runPersonas step

- **Decision:** `createPersonaEngine(config, provider?)` in `@clear-a11y/ai` returns an `Engine` named `persona` (`mutatesPage: true`). It runs only in the default state, and on each page runs every task whose `match` fits `ctx.url`, each on a fresh load (`gotoAndSettle` between tasks). The runner registers it in `ENGINE_REGISTRY` under key `personas` with `enabled: (config) => hasPersonaTasks(config.personas)`; the AI planner gets `createProvider(config.ai)` only when `ai.provider !== 'none'`. Successful runs produce no finding; `engine.lastRuns()` exposes every run (successes included) for tests. No `ScanResult.personas[]` field was added.
- **Why:** The coordinator's task asked for a registry engine (the `enabled` hook exists since S07), which reuses the runner's fresh-page handling, timeout, error recording, dedupe and tier policy with a one-line registry change and no `scan.ts` edit (S09/S10 also touch the runner). A `ScanResult.personas` field would be a public result change; traces of blocked runs are in `evidence.data.trace` and the trace artifact.
- **Alternatives:** The slice file's `runPersonas(browser, tasks, provider)` step after page scans, with a `url` per task and `ScanResult.personas[]` (kept as a follow-up if success traces are wanted in reports).
