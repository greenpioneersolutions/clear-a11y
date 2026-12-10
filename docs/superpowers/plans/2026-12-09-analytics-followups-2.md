# Run analytics follow-ups 2 (#64) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** Diffs, retests and run analytics stop calling a finding fixed in five more cases: its engine stopped under a different name than its findings carry; engine-states crashed in the default state; a per-rule finding cap or the AI candidate cap dropped it; an opt-in engine had a gap on its page; or a Playwright JSON report left the gaps out.

**Architecture:** Core decides whether a stop entry (a `ScanError` or an `incompletePages` entry) covers a finding, in one helper that diff, retest and the page-hash code all use. `IncompletePage` gains two new reasons (`cap` and `incomplete`) and an optional `ruleId`. Engines report per page view through the existing `ctx.reportIncomplete`. The Playwright payload carries both gap fields.

**Tech Stack:** TypeScript strict ESM, zod 4, Vitest, Nx.

## Global Constraints

- Follows ADR 0026 and the plans `2026-12-06-run-analytics-v2.md` (decisions 1–19), `2026-12-07-analytics-coverage-truth.md` (20–27) and `2026-12-08-analytics-followups.md` (28–37). These are decisions 38–45.
- Principle: a run may only mark a finding fixed by its absence if it really looked for it. When in doubt, claim less.
- Reports written before this change must still parse: new fields are optional, and enums only gain values.
- No change to `RunEventSchema` or the server database.
- Exploration caps (`keyboard.maxStops`, `states.maxStates`, `widgets.maxPerKind`, …) stay unreported (decision 26). Only caps that drop findings or AI candidates in page order are reported.
- No error copying: a `ScanError` stays one entry, so error counts don't change.
- Tests: write them; CI runs them. Run `pnpm nx run-many -t typecheck lint -p <touched projects> --outputStyle=static` once at the end of each task, and prettier on changed files. The task's own new unit test files may be run.
- Conventional commits, `git commit -s`, trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit to `main`. Never `git add` `.superpowers/`.
- Module boundaries:
  - Engines never import other engines.
  - `core` holds the schema and the matching rule.
  - `browser` holds `PageContext`.
  - Apps stay thin.

## Decisions

38. **`IncompletePage` gains reasons and an optional `ruleId`** (core `report.ts`).
    - `reason` becomes `z.enum(['time-budget', 'cap', 'incomplete'])`:
      - `cap`: a count cap dropped findings or candidates in page order.
      - `incomplete`: any other gap of an opt-in engine, such as a failed request, a missing validator, a skipped task or a call cap.
    - `ruleId?: string`: the entry covers only findings with that rule id. When absent, it covers every finding of the engine.
    - The key (`incompletePageKey`) adds `ruleId` (absent counts as `''`). The refine, `orderIncompletePages` and `incompletePagesField` follow it.
    - `PageContext.reportIncomplete` becomes `(reason, options?: { ruleId?: string }) => void`.
    - In `runEngine`, the "one report per page view" guard becomes "one entry per key": a second call with the same key adds no entry, and replaces the stored reason only when it is more informative (`incomplete` > `time-budget` > `cap`; review fix).
39. **One matching rule in core.**
    - `stopCoversFinding(entry, finding)` (core, next to `engineStoppedOn`) is true when all of these hold:
      - **Page view:** the url and viewport are equal, and so is the state. As the one exception (decision 40), an engine-states entry on `default` matches any state.
      - **Engine:** `entry.engine === finding.engine`, or both belong to the same opt-in family. `familyOfEngine` moves from runner `incomplete-families.ts` to core (runner re-exports or imports it), and a finding's family comes from `familyOfEngine(finding.engine)` or its rule-id prefix (`ai/`, `pdf/`, `persona/`).
      - **Rule:** `entry.ruleId` is absent, or equals `finding.ruleId`.
    - `engineStoppedOn` uses it and returns `'error' | IncompletePageReason | undefined`, where an error wins over the reasons.
    - `coversFinding` and retest (`retestEngineFacts`) keep using `engineStoppedOn`.
40. **engine-states covers its derived states.**
    - Core exports `DEFAULT_STATE_ONLY_ENGINES = ['engine-states']`.
    - An error or entry of such an engine on state `default` covers every state of that url and viewport, in `stopCoversFinding` and in runner `coveredPageKeys`.
    - Page hashes: every state of that page view is left out.
    - The runner's `expandStatesIncomplete` (from #61) stays, so reports still list each affected state.
41. **Retest notes.** `RetestFacts.engineStopped` takes the new reasons. The note says "dropped findings over its cap on this page" for `cap` and "did not finish on this page" for `incomplete` and `time-budget`. An `error` keeps "failed on this page".
42. **The keyboard cap.** When `keyboard.maxFindingsPerRule` drops a finding (the `Findings` class in `packages/engines/keyboard/src/lib/engine.ts`), the engine calls `ctx.reportIncomplete?.('cap', { ruleId })` once per rule per page view.
43. **The AI candidate cap and other per-page AI gaps** (web engine `packages/ai/src/lib/engine.ts`).
    - Each judge's `select` gets the real `limit` (`maxCandidatesPerJudge`) and an optional `capped()` callback in `SelectOptions`. A judge whose own selection drops items past `limit` calls it; set judges (aria-communication) apply `limit` to their members, so one request carries at most `limit` members. The engine turns a call into `reportIncomplete('cap', { ruleId: ruleIdOf(judge) })`.
    - Safety net for custom judges: when `select` returns more than `limit`, the engine slices to `limit` and reports `cap` the same way.
    - (Review fix: an earlier version asked for `limit + 1`, which sent `limit + 1` members in aria-communication's one request, breaking the README privacy contract, and never saw its cap.)
    - Wherever the engine marks the `ai` family incomplete on a page (a failed request, a call cap or the time budget leaving candidates unsent, selection throwing), it also calls `reportIncomplete`:
      - `time-budget` for the budget
      - `incomplete` otherwise
      - with the judge's `ruleId` when the gap belongs to one judge
    - The family flag stays as it is for those gaps, and a candidate cap hit now marks the family incomplete too (decision 46).
    - Native AI is unchanged (no `PageContext`).
44. **Persona per-page gaps; PDF gaps stay family-only** (revised in review).
    - Wherever the persona engine marks its family incomplete for a page, it also calls `ctx.reportIncomplete?.('incomplete')`.
    - `engine-pdf` does not call `ctx.reportIncomplete`. Its findings sit on the PDF's own URL with `PDF_STATE`/`PDF_VIEWPORT`, so an entry on the linking page view never matches them, and would only cost that page view its hash. PDF findings are already protected: a PDF that failed to download or validate is in `pages` with an `error` (`pdfDocument(url, error)` via `takeDocuments`), and a PDF never checked (`maxDocuments`, validator missing) is not in `pages` at all, so `coversFinding` leaves its findings `unverified` and retest's page lookup leaves them not verifiable. The `pdf` family flag stays for run analytics.
45. **Playwright carries both gap fields.**
    - `ScanPayload` gains optional `incompletePages?` and `incompleteFamilies?`, so attachments without them still parse and `PAYLOAD_VERSION` stays 1.
    - The fixture session fills them from the live scan result.
    - `mergePayloads` merges them with core `incompletePagesField` and the families union, and the reporter writes them into the JSON `ScanResult`.
    - The extension's solo scan runs only axe in the page, so it has nothing to report. A one-line comment in `apps/extension/src/background/solo.ts` says so.
46. **Opt-in entries flag their family and don't cost coverage** (added in review).
    - Invariant: the family of every `incompletePages` entry's engine is in `incompleteFamilies`. `incompleteFamiliesOf(engines, { errors, incompletePages }, also)` adds it, so it holds for every engine and every caller (collect/toScanResult, live, repo, app scans, and `buildRunEvent`, which recomputes it from the result).
    - `buildRunEvent`: only `incompletePages` entries of engines outside the opt-in families (`familyOfEngine` undefined) downgrade `scope` to `partial`.
    - `coveredPageKeys`: only those entries exclude page views (`analyticsGaps` in `page-hash.ts`). `ScanError`s are unchanged: any error still excludes and downgrades.
    - Why: for opt-in engines the family flag already makes the server ignore the family's missing findings (it drops the family from `coverage.optIn`), so excluding the page view and making the run partial cost every other engine's coverage for nothing (for example an alt-text or link-purpose cap on any busy page).
    - Diffs and retests are unchanged: `stopCoversFinding` uses every entry.

## Task 1: Schema, matching and retest (decisions 38–41)

**Files:**

- Modify:
  - `packages/core/src/report.ts`: reasons, `ruleId`, key.
  - `packages/core/src/diff.ts`: `stopCoversFinding`, `engineStoppedOn`, `DEFAULT_STATE_ONLY_ENGINES`. If a better home exists, put the family helpers in a small core file such as `opt-in.ts`, and export everything from the core index.
  - `packages/core/src/retest.ts`: `engineStopped` type.
  - Their tests.
- Modify `packages/browser/src/types.ts` (`reportIncomplete` signature and doc).
- Modify:
  - `packages/runner/src/run-engine.ts`: per-key guard, `ruleId` passthrough.
  - `packages/runner/src/incomplete-families.ts`: use core's `familyOfEngine`.
  - `packages/runner/src/analytics/page-hash.ts`: `coveredPageKeys` honors decision 40.
  - `packages/runner/src/retest/*`: the notes.
  - Their tests.
- Docs:
  - ADR 0026: decisions 38–41.
  - ADR 0016: the retest notes.

**Tests to write:**

- **Schema:** the schema accepts the new reasons and `ruleId`, and rejects duplicates by the new key (the same entry with and without `ruleId` is not a duplicate). An old report still parses.
- **`stopCoversFinding`:**
  - exact engine
  - `ai-judges` vs `ai-alt-text`
  - `persona` vs `persona-keyboard-only`
  - a different family doesn't match
  - `ruleId` matching or not
  - engine-states on `default` covering `form-empty#x`
  - another engine on `default` not covering `menu:open`
- **`diffScans`:**
  - a baseline `ai-alt-text` finding with an `ai-judges` error on its page view is `unverified`
  - a baseline engine-states finding in `form-empty#x` with an engine-states error on `default` is `unverified`
  - a capped rule leaves only that rule's findings unverified
- **`runEngine`:** two ruleIds give two entries, and a repeat of the same key is ignored.
- **`coveredPageKeys`:** an engine-states error on `default` leaves out every state of that page view.
- **Retest:** each reason sets `engineRan: false` and the right `engineStopped`.

Commit scopes: core, browser, runner, docs.

## Task 2: Engines report caps and per-page gaps (decisions 42–44)

**Files:**

- Modify: `packages/engines/keyboard/src/lib/engine.ts` and its test.
- Modify: `packages/ai/src/lib/engine.ts` and `packages/ai/src/lib/personas/engine.ts`, and their tests.
- Modify: `packages/engines/pdf/src/lib/engine.ts` and its test.
- Docs:
  - ADR 0026: decisions 42–44, and remove both caps from the known limits.
  - ENTERPRISE.md and the CLI guide (`apps/docs/content/guides/cli.md`): the known-limits and coverage text.
  - The keyboard and ai READMEs, where they describe the caps.

**Tests to write:**

- **Keyboard:** with `maxFindingsPerRule: 1` and two findings of one rule, one entry with that `ruleId` is reported. Under the cap, nothing is reported. Use the unit-level `Findings` class or a fake ctx; no browser needed if the class can be tested directly.
- **AI:**
  - a judge returning `limit + 1` candidates reports `cap` with its rule id and judges only `limit`
  - `limit` candidates report nothing
  - a failed request reports `incomplete`
  - the time budget reports `time-budget`
  - use the existing mock provider and judges in `engine.test.ts`
- **Persona:** a skipped task reports `incomplete`.
- **PDF:**
  - `maxDocuments` cutting the list reports `cap`
  - a failed download or an unavailable validator reports `incomplete`
  - a page with no PDFs reports nothing

Commit scopes: engine-keyboard, ai, engine-pdf, docs.

## Task 3: Playwright and the remaining docs (decision 45)

**Files:**

- Modify:
  - `packages/playwright/src/merge.ts`
  - `packages/playwright/src/session.ts`
  - `packages/playwright/src/reporter.ts`
  - their tests
- Modify: `apps/extension/src/background/solo.ts` (comment only).
- Docs:
  - ADR 0026: decision 45.
  - The Playwright package README, if it lists the JSON fields.
  - `docs/reports.md`, if it lists `incompletePages` reasons (add the new reasons where the field is described).

**Tests to write:**

- **`mergePayloads`:** dedupes `incompletePages` across payloads, unions the families, and accepts payloads without them.
- **Reporter:** writes both fields into the JSON report when present, and leaves them out when empty.

Commit scopes: playwright, extension, docs.

## Finish

- Run `pnpm nx sync`, then `pnpm nx affected -t lint typecheck --base=origin/main` once.
- Push, open a PR with "Closes #64", watch CI and fix until it's green, then merge.
