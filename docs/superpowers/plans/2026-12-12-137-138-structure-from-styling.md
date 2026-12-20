# P10: structure shown only by styling (#137, #138)

> Per-PR plan for P10 of the #115/#120 build plan (the program plan is not committed). One PR, one commit per detection.

**Goal:** catch 1.3.1 barriers where structure or content exists only in the page's styling: fake headings, fake lists and table header rows made of `<td>` (#137), and field hints that aren't linked to their field and text inserted with CSS (#138).

**Base:** `origin/fix/129-141-at-external-misses` (PR #153, stacked; it changes `tree-checks.ts`). Branch `feat/137-138-structure-from-styling`. No `packages/core` change, no schema change, no tier-policy change, no new `violation`.

## Investigation

External misses on 1.3.1 after #153 (8 of 38): seven GDS rows and one ACT row.

| Row                                                                       | Pattern on the page                                                                                 | Why nothing matched                                                                                                                                   |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| GDS "Text formatting used instead of an actual heading"                   | a `<div>` with `font-size: 1.5em; font-weight: bold` and short text, then a paragraph               | No rule compares styling with the heading structure. axe's `p-as-heading` is experimental and off.                                                    |
| GDS "List not marked up as a list"                                        | four lines starting with `*`, separated by `<br>`, directly inside `<main>`                         | No rule reads line markers.                                                                                                                           |
| GDS "Table has no table headings"                                         | a table whose `<thead>` row is made of `<td>`                                                       | axe's `th-has-data-cells`/`td-has-header` need a `<th>` or decide the table is a layout table.                                                        |
| Seeded `wcag/1-3-1-info-relationships` (known miss, PROGRESS.md)          | a bold, shaded first row of `<td>` cells, no `<th>`                                                 | same as above                                                                                                                                         |
| GDS "Field hint not associated with input"                                | a `<p class="form-hint">` ("For example, …") between the label and the input, no `aria-describedby` | No rule looks for hint text near a field.                                                                                                             |
| GDS "Non-decorative content inserted using CSS"                           | `#id:after { content: 'Pizza' }` completing a sentence                                              | No rule reads `::before`/`::after`.                                                                                                                   |
| ACT "Table header cell has assigned cells", Failed Example 3              | an ARIA grid whose second `columnheader` has no cell under it                                       | axe's `th-has-data-cells` only reads HTML `<th>`; examples 1 and 2 (HTML tables) already match. Not one of the five detections; noted as a follow-up. |
| GDS "Table has an empty table header", "Table nested within table header" |                                                                                                     | Out of scope for this PR (not styling).                                                                                                               |

## Detections (one rule and one commit each)

All in `packages/engines/at`. Each rule's pure decision lives in its rule file; the page read lives in a new `src/lib/structure-checks.ts` (`runStructureChecks(ctx)`), called from `engine.ts` next to the content checks, in every state like them.

| Rule                         | WCAG  | Tier           | Pure function                              | Fires when                                                                                                                                                                                                                                                                                                 |
| ---------------------------- | ----- | -------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `at/fake-heading`            | 1.3.1 | `needs-review` | `detectFakeHeading(block, next, bodySize)` | A short block (≤ 80 chars, ≤ 12 words, no sentence punctuation at the end, no links or controls) whose text is all bold (≥ 600) or ≥ 1.25× the body text size, not inside a heading, label, legend, caption, table, list, button, link, nav, header or footer, and followed by a block of plain body text. |
| `at/fake-list`               | 1.3.1 | `likely`       | `detectFakeList(lines)`                    | Three or more consecutive lines that start with the same bullet (`•`, `◦`, `▪`, `*`, `-`, `–`, `—`), or two or more numbered `1.`, `2.` … in order, in one block separated by `<br>` or in sibling one-line blocks. Not inside a list, `pre`, `code` or form field.                                        |
| `at/table-header-not-marked` | 1.3.1 | `likely`       | `detectUnmarkedHeaderRow(table)`           | A visible table with no `<th>` and no header role whose first row is in `<thead>`, or whose first row's cells are all bold (or all share a background) while the body rows aren't, with at least one body row. Not `role=presentation`/`none`.                                                             |
| `at/hint-not-associated`     | 1.3.1 | `needs-review` | `detectHintNotAssociated(field)`           | A visible field with hint-like text ("for example", "e.g.", "format", "must be/contain/include", "at least N", "DD/MM/YYYY", …) in its own form group (the closest ancestor holding only this field), outside its label, that `aria-describedby` and `aria-labelledby` don't reference.                    |
| `at/css-generated-content`   | 1.3.1 | `needs-review` | `cssContentText(content, fontFamily)`      | A visible `::before`/`::after` whose `content` is a string with at least two letters or digits, not private-use (icon font) characters and not in an icon font. One finding per distinct text, up to 10 per page.                                                                                          |

Thresholds are chosen against the seeded correct-pattern pages and ACT's passing pages; every change to them is benchmarked.

## Files

- `packages/engines/at/src/rules/{fake-heading,fake-list,table-header-not-marked,hint-not-associated,css-generated-content}.ts` and `.test.ts` (rule generator).
- `packages/engines/at/src/lib/structure-checks.ts` (new), `src/lib/engine.ts` (call it), `src/rules/index.ts` (generator).
- `packages/engines/at/test/engine.integration.test.ts`: a test per rule.
- `packages/engines/at/README.md`: rule rows.
- Fixtures (rule generator): `fixtures/site/at/<rule>.html` and `<rule>-ok.html`, with `fixtures/expected/at/*.json`. `fixtures/expected/wcag/1-3-1-info-relationships.json`: layer `static` → `at` (engine-at is what catches it now).
- Docs: `docs/rules/at/<rule>.md` (generator stub, filled in); `docs/decisions/` (new file).

## Tests

- Unit: each pure function, with the barrier, the correct pattern and the edge cases that keep noise down (labels ending in `:`, bold lead-ins, sentences, dialogue dashes, icon fonts, separators like `/` and `•`, hints already in `aria-describedby` or inside the label).
- Integration: each barrier page reports its rule on the expected selector; each `-ok` page reports nothing (also covered by the existing "nothing on any correct-pattern page" test).

## Benchmarks

Before = #153's "after" run (seeded 83.6%, 133/159, precision 100%, noise 0; external 65.1%, 278/427, precision 97.8%, GDS 93.4%, noise 56 pages / 118 findings). After each commit: the at integration test (all correct-pattern pages) and `--suite=external --sources=alphagov,act-rules`. Final: full seeded + full external.
