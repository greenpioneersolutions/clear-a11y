# Run analytics: coverage from what really ran (#34) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** A run only claims an opt-in check family (`ai`, `pdf`, `persona`) when that family really ran in full, and only claims full coverage when no engine option switched a default check off.

**Architecture:** Engines that run opt-in families report the families they could not finish through a new optional engine hook; the runner collects them into a new optional `ScanResult.incompleteFamilies` field (so stored results carry it, which the server's scheduled scans need), and `buildRunEvent` drops those families from `coverage.optIn`. `enginesNarrowedByConfig` learns every per-engine option that disables a default check, and knows that app scans use `native.*` options rather than `engines.*`.

**Tech Stack:** TypeScript strict ESM, zod 4, Vitest, Nx.

## Global Constraints

- Follows ADR 0026 and the run analytics v2 plan (`docs/superpowers/plans/2026-12-06-run-analytics-v2.md`, decisions 1–19). These are decisions 20–27.
- Principle: a run may only fix a finding by absence if it really looked for it. When in doubt, claim less.
- `ScanResult.incompleteFamilies` is optional: reports written before this change must still parse.
- No change to the run event schema (`RunEventSchema`) or the server database: the fix happens before the event is built.
- Tests: write them, CI runs them. Run `pnpm nx run-many -t typecheck lint -p <touched projects> --outputStyle=static` once at the end of each task. Prettier on changed files.
- Conventional commits, `git commit -s`, trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit to `main`. Never `git add` `.superpowers/`.
- Module boundaries: engines never import other engines; `packages/browser` holds the `Engine` interface; `core` holds `OptInFamily`.

## Decisions

20. **Opt-in families from what ran.** New optional `ScanResult.incompleteFamilies?: OptInFamily[]` (core `report.ts`, deduped, enum-ordered). A family is incomplete when it was on but did not finish on every page and state it should have:
    - `pdf`: veraPDF/Java unavailable when a PDF needed checking; `pdf.maxDocuments` cut the PDF list (URL scans: candidates beyond the cap; repo scans: `listed.truncated`); a PDF over `pdf.maxBytes`, a failed download or a veraPDF failure left a document unchecked.
    - `ai`: a judge request failed after retries, a call cap (`maxCallsPerPage`/`maxCallsPerScan`) or the time budget left candidates unsent, candidate selection threw, or the engine disabled itself (fatal provider error). Same for the native app AI engine. An invalid model answer is not a gap (it becomes a needs-review finding).
    - `persona`: a task was skipped (AI planner without a provider) or `runPersona` threw. A blocked task is a result, not a gap.
    - Any of the three: a `ScanError` whose `engine` is `pdf`, starts with `ai` (`ai-judges`, native AI), or starts with `persona`.
    - PDF with no PDFs on the scanned pages is not a gap (nothing to check).
21. **Engine hook.** `Engine` (packages/browser/src/types.ts) gains optional `incompleteFamilies?(): readonly OptInFamily[]`: cumulative for the engine instance. The runner reads it once when it assembles the result (`toScanResult` / `collectScan`, live scans, app scans, repo runtime merges) and unions in families from errors via one helper `incompleteFamiliesOf(engines, errors)` in runner.
22. **Event.** `RunEventInput` picks `incompleteFamilies`; `buildRunEvent` sends `optIn = context.optIn − result.incompleteFamilies − families from result.errors`. `splitByTarget` copies `incompleteFamilies` to both parts (conservative: we don't know which side the gap was on).
23. **Per-engine options that disable a default check** make a run `narrowed: 'engines'` (URL and repo scans): `visual.{reflow,textResize,textSpacing,contrast,nonTextContrast,targetSize,hover,motion,orientation} === false`; `visual.{maxContrastCandidates,maxNonTextCandidates,maxHoverTriggers} === 0`; `at.probeButtons === 0`, `at.probeForms === 0`; `keyboard.focusVisibleMaxStops === 0`; `states.{maxStates,maxForms,maxInputs} === 0`; `states.viewports` set and missing one of `config.viewports`' names; `widgets.contracts` set and missing any `WIDGET_KINDS`; `widgets.maxDialogProbes === 0`. Raw values are read (not parsed), so an invalid value never throws here.
24. **App scans** (`target: 'app'`) ignore `engines.*` and `at.*` (the native engine set doesn't use them) and are engine-narrowed when `native.fontScales` is `[]`, `native.orientation === false` or `native.audit === false`. `enginesNarrowedByConfig(config, kind?: 'url' | 'repo' | 'app')`, default `'url'`.
25. **Repo options that silently drop work** make a repo scan `narrowed: 'pages'`: `repo.storyFilter` non-empty, and the lint layer hitting `repo.maxFiles` or skipping files over `repo.maxFileBytes` (new `RepoRuntimeSummary`-style flag surfaced on the repo scan result: `lintTruncated`). `repo.include`/`repo.exclude` and `crawl.include`/`crawl.exclude`/`crawl.robots` are not narrowing: they define the scanned area, which stays the same from run to run.
26. **Volume caps are not narrowing** (`keyboard.maxStops`, `states.maxCandidates`, `voice.maxControls`, `widgets.maxPerKind`, budgets…): they bound work per page the same way every run and hitting them isn't reported. Only a value of 0, which switches a check off, counts (decision 23). Known limitation: `keyboard.maxFindingsPerRule` keeps the first N findings of a rule per page state, so if the order changes between runs a dropped finding can look fixed. Documented in ADR 0026.
27. **Dogfood step** (#34 item 2): the analytics dashboard test is renamed `analytics-report-dogfood.integration.test.ts`, so the dogfood workflow's existing `cli:test-integration -- report-dogfood` step runs it. No workflow edit (the push credential lacks `workflow` scope). The workflow header comment still lists three UIs; updating it needs a workflow-scoped push.

## Task 1: Opt-in families from what ran (decisions 20–22)

**Files:**

- Modify: `packages/core/src/report.ts` (`incompleteFamilies` on `ScanResultSchema`, describe text), its test.
- Modify: `packages/browser/src/types.ts` (`Engine.incompleteFamilies?`).
- Modify: `packages/engines/pdf/src/lib/engine.ts` (track `pdf` gaps), its test.
- Modify: `packages/ai/src/lib/engine.ts`, `packages/ai/src/lib/native/engine.ts`, `packages/ai/src/lib/personas/engine.ts`, their tests.
- Create: `packages/runner/src/incomplete-families.ts` + test (`incompleteFamiliesOf(engines, errors)`).
- Modify: `packages/runner/src/scan.ts` (`collectScan`/`toScanResult`), `packages/runner/src/live.ts`, `packages/runner/src/app/scan-app.ts`, `packages/runner/src/repo.ts` (merge runtime scanners' families; repo PDF notices → `pdf`), `packages/runner/src/repo-pdf.ts` (return a flag, not only a notice).
- Modify: `packages/runner/src/analytics/event.ts` (`RunEventInput`, optIn subtraction), `split.ts`, their tests.
- Docs: ADR 0026 (decisions 20–22, remove the "known limitation" about config-only optIn), ENTERPRISE.md opt-in paragraph, `docs/reports.md` or the JSON report reference if it lists `ScanResult` fields (check `apps/docs/content` for a report-format page), `pnpm nx run docs:generate` must show no drift.

Tests to write (no running suites): core schema accepts and rejects; PDF engine reports `pdf` when the validator is unavailable, when the cap cuts candidates, when a download fails; not when there are no PDFs; AI engine reports `ai` on provider error, cap, budget, disabled; not on invalid output; persona engine on skipped and thrown tasks, not on blocked; `incompleteFamiliesOf` maps error engine names; event drops families; split copies them; a repo scan with the PDF layer skipped carries `pdf`.

Commits: `feat(core): ...`, `feat(engine-pdf): ...`, `feat(ai): ...`, `feat(runner): ...`, `docs: ...` (scopes = project names).

## Task 2: Per-engine options and app scans (decisions 23–26)

**Files:**

- Modify: `packages/runner/src/analytics/config-coverage.ts` (`enginesNarrowedByConfig(config, kind)`), its test (one case per option, defaults → false, app kind ignores `engines.static: false`).
- Modify: callers: `apps/cli/src/program.ts` (scan passes the target kind; app scans `'app'`), `apps/action/src/main.ts`, `apps/server/src/schedules/schedule-runs.service.ts`; their tests where they assert narrowing.
- Modify: `packages/repo` lint (`packages/repo/src/static/lint.ts`, `scan-repo.ts`) to expose `lintTruncated`; `packages/runner/src/repo.ts` passes it on; `apps/cli/src/analytics-scope.ts` (`cliNarrowing`: `storyFilter`, `lintTruncated` → pages) and `apps/action/src/main.ts` (`actionNarrowing`) the same; tests.
- Docs: ADR 0026 (decisions 23–26 + `maxFindingsPerRule` limitation), ENTERPRISE.md narrowing list, `packages/core/src/analytics.ts` `analytics.scope` description (generated config reference), apps/docs CLI guide if it lists narrowing; `pnpm nx run docs:generate` no drift.

## Finish

- Plan decisions 20–27 mirrored in ADR 0026.
- `pnpm nx sync`, `pnpm nx affected -t lint typecheck --base=origin/main` once, push, PR "Closes #34", watch CI, fix until green.
