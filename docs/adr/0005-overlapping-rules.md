# ADR 0005: Overlapping rules across engines report one finding

- Status: Accepted
- Date: 2026-12-04

## Context

Engines never import each other (ADR 0001), so two engines can detect the same barrier on the same element without knowing it. The runner's dedupe only removed exact duplicates (same finding id, which includes the rule id) and copies of a default-state finding in replayed states.

axe-core 4.14.0, which we pin, runs `label-content-name-mismatch` by default: the rule is tagged `wcag21a` and `engine-static` runs every WCAG A/AA tag. engine-at was written when that rule was experimental and off, and checks the same requirement (WCAG 2.5.3 Label in Name) from the accessibility tree as `at/label-in-name`. On the fixture `at/label-in-name.html` both fire on `#search-button`: one `violation` from axe and one `likely` from engine-at. The docs site's own dogfood scan hit the same pair on its search button. A person reading the report sees one barrier twice, with two tiers, which costs trust.

More engines are coming that look at the same controls from another angle (a voice control engine, a virtual screen reader layer), so this will happen again.

## Decision

The runner keeps a small, explicit table of overlapping rules, `OVERLAPPING_RULES` in `packages/runner/src/dedupe.ts`. Each entry is a group of rule ids, from different engines, that detect the same barrier:

```ts
export const OVERLAPPING_RULES = [['static/label-content-name-mismatch', 'at/label-in-name']];
```

After state duplicates are dropped and before pass records are applied (ADR 0003), `mergeOverlappingRules` collapses findings of one group that share page URL, state, viewport and selector into one finding:

- The kept finding is the strongest: most severe tier, then highest confidence, then the group's order.
- It takes every evidence field it lacks from the others (`axTree`, `html`, `screenshot`, ...), merges their `evidence.data`, and takes the union of their WCAG criteria.
- `evidence.data.alsoReportedBy` lists the rule ids that were folded in.
- Its id, rule id, engine, tier and message are its own, so the trust policy (an AI finding is never a `violation` alone) is unaffected: only deterministic engines are in a group today, and a group never raises a tier.

Findings from a group on different elements or in different states are left alone, and so is a group with only one rule present.

## Consequences

- One barrier, one finding, with the evidence of every engine that saw it.
- No Finding schema change: `alsoReportedBy` is free-form `evidence.data`.
- The table is explicit, so a new overlap needs a one-line entry and a test, not a heuristic. Each engine still reports on its own in every case its peer does not cover (axe checks only controls named from content; `at/label-in-name` also checks form fields named by `aria-label` that differ from their `<label>`).
- Rule docs for rules in a group say which rule they overlap with and which one wins.
- The benchmark is unaffected for recall: any finding with the right selector and success criterion matches an expected issue. The precision of `violation` can only stay the same or improve, because a merge never creates a `violation`.

## Alternatives considered

- **Turn axe's rule off in `engine-static`.** Rejected: axe's rule is a W3C ACT implementation (rule 2ee8b8) and is a deterministic `violation` source; users who run `--only static` would lose it.
- **Drop `at/label-in-name`.** Rejected: it covers form fields named by `aria-label` whose `<label>` says something else, which axe does not check, and it carries better evidence (the visible label and the accessibility-tree snippet).
- **Dedupe every finding that shares a selector and a success criterion.** Rejected: different barriers often share both (for example two different 1.3.1 problems on one form), and merging them would hide real issues.

## Addendum (2026-12-12): which rule page a merged finding shows

Our own pages for axe-core rules (#126, `docs/rules/static/<axe-id>.md`) raised the question of which page a merged finding sends people to (#145). The kept finding is often an axe one (it is a `violation`), and most axe rules have no page of ours yet, while the engine rule it absorbed usually does.

**Decision: our rule page first, linking the axe rule's page.** Fix guidance for a finding (`fix_guidance`, `fix_context`, `clear-a11y fix` and the HTML report's "How to fix" and "Fix guide") comes from the first rule among the finding's own rule and its `evidence.data.alsoReportedBy` list that is one of our engine rules with its own page. Failing that, it comes from any of them with a page of ours (an axe rule page), and failing that from the finding's own rule. When the guide is another rule's page, the answer says so (`guideRuleId` in `fix_guidance`, "found the same barrier" in the report) and still links the finding's own rule: our axe page if there is one, else Deque University.

Nothing about the finding changes: its id, rule id, engine, tier, message and verify plan (re-scan the layer that produced it, then filter to its rule id) are its own, as above. `ruleGuide` in `@clear-a11y/knowledge` makes the choice, and the reporter and the MCP tools call it, so every surface agrees.
