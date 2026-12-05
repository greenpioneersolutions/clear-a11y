# ADR 0015: A real screen reader only confirms findings

- Status: Accepted
- Date: 2026-12-04

## Context

The virtual screen reader (ADR 0013) runs offline in every scan, but it is a model. VoiceOver and NVDA phrase and order speech in their own ways. engine-at has had an opt-in Guidepup adapter (`at.guidepup`) since v0.1, but it only logged that a reader was available. A real reader needs a desktop session, a headed browser in front, operating-system permissions and the screen reader's own assets, so it can't run in `ci.yml`, on forks, or for most contributors.

The `guidepup/setup-action` GitHub Action was archived in September 2026; its README points to the `@guidepup/setup` CLI.

## Decision

1. **A real screen reader can only raise confidence on existing findings.** `confirmFindings(findings, spokenLog, reader)` is a pure function. For each virtual-screen-reader finding it derives the words a real reader must say, in order (`expectedSpeech`): the reordered items for `at/reading-order`, the name for `at/announcement-order`, the repeated words for `at/announcement-redundant`. When the reader's log contains them in that order (whole words, case and punctuation ignored), the finding's confidence is raised (`confirmWithScreenReader`) and `evidence.data.confirmedBy` names the reader. It never creates, removes or re-tiers a finding. Heading and landmark findings need navigation keys and are not confirmed by a linear read.
2. **The engine wires it in only when `at.guidepup` is on.** After its other checks, it brings the page to the front, reads it with the real reader (`readAloud`: "next item" up to `at.guidepupMaxStops`, default 300) and applies `confirmFindings`. Any error is a warning and leaves the findings unchanged.
3. **An opt-in workflow, never `ci.yml`.** `.github/workflows/screen-reader.yml` is `workflow_dispatch` only, on `macos-latest` (VoiceOver) or `windows-latest` (NVDA). It runs `npx @guidepup/setup setup --ci`, installs `@guidepup/guidepup` for that run only (pinned, not a project dependency), installs the reader's assets, and runs a separate test target, `nx run @clear-a11y/engine-at:test-screen-reader`, that only that workflow uses. The test checks that the findings are the same with and without the real reader and uploads what the reader said.

## Consequences

- People with a desktop session can raise confidence on virtual-screen-reader findings with VoiceOver or NVDA, with the reader named in the evidence.
- Builds and tests stay offline: no new dependency, nothing in `ci.yml`, and the new test target is not part of `test` or `test-integration`.
- The workflow depends on GitHub's macOS and Windows runners and on Guidepup's setup CLI; when either changes it can break without affecting anything else. It has to be run by hand to notice.
- `@clear-a11y/engine-at` exports `confirmFindings`, `expectedSpeech`, `spokenInOrder` and `readAloud`, and `ScreenReaderAdapter` gains `next()`. No Finding schema change; `confirmedBy` is free-form `evidence.data`.

## Alternatives considered

- **Let the real reader create findings when it says something wrong.** Rejected: its phrasing varies by version, voice and settings, so a "wrong" phrase is not proof. Findings come from deterministic checks.
- **Raise a confirmed finding's tier.** Rejected: the virtual-screen-reader rules need human judgment (reading order, headings, alt text), so a confirmation makes the evidence stronger, not the verdict.
- **Run the workflow on every pull request.** Rejected: macOS runners are slow and costly, and forks can't rely on them.
- **Keep using `guidepup/setup-action`.** Rejected: it is archived.
