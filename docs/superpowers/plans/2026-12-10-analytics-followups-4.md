# Run analytics follow-ups 4 (#81) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the last gaps #74 left. The plan reports web keyboard walks that end early and failed listener reads, measures how often scans report gaps, and fixes the core wording from #80.

**Architecture:**

- engine-keyboard reports through the existing `PageContext.reportIncomplete`. Core's matching (`stopCoversFinding`), diffs, retests and page hashes already read `incompletePages`, so they need no changes.
- The benchmark harness in `@clear-a11y/runner` (`packages/runner/src/benchmark/`) tallies the `incompletePages` of each scan it runs and adds the tally to its JSON and markdown output.
- Core changes are wording only (#80).

**Tech Stack:** TypeScript strict ESM, zod 4, Vitest, Nx + pnpm.

## Global Constraints

- Follows ADR 0026 (`docs/adr/0026-run-analytics-v2.md`) and decisions 1–51. This plan adds decisions 52–55.
- Principle: a run may only mark a finding fixed by its absence if it really looked for it. When in doubt, claim less.
- No change to the Finding schema, `RunEventSchema`, `ScanResultSchema`'s shape or the server database. Core changes in this plan are doc strings, `.describe(...)` texts and one retest message string.
- Reports and benchmark results written before this change must still parse: new fields are optional.
- Tests: write them; CI runs them. At the end of each task, run `pnpm nx run-many -t typecheck lint -p <touched projects> --outputStyle=static` once, and prettier on the changed files (`pnpm exec prettier --write <files>`). You may run the task's own new or changed unit test files (`pnpm exec vitest run <file>` from the project folder, or `rtk proxy pnpm ...` for raw output). Don't run whole suites, the benchmark or integration tests.
- Conventional commits: `git commit -s`, ending with the trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit to `main`. Never `git add` `.superpowers/`.
- Module boundaries: engines never import other engines; detection logic stays out of `apps/`.
- Docs change in the same task as the code: ADR 0026, the package READMEs and any config option descriptions. If you change a config option's `.describe(...)` text, regenerate the generated config docs with `pnpm nx run docs:generate` and commit the result (`docs:build` fails on drift).
- Use `command grep`, never bare `grep`. In zsh, don't use `--include=*.ts` globs.
- Write plainly, for a web developer who is new to accessibility.

## Decisions

52. **Web walks that end early are reported (engine-keyboard).** `walkFocus` ends one of four ways (`WalkEnd` in `packages/engines/keyboard/src/lib/walker.ts`). A new pure function decides whether the end left part of the Tab order unvisited:
    - `wrapped`: no gap. Focus left the document, so the whole Tab order was seen.
    - `max` (`keyboard.maxStops`): `cap`. This is unchanged from decision 51.
    - `frame` (more than `MAX_FRAME_PRESSES`, 50, presses inside one iframe): `cap`. It is a fixed read limit, and the stops after the iframe went unvisited.
    - `cycle` (a stop repeated): no gap when either of these holds:
      - every light-DOM tabbable element is among the walk's stops (one radio per named group), and no open shadow root holds a tabbable element. A page script `listTabbable` (`page-scripts.ts`, the same filter as `countTabbable`, which skips inert and hidden elements) returns `{ selectors, inShadow }`; the selectors are built with the same `h.selector(el)` as `describeActive`, so they compare with stop selectors. The cycle was the whole Tab order; some pages wrap from last to first without leaving the document. This compares sets, not counts (changed after the final review, I1): with a count, extra stops the count misses (opacity-0 inputs, focusable scrollers, shadow-DOM internals) could make up for unvisited ones. A page with tabbable elements in shadow DOM is never exempt, because walk selectors don't tell shadow-DOM instances apart.
      - the state is a dialog state (`isDialogKind(stateMeta.kind)`: modal, dialog, alertdialog), an overlay selector was found, and every member of the cycle (`detectCycle(walk.sequence).members`) is a stop with `inOverlay: true`. A dialog keeps focus inside on purpose, so the dialog's Tab order is the state's Tab order.
    - Any other `cycle` is `incomplete`. That includes a failed `listTabbable` (`null`: claim less) and a cycle that `keyboard/keyboard-trap` reports as a trap. The trap finding reports the barrier itself, but the stops after the cycle still went unvisited.
    - Every report is engine-wide (no rule id), as `max` already is, because every walk-based check reads the walk.
    - Menus and popovers don't get the overlay exemption: they aren't expected to hold focus, so a cycle inside one leaves the rest of the page unvisited.
    - Cost: a page that traps focus, a widget that keeps Tab (even one with a documented exit, such as a code editor), or an iframe with more than 50 Tab stops becomes `partial` and loses its page hash, and no option trades it back.
53. **A failed listener read is reported (engine-keyboard).**
    - `collectClickCandidates` (`packages/engines/keyboard/src/lib/listeners.ts`) currently calls `markListenerTargets(page, max).catch(() => false)`. A failed DevTools read is treated as "nothing left", and `markListenerTargets` returns `false` when `Runtime.evaluate('document')` gives no `objectId`.
    - In both cases, listener-only click targets (no `onclick`, no pointer cursor) are never examined. Their `keyboard/click-not-focusable` findings disappear and look fixed.
    - The fix: `collectClickCandidates` returns `listenersFailed: boolean`, true in both cases. `checkClickable` then calls `ctx.reportIncomplete?.('incomplete', { ruleId: 'keyboard/click-not-focusable' })`.
    - The in-page sweep still runs, so findings from `onclick` and pointer cursors are still reported.
    - A single `DOM.resolveNode` that fails for one node (it was detached) stays a silent skip: the node is gone, so it can't be a finding.
    - The reason is `incomplete`. If the read was also capped, `runEngine` keeps the stronger reason (`incomplete` > `time-budget` > `cap`).
54. **The benchmark measures gap rates.** #74 couldn't say how often real pages reach these limits. Scanning arbitrary live sites needs an explicit target list (AGENTS.md), so the measurement uses the benchmark suites: the fixture site and the external suite (GDS, W3C BAD, W3C ACT).
    - A new module `packages/runner/src/benchmark/gaps.ts` has `createGapTally()`, with `add(result)` taking a `Pick<ScanResult, 'pages' | 'incompletePages'>` and `summary(): BenchmarkGaps`.
    - `BenchmarkGaps` has these fields:
      - `pageViews`: the sum of `states.length` over the `pages` entries that have no `error`.
      - `pageViewsWithGap`: distinct `(url, state, viewport)` among all entries.
      - `pageViewsPartial`: distinct page views with at least one entry from a default engine, `familyOfEngine(engine) === undefined` (`familyOfEngine` is exported by `@clear-a11y/core`). These are the page views that make a run `partial` and lose their page hash.
      - `scans` and `scansPartial`: scans with at least one default-engine entry.
      - `entries`: one row per `(engine, reason, ruleId)` with the count of page views. The row's `ruleId` is omitted when engine-wide. Rows are sorted by count, highest first, then by engine, reason and rule id.
    - `runFixtureBenchmark` (`fixtures.ts`) and `runExternalBenchmark` (`external.ts`) feed every `scanner.scanUrl` result into one tally and set an optional `gaps?: BenchmarkGaps` on their results. For the external suite, that means one tally for the whole run, plus per-source tallies if the result already has a per-source section. Follow the existing shape and don't invent a new one if there isn't one.
    - The markdown reports (`report.ts` and `external-report.ts`) get a short "Gaps (ADR 0026)" section. It has one line with the page view and scan rates (for example, "12 of 140 page views (8.6%) had a gap; 9 page views in 7 of 60 scans would make a run partial") and a table of the top 10 entries.
    - The section is omitted when `gaps` is absent. The bench app (`tools/bench`) needs no change beyond what the runner returns, unless its console summary prints result fields, in which case add one line.
    - The tally never changes scoring: recall and precision are computed exactly as before.
55. **Core wording (#80).** Doc strings only:
    - `packages/core/src/report.ts`:
      - The `INCOMPLETE_PAGE_REASONS` doc: `cap` is any count or read cap that left items unchecked. That covers findings or AI candidates dropped in page order, and also Tab stops, controls, click candidates and virtual reader stops left unread, and the iframe limit of a keyboard walk. `incomplete` is any other gap, from opt-in engines and also from default engines: engine-at (a failed virtual read), engine-keyboard (a failed click-candidate or listener read, a Tab cycle that left the page unvisited) and engine-native (a stuck walk).
      - The `incompletePages` describe on `ScanResultSchema`: same wording, briefly.
      - Match the wording of the `PageContext.reportIncomplete` comment in `packages/browser/src/types.ts` and the `ScreenContext.reportIncomplete` comment in `packages/device/src/types.ts`. If those comments don't mention the new keyboard cases from decisions 52–53, update them too.
    - `packages/core/src/retest.ts`, `ENGINE_NOT_FINISHED.cap`: `'stopped at its cap on this page in this retest'`. The note composes it as `${engine} ${reason text}, so ${ruleId} was not re-checked.`, so the string carries no "so" clause of its own (final review I2). It must read correctly for both count caps and read caps. Update any test asserting the old string.
    - `packages/core/src/config.ts`, `native.maxTabStops` describe: `'Upper limit on Tab presses per screen for \`native.keyboard\`. A walk that uses every press is reported as a cap for the keyboard rules: the app run becomes partial and the screen loses its page hash. Raise it to trade that back, at one device round trip per press.'`
    - `packages/core/src/analytics.ts`, the `analytics.scope` describe: end with "Volume caps such as `widgets.maxPerKind` are not narrowing. Reaching a read cap such as `keyboard.maxStops` still makes the run `partial` and leaves that page out of the page hashes (ADR 0026)." (`keyboard.maxStops` is a read cap since decision 51, so it is no longer the volume-cap example; changed after the final review.) Keep the rest unchanged.
    - Regenerate the config docs.

---

### Task 1: engine-keyboard reports early walk ends (decision 52)

**Files:**

- Modify: `packages/engines/keyboard/src/lib/engine.ts` (replace `reportWalkCap` with `walkGap` + `reportWalkGap`; call site after `walkFocus` in `runKeyboard`)
- Modify: `packages/engines/keyboard/src/lib/engine.test.ts` (replace the `reportWalkCap` tests)
- Modify: `packages/engines/keyboard/README.md`, `docs/adr/0026-run-analytics-v2.md`

**Interfaces:**

- Produces (exported from `engine.ts` for tests, not from the package index unless `reportWalkCap` was exported there; check `src/index.ts` and keep the public surface the same, or replace the export if it was public):
  (After the final review, I1: `tabbableCount` became `tabbable: { selectors: readonly string[]; inShadow: boolean } | null`, read with `listTabbable`; `checkTrap` keeps its `countTabbable` read. See decision 52.)
  ```ts
  export interface WalkGapFacts {
    /** `countTabbable()` result; null when it failed or wasn't needed. */
    tabbableCount: number | null;
    /** The state is a dialog (isDialogKind) and an overlay selector was found. */
    dialogOverlay: boolean;
  }
  /** Pure: did the walk leave part of the Tab order unvisited? (ADR 0026, decision 52) */
  export function walkGap(
    walk: Pick<WalkResult, 'end' | 'stops' | 'sequence'>,
    facts: WalkGapFacts,
  ): 'cap' | 'incomplete' | null;
  export function reportWalkGap(
    ctx: Pick<PageContext, 'reportIncomplete'>,
    gap: 'cap' | 'incomplete' | null,
  ): void; // engine-wide entry, no rule id
  ```
- In `runKeyboard`, compute `tabbableCount` only when `walk.end === 'cycle'`. Do it right after the walk and before any check presses keys: `await page.evaluate(countTabbable).catch(() => null)`. `dialogOverlay` is `isDialogKind(meta?.kind) && overlaySelector !== null`. `checkTrap` may take the precomputed count instead of calling `countTabbable` again, but only if that's a small change. Keep its behavior identical.

- [ ] **Step 1: Write the failing tests** in `engine.test.ts`. Write `walkGap` cases:
  - `wrapped` gives null.
  - `max` gives `cap`.
  - `frame` gives `cap`.
  - `cycle` with `stops.length >= tabbableCount` gives null. Include the case where `stops.length > tabbableCount`.
  - `cycle` with fewer stops than tabbables gives `incomplete`.
  - `cycle` with `tabbableCount: null` gives `incomplete`.
  - A dialog overlay where all cycle members are `inOverlay` gives null.
  - A dialog overlay where one cycle member is not `inOverlay` gives `incomplete`.
  - `dialogOverlay: false` with all members `inOverlay` gives `incomplete`.
  - A cycle that starts after earlier stops, as in sequence `A B C D C`, has members `{C, D}`, and only those are checked for `inOverlay`.

  Write `reportWalkGap` cases:
  - `cap` gives one `{ reason: 'cap' }` with no rule id.
  - `incomplete` gives one `{ reason: 'incomplete' }`.
  - null gives nothing.
  - It tolerates a ctx without `reportIncomplete`.

  Build `WalkStop` objects with a small helper. Look at the existing tests in the file for the stop shape.

- [ ] **Step 2: Implement** `walkGap` and `reportWalkGap`, wire them into `runKeyboard`, and remove `reportWalkCap`, updating any imports. Use `detectCycle` from `./trap.js`. If `detectCycle` returns null for a `cycle` end, treat the walk as `incomplete`.
- [ ] **Step 3: Docs.**
  - ADR 0026:
    - In "Volume caps", add the `frame` and early `cycle` reporting with decision number 52.
    - Rewrite the "Known limitation, web walks that end early" bullet to say this is now reported, and what still isn't: a trap-free cycle inside a dialog state, and a cycle covering every tabbable element, aren't gaps.
    - Add decision 52's cost to the #74 "Public API additions / behavior change" style list as a #81 entry: runs are `partial` more often.
  - engine-keyboard README: where it describes `keyboard.maxStops` reporting, add the iframe limit and the cycle case.
- [ ] **Step 4:** Run the changed test file, typecheck and lint for `@clear-a11y/engine-keyboard`, and prettier. Then commit: `feat(engine-keyboard): report walks that end in an iframe or an early cycle`.

### Task 2: engine-keyboard reports a failed listener read (decision 53)

**Files:**

- Modify: `packages/engines/keyboard/src/lib/listeners.ts` (`markListenerTargets` result, `collectClickCandidates` return)
- Modify: `packages/engines/keyboard/src/lib/engine.ts` (`checkClickable`)
- Test: the existing tests for `checkClickable` / `collectClickCandidates` (find them with `command grep -rn "checkClickable\|collectClickCandidates" packages/engines/keyboard/src`)
- Modify: `packages/engines/keyboard/README.md`, `docs/adr/0026-run-analytics-v2.md`

**Interfaces:**

- `markListenerTargets` returns `'left' | 'done' | 'failed'`, or another clear shape you choose. `'failed'` covers both a missing `objectId` and a thrown error. `collectClickCandidates` catches the throw itself.
- `collectClickCandidates(page, max): Promise<{ candidates: ClickCandidateInfo[]; truncated: boolean; listenersFailed: boolean }>`. `truncated` stays `clickReadCapped({ listenersLeft, poolFull })`, and `listenersLeft` is false when the read failed.
- `checkClickable`:
  - If `listenersFailed`, call `ctx.reportIncomplete?.('incomplete', { ruleId: clickNotFocusableRule.id })`. Log at debug level with the error.
  - Still report `cap` when `truncated`.
  - A whole-read failure, where the `.catch` in `checkClickable` fires, is unchanged.

- [ ] **Step 1: Write the failing tests.**
  - `checkClickable` reports `incomplete` for `keyboard/click-not-focusable` when the listener read fails, and still adds findings from the sweep.
  - It reports nothing extra when the listener read succeeds.
  - Follow the existing mocking pattern for `checkClickable`'s tests. If they mock `collectClickCandidates` via `vi.mock`, add `listenersFailed` to the mock. If `markListenerTargets` is testable with a fake CDP session (`getCdpSession` from `@clear-a11y/browser`), add tests for a missing `objectId` and for a thrown `send`.
- [ ] **Step 2: Implement.**
- [ ] **Step 3: Docs.**
  - ADR 0026: in the `keyboard.maxClickCandidates` bullet (decision 51 area), add that a failed listener read is reported `incomplete` for the rule (decision 53).
  - engine-keyboard README: one sentence where failed reads are described.
- [ ] **Step 4:** Run the changed test files, typecheck and lint, and prettier. Then commit: `feat(engine-keyboard): report a failed listener read in the click check`.

### Task 3: the benchmark tallies gaps (decision 54)

**Files:**

- Create: `packages/runner/src/benchmark/gaps.ts`, `packages/runner/src/benchmark/gaps.test.ts`
- Modify: `packages/runner/src/benchmark/types.ts` (`BenchmarkGaps`, `gaps?` on `BenchmarkResult`), the external result type (wherever `ExternalBenchmarkResult` lives), `fixtures.ts`, `external.ts`, `report.ts`, `external-report.ts`, `packages/runner/src/benchmark/index.ts` (export `BenchmarkGaps`, `createGapTally`), and the runner's public index if the benchmark exports are re-exported there.
- Test: `gaps.test.ts`, plus the existing report tests for the markdown section (find with `command grep -rln "benchmarkToMarkdown\|externalBenchmarkToMarkdown" packages/runner/src`).
- Modify: `tools/bench/README.md` and `docs/benchmark-external.md` (one short paragraph on the gaps section each). Also update the docs site's benchmark page if it describes the report sections (`command grep -rln "byLayer\|by layer" apps/docs/content`).

**Interfaces:**

- ```ts
  export interface BenchmarkGapEntry {
    engine: string;
    reason: IncompletePageReason;
    ruleId?: string;
    pageViews: number;
  }
  export interface BenchmarkGaps {
    scans: number;
    scansPartial: number;
    pageViews: number;
    pageViewsWithGap: number;
    pageViewsPartial: number;
    entries: BenchmarkGapEntry[];
  }
  export function createGapTally(): {
    add(result: Pick<ScanResult, 'pages' | 'incompletePages'>): void;
    summary(): BenchmarkGaps;
  };
  ```
- An entry's `pageViews` counts distinct `(url, state, viewport)` for that `(engine, reason, ruleId)`. Entries from the same page view in two different scans count twice. Count the page views each scan reports; don't dedupe across scans.

- [ ] **Step 1: Write the failing tests** for `createGapTally`:
  - An empty tally gives all zeros and `entries: []`.
  - `pageViews` sums `states.length` and skips errored pages.
  - A page view with two entries counts once in `pageViewsWithGap`.
  - `ai` and `persona` entries (opt-in, via `familyOfEngine`) count toward `pageViewsWithGap` but not `pageViewsPartial` or `scansPartial`.
  - A default-engine entry makes the scan partial.
  - Entry rows are grouped and sorted as decision 54 says.
  - An absent `incompletePages` adds page views and a scan but no gaps.

  Add a markdown test for each report:
  - The section appears with the rate line and the table when `gaps` is set.
  - It's absent when `gaps` is unset.

- [ ] **Step 2: Implement** the tally and wire it into `runFixtureBenchmark` and `runExternalBenchmark`. Scoring must not change.
- [ ] **Step 3: Docs** as listed above.
- [ ] **Step 4:** Run the new and changed test files, typecheck and lint for `@clear-a11y/runner` and `bench`, and prettier. Then commit: `feat(runner): tally scan gaps in the benchmark`.

### Task 4: core wording (#80, decision 55) and final docs

**Files:**

- Modify: `packages/core/src/report.ts`, `packages/core/src/retest.ts` (+ its test), `packages/core/src/config.ts`, `packages/core/src/analytics.ts`, possibly `packages/browser/src/types.ts` and `packages/device/src/types.ts` comments.
- Regenerate: the generated config docs (`pnpm nx run docs:generate`; commit what it changes).
- Modify: `docs/adr/0026-run-analytics-v2.md`:
  - Add the #81 public API and behavior line: `collectClickCandidates` returns `listenersFailed`, `walkGap`/`reportWalkGap` replace `reportWalkCap` if that was exported publicly, `BenchmarkResult.gaps` and the external result's `gaps` are optional, and runs are `partial` more often.
  - Add decisions 52–55 to the decision list, wherever #74's 47–51 sit.
- Check `ENTERPRISE.md`, `apps/docs/content/guides/cli.md` and `apps/server/README.md` for sentences listing what makes a run partial. Add the early walk ends and the listener read where those lists name #74's read caps (`command grep -rn "maxClickCandidates" ENTERPRISE.md apps/docs/content apps/server/README.md docs`).

- [ ] **Step 1:** Update the retest test for the new `cap` string first, then the strings.
- [ ] **Step 2:** Regenerate the config docs, then run the core and docs typecheck and lint, and prettier.
- [ ] **Step 3:** Commit: `docs(core): describe read caps and default-engine gaps (#80)`.
