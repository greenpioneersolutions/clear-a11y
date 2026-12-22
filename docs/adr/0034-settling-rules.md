# ADR 0034: A rule that measures a criterion's exceptions settles its overlap group

- Status: Accepted (accepted by the maintainer on 2026-12-21)
- Date: 2026-12-21

## Context

ADR 0005 merges findings of overlapping rules on the same element into one, keeping the most severe tier: a merge never lowers a tier. ADR 0003 lets a deterministic pass from another engine resolve a `needs-review` finding, never a `violation` or `likely` one.

Both rules assume the engines in a group measure the same thing. For SC 2.5.8 Target Size (Minimum) they don't (#207):

- axe-core's `target-size` (`static/target-size`) measures each element's own box and applies the spacing test and the inline exception.
- engine-visual's `visual/target-size` now also measures the area that takes the click (a `::before`/`::after` hit area, the label of a checkbox or radio, a custom checkbox drawn by its label), finds equivalent controls (a large link to the same address), and tells a size the page's CSS set from the browser's default for plain text links and buttons.

So where the two disagree, axe is the one that measured less. Keeping its `violation` because "a merge never lowers a tier" reports a false `violation` on a well-built icon button with a 44px `::after` hit area, and on a tiny "next" arrow next to a large "Next page" link. On the GDS baseline, the two stacked default-size links on `example-pages/keyboardtrap.html` stay `violation` from axe even when engine-visual asks a person (`needs-review`) because the size is the browser's.

## Decision

The runner keeps a list of **settling rules**, `SETTLING_RULES` in `packages/runner/src/dedupe.ts`. A settling rule is a deterministic rule in an overlap group (ADR 0005) that measures the whole requirement, exceptions included, on every element its peers check. Today it holds one rule: `visual/target-size`.

1. **Merge.** When a settling rule's finding is in a bucket of `mergeOverlappingRules`, that finding is kept and its tier stands, even when a peer's tier is more severe. The peers' evidence, WCAG criteria and `alsoReportedBy` are merged in as before. A finding from an AI engine never settles anything (`isAiEngine`).
2. **Passes.** A settling rule records a verified pass (ADR 0003) for each element whose own box fails its peers' check but that it cleared: a hit area of at least 24 by 24 CSS px, the inline or user-agent exception, the spacing test, or an equivalent link to the same address. After the merge and before `resolveWithPasses`, `settleOverlapsWithPasses` resolves every finding of a peer rule in the group on the same selector, page URL, state and viewport, **whatever its tier**, and returns it in `resolved` with the pass that settled it.

Without a settling rule in a group, ADR 0005 and ADR 0003 apply unchanged.

## Consequences

- One finding per target with the tier of the measurement that saw the most: `needs-review` for default-size links, no finding for a measured hit area or an equivalent link, `violation` where the page's CSS made the target small.
- `ScanResult.resolved` can now hold `violation` findings, each with the pass that settled it, so the call stays auditable. Its schema is unchanged; the description in core ("needs-review findings dropped because a deterministic pass settled them") is now incomplete and should say "or a settling rule measured them" when core is next touched.
- Users who turn off `visual.targetSize` (or run `--only static`) get axe's findings unchanged: with no visual findings and no passes, nothing settles.
- New exports from `@clear-a11y/runner`: `SETTLING_RULES` and `settleOverlapsWithPasses`. `mergeOverlappingRules` takes an optional third parameter (the settling rules).
- A rule added to `SETTLING_RULES` needs the same evidence: a rule page that says which exceptions it measures, and unit tests for its tier decisions.

## Alternatives considered

- **Turn off axe's `target-size`.** Rejected, as in ADR 0005: it is a deterministic source for people who run `--only static`.
- **Lower axe's `violation` to `needs-review` instead of resolving it.** Rejected: on a correct page it still asks a person a question the tool already answered, which is the noise ADR 0003 removed for contrast.
- **Extend `resolveWithPasses` in core to every tier.** Rejected: core's policy is general and covers rules whose passes are partial. The exception is specific to groups where one rule measures more than the other, which is the runner's knowledge (ADR 0005).
