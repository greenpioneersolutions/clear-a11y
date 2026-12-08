# ADR 0026: Run analytics v2

- Status: Accepted
- Date: 2026-12-06

## Context

ADR 0004 added opt-in run analytics: one small event per CLI scan, sent to a server the user runs. Version 1 events hold counts, finding ids, rule ids and tiers. That is not enough for the metrics in `ENTERPRISE.md`:

- Which entry point produced a run (CLI, GitHub Action, Playwright tests, retest, fix pull requests, and so on)?
- Did a run look at the whole site or repo, or only part of it (a pull request, one URL)? Without this, a finding missing from a run might be fixed, or might just not have been scanned.
- How many findings were fixed, and how did a retest, a human review or a fix pull request move them?

The privacy rules from ADR 0004 stay: nothing is sent unless `analytics.endpoint` is set, `DO_NOT_TRACK` always wins, and events never carry URLs, selectors, page text, names, messages, evidence or source paths.

## Decision

Add event schema version 2 in `@clear-a11y/core`. It is still a strict schema: unknown fields are refused.

- `source`: one of `cli`, `action`, `playwright`, `retest`, `fix`, `watch`, `schedule`, `desktop`.
- `coverage.scope`: `full` or `partial`.
- `coverage.pages` (optional): salted hashes of every page, state and viewport that was scanned cleanly. Each finding may carry `page`, an index into this list. Indexes outside the list are refused.
- `coverage.optIn` (optional): the opt-in check families the run had on and finished, each at most once: `ai` (an AI provider and every judge), `pdf` (`engines.pdf`), `persona` (persona tasks that can all run).
- `retest` (optional): status counts, plus `fixed`, the ids of earlier findings the retest proved fixed.
- `review` (optional): counts of confirmed, rejected, skipped and manual verdicts.
- `fix` (optional): counts of drafted, kept, dropped, skipped and errored fix attempts.
- Limits: 1000 findings, 1000 page hashes, 1000 fixed ids, and builders keep the serialized event under 95 000 bytes, dropping page hashes first.

The server accepts v1 and v2 (`RunEventSchema` is a union on `schemaVersion`). `normalizeRunEvent` upgrades a v1 event to a `partial` event with source `cli`, which is the safe reading: it never claims a finding was fixed. `RunEvent` now means v2, the type builders produce; `RunEventV1` and `AnyRunEvent` are exported for older data.

How the lifecycle works (computed when read, from stored runs; there is no separate table, so retention and deletion stay consistent):

1. A finding is fixed only when a later run in the same stream, from a lifecycle source, (a) has scope `full` and is not truncated, (b) lists the finding's page hash in `coverage.pages`, or (c) is a retest whose `retest.fixed` lists the id. A fixed finding that shows up again is reopened. A stream is a repo plus a target type (`url` or `repo`): a full repo scan never fixes a finding from URL scans (CLI URL scans, Action URL runs, Playwright, watch, schedules), and the reverse.
2. Lifecycle sources are `cli`, `action`, `playwright`, `retest`, `watch` and `schedule`. `fix` and `desktop` events are stored and counted but never move the lifecycle, because they describe an earlier scan.
3. Default scope: a whole-repo CLI scan and a scheduled scan are `full`. URL scans, Action runs, Playwright runs, retests and watch sessions are `partial`. `analytics.scope` overrides this for CLI and Action runs that are not narrowed.
   - A narrowed run is always `partial`, whatever `analytics.scope` says. Narrowed to engines (`--engines`, a config that switches off an engine that runs by default or `at.virtualScreenReader`, and every Playwright reporter run, because the fixture runs only the in-place engines): no page hashes and no finding page indexes either, because a page scanned by some engines is not covered for the others. Narrowed to pages (`--max-stories`, `--previous`, the story cap, a crawl that reached its page limit, a lint-only repo scan with no stories and no `--boot` pages, a repo runtime layer that ran out of `repo.runtimeTimeoutMs` or failed partway through, a `--boot` crawl that reached `crawl.maxPages`, retests, watch sessions, an Action `changed-only` run, one cut short by `max-pages` or whose repo scan was lint only or stopped early, a scheduled crawl that reached `crawl.maxPages`): page hashes are still sent, because every engine ran on those pages.
   - `scan --previous` is sent as `source: 'retest'`.
   - Findings of an opt-in family (rule ids starting `ai/`, `pdf/` or `persona/`) count as fixed by absence (rule a or b) only in a run whose `coverage.optIn` lists that family. A run without the family cannot find them, so their absence proves nothing. A retest's `retest.fixed` (rule c) still fixes them. Clients derive `optIn` from the config (`optInFromConfig`): `ai` when a provider is on and every judge runs, `pdf` when `engines.pdf` is on, `persona` when persona tasks are listed and can all run. `buildRunEvent` then removes every family the run did not finish (next point). The server stores it as a JSON array in the `opt_in` column.
   - Opt-in families from what ran (#34). A run claims a family only when it ran in full: when in doubt, it claims less.
     - The scan result carries `incompleteFamilies` (optional, each family at most once, in `OPT_IN_FAMILIES` order, omitted when empty, so older reports still parse): the families that were on but did not finish on every page and state they should have. `pdf`: veraPDF (or Java) was unavailable when a PDF needed checking, `pdf.maxDocuments` cut the PDF list (URL scans: linked PDFs beyond the cap; repo scans: the file listing was truncated), or a PDF over `pdf.maxBytes`, a failed download or a veraPDF failure left a document unchecked. A scan with no PDFs on its pages is not a gap: there was nothing to check. `ai`: a judge request failed after retries, a call cap (`ai.maxCallsPerPage`, `ai.maxCallsPerScan`) or the time budget left candidates unsent, candidate selection threw, or the engine disabled itself after a fatal provider error; the same for the native app AI engine. An invalid model answer is not a gap: it becomes a `needs-review` finding. `persona`: a task was skipped (the AI planner without a provider) or `runPersona` threw. A blocked task is a result, not a gap. Any of the three is also incomplete when an engine of that family failed outright: a `ScanError` whose engine is `engine-pdf`, starts with `ai` (`ai-judges`, `ai-native-label-quality`) or starts with `persona`.
     - Engines report their gaps through an optional hook, `incompleteFamilies(): readonly OptInFamily[]`, on `Engine` (`@clear-a11y/browser`) and `NativeEngine` (`@clear-a11y/device`). It is cumulative for the engine instance. The runner reads it once when it assembles a result (URL scans, live page scans, app scans, the repo runtime scanners) and adds the families of failed engines (`incompleteFamiliesOf(engines, errors)`). A repo scan also marks `pdf` when its PDF layer was skipped, truncated or left a file unchecked. Merged results (`mergeScanResults`) keep every family any part marked. Because the field is on the stored result, scheduled scans on the server get the same treatment.
     - `buildRunEvent` sends `coverage.optIn` = the families the config had on, minus `result.incompleteFamilies`, minus the families of failed engines in `result.errors`. `splitByTarget` copies `incompleteFamilies` to both the URL and the repo part: which side the gap was on is not known, so neither side claims the family. The event schema does not change.
   - A repo scan counts only what its runtime layer really scanned: lint only (no stories, no `--boot` pages), a runtime time budget that ran out, or a `--boot` crawl at `crawl.maxPages` narrows it to pages, so it is never `full`.
4. A page with a load error, or any engine error, is left out of coverage. Any engine error downgrades `full` to `partial`.
5. The dashboard is a file: `clear-a11y analytics` pulls data from the server and writes `analytics.html` and `analytics.json`. There is no server page, so no token reaches browser JavaScript, and the file can be scanned by Clear A11Y itself.
6. Export is `GET /runs/export?format=csv|json&kind=runs|findings`. CSV cells that start with `=`, `+`, `-`, `@`, tab or carriage return get a leading `'` so spreadsheets do not run them as formulas.
7. Retention is set with `CLEAR_A11Y_ANALYTICS_RETENTION_DAYS` (0, the default, keeps everything), pruned at start-up and every 24 hours. `DELETE /runs/:runId` and `DELETE /runs?repo=&before=` delete on demand; at least one filter is required.

Page hashes are opt-in (`analytics.pageHashes`, with `analytics.pageHashSaltEnv` naming the variable that holds the salt). Each hash is an HMAC-SHA256 of the page, state and viewport, keyed with an organization-wide salt, truncated to 32 hex characters. No URL leaves the machine. A server operator without the salt cannot reverse a hash. Someone who holds the salt can confirm a guessed URL, which is why the feature is off by default and the salt is read from an environment variable, never stored in the config file.

## Consequences

- Fix rates, reopen rates and per-source breakdowns become computable, and a pull request scan can show fixes on the pages it covered when page hashes are on.
- Public API additions in `@clear-a11y/core`: `RUN_EVENT_V1_SCHEMA_VERSION`, `RUN_EVENT_MAX_PAGES`, `RUN_EVENT_MAX_FIXED_IDS`, `RUN_EVENT_MAX_BYTES`, `RUN_EVENT_SOURCES`, `RunEventSourceSchema`, `LIFECYCLE_SOURCES`, `COVERAGE_SCOPES`, `CoverageScopeSchema`, `PAGE_HASH_PATTERN`, `RunEventV1Schema`, `RunEventV2Schema`, `normalizeRunEvent`, and the types `RunEventSource`, `CoverageScope`, `RunEventV1`, `AnyRunEvent`; `OPT_IN_FAMILIES`, `OptInFamilySchema`, `optInFamilyOf` and the type `OptInFamily`; `coverage.optIn` on v2 events, and `target` / `optIn` on `LifecycleRun` (`target` on `FindingLifecycle`). `@clear-a11y/runner` adds `optInFromConfig` and `enginesNarrowedByConfig`, and `RepoRuntimeSummary` gains `budgetExhausted`, `bootCrawlCapped` and `runtimeFailed`. `RUN_EVENT_SCHEMA_VERSION` is now 2 and `RunEvent` means v2. Config gains `analytics.scope`, `analytics.pageHashes` and `analytics.pageHashSaltEnv`. These go in the changelog. The Finding schema does not change.
- Later work adds the server endpoints (export, delete, retention), the `clear-a11y analytics` command and the server environment variable above.
- Old servers refuse v2 events (strict schema). Upgrade the server before the clients.
- Computing the lifecycle at read time costs more per query than a table would. Run history per repo is small, so this is acceptable.
- Known limitation, id churn: a finding id is a hash of rule, target selector, page URL, state and viewport. When a change alters an element's selector without fixing it, moves the page to another URL or renames the viewport, the old id counts as fixed and the new id as new. Fix counts can run high across refactors and URL or viewport changes; reopen counts can run low.
- A run that has an opt-in family configured but can't run it (no veraPDF on the machine, an AI provider whose calls fail), or that runs it only in part (AI judges stopped by a call cap or the time budget, PDF checks at `pdf.maxDocuments`), no longer lists the family (#34): the engines report the gap and the runner records it in `ScanResult.incompleteFamilies`. Missing findings of that family are not counted as fixed by that run.
- Public API additions for #34: `ScanResult.incompleteFamilies` in `@clear-a11y/core`; the optional `incompleteFamilies()` hook on `Engine` (`@clear-a11y/browser`) and `NativeEngine` (`@clear-a11y/device`); `incompleteFamilies()` on `AiEngine`, `PersonaEngine` and `PdfEngine`, and the `NativeAiEngine` type returned by `createNativeAiEngine`; `incompleteFamilies` on `LivePageScanResult` and `CollectedScan` in `@clear-a11y/runner`. These go in the changelog. The Finding schema and the run event schema do not change.
- Two "fixed" counts answer different questions: `fixedInWindow` counts fix transitions in the window (a finding fixed, reopened and fixed again counts twice), while `timeToFix.count` counts findings whose current state is fixed within the window.

## Alternatives considered

- A materialized lifecycle table, updated on each event. Faster reads, but retention and deletion would have to keep it in step with the runs, and a bug would corrupt history. Rejected.
- Treating every finding absent from a later run as fixed. This overstates fixes for pull request and single-URL scans. Rejected in favor of explicit coverage.
- Unsalted page hashes. Anyone could hash a guessed URL and check it. Rejected.
- A dashboard page served by the server. It would need a token in browser JavaScript and a UI that must itself be audited as part of the server. A generated file avoids both. Rejected.
