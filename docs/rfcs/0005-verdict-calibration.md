# RFC 0005: Reviewer verdicts tune tiers locally, and fewer needs-review questions

- Status: Accepted (2027-01-01)
- Author(s): Clear A11Y maintainers
- Date: 2027-01-01
- Issue: #117

## Summary

Every time a tester agrees or disagrees with a finding, in guided review or in the desktop app, Clear A11Y saves that answer as calibration data. Nothing reads it back yet. This RFC closes that loop, on the team's own machine:

- **Part A.** A new command, `clear-a11y calibrate`, reads a team's calibration data and shows, per rule, how often their reviewers agreed with Clear A11Y. When there are enough answers, it suggests a change to the team's config, such as "turn this rule off" or "lower this rule to `needs-review`". A person reads the suggestion and applies it. Nothing changes on its own.
- **Part B.** Sharing verdicts with the maintainers ("verdict packs") is deferred to a later decision, for privacy reasons.
- **Part C.** The biggest sources of pointless `needs-review` questions on pages that are fine get fixed in the engines, each as its own issue with a fixture and the benchmark.
- **Part D.** We measure how long a tester spends per item, per rule, and run one real session to get the first real number.

This changes trust policy (what may lower a tier). The maintainer accepted it on 2027-01-01, including the answer to the first open question: a person may lower or turn off a `violation` rule by hand, with a warning on every run.

## Hard rules

These hold for everything in this RFC. They are not up for tuning.

1. **Nothing lets AI alone produce a `violation`.** Calibration changes nothing about `enforceTierPolicy` in core or AGENTS.md principle 2.
2. **Local overrides can never raise a rule to `violation`.** In this version they can only do three things: turn a rule off, lower its tier, or show a confidence note. The config schema makes raising impossible: the only tiers it accepts are `likely` and `needs-review`, and they work as a ceiling, never a floor. Why:
   - A `violation` fails CI. It promises the check is deterministic and right at least 95% of the time. A team's config can't make a check deterministic; only code and fixtures can.
   - Raising an AI finding to `violation` through config would break rule 1 by the back door.
   - A team that wants CI to fail on `likely` findings already has `--fail-on likely`. Per-rule raising adds risk and little else.
3. **Verdict data never promotes a finding to `violation`.** If a `likely` rule is confirmed nearly every time and the rule is deterministic, that's a reason to open an issue proposing a default change, with fixtures and the benchmark. Calibration only shows the agreement rate.
4. **A rejected `violation` is a bug report, not a tuning signal.** It means a deterministic check was wrong. `clear-a11y calibrate` never suggests lowering or turning off a rule because its `violation`s were rejected. It lists them as possible bugs and points to the false-positive issue form, which asks for a minimal reproduction that becomes a fixture.
5. **Default tiers change only through fixtures and the benchmark.** Never straight from calibration data, ours or anyone's.
6. **Calibration data stays on the user's machine** unless they explicitly share it. `calibrate` makes no network calls.

## Motivation

- **Verdicts are collected but never used.** Each answer is stored in the `clear-a11y-calibration` version 1 format ([`packages/review/src/lib/calibration.ts`](../../packages/review/src/lib/calibration.ts)): rule, engine, WCAG criteria, tier at the time, confidence, answer and verdict, an optional note and a timestamp. It's written by the desktop app (SQLite table `calibration_answers`, [`apps/desktop/src/main/calibration.ts`](../../apps/desktop/src/main/calibration.ts)) and by `clear-a11y review` (`calibration.json`). Nothing reads it. ROADMAP v0.2 lists "reading calibration data back to tune tiers" as not started.
- **Too many questions on pages that are fine.** On the external benchmark's 340 pages that should be clean, Clear A11Y reports 119 findings: 99 `needs-review`, 16 `likely` and 4 `violation`. "Testers confirm, they don't hunt" only works if the review queue is mostly real problems. People who see too many pointless questions stop reading them, and then the real ones get ignored too.

  | Rule                            | Findings | Pages | What's going on                                                                |
  | ------------------------------- | -------- | ----- | ------------------------------------------------------------------------------ |
  | `static/color-contrast`         | 53       | 5     | Table cells and text blocks where axe and our pixel pass can't settle contrast |
  | `static/frame-title-unique`     | 14       | 7     | Two frames share a title on purpose because they show the same content         |
  | `at/media-alternative-missing`  | 11       | 10    | Media that has an alternative; we can't tell whether it's complete             |
  | `at/motion-actuation`           | 7        | 7     | The same pattern on motion examples                                            |
  | `visual/motion-without-pause`   | 5        | 5     | `likely`                                                                       |
  | `keyboard/focus-order-backward` | 4        | 4     | `likely`: always the main navigation link for the current page                 |
  | `static/bypass`                 | 4        | 4     | Pages that do have a way to skip                                               |

- **Nobody has measured tester time.** The vision page's "time spent hunting vs judging" bars are marked as not measured.

## Detailed design

### What exists today

- **Config has no per-rule settings.** `ConfigSchema` in [`packages/core/src/config.ts`](../../packages/core/src/config.ts) has no `rules` key, and no tier override of any kind. What it has:
  - `engines.<name>`: turn a whole engine on or off;
  - `failOn`: the lowest tier that fails the command (default `violation`), same as `--fail-on`;
  - loose per-engine option sections (`static`, `keyboard`, ...) that each engine validates itself.

  engine-static also turns off some axe rules in code (`AXE_DISABLED_RULES`), which users can't change. So per-rule overrides need a core change.

- **Guided review already records time per item.** Each verdict has `timeSpentMs` (ADR 0019), and the audit report shows total review time and the average per item. Calibration answers don't carry the time, and the desktop app's Review questions view doesn't record it.
- **Passes can already settle questions.** ADR 0003 lets a deterministic engine's verified pass drop another engine's `needs-review` finding on the same element. Part C reuses it.

### Part A: `clear-a11y calibrate`

```
clear-a11y calibrate [calibration.json ...] [--desktop-db [path]] [--since <date>] [--json] [--patch <file>]
```

**Inputs.**

- Any number of calibration exports: `calibration.json` from a `clear-a11y review` folder, or an export from the desktop app. Each is validated with `CalibrationExportSchema`; a file that doesn't parse is reported and skipped.
- `--desktop-db` reads the desktop app's `clear-a11y.db` (its default location on each OS, or a given path), opened read-only.
- `--since` leaves out older answers, for example from before a rule was fixed.

**Counting.** Answers are counted per rule and per tier at the time:

- The same finding answered more than once counts once, with the newest answer.
- Answers copied from a group decision (`appliedFromGroup`) count **once per group decision**, not once per instance. Otherwise one answer on a header repeated on 23 pages would count as 23 votes.
- Carried verdicts are already left out of exports (ADR 0019, #178).
- `skipped` is shown but isn't a vote either way.

**The report.** One row per rule and tier, in the terminal (a plain table, no colour needed to read it) or as JSON with `--json`:

| Rule            | Tier at the time | Confirmed | Rejected | Skipped | Sessions | Confidence range | Suggestion                |
| --------------- | ---------------- | --------- | -------- | ------- | -------- | ---------------- | ------------------------- |
| `static/bypass` | needs-review     | 0         | 24       | 3       | 4        | 0–14% confirmed  | Turn off for this project |
| `visual/...`    | likely           | 30        | 1        | 0       | 5        | 84–99% confirmed | Confidence note           |

Rejected `violation`s get their own section, "Possible bugs", with the rule, the count and the finding ids, and a link to the false-positive issue form. No suggestion.

**When it suggests anything.** A suggestion needs at least **20 decided answers** (confirmed plus rejected) for that rule and tier, from at least **3 different sessions or scans**. Below that, the row says "not enough answers yet".

Then it uses a **95% Wilson interval** on the share of answers that were "confirmed". In plain words: from the answers you have, it works out a range that the true agreement rate almost certainly sits in. With few answers the range is wide, so it waits. With many it's narrow, so it can be sure. Raw percentages would say "turn it off" after 2 rejections out of 2; the range says "you don't know yet".

| If the whole range is... | and the tier is            | Suggestion                                                                                  |
| ------------------------ | -------------------------- | ------------------------------------------------------------------------------------------- |
| under 20% confirmed      | `likely` or `needs-review` | Turn the rule off for this project, with how many confirmed problems it found next to it    |
| under 50% confirmed      | `likely`                   | Lower the rule to `needs-review`                                                            |
| over 80% confirmed       | `likely` or `needs-review` | Add a confidence note. For a deterministic rule, also "consider proposing a default change" |
| anything                 | `violation`                | Nothing: rejected ones go to "Possible bugs"                                                |

The first row that fits wins.

Examples: 0 confirmed out of 20 gives a range of 0–16%, so "turn off". 2 out of 20 gives 3–30%, so "lower to `needs-review`" for a `likely` rule but not "turn off". 30 out of 31 gives 84–99%, so a confidence note.

**Suggestions are a config diff a person applies.** `calibrate` prints the suggested `rules` block as a unified diff against the project's `clear-a11y.config.json`. `--patch <file>` saves that diff for `git apply`. It never edits the config itself. Because the config is committed, the change goes through the team's normal code review.

**Where the logic lives.** The counting, the Wilson interval and the suggestions are pure functions in `@clear-a11y/review` (`type:feature`): `summarizeCalibration(answers)` and `suggestOverrides(summary, config)`. The CLI reads files and prints; the desktop app can show the same summary later. Only rule ids that `allRules()` knows become suggestions.

### Where overrides live: a new `rules` config section

This needs a change to `packages/core`, which the orchestrator lands, and a new ADR (ADR 0044, written as Proposed once this RFC is accepted). The Finding schema does not change.

**Config** (`ConfigSchema`, additive):

```ts
rules: z.record(
  RuleIdSchema, // "engine/rule-name"; the runner warns about ids no engine has
  z.strictObject({
    enabled: z.boolean().optional(), // false: the rule is off for this project
    tier: z.enum(['likely', 'needs-review']).optional(), // a ceiling: more severe findings are lowered to it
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
      .optional(), // written by calibrate; with no enabled or tier, it's only a confidence note
  }),
).default({});
```

- There is no way to write `tier: 'violation'`, so the schema enforces hard rule 2.
- `tier` is a ceiling. A rule whose findings are `needs-review` and whose override says `likely` stays `needs-review`.
- `evidence` holds counts and dates only. Calibration notes are free text and may quote page content, so they are never copied into the config.

**Scan result** (`ScanResult`, additive, optional, like ADR 0003's `resolved`):

```ts
overrides?: {
  finding: Finding; // the finding exactly as the engine reported it
  action: 'off' | 'lowered';
  tier?: Tier; // the tier it was lowered to
  reason: string;
}[];
```

plus `ScanSummary.overridden?: number`. The runner applies overrides last, after the tier policy and pass records:

- A lowered finding stays in `findings` with its new tier, and its original is in `overrides`.
- A finding from a rule turned off moves from `findings` to `overrides`. Nothing disappears from the JSON.

### How overrides show in reports

Trust has to be auditable: anyone reading a report can see what the engine found and what the team changed.

- **HTML report:** a lowered finding says, in text next to its tier, "Needs review (lowered from likely by local calibration: _reason_)". The summary has a "Local rule overrides" section listing each override, its reason, its evidence and how many findings it touched. Findings from rules turned off are in a collapsed "Turned off by local config" section, the way resolved findings are shown today.
- **SARIF:** lowered results get the lower level and `properties.originalTier`. Results from rules turned off are kept with a SARIF `suppressions` entry (`kind: "external"`, the reason as `justification`), so GitHub code scanning hides them but keeps the record.
- **Terminal:** the scan summary says "2 rules overridden locally, 9 findings affected (see the report)".

**CI and `--fail-on`.** The gate uses the tier after overrides, because that's the team's decision. So:

- A `likely` rule lowered to `needs-review` no longer fails `--fail-on likely`.
- If a local override lowers or turns off a rule whose findings were `violation`s, the scan prints a warning naming it on every run. `calibrate` never suggests that (hard rule 4), but a person can still write it by hand (decided 2027-01-01; see Unresolved questions).
- `--no-overrides` runs with engine tiers only, for audits and for checking what an override hides.
- The benchmark always scores engine tiers. Its runs take no user config, and the scorer reads the original tier from `overrides` if one is ever present.

**Calibration after overrides.** When a tester answers a lowered finding, the answer records the tier they saw in `tierAtTime` and the engine's tier in a new optional `engineTier` field (in `@clear-a11y/review`; the format stays version 1). Tuning then never mistakes its own earlier change for the engine's output.

### Part B: verdict packs, deferred

A "verdict pack" would be a sanitized file a team chooses to send to the maintainers: rule ids, tiers, confidence and answers, with no URLs, selectors or page text. **We recommend deferring it to a later decision**, after Part A ships and shows whether local data is useful at all. The privacy risk is larger than "no URLs" suggests:

- **Finding ids and group keys are hashes of the rule, selector and state.** Anyone can hash the selectors of a known public site and check for matches, which reveals the site. A pack would have to drop them, and `scanId` (often a folder name) too.
- **Notes are free text** and often quote the page.
- **Rare rules, exact timestamps and app versions can still identify a team**, for example a review that lines up with a public site launch.
- **Little value for the risk.** Per-team samples are small and biased by what each team scans. Default changes need a fixture anyway.

Until then, the path that actually changes defaults stays open: a false-positive or missed-issue report with a minimal reproduction, which becomes a fixture.

### Part C: noise fixes in the engines

These are engine and runner changes owned by the orchestrator, not built under this RFC. Each becomes its own issue and pull request, with a correct-pattern fixture that reproduces the noise, then the fix, then the seeded and external benchmarks.

1. **`static/color-contrast` in table cells and text blocks (53).** Extend engine-visual's pixel pass to settle text over solid backgrounds inside table cells, and record a pass (ADR 0003). Whatever is left: group unresolved contrast questions by component or style with an instance key (#177), so one answer covers every cell with that style.
2. **`static/frame-title-unique` (14).** Frames that share a title and the same `src` show the same content. Stop asking.
3. **`static/bypass` on pages with a working skip link (4).** When engine-keyboard has verified a skip link, it records a pass for 2.4.1 and axe's question is settled (ADR 0003).
4. **`keyboard/focus-order-backward` on the current page's navigation link (4).** Investigate first: likely `aria-current` or the page's own link being skipped. It's `likely`, so it must not stay noisy.
5. **`at/media-alternative-missing` (11) and `at/motion-actuation` (7).** Investigate whether to ask once per page, as the image-of-text gallery does.
6. **`visual/motion-without-pause` (5, `likely`).** Investigate.

GDS's false `violation`s (precision 93.4%, target 95%) are bugs under hard rule 4, tracked with #116, not here.

### Part D: time per item

- Calibration answers gain an optional `timeSpentMs`, copied from the verdict (the format stays version 1; older files still parse). The desktop app's Review questions view records the time each question was on screen too.
- `calibrate` and the audit report show the **median time per item, per rule**. The median, not the average, so one item left open over lunch doesn't skew it. Group and carried verdicts are left out, as the audit report already does.
- **One real session.** A tester who isn't a maintainer reviews a real site, with the site owner's permission, for at least an hour. We publish items per hour, the share confirmed vs rejected, and the median time per rule, with no URLs or page content, on the docs site's benchmark page. The vision page's bars stay marked "not measured" until then.

### Projects touched

| Project                | Tags           | Change                                                                                                    |
| ---------------------- | -------------- | --------------------------------------------------------------------------------------------------------- |
| `@clear-a11y/core`     | `type:util`    | `rules` config section, `ScanResult.overrides`, `ScanSummary.overridden` (ADR 0044, orchestrator)         |
| `@clear-a11y/runner`   | `type:feature` | Applies overrides last; `--no-overrides` (orchestrator)                                                   |
| `@clear-a11y/review`   | `type:feature` | `summarizeCalibration`, `suggestOverrides`, optional `engineTier` and `timeSpentMs`, median time per rule |
| `@clear-a11y/reporter` | `type:feature` | Overrides in HTML, SARIF and the summary                                                                  |
| `cli`                  | `type:app`     | `clear-a11y calibrate`, `--no-overrides`. Thin: reads files, calls `review`, prints                       |
| `desktop`              | `type:app`     | Records time in Review questions; a calibration view later                                                |

No engine imports another. No new packages. Nothing in this RFC uses AI.

## Measurement

- **Part A and overrides:**
  - unit tests for the Wilson interval, the minimum sample, counting group decisions once, the newest answer winning, and "never a suggestion for a `violation`";
  - a core test that `tier: 'violation'` is refused by the schema;
  - a runner test that an override never raises a tier, and that every lowered or turned-off finding is in `overrides`;
  - `bench:run`: no change in recall or precision, because the benchmark ignores overrides.
- **Part C:** each fix records its benchmark delta. Target: halve `needs-review` findings on the 340 passing external pages (99 to 50 or fewer), with no matched id lost on any suite and `violation` precision unchanged.
- **Part D:** one published session, as above.
- **Did it work?** A team can see, per rule, how often their reviewers agree with Clear A11Y.

## Security and privacy

- **Local only.** `calibrate` reads local files and the desktop database, read-only, and makes no network calls. Part B is deferred.
- **Calibration files are untrusted input.** Someone could hand you a crafted export that suggests turning rules off. Files are validated with the schema and a size cap; only known rule ids become suggestions; terminal output strips control characters; every suggestion names the files its answers came from; and a person reviews the diff before applying it.
- **Notes never leave the calibration data.** They aren't copied into config, reports or the JSON output.
- **Overrides are visible.** They're committed config, go through code review, and show in every report, so a rule can't be silenced quietly.
- **The benchmark and published numbers** always use engine tiers.

## Accessibility of anything we ship

- `calibrate` is terminal text: a plain table readable by a screen reader, with no meaning carried by colour, and `--json` for other tools.
- The HTML report's new sections and the "lowered by local calibration" text must pass Clear A11Y with zero findings of any tier in the existing report dogfood test, in light and dark, at desktop and 320 CSS px. Tiers stay text, never colour alone.
- A later desktop calibration view is dogfooded like the rest of the desktop renderer: zero findings of any tier.

## Drawbacks

- **Overrides can hide real barriers.** A team that turns off a `needs-review` rule will miss the few real problems it catches. The suggestion says how many, and `--no-overrides` shows them, but it's still a trade.
- **Teams could use overrides to quiet CI** rather than fix things. The warning, the report sections and code review make it visible, not impossible.
- **Another config surface** and an addition to `ScanResult`, a public API.
- **Small samples.** Many teams won't reach 20 answers per rule, so they'll see "not enough answers yet" for a while.

## Alternatives

- **Apply tuning automatically.** Rejected: a silent change to what fails CI is exactly the trust problem this project exists to avoid.
- **Adjust each finding's confidence from verdicts inside the engine.** Rejected: it mixes human judgment into the engine's certainty, which ADR 0019 keeps apart.
- **A per-rule `failOn` instead of a tier ceiling.** It would quiet CI but not the review queue, which is half the problem.
- **A separate overrides file** (for example `.clear-a11y/calibration.json`). Rejected: the committed config is already where teams review changes, and a second file is easier to miss.
- **Raw percentages with no minimum.** Rejected: 2 rejections out of 2 would suggest turning a rule off.
- **Suppressing single findings by id** (a baseline of known issues). Useful, but a different feature. It doesn't say anything about how good a rule is.

## Delivery

Small pull requests, each linking this RFC:

1. Accept this RFC. Write ADR 0044 (Proposed): the `rules` config section, `ScanResult.overrides`, the SARIF mapping and "never raise". Add "local config may lower or turn off a rule, never raise one" to AGENTS.md principle 2 once accepted.
2. `@clear-a11y/review`: `summarizeCalibration` and `suggestOverrides`, optional `engineTier` and `timeSpentMs`. (Lane C)
3. `clear-a11y calibrate`, report only: counts, ranges and "Possible bugs", no diff yet. Docs in `docs/review.md` and the CLI reference. (Lane C)
4. Core and runner: the `rules` section and applying overrides, after ADR 0044 is accepted. (Orchestrator)
5. Reporter: overrides in HTML, SARIF and the summary; `--no-overrides`, with the report dogfood test.
6. `calibrate` prints the config diff and `--patch`.
7. Part D: median time per rule in the audit report and in `calibrate`; time in the desktop Review questions view; then the real session.
8. Part C: one issue and pull request per noise source.

## Unresolved questions

- **Can a person lower or turn off a `violation` rule by hand?** Decided 2027-01-01: yes. The scan prints a warning naming the rule on every run, and `--no-overrides` gives audits the engine tiers. Teams that couldn't would switch the tool off instead. `calibrate` still never suggests it (hard rule 4).
- **Per-page scope.** Should an override apply to some URLs only (for example `match: ["/legacy/**"]`)? We recommend not in this version: one config per project is simpler to audit.
- **Expiry.** Should overrides carry a review date, after which the scan warns? Useful against forgotten overrides, but more to manage.
- **Analytics.** Should run events count tiers before or after overrides? Before keeps organisation dashboards comparable across teams; after matches what the team sees.
- **The thresholds themselves** (20 answers, 3 sessions, 20%, 50% and 80%) are a starting point. Part D's real session and the first teams' data may move them.
