# Run analytics follow-ups (#54) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** A run stops claiming coverage it doesn't have in three more cases: an engine ran out of its per-page time budget, an app scan has web-only opt-in families on in its config, and a repo scan left Angular templates unlinted.

**Architecture:** Engines report that they stopped early on a page through an optional `PageContext` callback (like `recordPass`). The runner tags each report with the engine and the page view, and collects them into a new optional `ScanResult.incompletePages`. `buildRunEvent` makes a run with any of them `partial` and leaves those page views out of the page hashes. `optInFromConfig` takes the target kind. When Angular templates weren't linted, the repo lint layer sets the existing `lintTruncated` flag.

**Tech Stack:** TypeScript strict ESM, zod 4, Vitest, Nx.

## Global Constraints

- Follows ADR 0026 and the plans `2026-12-06-run-analytics-v2.md` (decisions 1–19) and `2026-12-07-analytics-coverage-truth.md` (decisions 20–27). These are decisions 28–33.
- Principle: a run may only mark a finding fixed by its absence if it really looked for it. When in doubt, claim less.
- `ScanResult.incompletePages` is optional, so reports written before this change still parse.
- No change to the run event schema (`RunEventSchema`) or the server database. The fix happens before the event is built.
- Count caps stay as they are (decision 26). Only running out of the **time budget** counts.
- Tests: write them; CI runs them. Run `pnpm nx run-many -t typecheck lint -p <touched projects> --outputStyle=static` once at the end of each task, and prettier on changed files.
- Conventional commits, `git commit -s`, trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit to `main`. Never `git add` `.superpowers/`.
- Module boundaries:
  - Engines never import other engines.
  - `packages/browser` holds `PageContext`.
  - `core` holds the schema.
  - Apps stay thin.

## Decisions

28. **`ScanResult.incompletePages?: IncompletePage[]`** (core `report.ts`).
    - Each `IncompletePage` is `{ url, state, viewport, engine, reason }`, where `reason` is `z.enum(['time-budget'])` (an enum so later reasons can be added).
    - Deduped by url, state, viewport and engine, and sorted the same way.
    - The field is omitted when empty.
    - It is a record of work not done, not an error: it doesn't go in `errors`, doesn't change exit codes and doesn't add findings.
29. **The engine hook.**
    - `PageContext` (packages/browser/src/types.ts) gains an optional `reportIncomplete?: (reason: 'time-budget') => void`, documented like `recordPass`.
    - `runEngine` (packages/runner/src/run-engine.ts) wires it the same way it wires `recordPass`: it tags the call with `engine.name` and the ctx page view, ignores calls after the engine settled, and pushes the entry into `EngineOutput.incompletePages`.
    - Every runner path that builds `makeCtx` passes it through: `scan.ts` and `live.ts`.
30. **Engines that report.** Each engine calls the hook once per page view, when the time budget cut its work on that page:
    - **engine-widgets:** when `outOfTime()` stops the widget loop or a probe.
    - **engine-at:** when `prober.outOfTime()` skips a phase or breaks a probe loop.
    - **engine-states:** when its own deadline (`engine.ts`) stops work.
    - **State discovery:** `discoverStates` is run by the runner (`packages/runner/src/states.ts`), not through `runEngine`. It must say whether its deadline (not `maxStates`) ended discovery. The runner then records an entry for the page's base state with engine `engine-states`.
    - Native app engines have no time budgets and are left alone.
31. **The event.**
    - `RunEventInput` picks `incompletePages`.
    - `buildRunEvent` makes `scope` `partial` when the field is non-empty.
    - `coveredPageKeys` (analytics/page-hash.ts) leaves out their page views, as it does for `errors`.
    - The result is carried on every path that carries `incompleteFamilies`: collect/toScanResult, live, the watch merge, repo merges (`packages/repo/src/changes/results.ts` `mergeScanResults`, and `limitResultToFiles` if it filters pages), bridge `scan-tab.ts` and `splitByTarget`. `splitByTarget` filters the entries the same way it filters `pages` and `errors`.
32. **`optInFromConfig(config, kind: ScanTargetKind = 'url')`.**
    - For `app`: `ai` when `ai.provider !== 'none'` (the condition in `packages/runner/src/app/engines.ts`, so check the native AI engine's judge selection and match it), and never `pdf` or `persona`.
    - `url` and `repo` are unchanged.
    - Callers already pass a kind to `enginesNarrowedByConfig`; they pass the same kind here: CLI scan, retest and watch, the Action, and the server `scheduleCoverage`.
33. **Unlinted Angular templates.**
    - When the repo has Angular (`detection.linters` includes `angular`) and the template rules weren't loaded (`trustRepoPlugins` off, or the plugin failed to load), the lint result reports it. `scan-repo.ts` then sets `lintTruncated: true`, so the existing `pages` narrowing applies.
    - Frameworks with no lint rules (`detection.unsupported`) don't count: they are skipped on every run, so the scanned area stays the same.
34. **engine-visual reports its time budget.**
    - Its deadline is `max(5s, 0.8 × timeoutMs)`. The contrast, non-text contrast and hover loops stop on it through `VisualRun.outOfTime(needMs)`, which calls `ctx.reportIncomplete?.('time-budget')` once per run (one page view), the first time it stops a loop with work left.
    - Items a loop would skip anyway (no usable color or box) are checked before the budget, so they never count as cut work. engine-at's form probe does the same (a form with no submit button or with native validation).
    - The incompletePages helpers (`incompletePageKey`, `orderIncompletePages`, `incompletePagesField`) live in core next to `IncompletePageSchema`, whose refine uses the same key; runner and repo import them.
35. **Run diffs honor `incompletePages`.**
    - `coversFinding` (core `diff.ts`) returns false when the current run has an `incompletePages` entry for the finding's engine and page view, as it does for a `ScanError` there. The finding is `unverified`, not `fixed`.
    - Core `engineStoppedOn(run, finding)` returns `'error' | 'time-budget' | undefined` and backs both `coversFinding` and retest.
36. **Retest honors errors and `incompletePages`.**
    - Retest's `engineRan` fact is false for a finding whose engine has a `ScanError` or an `incompletePages` entry on the finding's page view in the retest scan (site retests and repo runtime findings), so it is `not-verifiable`, not fixed.
    - `RetestFacts.engineStopped?: 'error' | 'time-budget'` says why; the note reads "failed on this page" or "did not finish on this page" instead of "did not run in this retest".
37. **engine-states budget entries cover the page view's discovered states.**
    - engine-states runs only in `default`, but tags its findings with derived states (`form-empty#…`, `form-invalid#…`, `accordion:open#…`, `disclosure:open#…`), the ids discovery puts in `pages[].states`.
    - After the state loop of a page view, `createScanner` (`packages/runner/src/scan.ts`) copies every `engine-states` `incompletePages` entry on `default` onto each state in that page's `states` (`expandStatesIncomplete`, same url, viewport, engine and reason). `incompletePagesField` dedupes. Live page scans run engine-states through the same scanner.
    - So diffs, retests and `coveredPageKeys` don't treat its findings in those states as checked after a budget cut. `ScanError`s are not copied.

## Task 1: Time budgets (decisions 28–31)

**Files:**

- Modify: `packages/core/src/report.ts` (schema, type export) and its test.
- Modify: `packages/browser/src/types.ts`.
- Modify: `packages/runner/src/run-engine.ts`, `scan.ts`, `live.ts`, `states.ts`, `watch/state.ts`, `analytics/event.ts`, `analytics/page-hash.ts`, `analytics/split.ts` and their tests. Add a small helper for dedupe and sort next to `incomplete-families.ts` if it saves repeating code.
- Modify: `packages/engines/widgets/src/lib/engine.ts`, `packages/engines/at/src/lib/engine.ts` (and `probes.ts` / `interaction-probes.ts` where the loops break), `packages/engines/states/src/lib/engine.ts` and `discover.ts`, and their tests.
- Modify: `packages/repo/src/changes/results.ts`, `packages/bridge/src/scan-tab.ts`, and any other assembler found by grepping `incompleteFamilies`.
- Docs:
  - ADR 0026 (decisions 28–31). Replace the time-budget known limitation with the new behaviour.
  - The ENTERPRISE.md narrowing and coverage text.
  - `docs/reports.md` or the JSON report reference if it lists `ScanResult` fields.

**Tests to write** (don't run the suites):

- **Core schema:** accepts and rejects the field, and an old report without it still parses.
- **`runEngine`:** tags entries with the engine and page view, and ignores calls after the engine settled.
- **Engines:** each engine calls `reportIncomplete` when its budget is tiny (a `budgetMs` of 1, or a fake clock), and doesn't call it with a generous budget.
- **States:** discovery ended by the deadline is reported; discovery ended by `maxStates` is not.
- **`buildRunEvent`:** a non-empty field makes the run `partial` and leaves those page views out of the hashes.
- **Merging:** the watch merge and `mergeScanResults` keep entries; split filters them.

Commit scopes: core, browser, engine-widgets, engine-at, engine-states, runner, repo, bridge, docs.

## Task 2: Opt-in by target kind, and unlinted Angular templates (decisions 32–33)

**Files:**

- Modify: `packages/runner/src/analytics/config-coverage.ts` (`optInFromConfig`) and its test.
- Modify the callers: `apps/cli/src/program.ts` (and `analytics-scope.ts` if it calls it), `apps/action/src/main.ts` and `apps/server/src/schedules/schedule-runs.service.ts`, plus their tests where they assert `optIn`.
- Modify: `packages/repo/src/static/lint.ts` (report that the Angular templates were skipped), `packages/repo/src/scan-repo.ts` (`lintTruncated`), and their tests.
- Docs: ADR 0026 (decisions 32–33), ENTERPRISE.md (opt-in list and narrowing list), the `analytics.scope` description in `packages/core/src/analytics.ts` if it lists them, and the CLI guide (`apps/docs/content/guides/cli.md`) if it does.

**Tests:**

- An app kind with an AI provider, `engines.pdf` on and personas configured gives `['ai']`.
- An app kind with provider `none` gives `[]`.
- The `url` and `repo` kinds are unchanged.
- An Angular repo without trusted plugins gives `lintTruncated: true`.
- An Angular repo with the plugin injected (`options.angular`) gives `false`.
- A repo with an unsupported framework only gives `false`.

## Finish

- Mirror decisions 28–33 in ADR 0026, and update the follow-up notes in ENTERPRISE.md.
- Run `pnpm nx sync`, then `pnpm nx affected -t lint typecheck --base=origin/main` once. Push, open a PR with "Closes #54", watch CI and fix until it's green.
