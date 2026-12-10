# Run analytics follow-ups 3 (#74) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Report the last gaps that can make a finding look fixed: AI judge page-read limits, native per-screen gaps, and the read caps of the default engines.

**Architecture:**

- Engines report gaps through the existing hooks: `PageContext.reportIncomplete` and the judges' `capped()`.
- Native engines get the same hook on `ScreenContext`, and the app scan records it with the rule `runEngine` already uses.
- Core's matching (`stopCoversFinding`), diffs, retests, run events and page hashes need no changes. They already read `incompletePages`.

**Tech Stack:** TypeScript strict ESM, zod 4, Vitest, Nx + pnpm.

## Global Constraints

- Follows ADR 0026 and the earlier plans (decisions 1–46). This plan adds decisions 47–52.
- Principle: a run may only mark a finding fixed by its absence if it really looked for it. When in doubt, claim less.
- **No changes to `packages/core`.** #65 and #66 are changing core in parallel. `IncompletePage` already has `reason: 'time-budget' | 'cap' | 'incomplete'` and an optional `ruleId`, which is all this plan needs. Also no change to `RunEventSchema`, the Finding schema or the server database.
- Reports written before this change must still parse: new fields are optional.
- No error copying: a `ScanError` stays one entry.
- Tests: write them; CI runs them. At the end of each task, run `pnpm nx run-many -t typecheck lint -p <touched projects> --outputStyle=static` once, and prettier on the changed files. You may run the task's own new or changed unit test files (`pnpm exec vitest run <file>` from the project folder, or `rtk proxy pnpm ...` for raw output).
- Conventional commits: `git commit -s`, ending with the trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit to `main`. Never `git add` `.superpowers/`.
- Module boundaries:
  - Engines never import other engines.
  - `device` holds `ScreenContext`; `browser` holds `PageContext`.
  - Recording logic lives in `runner`.
- Docs change in the same task as the code: ADR 0026, the package READMEs and any config option descriptions. If you change a config option's `.describe(...)` text, regenerate the generated config docs (see `apps/docs`; `docs:build` fails on drift).
- Use `command grep`, never bare `grep`. In zsh, don't use `--include=*.ts` globs.

## Decisions

47. **AI judge page reads report their limit.**
    - These judges read the page with a fixed limit before `ai.maxCandidatesPerJudge` applies:
      - link-purpose: 500 links
      - label-in-name: 200 controls
      - descriptive-headings-labels: 300 headings and labels
      - focus-order: `MAX_STOPS` (40) stops
    - When a read fills its limit (`length >= limit`; a full read counts, as in alt-text-set's `pickSetImages`), `select` calls `capped?.()`. focus-order calls it when the sequential order had more than `MAX_STOPS` stops.
    - The engine already turns `capped()` into `reportIncomplete('cap', { ruleId: 'ai/<judgeId>' })` and marks the `ai` family incomplete. By decision 46, that costs nothing outside the family.
48. **`ScreenContext.reportIncomplete`.**
    - `ScreenContext` (`@clear-a11y/device`) gains `reportIncomplete?: (reason: IncompletePageReason, options?: { ruleId?: string }) => void`. It has the same contract as `PageContext.reportIncomplete`.
    - The app scan (`packages/runner/src/app/scan-app.ts`, `runNativeEngine`) records each call as an `IncompletePage`:
      - `{ url: capture.url, state, viewport: capture.device, engine: engine.name, reason, ruleId? }`
      - One entry per key, and a repeat keeps the more informative reason (`incomplete` > `time-budget` > `cap`).
      - An empty `ruleId` means an engine-wide entry.
      - Calls after the engine settled are ignored.
    - Extract that logic from `runEngine` into one shared runner helper, so web and app scans can't drift. A suggested name is `createIncompleteRecorder` in `packages/runner/src/incomplete-recorder.ts`.
    - `finish` passes the entries to `toScanResult` as `incompletePages`. It calls `incompleteFamiliesOf(engines, { errors: [], incompletePages })`, keeping the decision 46 invariant: the family of every entry's engine is in `incompleteFamilies`.
    - App retests already call `retestEngineFacts(f, ran, result)`, so a covered finding becomes `not-verifiable`. Add a test.
49. **Native AI per-screen gaps.**
    - `createNativeAiEngine` (`packages/ai/src/lib/native/engine.ts`) calls `ctx.reportIncomplete?.(...)` wherever it sets `incomplete = true`:
      - `time-budget` when the deadline left a candidate unsent or cut its request.
      - `cap` with `ruleId` `ai/native-label-quality` when `ai.maxCallsPerPage` cut the candidates on this screen. Check the rule id the engine's findings actually carry.
      - `incomplete` otherwise: `ai.maxCallsPerScan`, a failed request, candidate selection throwing, or the engine disabled after a fatal provider error.
    - Gaps tied to the judge carry its rule id. The disabled-engine gap and the scan call cap carry none, so they cover every finding of the engine on the screen.
50. **Native keyboard walk cap.**
    - `KeyboardWalk` (`@clear-a11y/device`) gains `truncated?: true`. `walkKeyboard` sets it when the loop used all `maxTabStops` presses without cycling back to the first control or getting stuck.
    - engine-native (`packages/engines/native`) calls `ctx.reportIncomplete?.('cap', { ruleId })` once for each rule that reads `capture.keyboard`, when `capture.keyboard?.truncated`.
    - engine-native is a default engine, so the app run becomes `partial` and the screen loses its page hash. Raising `native.maxTabStops` trades that back.
51. **Default-engine read caps report `cap`.** Decision 26 is revised.
    - **Read caps** are meant to cover the whole page and are rarely reached. Reaching one reports `cap` once per page view.
      - `keyboard.maxStops` (150): the focus walk ended because it reached the limit (`walk.end === 'max'`). The entry is engine-wide, because every walk-based check reads the walk.
      - `at.virtualMaxStops` (1,500): `reading.truncated`. Report one entry per rule id that `virtualFindings` can produce, not engine-wide, because the probe checks don't read the virtual reading.
      - `voice.maxControls` (300): the control collection stopped at the limit. Have `collect` return a `truncated` flag. Report one entry per rule that reads the collected controls, or engine-wide if every voice rule reads them.
    - **Sampling caps** stay unreported. They cap expensive work on purpose and are reached on most pages, so reporting them would make nearly every run partial and the `partial` flag meaningless. Document them as a known limit in ADR 0026.
      - `keyboard.focusVisibleMaxStops`
      - `widgets.maxPerKind`
      - `states.maxStates` and `states.maxCandidates`
      - `at.probeButtons`
      - `voice.maxClickables`
      - visual's fixed text and control reads (400 and 200)
      - native `maxScreens`, `maxTaps` and the TalkBack confirmation read
    - Cost: a page view that reaches a read cap is `partial` and loses its page hash, as with `keyboard.maxFindingsPerRule`. Raising the option trades that back. The option descriptions say so.
52. **Nothing else changes.**
    - Playwright already carries `incompletePages`.
    - The extension's solo scan runs only axe.
    - Core's `stopCoversFinding` already matches entries by engine, family and rule id.

## Task 1: AI judge page-read limits (decision 47)

**Files:**

- Modify `packages/ai/src/lib/judges/link-purpose.ts`, `label-in-name.ts`, `descriptive-headings-labels.ts` and `focus-order.ts`.
  - Name the read limit as an exported constant where it is an inline number.
  - Call `capped?.()` as in decision 47.
  - Most judges read the page in `page.evaluate` and then filter. Compare the raw read's length with the limit, not the filtered list.
- Tests: add cases to each judge's existing test file. If a judge's selection is pure, test the pure part. Otherwise follow how `alt-text-set.test.ts` tests `pickSetImages`, and extract a small pure helper if needed.
- Docs:
  - ADR 0026: remove the "Known limits: the in-page reads…" sentence from decision 42's paragraph and add a short #74 paragraph for decision 47.
  - `packages/ai/README.md`: the cap notes.

**Tests to write:**

- For each of the four judges:
  - a read that fills the limit calls `capped` exactly once
  - a read below the limit doesn't call it
- focus-order: 41 sequential stops call `capped`; 40 don't.

Commit scope: `ai`.

## Task 2: Native per-screen gap hook and native AI gaps (decisions 48–49)

**Files:**

- Modify `packages/device/src/types.ts`: `ScreenContext.reportIncomplete`, with a doc comment mirroring `PageContext.reportIncomplete` in `packages/browser/src/types.ts`. Import `IncompletePageReason` from `@clear-a11y/core`, which is a reading change, not a core change.
- Create `packages/runner/src/incomplete-recorder.ts`, extracted from `runEngine` in `packages/runner/src/run-engine.ts`, and use it from both `run-engine.ts` and `app/scan-app.ts`. Keep `runEngine`'s behavior identical; its existing tests must still pass unchanged.
- Modify `packages/runner/src/app/scan-app.ts`: wire the recorder, pass `incompletePages` to `toScanResult`, and update the families call.
- Modify `packages/ai/src/lib/native/engine.ts`: per-screen reports (decision 49).
- Tests:
  - A recorder unit test: key, rank, empty rule id, late calls.
  - `scan-app` tests with fake engines: an engine that reports gets an `incompletePages` entry on its screen, and `incompleteFamilies` includes `ai` for an `ai-native-label-quality` entry. Use the existing scan-app test file and its fakes.
  - Native AI engine tests: one per reason (budget, call cap per page, scan cap, failed request, selection throwing, disabled).
  - An app retest test: a previous finding covered by an `incompletePages` entry in the retest scan is `not-verifiable`. Find where app retests are tested in `packages/runner/src/retest/`.
- Docs:
  - ADR 0026: decisions 48–49. Replace "Native app engines have no time budgets" and "The native AI engine has no `PageContext` and is unchanged" with the new behavior.
  - The READMEs of `packages/device` and `packages/ai` if they describe `ScreenContext` or native gaps.

Commit scopes: `device`, `runner`, `ai`.

## Task 3: Native keyboard walk cap (decision 50)

**Files:**

- Modify `packages/device/src/types.ts`: `KeyboardWalk.truncated?: true`, documented.
- Modify `packages/device/src/lib/capture.ts`: in `walkKeyboard`, set `truncated: true` when the `for` loop finishes all `maxTabStops` presses. Don't set it on the `cycled` return or the stuck `break`.
- Modify the engine-native code in `packages/engines/native/src` that reads `capture.keyboard`: report `cap` per rule id that reads it. Find them by searching for `keyboard`.
- Tests:
  - `walkKeyboard` with a fake session: `truncated` is set after `maxTabStops` presses, and unset when the walk cycles or gets stuck. Use the existing capture tests' fake session.
  - engine-native: a capture with a truncated walk reports `cap` for each keyboard rule; an untruncated walk reports nothing.
- Docs: ADR 0026 decision 50; the `native.maxTabStops` description in `packages/core/src/config.ts` is core, so **don't edit it**. Put the cost note in the native engine README and the ADR, and mention in the task report that the core description should get a note once #65 lands.

Commit scopes: `device`, `engine-native`.

## Task 4: Default-engine read caps (decision 51)

**Files:**

- Keyboard:
  - `packages/engines/keyboard/src/lib/engine.ts`: after `walkFocus`, `if (walk.end === 'max') ctx.reportIncomplete?.('cap')`.
  - `options.ts`: the `maxStops` description gains the cost note.
- AT: `packages/engines/at/src/lib/virtual-checks.ts`: when `reading.truncated`, report `cap` once per virtual rule id. Export the list of rule ids `virtualFindings` can produce from the same module. Update the `virtualMaxStops` description in `config.ts`.
- Voice: `packages/engines/voice/src/lib/collect.ts` returns whether `maxControls` stopped the collection. `engine.ts` reports `cap` as in decision 51. Update the `maxControls` description in `config.ts`.
- If you change any option description, regenerate the generated config docs.
- Tests:
  - keyboard: a walk that ends `max` reports one engine-wide `cap`; a walk that ends `wrapped` reports nothing. Use the engine's test fakes, or a pure helper if `runKeyboard` is hard to fake.
  - at: a truncated reading reports `cap` for each virtual rule id; an untruncated one reports nothing.
  - voice: collection at the limit sets `truncated`, and the engine reports.
- Docs:
  - ADR 0026: decision 51. Revise decision 26's "Volume caps" bullet and the #64 sentence "Exploration caps … stay unreported" to the read-versus-sampling split, listing the sampling caps as a known limit.
  - `ENTERPRISE.md`, the CLI guide (`apps/docs/content/guides/cli.md`) and `apps/server/README.md`: wherever they say volume or exploration caps aren't reported.
  - The keyboard, at and voice READMEs.

Commit scopes: `engine-keyboard`, `engine-at`, `engine-voice`, `docs`.
