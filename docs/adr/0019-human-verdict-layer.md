# ADR 0019: Human verdicts are a separate layer

- Status: Accepted
- Date: 2026-12-04

## Context

Enterprise accessibility teams test sites by hand, and a full audit often takes two weeks. Clear A11Y already finds most issues and tiers them `violation`, `likely` and `needs-review`. Guided review (`@clear-a11y/review`, `clear-a11y review`) lets a tester judge those findings on the live page in one keystroke each, add their own, and export an audit report.

That needs a place to store what the tester decided. The tempting shortcut is to edit the findings: drop rejected ones, promote confirmed `likely` findings to `violation`. That would break three things:

- **Trust and measurement.** A tier says how certain the _automated_ check is (AGENTS.md, "Protect trust"). If a person's decision rewrites it, the benchmark, the calibration data and CI gates can no longer tell what the engine found from what a person decided.
- **Feedback.** A rejected finding is a false positive. Deleting it loses exactly the signal we need to fix the check.
- **The Finding schema is a public API** (ADR 0001). Adding human fields to it would change every consumer.

The needs-review questions also have a fixed polarity in practice: every question is phrased so that "Yes" means the element meets the criterion (for example "Can you see where focus is on this control?"). The desktop app stores answers to those questions as calibration data, and the HTML report downloads them as JSON.

## Decision

1. **Verdicts live next to findings, never in them.** A review session (`format: "clear-a11y-review-session"`, version 1) holds a snapshot of the report's findings and a separate map of verdicts by finding id:

   ```ts
   interface Verdict {
     findingId: string;
     verdict: 'confirmed' | 'rejected' | 'skipped';
     note?: string;
     decidedAt: string;
     timeSpentMs: number; // time on screen, summed over visits
     source: 'live' | 'import';
   }
   ```

   A verdict never changes a finding's tier and never removes a finding. Rejected findings stay in the session and in the audit report, in their own section.

2. **Issues a tester logs are ordinary findings** with `engine: "human"`, `ruleId: "human/manual"`, `tier: "violation"`, `confidence: 1`, one WCAG success criterion and the tester's note as the message. They are kept in the session's `manual` list, separate from scan findings. No Finding schema change.

3. **Calibration format, extended compatibly.** Every verdict is written in the desktop app's calibration export format (`clear-a11y-calibration`, version 1). `answer` keeps the question convention: `no` = a barrier (`confirmed`), `yes` = no barrier (`rejected`), `skip` = `skipped`. A new optional field `verdict` states the decision without needing the question. Older files still parse. The schema moves to `@clear-a11y/review` so apps share one definition.

4. **Importing HTML report answers** maps "No" to `confirmed` and "Yes" to `rejected` (source `import`, no review time). A live verdict always wins over an imported answer.

5. **The live review uses Playwright in headed mode**, not a browser extension. The overlay is injected with `addInitScript` and talks to Node through `exposeBinding`. It renders in an open shadow root on a zero-size fixed host, so it doesn't change the page's layout or the results being judged, and so assistive technology and Clear A11Y itself can test it. The states engine's route guard stays on (no form posts, no navigation away).

6. **Page content is untrusted.** The overlay acts only on trusted (real user) events, its messages carry a per-session token captured before page scripts run, Node validates every message with a strict schema, and a verdict counts only for the item on screen.

## Consequences

- Reports, benchmarks and CI keep meaning what they meant: engine output. The audit report is a separate artifact built from findings plus verdicts.
- Calibration data from the desktop app and from guided review is in one format, ready for tuning tier thresholds later (ROADMAP v0.2).
- The importer relies on the question polarity convention. New needs-review questions must keep it: "Yes" means the element meets the criterion. The rule docs and `docs/review.md` say so.
- The desktop app needs a `verdict` column in `calibration_answers` to store live-review verdicts; it reads the shared schema from `@clear-a11y/review`.
- No change to the Finding schema or `ScanResult`.

## Alternatives considered

- **Write the verdict into the finding** (a new `human` field, or change the tier): rejected, it mixes automated certainty with human judgment and changes a public schema.
- **Drop rejected findings from the report:** rejected, it loses false-positive feedback and makes the audit unverifiable.
- **A Chrome extension for the overlay:** rejected, it needs distribution and permissions, and can't reuse our Playwright sessions, storage state, state replay and route guard.
- **A closed shadow root:** rejected, it would hide the overlay from assistive technology checks and from our own dogfood scan. Integrity comes from trusted-event checks and the token instead.
- **Store sessions in SQLite:** the CLI has no database today and a session must be easy to move, email or attach to a ticket. One JSON file per session, written atomically, fits the CLI. The desktop app keeps its own SQLite store.
