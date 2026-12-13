# P7: color in computed styles (#134, #139)

Branch `feat/134-139-color-in-styles`, from `main` @54b1115b. Part of the #115 build (visual/states lane, first PR).

## Investigation

### #134: links told apart by color alone (1.4.1)

axe-core 4.14's `link-in-text-block` ran on every page (it is tagged `wcag2a`) and the mapping in `map-axe.ts` did not drop anything. axe **passed or skipped** each link the sources expect to fail:

| Page                                    | Link                                                     | What axe did | Why                                                                                                                                                                                              |
| --------------------------------------- | -------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GDS "Link not clearly identifiable"     | bold, black, no underline, in bold black text            | pass         | Same color as the text: axe's `allowSameColor` option treats that as passing.                                                                                                                    |
| GDS "Identifying links by colour alone" | `#005ea5`, no underline, on its own line between `<br>`s | inapplicable | axe only checks links inside a run of text, and a line of its own isn't one. The link is 3.1:1 against the text.                                                                                 |
| BAD before: home, news                  | `#226C8E`, no underline, inside sentences                | pass         | 3.6:1 against the black text, which meets axe's 3:1. G183 also asks for a cue other than color on hover and focus, and these links only change color on hover. axe doesn't check hover or focus. |
| BAD before: tickets, survey             | none in text                                             | –            | No inline links in the content; the F73 failure the report names isn't on a link that sits in text. F81 (survey) is P8's form-error check.                                                       |

So the fix isn't in the mapping. engine-visual compares computed styles instead:

- a link laid out inline, in a block with text that isn't part of a control;
- cues other than color at rest (underline, border or outline, weight, style, icon) pass, and are recorded as passes (ADR 0003), which settles axe's open `link-in-text-block` questions;
- weaker differences (font, size, case, shadow, background) say nothing;
- color alone under 3:1 inside a sentence is a `violation` (F73, measured); on its own line `needs-review`; the same color `needs-review`; 3:1 or more without a hover or focus cue (G183) `needs-review`; colors that can't be compared `needs-review`.

When axe and engine-visual both flag a link, the runner merges them (ADR 0005 table in `packages/runner/src/dedupe.ts`). No engine imports another; no change to `packages/core`.

Expected external effect: GDS 2 rows and BAD home and news (4 of 8 1.4.1 misses), all `needs-review`, so no new `violation` on GDS. A prototype over all 79 GDS pages, the 8 BAD pages and the 123 seeded correct-pattern pages flagged nothing else.

### #139: F24, text color without a background color (1.4.3) — stopped

Prototype: an author-level, zero-specificity sentinel `color` on `:root` shows which text has an author color; then any ancestor with a background color or image counts as an author background. Results:

- **BAD before news and survey (the two misses): 0 findings.** Both pages set `<body text=#000000 bgcolor=#D7D7CD>` and put the content in `<table bgcolor=white>`, so every text element has an author color and an author background up the tree. The textbook F24 test (W3C's procedure: author foreground without author background, or the reverse, "at any level in the cascade") passes there. The reports name F24 without an element, and nothing on those pages fails it as rendered.
- **Seeded correct-pattern pages: 92 of 123 would get findings (394 in all).** Most fixtures set `body { color: #1a1a1a }` and rely on the browser's white canvas, which is exactly F24's first example.

That breaks two stop conditions (noise on correct-pattern pages we can't remove without rewriting fixtures, and no external rows gained), so #139 isn't built in this PR. Options for the maintainer are in the PR description.

## Files

- `packages/engines/visual/src/rules/link-color-only.ts` (+ test): rule metadata and the pure functions `restCues`, `stateAddsCue`, `linkTextContrast`, `detectLinkColorOnly`.
- `packages/engines/visual/src/lib/probe.ts`: in-page `linkCandidates`, `linkStyle`, `linkPoint`.
- `packages/engines/visual/src/lib/links.ts`: `checkLinkColorOnly(run)` (hover and focus for G183, findings, pass records).
- `packages/engines/visual/src/lib/config.ts`, `engine.ts`: `visual.linkColor` switch and phase.
- `packages/runner/src/dedupe.ts`: overlap group `['static/link-in-text-block', 'visual/link-color-only']`.
- `packages/runner/src/analytics/config-coverage.ts`: `visual.linkColor: false` narrows coverage like other visual checks.
- `fixtures/site/visual/link-color-only{,-ok}.html`, `fixtures/expected/visual/link-color-only{,-ok}.json`.
- `docs/rules/visual/link-color-only.md`, `packages/engines/visual/README.md`, `ENTERPRISE.md`.

## Tests

- Unit: `link-color-only.test.ts` (cues, contrast, every verdict), `dedupe.test.ts` (merge), `config-coverage.test.ts`.
- Integration: `engine.integration.test.ts` (tiers on the barrier page, the seeded `wcag/1-4-1-use-of-color.html` page, passes on the correct page, the switch; both correct pages in `OK_PAGES`).
- Benchmarks: seeded and external, before and after.
