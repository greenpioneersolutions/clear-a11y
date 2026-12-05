# ADR 0006: Comparing runs (new, fixed, recurring)

- Status: Accepted
- Date: 2026-12-04

## Context

Clear A11Y is moving from "run a scan when someone remembers" to continuous checks: a watch mode that re-scans the routes a developer just changed, scheduled scans of a staging site, and agents that re-scan after a fix. All three need the same answer: what changed since the last run?

Finding ids are already stable hashes of rule, selector, page URL, state and viewport (`findingId` in `@clear-a11y/core`), so two `ScanResult`s can be matched by id. The hard part is the absence of a finding. In a watch re-scan only the affected routes are scanned again; a scheduled crawl may reach fewer pages than last time; a page can time out; an engine can fail on one page. In all of those cases a finding disappears without anyone fixing it. Calling it "fixed" would break AGENTS.md principle 2 (protect trust).

## Decision

`@clear-a11y/core` exports `diffScans(baseline | undefined, current): RunDiff`, a pure function, and `RunDiffSchema` (zod) for its output:

```ts
interface RunDiff {
  schemaVersion: 1;
  baseline?: { startedAt: string; finishedAt: string; targets: string[] }; // absent on a first run
  current: { startedAt: string; finishedAt: string; targets: string[] };
  new: Finding[]; // in current only
  fixed: Finding[]; // in baseline only, and current re-checked the same place
  recurring: Finding[]; // in both (current's copy)
  unverified: Finding[]; // in baseline only, but current did not re-check the same place
  summary: {
    new: number;
    fixed: number;
    recurring: number;
    unverified: number;
    newByTier: TierCounts;
    fixedByTier: TierCounts;
  };
}
```

A missing finding is `fixed` only when `coversFinding(current, f)` holds: the current run scanned `f.page.url` at `f.page.viewport` without a page error, its `states` include `f.page.state`, and there is no `ScanError` from `f.engine` for that page, state and viewport. Otherwise it is `unverified`. Duplicate ids inside one result count once. Each list is sorted by tier, then page, selector and rule.

The pure function lives in `core` because every shell needs it and it has no browser or AI dependency. `@clear-a11y/reporter` adds `diffToText` for terminals (headline, then new and fixed findings, optional ANSI colours). The CLI gains `clear-a11y diff <baseline> <current>` with `--json`, `--show-recurring`, `--max` and `--fail-on <tier>`, which fails only on **new** findings.

## Consequences

- Watch mode, scheduled scans and the server's `latest-diff` endpoint reuse one definition of new, fixed and recurring.
- `RunDiff` is a new public type in `@clear-a11y/core`. The Finding schema and `ScanResult` do not change.
- Because ids include the selector, a refactor that changes a selector shows up as one fixed and one new finding. That is true of ids already (SARIF fingerprints, needs-review answers) and is left as is.
- A finding that is `unverified` in one diff simply drops out of the next one, because the next baseline no longer contains it. We accept that: we never claimed it was fixed.

## Alternatives considered

- **Every missing finding is fixed.** Simple, and wrong for partial re-scans: watch mode would report every finding on routes it did not re-scan as fixed.
- **Compare only pages present in both runs, drop the rest silently.** Hides the fact that some earlier findings were not re-checked. Reporting the count is more honest.
- **Match by rule and selector without the page.** Would merge the same barrier on different pages and hide regressions on a second page.
- **Put the diff in `runner`.** The server's API and the reporter would then need `runner` (and Playwright) just to compare two JSON files.
