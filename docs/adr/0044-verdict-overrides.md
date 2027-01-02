# ADR 0044: Local rule overrides may lower a tier but never raise it

- Status: Proposed (changes the canonical JSON and the config schema; needs the maintainer's acceptance before any code lands)
- Date: 2027-01-01
- Issue: #117, step 1 of the Delivery list in [RFC 0005](../rfcs/0005-verdict-calibration.md)

## Context

Every finding has a tier (AGENTS.md principle 2). A `violation` is deterministic and allowed to fail CI; `likely` is a strong signal; `needs-review` is a question for a person. Today a team can't change how one rule behaves on its project. `ConfigSchema` (`packages/core/src/config.ts`) can only turn whole engines on or off (`engines.<name>`) and set `failOn`. So when a rule keeps asking the same pointless question on a team's site, their only choices are to switch off the whole engine or keep ignoring it. People who ignore questions also miss the real ones.

RFC 0005 (accepted 2027-01-01) adds `clear-a11y calibrate`, which reads a team's reviewer verdicts and suggests per-rule changes. Those suggestions need somewhere to go. This ADR records that place, how the scan applies it, and how every report shows it. It touches:

- the trust policy in AGENTS.md principle 2 and `enforceTierPolicy` in `packages/core/src/tiers.ts`;
- the canonical JSON, `ScanResult` and `ScanSummary` in `packages/core/src/report.ts`, a public API ([ADR 0001](0001-architecture.md));
- [ADR 0003](0003-engine-pass-records.md) and [ADR 0034](0034-settling-rules.md), whose `resolved` list is the pattern used here: nothing leaves the JSON silently;
- [ADR 0019](0019-human-verdict-layer.md), which keeps human verdicts out of findings. Overrides don't break that: no verdict changes a finding. A person edits committed config, and the engine's tier stays in the JSON;
- [ADR 0024](0024-external-benchmark.md), whose scores must stay engine output.

## Decision

1. **A new `rules` config section**, additive, default `{}`:

   ```ts
   rules: z.record(
     RuleIdSchema, // new in core: "engine/rule-name"; the runner warns about ids no engine has
     z.strictObject({
       enabled: z.boolean().optional(), // false: the rule is off for this project
       tier: z.enum(['likely', 'needs-review']).optional(), // a ceiling
       reason: z.string().min(1).max(500).optional(), // required when enabled is false or tier is set
       evidence: z
         .strictObject({
           confirmed: z.number().int().nonnegative(),
           rejected: z.number().int().nonnegative(),
           skipped: z.number().int().nonnegative(),
           sessions: z.number().int().nonnegative(),
           from: z.iso.date(),
           to: z.iso.date(),
         })
         .optional(), // written by calibrate; with no enabled or tier, only a confidence note
     }),
   ).default({});
   ```

   - `tier` is a **ceiling, never a floor**. A finding more severe than the ceiling is lowered to it; a finding already at or below it is left alone. `tier: 'violation'` can't be written, so the schema itself makes raising impossible.
   - `evidence` holds counts and dates only. Calibration notes are free text that may quote page content, so they never go into the config.
   - Like every config field, `rules` carries a `.describe()` text for the generated configuration reference.

2. **The runner applies overrides last**, after the tier policy (`applyTierPolicy`) and pass records (ADR 0003, ADR 0034). So `enforceTierPolicy` has already run, and an override only ever sees a tier it can lower. For each finding whose rule has an override:
   - **Lowered:** it stays in `findings` with its new tier. Its id and confidence don't change.
   - **Turned off:** it moves from `findings` to `overrides`.
   - A finding whose tier doesn't change isn't recorded.

3. **The canonical JSON records every change** (additive and optional, like `resolved`; `schemaVersion` stays 1):

   ```ts
   // ScanResult
   overrides?: {
     finding: Finding; // exactly as the engine reported it, original tier included
     action: 'off' | 'lowered';
     tier?: Tier; // the tier it was lowered to (only for 'lowered')
     reason: string; // from the config
   }[];
   // ScanSummary
   overridden?: number; // findings lowered or turned off
   ```

   `summary.total` and `byTier` count `findings` as they are after overrides. Omitted when no override touched a finding, and in older results. The Finding schema doesn't change.

4. **Reports show what the engine found and what the team changed.**
   - **HTML report:** next to a lowered finding's tier, in text: "Needs review (lowered from likely by local calibration: _reason_)". The summary gets a "Local rule overrides" section with each overridden rule, its reason and how many findings it touched. Findings from rules turned off go in a collapsed "Turned off by local config" section. Tiers stay text, never colour alone, and the new sections must pass the report's dogfood test with zero findings of any tier.
   - **SARIF:** a lowered result gets the lower level (`sarifLevel`: error, warning, note) and `properties.originalTier`. A result from a rule turned off is kept, with a `suppressions` entry (`kind: "external"`, the reason as `justification`). GitHub code scanning then hides it but keeps the record.
   - **Terminal:** the scan summary says, for example, "2 rules overridden locally, 9 findings affected (see the report)".

5. **CI and the benchmark.**
   - `--fail-on` and `failOn` (`shouldFail` in `apps/cli/src/program.ts`) use the tiers after overrides, because that's the team's decision. A `likely` rule lowered to `needs-review` no longer fails `--fail-on likely`.
   - `--no-overrides` runs with engine tiers only, for audits and for checking what an override hides.
   - The benchmark always scores engine tiers. Its runs take no user config, and if an `overrides` list is ever present, the scorer reads each finding's original tier from it.

6. **Lowering a `violation` rule by hand** (maintainer's decision, 2027-01-01). A person MAY lower or turn off a rule whose findings are `violation`s. The scan prints a warning naming each such rule on every run. "Such a rule" means either the rule's catalogue tier (`RuleMeta.tier`) is `violation`, or this run lowered or turned off at least one of its `violation` findings. So the warning shows even on a run where the rule found nothing. `clear-a11y calibrate` never suggests this: a rejected `violation` is a bug report (RFC 0005, hard rule 4).

7. **Hard rules**, which no config, flag or future change under this ADR may relax:
   - Nothing lets AI alone produce a `violation`. `enforceTierPolicy` is unchanged and runs before overrides.
   - Overrides never raise a tier. They can turn a rule off, lower it, or add a confidence note, nothing else.
   - Default tiers change only through fixtures and the benchmark, never through calibration data or config.

8. **Who builds what.**
   - **Orchestrator:** `RuleIdSchema`, the `rules` section, `ScanResult.overrides` and `ScanSummary.overridden` in core, with a test that `tier: 'violation'` is refused. Applying overrides in the runner, with a test that no tier is raised and every changed finding is in `overrides`. The runner option behind `--no-overrides`, the list of `violation`-rule warnings, and the benchmark scorer reading original tiers.
   - **Lane C:** the reporter (HTML, SARIF, terminal summary), the CLI's `--no-overrides` flag and printing the warnings, `clear-a11y calibrate` and its suggestions in `@clear-a11y/review`.

## Consequences

- A team can quiet one noisy rule without switching off its engine, and the change goes through their normal code review, because the config is committed.
- Anyone reading a report can see the engine's tier and the team's change side by side, and `--no-overrides` undoes them all for one run.
- Reports and CI gates now reflect the team's config, not only engine output. That narrows one sentence in ADR 0019's Consequences ("Reports, benchmarks and CI keep meaning what they meant: engine output"). Benchmarks still mean engine output, and the engine's tier is always in the JSON.
- Overrides can hide real barriers, and a team could use them to quiet CI instead of fixing things. The warning, the report sections and code review make that visible, not impossible.
- An older CLI ignores the `rules` key (`ConfigSchema` drops unknown keys), so it scans with engine tiers: the stricter direction.
- `ScanResult` gains an optional field: call it out in the changelog. Once accepted, add "local config may lower or turn off a rule, never raise one" to AGENTS.md principle 2.
- Calibration answers gain an optional `engineTier` (in `@clear-a11y/review`; the format stays version 1), so tuning never mistakes its own earlier change for the engine's output.
- The HTML report doesn't show `resolved` findings today, so the collapsed "Turned off by local config" section is new UI, not a reuse.

## Open questions for the maintainer

1. **Diffs and retests.** A finding from a rule turned off leaves `findings`. Should diffs (ADR 0006), retests (ADR 0016) and run analytics' fixed counts treat a finding in `overrides` as still present? Recommendation: yes. Otherwise turning a rule off reads as "fixed".
2. **Analytics** (ADR 0026). Should run events count tiers before or after overrides? Before keeps organisation dashboards comparable across teams; after matches what the team sees. Recommendation: before, with `overridden` as its own count.
3. **Evidence in the report.** The HTML report is built from the JSON alone, and `overrides` carries each reason but not the config's `evidence` or confidence notes. Should `ScanResult` also carry the applied `rules` entries (counts and dates only), or should the report show reasons and counts only? Recommendation: reasons and counts only in this version; `calibrate` shows the evidence.
4. **Per-page scope** (for example `match: ["/legacy/**"]`). Recommendation: not in this version. One config per project is simpler to audit.
5. **Expiry.** Should an override carry a review date, after which the scan warns? Recommendation: not yet. Revisit after teams have used it.

## Alternatives considered

- **Apply calibration automatically:** rejected. A silent change to what fails CI is the trust problem this project exists to avoid.
- **Let `tier` accept `violation`:** rejected. Config can't make a check deterministic, and it would let an AI finding become a `violation` by the back door. Teams that want CI to fail on `likely` findings already have `--fail-on likely`.
- **Delete turned-off findings from the JSON:** rejected. It makes the decision unauditable, as ADR 0003 argued for `resolved`.
- **A per-rule `failOn` instead of a ceiling:** rejected. It quiets CI but not the review queue.
- **A separate overrides file:** rejected. The committed config is where teams already review changes.
- **Forbid lowering `violation` rules entirely:** rejected by the maintainer on 2027-01-01. Teams that couldn't would switch the tool off instead. The warning on every run keeps it visible.
