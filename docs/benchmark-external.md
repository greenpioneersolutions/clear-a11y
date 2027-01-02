# External baseline and gap report

The seeded benchmark scores Clear A11Y on pages we wrote together with the engines that detect them. This page scores it on accessibility test pages **other people wrote**, against **their own published list of what is wrong**, and lists what we miss. The method is decided in [ADR 0024](adr/0024-external-benchmark.md). The full tables are in [`bench-results/external/latest.md`](../bench-results/external/latest.md).

The [latest run](#latest-run) is updated by each benchmark refresh. The [run of 7 December 2026](#run-of-7-december-2026), with the layer table and the ranked misses after it, is recorded as it came out. No engine was changed for these pages. Fixes that follow from this report are proven with new seeded fixtures first, and then this benchmark is run again.

## The sources

| Source                                                                                             | What it is                                                                                                                    | What we score against                                                   |
| -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| [GDS accessibility tool audit](https://github.com/alphagov/accessibility-tool-audit) (`alphagov`)  | 142 small pages from the UK Government Digital Service, one barrier each                                                      | The barrier each page is named after, mapped to WCAG in a reviewed file |
| [W3C WAI Before and After Demonstration](https://www.w3.org/WAI/demos/bad/) (`w3c-bad`)            | A realistic four-page site, inaccessible ("before") and fixed ("after")                                                       | W3C's own WCAG 2.0 evaluation report of each page                       |
| [W3C ACT Rules test cases](https://www.w3.org/WAI/standards-guidelines/act/rules/) (`act-rules`)   | Passed and failed examples for each Accessibility Conformance Testing rule                                                    | Each example's expected outcome and its rule's WCAG requirements        |
| [GOV.UK Design System patterns](https://design-system.service.gov.uk/patterns/) (`govuk-patterns`) | GOV.UK's name, address, date of birth, email and phone examples, and copies with their `autocomplete` tokens removed or wrong | The token GOV.UK's guidance gives each field (1.3.5 only)               |

All four are vendored in `fixtures/external/` with their licenses, and scanned offline: only the local fixture server can be reached, so embedded YouTube players, web fonts and analytics never load.

### Candidate sources not added yet

We checked four other outside test sets (#502) and haven't added any of them. The reasons are in the [decision of 1 January 2027](decisions/2027-01-01-external-expert-sources.md), re-checked in the [decision of 2 January 2027](decisions/2027-01-02-outside-corpora-verdicts.md).

| Source                                            | Licence                                        | Verdict                                                                                                                                                                                                                |
| ------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [InterA11y](https://github.com/jszh/InterA11y)    | None                                           | Not added: with no licence we can't copy it. A maintainer may ask the owner for CC BY 4.0 or MIT.                                                                                                                      |
| [Mishra et al.](https://arxiv.org/abs/2609.09379) | CC BY 4.0 (the paper and its labels)           | Not added: the audited pages' captures aren't released, and the live sites have changed since the audits. What to do next is a maintainer decision, [proposed here](decisions/2027-01-02-mishra-live-pages.md).        |
| [PACE](https://doi.org/10.5281/zenodo.21303068)   | CC BY 4.0 (dataset); the testbed code has none | Can be added. A follow-up PR may vendor a small sample scored on PACE's schema checks (not its axe-core results), with its numbers reported separately as agreement with those checks, not as recall against an audit. |
| [AIMAC](https://github.com/GAAD-Foundation/AIMAC) | MIT (code only)                                | Not added: no generated pages are published to copy, and its only labels are axe-core results.                                                                                                                         |

## Results

### Latest run

Deterministic engines, no AI provider (the default), 2027-01-02, `main` at `4b70b1a` (the External benchmark workflow's `bench-results-external` artifact, committed in `bench-results/external/latest.md`):

| Source              | Pages (passing) | Recall (any tier)   | Precision of `violation`      | Noise on passing pages         |
| ------------------- | --------------- | ------------------- | ----------------------------- | ------------------------------ |
| W3C ACT Rules       | 600 (328)       | 91.9% (250/272)     | 100% (193/193)                | 6 of 328 pages (7 findings)    |
| GDS tool audit      | 78 (0)          | 96.3% (78/81)       | 100% (34/34)                  | n/a (no passing pages)         |
| GOV.UK patterns     | 19 (7)          | 100% (19/19)        | n/a (no `violation` findings) | 0 of 7 pages                   |
| W3C BAD             | 8 (4)           | 86.3% (63/73)       | 100% (176/176)                | 0 of 4 pages                   |
| **All external**    | 705 (339)       | **92.1% (410/445)** | **100% (403/403)**            | 6 of 339 pages (7 findings)    |
| axe-core layer only | 705 (339)       | 51.2% (228/445)     | 100% (409/409)                | 12 of 339 pages (137 findings) |

The axe-core-only row is a labelled run of the same workflow on the same commit and the same four sources (`engines=static`, `label=axe-only`; artifact `bench-results-external-axe-only`, committed in `bench-results/external/axe-only.md`), so every row covers the same pages. By source, the axe-core layer alone finds 65.8% (179/272) of the ACT issues, 35.8% (29/81) of GDS, 27.4% (20/73) of BAD and none of the 19 GOV.UK patterns issues: it checks that an `autocomplete` token is valid, not that it is there or names the right purpose.

### Run of 7 December 2026

Deterministic engines, no AI provider (the default), 2026-12-07, after the false-`violation` fixes described under [false positives](#false-positives). The layer table and the ranked misses below describe this run:

| Source              | Pages (passing) | Recall (any tier)   | Precision of `violation` | Noise on passing pages         |
| ------------------- | --------------- | ------------------- | ------------------------ | ------------------------------ |
| W3C ACT Rules       | 608 (336)       | 72.8% (198/272)     | 97.9% (188/192)          | 53 of 336 pages (63 findings)  |
| GDS tool audit      | 79 (0)          | 52.4% (43/82)       | 93.4% (85/91)            | n/a (no passing pages)         |
| W3C BAD             | 8 (4)           | 37.0% (27/73)       | 100% (171/171)           | 4 of 4 pages (56 findings)     |
| **All external**    | 695 (340)       | **62.8% (268/427)** | **97.8% (444/454)**      | 57 of 340 pages (119 findings) |
| axe-core layer only | 695 (340)       | 52.0% (222/427)     | 98.3% (405/412)          | 27 of 340 pages (159 findings) |

The GOV.UK patterns were added on 22 December 2026, after this table; their results are in the [latest run](#latest-run). See [GOV.UK input purpose patterns](#govuk-input-purpose-patterns-135).

For comparison, the seeded benchmark finds 83.0% with the same engines. The drop is the point of running this: it shows where the engines are fitted to our own pages.

The other engines add 48 issues over the axe-core layer alone, mostly media alternatives (1.2.x), resize and orientation (1.4.4, 1.3.4), keyboard traps and operation (2.1.1, 2.1.2), reading order (1.3.2) and change on input (3.2.2). They lose 2, explained under [contrast](#contrast-settled-by-pixels-where-the-source-fails-a-technique).

127 items on the sources' lists are not scored, each with a written reason in `fixtures/expected/external/<source>.json`: AAA-only and advisory items, WCAG 4.1.1 (obsolete in 2.2), ACT rules with no WCAG requirement, and GDS tests that need a real network or a person's judgment of a live service.

### Recall by layer

The expected layer comes from a fixed table (the layer that usually owns each success criterion in our seeded fixtures), not from a judgment about each page.

| Layer                | Recall          |
| -------------------- | --------------- |
| Voice                | 100% (16/16)    |
| Visual               | 85.7% (48/56)   |
| Accessibility tree   | 81.0% (115/142) |
| Static               | 60.0% (54/90)   |
| States               | 45.5% (5/11)    |
| Keyboard             | 35.9% (14/39)   |
| AI (judgment)        | 23.2% (16/69)   |
| Persona (multi-page) | 0% (0/4)        |

Which engines matched the 268 issues: static 220, accessibility tree 27, visual 16, keyboard 14, states 5, voice 1. An issue matched by findings from two engines counts for both, so these add up to more than 268.

## Misses, ranked by how often they appear

159 issues were missed. Ranked by success criterion:

| Rank | SC                                        | Missed / expected | Where                | What the source expects                                                                                                                     |
| ---- | ----------------------------------------- | ----------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | 2.4.4                                     | 17 / 23           | ACT 14, GDS 3        | Link text that is not descriptive in context; same-name links that go to different places                                                   |
| 2    | 2.4.6                                     | 15 / 15           | ACT 10, BAD 4, GDS 1 | Headings and labels that don't describe their section or field                                                                              |
| 3    | 1.1.1                                     | 13 / 40           | ACT 7, GDS 6         | Images hidden from assistive technology that aren't decorative; alt text that doesn't describe the image                                    |
| 4    | 1.3.1                                     | 12 / 38           | GDS 7, BAD 4, ACT 1  | Bold text used as headings (F2), lists and tables without their markup, hint text not linked to its field                                   |
| 5    | 1.4.5                                     | 9 / 9             | ACT 5, BAD 4         | Images of text                                                                                                                              |
| 6    | 1.4.1                                     | 8 / 8             | GDS 4, BAD 4         | Color alone marks links, errors or meaning                                                                                                  |
| 7    | 2.1.1                                     | 8 / 13            | BAD 4, GDS 3, ACT 1  | Dropdown sub-items and lightbox controls that can't be reached; an iframe removed from the tab order                                        |
| 8    | 2.4.2                                     | 8 / 16            | BAD 4, ACT 3, GDS 1  | Titles that exist but don't describe the page                                                                                               |
| 9    | 3.1.1                                     | 6 / 21            | ACT 5, GDS 1         | A `lang` value that is valid but doesn't match the page's actual language                                                                   |
| 10   | 3.1.2                                     | 6 / 16            | ACT 4, GDS 2         | The same for passages in another language                                                                                                   |
| 11   | 3.3.1                                     | 6 / 6             | ACT 5, GDS 1         | Error messages that don't say what is wrong                                                                                                 |
| 12   | 1.3.3                                     | 5 / 5             | ACT 4, GDS 1         | Instructions that rely on shape, position or color ("click the round button")                                                               |
| 13   | 2.4.7                                     | 5 / 7             | BAD 4, GDS 1         | Focus removed with script (`onfocus="blur()"`) or styled away                                                                               |
| 14   | 1.4.4                                     | 4 / 14            | ACT 3, GDS 1         | Viewport settings that block zoom in some forms; text clipped when zoomed                                                                   |
| 15   | 2.4.1                                     | 4 / 5             | BAD 4                | No skip link or landmarks on a page with a long navigation block                                                                            |
| 16   | 3.2.1                                     | 4 / 4             | BAD 4                | A change of context when an element receives focus                                                                                          |
| 17   | 3.2.4                                     | 4 / 4             | BAD 4                | The same function labelled differently across pages                                                                                         |
| 18   | 3.3.2                                     | 4 / 5             | BAD 4                | Form fields without labels or instructions                                                                                                  |
| 19   | 4.1.2                                     | 3 / 61            | ACT 2, GDS 1         | Iframe titles that don't describe the frame, or repeat for frames with different content                                                    |
| 20   | 1.2.1                                     | 2 / 7             | ACT 2                | Video-only content without an alternative                                                                                                   |
| 20   | 1.2.3                                     | 2 / 5             | ACT 2                | Video without audio description or a media alternative                                                                                      |
| 20   | 1.4.3                                     | 2 / 18            | BAD 2                | See [contrast](#contrast-settled-by-pixels-where-the-source-fails-a-technique)                                                              |
| 20   | 2.1.2                                     | 2 / 6             | ACT 2                | Keyboard traps                                                                                                                              |
| 20   | 2.1.4                                     | 2 / 2             | ACT 2                | Single-character keyboard shortcuts                                                                                                         |
| 20   | 2.4.3                                     | 2 / 4             | GDS 2                | Lightbox: focus not moved into it, or not kept inside it                                                                                    |
| 26   | 1.2.5, 1.3.2, 1.4.12, 2.2.1, 2.2.2, 3.3.3 | 1 each            | ACT 3, GDS 3         | Strict audio description; source reading order; `!important` line height; a short-lived alert; an animated GIF; an error with no suggestion |

### What the misses have in common

**1. Judgment of meaning (about a third of all misses).** 2.4.4, 2.4.6, 1.4.5, 1.3.3, 3.3.1 and 3.3.3 alone account for 53 of the 159 misses, and most of the misses in 1.1.1, 2.4.2 and 4.1.2 have the same cause: the markup is valid but the words or the picture don't mean the right thing. This run used no AI provider, so those questions were not asked. The ACT examples are small and clearly labelled, which makes them a good offline test set for the AI judges with recorded answers. **Next:** run the external suite with a configured provider and publish that as a separate row. Until then these misses count against us.

**2. Checks that need to understand content, but not a model (about 30).**

- **Language (3.1.1, 3.1.2, 11 misses).** We check that `lang` is present and valid, not that it matches the text. Detecting the language of a text block is a deterministic, offline problem (character n-gram models). Candidate for the AT engine.
- **Use of color (1.4.1, 8 misses).** No engine checks whether color is the only difference between a link, error or state and its neighbors. Comparing computed styles (link vs surrounding text, invalid vs valid field) is deterministic. Candidate for the visual engine.
- **Images of text (1.4.5, 9 misses).** OCR on images that are not decorative could raise `needs-review`. A deterministic check is possible; deciding whether the text is "essential" is a judgment.

**3. Keyboard behavior in patterns we don't drive (about 15).** The GDS dropdown menu and lightbox pages and the BAD pages need interaction: open the menu and tab into sub-items, open the lightbox and check where focus goes and whether it stays. None of our engines found these. F55 (`onfocus="this.blur()"`) on the BAD pages also hides focus without any CSS, which the focus-visible check doesn't model. Candidates for the keyboard and states engines, each with a seeded fixture.

**4. Page-level criteria on a realistic site (BAD, 46 misses on 4 pages).** BAD is the most realistic source and our weakest: 37%. Each failed criterion is one issue per page, so missing a pattern across the site costs four issues. 2.4.1 (no skip link), 3.2.1 (change on focus), 3.2.4 (consistent identification across pages), 3.3.2 (labels) and 1.3.1 (text styling used instead of structure, F2) each repeat on all four pages. 3.2.4 needs comparing pages: the runner's consistency pass now compares each folder's pages and asks about BAD's unnamed image menu on all four (`at/repeated-control-unnamed`, #119).

### Contrast: settled by pixels where the source fails a technique

On two BAD "before" pages, W3C fails 1.4.3 because of technique F24: a foreground color set without a background color, which breaks when a user changes default colors. The axe-core layer asks a `needs-review` question there; the visual engine then measures the rendered pixels, finds enough contrast with default colors, and settles the question (ADR 0003). So the full engine set misses two issues the axe-core layer alone matches. We count it as a miss. A deterministic F24 check (computed color without a computed background anywhere up the tree) would catch it without reopening the pixel measurement.

## False positives

10 `violation`s match nothing on the source's list. Precision overall is 97.8%, above our 0.95 target. **On the GDS pages it is 93.4%, still below the target.** A GDS page names one barrier, so a `violation` it doesn't name is either a false positive or a real barrier the page wasn't built to show. Each one needs a person to decide before an engine changes.

| Rule                                       | Count | Where                                                                                                                                                                       |
| ------------------------------------------ | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `static/target-size`, `visual/target-size` | 2 + 2 | GDS `example-pages/keyboardtrap.html`: the same small list links reported by both engines. Possibly a real 2.5.8 failure on that page.                                      |
| `static/aria-required-attr`                | 2     | ACT passed examples (axe-core rule)                                                                                                                                         |
| `static/frame-title`                       | 1     | An ACT passed example (axe-core rule)                                                                                                                                       |
| `static/label-content-name-mismatch`       | 1     | An ACT passed example (axe-core rule)                                                                                                                                       |
| `static/scrollable-region-focusable`       | 1     | GDS wide-content page                                                                                                                                                       |
| `visual/reflow-horizontal-scroll`          | 1     | GDS background-image page. Checked by hand: a real 1.4.10 barrier the page wasn't built to show (a 30em box plus 40px padding is 520px wide at 320px). Kept as `violation`. |

### Fixed after the first run

The first run (2026-12-05) found 17 false `violation`s, 96.3% overall and 90.4% on GDS. Seven came from our own rules, which would have failed a CI build, so they were fixed first, each with a correct-pattern fixture (details in [`docs/decisions/2026-12-07-false-violations-found-by-the-external-benchmark.md`](decisions/2026-12-07-false-violations-found-by-the-external-benchmark.md)):

- **`keyboard/keyboard-trap` (2, ACT passed examples).** The page tells users which key leaves the widget ("Press Ctrl+M to exit"). ACT rule 80af7b accepts that. The engine now reads modifier key combinations from the page text, presses them, and reports a trap only if focus still can't leave. [Rule page](rules/keyboard/keyboard-trap.md).
- **`visual/text-resize-clipped` (3).** Two ACT examples shorten text on purpose (`white-space: nowrap` with an ellipsis, or a box exactly one line tall). ACT rule 59br37 lists both as exceptions, but the full text may still be missing, so these are now `needs-review` with a question. The GDS marquee page was measured mid-scroll; `<marquee>` and endlessly scrolling text are now skipped. [Rule page](rules/visual/text-resize-clipped.md).
- **`keyboard/focus-not-visible` (2, GDS iframe pages).** The framed page draws its own focus indicator, and it may not load in an offline scan, so an unchanged frame box is now `needs-review`. [Rule page](rules/keyboard/focus-not-visible.md).

The rest are axe-core rules, plus the GDS target-size and reflow cases above. They need a person's decision, not an engine change.

### Real barriers a source doesn't list

A GDS page is built to show one barrier, and some pages have a second, real one. When a person has checked an unmatched `violation` and confirmed it is a real barrier, it is recorded in the source's mapping (`fixtures/external/alphagov/wcag-map.json`) as `unlisted`: its success criteria, the selector, and a note saying who checked it and why. The generator (`node fixtures/scripts/external-expected.mjs`) then scores that page on every WCAG 2.2 A/AA criterion except the unlisted ones, so a finding that cites only those counts as "outside the source's scope": not a false positive, and not a match either, because the source makes no claim about it. Everything else on the page still counts.

The GDS background-image page is recorded this way (#197): `.warning-icon` is `width: 30em` plus 40px of padding, 520px at 320 CSS px wide, so the page really scrolls sideways (1.4.10). From the next run, that `visual/reflow-horizontal-scroll` finding is counted outside the source's scope. The table above is from the earlier run.

The benchmark refresh of 20 December 2026 (#278) had GDS precision of `violation` at 93.8% (60/64). All four remaining false `violation`s were checked by hand on the vendored pages, found to be real barriers, and recorded the same way:

| Page                                                                      | Rule and selector                                                           | Barrier                                                                                                                                                                                                                 | SC     |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `tests/css-content-is-not-readable-and-functional-when-text-is-increased` | `visual/reflow-clipped` on `body > main > p`                                | `.resize` is `max-height: 64px; overflow: hidden`. At 320 CSS px the text wraps to more lines and the rest is cut off. The page is built to show the 1.4.4 text-only zoom barrier; the reflow clipping is a second one. | 1.4.10 |
| `example-pages/keyboardtrap.html`                                         | `visual/target-size` on `li:nth-of-type(1) > a` and `li:nth-of-type(2) > a` | Two stacked list links about 17 CSS px tall with no space between them. They are not in a sentence (no Inline exception) and are author links, not a browser-drawn control (no User agent control exception).           | 2.5.8  |
| `tests/page-layout-wide-page-forces-users-to-scroll-horizontally`         | `static/scrollable-region-focusable` on `body > main > div`                 | `.constrained-box` is `overflow: scroll` and holds nothing focusable, so a keyboard user can't reach it to scroll it in browsers that don't focus scroll containers themselves (ACT rule 0ssw9k).                       | 2.1.1  |

From the next run these findings count outside the source's scope, as above.

The hover and focus contrast rule (#424) found one more on `tests/links-identifying-links-by-colour-alone`: both links turn `#2e8aca` on hover (`.links-by-colour-alone a:hover` in `tests.css`), 3.75:1 on white, under the 4.5:1 that 1.4.3 asks for. The 1.4.3 Understanding doc says text shown on hover needs sufficient contrast. The page is built to show the 1.4.1 barrier, so both `visual/hover-focus-text-contrast` findings are recorded as `unlisted` 1.4.3.

The unmatched `likely` findings of the refresh of 21 December 2026 (#359) were checked the same way (#187). Four GDS pages have a real barrier they weren't built to show, now recorded as `unlisted`:

| Page                                                                                  | Rule and selector                                         | Barrier                                                                                                                   | SC    |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ----- |
| `tests/forms-error-messages-no-suggestion-for-corrections-given-e.g.-required-format` | `at/autocomplete-missing` on the phone field              | A Phone number field (`type="tel"`) with no `autocomplete`.                                                               | 1.3.5 |
| `tests/forms-errors-are-not-identified`                                               | `at/autocomplete-missing` on Name, Surname, Date of birth | The user's name, surname and date of birth with no `autocomplete`.                                                        | 1.3.5 |
| `tests/forms-non-unique-field-label-found`                                            | `at/autocomplete-missing` on `#x_3`, `#x_4`               | Two fields labelled Name with no `autocomplete`.                                                                          | 1.3.5 |
| `tests/keyboard-access-concertina-items-dont-get-keyboard-focus`                      | `voice/non-actionable-match` on the three `dt`s           | Each `dt` opens its answer on a click but keeps its term role, with no `aria-expanded`, so it isn't exposed as a control. | 4.1.2 |

Two other `at/autocomplete-missing` pages were left as they are. On `tests/forms-errors-identified-by-colour-only`, "Date of expiry" is a passport's, not a card's: `cc-exp` is the wrong purpose and no WCAG input purpose fits. On `tests/forms-errors-identified-with-a-poor-colour-contrast`, the fields ask for the claimant's details, and the person filling in the form may not be the claimant, so 1.3.5 may not apply.

After the batch 18 refresh (#440), the last three unmatched GDS findings were checked again (#400). On `tests/images-image-with-partial-text-alternative`, `sale.jpg` is 436 px wide with no width rule, so at 320 CSS px the page scrolls sideways. It is a sale banner of text, not a map or diagram: the 1.4.10 Understanding doc names "images required for understanding (such as maps and diagrams)" as content that needs two-dimensional layout, and says graphics can "stay within the bounds of the viewport even as other content zooms to 400%" (technique C37). Scaled to fit, every word of the banner stays readable at 400% zoom, so the `visual/reflow-two-dimensional` question is recorded as `unlisted` 1.4.10. The two claimant fields stay as above: 1.3.5 is "specifically scoped to inputs collecting information about the user", and nothing on the page says the claimant is the person filling in the form. They are left for an engine fix, not recorded. That fix is #443: "claimant" is now one of the words for someone other than the user, so the latest run asks nothing on those two fields and GDS has no unmatched findings left. Since batch 24, GDS has three unmatched `needs-review` questions again, from the pixel score of `at/image-of-text` (#478, 1.4.5): two on the BBC logo (`bbc-blocks-dark.png`, on the pages for an alt attribute that is a file name and for inappropriate alt text), whose alt text doesn't say it is a logo, and one on `sale.jpg` on `tests/images-image-with-partial-text-alternative`, which is a picture of words. All three pages are failing pages built to test 1.1.1, so these are unscored, not noise on passing pages. They haven't been checked by a person yet. Since batch 27 (#488), the pixel score leaves out images whose alt text is a file name, an address or a placeholder, and one-word images 32 px tall or less, so the two BBC logo questions are gone. The `sale.jpg` question remains; whether to record it as `unlisted` 1.4.5 still needs a person to check.

The ACT examples have the same problem: an example tests one rule, so a passed example can have a real barrier on the same criterion that another rule catches. These are recorded in `fixtures/external/act-rules/scoring.json` (#189, proposed in #277), in the same shape. Every ACT rule we score maps to one or two criteria, so an unlisted barrier usually leaves the example nothing to measure. Then the example is listed under "excluded" with the check note instead of being scored. After the CI run of 20 December 2026, three passed examples are recorded:

| Example                                                                                             | Rule and selector                                          | Barrier                                                                                                                                                                                                             | SC    |
| --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| e086e5 "Form field has non-empty accessible name", Passed Example 6                                 | `static/aria-required-attr` on `body > div:nth-of-type(2)` | A disabled `role="combobox"` with no `aria-expanded`. WAI-ARIA 1.2 requires it and dropped its implicit `false`. ACT rule [4e8ab6](https://www.w3.org/WAI/standards-guidelines/act/rules/4e8ab6/) Failed Example 5. | 4.1.2 |
| e086e5 "Form field has non-empty accessible name", Passed Example 7                                 | `static/aria-required-attr` on `body > div`                | A `role="checkbox"` with no `aria-checked`. WAI-ARIA 1.2 requires it and has no implicit value. ACT rule 4e8ab6 Failed Example 3.                                                                                   | 4.1.2 |
| 4b1c6c "Iframe elements with identical accessible names have equivalent purpose", Passed Example 10 | `static/frame-title` on `#container`                       | The outer `srcdoc` frame has no accessible name, no negative `tabindex` and isn't decorative, so it fails ACT rule [cae760](https://www.w3.org/WAI/standards-guidelines/act/rules/cae760/).                         | 4.1.2 |

ACT rule 4e8ab6 maps to 4.1.2 only as a secondary requirement, because some browsers fall back on a default value when a required state is missing. We keep axe's `violation` anyway: the DOM proves a MUST in WAI-ARIA 1.2 is broken, and the state a person hears then depends on the browser (decision of 20 December 2026, `docs/decisions/2026-12-20-toggle-states-stale-names-and-frame-purpose.md`). From the next run these three examples leave the 336 scored passed examples (333 remain), so the ACT row has no false `violation` left.

Five more passed examples pass only half of [2.5.4 Motion Actuation](https://www.w3.org/WAI/WCAG22/Understanding/motion-actuation.html), which asks for both: the function can also be operated through user interface components, and responding to motion can be disabled. ACT rule [7677a9](https://www.w3.org/WAI/standards-guidelines/act/rules/7677a9/) tests only the first half and [c249d5](https://www.w3.org/WAI/standards-guidelines/act/rules/c249d5/) only the second. 7677a9 Passed Examples 2, 3 and 4 give Decrease Value and Increase Value buttons (in Example 4, inside a "Control panel" overlay), but their motion listener changes the slider on every event and nothing on the page turns it off. c249d5 Passed Examples 2 and 3 have a "Disable Motion Actuation" checkbox, but the range input is disabled and no button or other control changes the value. On each, `at/motion-actuation` asks a question that names the missing half, and the question is right: the example makes no claim about that half. They were checked against the page source and `test-assets/7677a9/slider.js` and recorded as `unlisted` 2.5.4 with the maintainer's approval on 31 December 2026 (decision of 21 December 2026, `docs/decisions/2026-12-21-media-text-alternatives-and-motion-probe.md`). Both rules map only to 2.5.4, so the five examples are now excluded from scoring, not scored without it. In the run of 31 December 2026 on `106bbac` (batch 28), the scored passed examples dropped from 333 to 328 and the five `at/motion-actuation` questions left the ACT noise, which went from 12 findings on 11 pages to 7 findings on 6 pages. Recall didn't change.

Two passed examples of ACT rule [7d6734](https://www.w3.org/WAI/standards-guidelines/act/rules/7d6734/) (SVG element with explicit role has non-empty accessible name), Passed Examples 1 and 3, draw only a yellow circle (`fill="yellow"`) on the white page, about 1.07:1, under the question "How many circles are there?". The circle is needed to understand the content, so [1.4.11 Non-text Contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html) asks 3:1 for it, and `visual/graphic-contrast` (#194 item 4) asks about it as `needs-review`. They are recorded as `unlisted` 1.4.11 (1 January 2027, following the #495 precedent). The rule maps only to 1.1.1, so both examples stay scored on 1.1.1 and the 1.4.11 questions count as outside the source's scope, as they already did: the record says they are real barriers, not noise, and the ACT noise and scored pages don't change.

Two failed examples are labelled with the AI layer instead of the layer the fixed table gives their criterion (#400, maintainer decision of 1 January 2027): [e7aa44](https://www.w3.org/WAI/standards-guidelines/act/rules/e7aa44/) Failed Example 1 (audio, 1.2.1) and [c5a4ea](https://www.w3.org/WAI/standards-guidelines/act/rules/c5a4ea/) Failed Example 3 (video, 1.2.3). Each has the same markup as its passed twin: text next to the player that says it is the alternative. The failure is in the words. In e7aa44 the transcript doesn't say what the audio says, and in c5a4ea the text is one sentence shorter than the video. Only listening to or watching the media shows it, so no deterministic check can tell the failed example from the passed one. `scoring.json` gives each a `layer` of `ai` and a one-line `layerReason`, and the generator puts that layer on the expected issue (it allows only `ai`, and only on failed examples). Both rules were already in the subjective group. Without a model both stay unmatched, but they now count under the AI layer in "Recall by expected layer", not as misses of the accessibility tree layer. An opt-in AI judge that compares the text with the media (#400 item 2) is what can match them. Which issues match doesn't change.

### Known disagreements with a source

Sometimes a source lists a barrier that WCAG itself accepts as met. We don't change an engine to agree with the source then. The item is marked `outOfScope` in the mapping with the reason, so it is listed under "excluded" in `fixtures/expected/external/<source>.json` instead of being scored as a miss.

- **GDS "Placeholder no label"** (`tests/forms-placeholder-no-label.html`). The search field has only a placeholder, but it sits next to a submit button labelled "Search". [Technique G167: Using an adjacent button to label the purpose of a field](https://www.w3.org/WAI/WCAG22/Techniques/general/G167) is a sufficient technique for [3.3.2 Labels or Instructions](https://www.w3.org/WAI/WCAG22/Understanding/labels-or-instructions.html), so `at/placeholder-only-label` deliberately doesn't report a single field shown next to a button that names its purpose. GDS lists the page as a failure. Reason recorded: "G167: the adjacent Search button labels the field".

### Rows that can't be matched offline: W3C BAD 1.4.1 on Tickets and Survey

Two of the eight 1.4.1 rows can't be matched by any engine against the mirrored pages, so they stay in the misses (#200):

- **Tickets** (`w3c-bad/before-tickets/1.4.1`). BAD's report fails 1.4.1 and cites only [F73](https://www.w3.org/WAI/WCAG22/Techniques/failures/F73) (links not visually evident without colour vision). Neither the report nor BAD's annotated Tickets page names an element, and the mirrored page has no link in a block of text that relies on colour: its navigation links are images, and its only text links, in the copyright line at the bottom, keep the browser's underline. With nothing on the page to find, no 1.4.1 finding can match the row.
- **Survey** (`w3c-bad/before-survey/1.4.1`). The report cites F73, as on Tickets, and [F81](https://www.w3.org/WAI/WCAG22/Techniques/failures/F81) (required or error fields identified only by colour). The F81 barrier is on the page W3C's server returns when the survey is sent with questions unanswered ("Citylights Survey - Submission Failed"): the unanswered questions' headings are wrapped in `<font color="red">` and nothing else marks them. The form posts to `survey.php` on w3.org. The offline mirror has no server, so submitting the form leads to a page the mirror doesn't have, and the states engine never sees the error page. The survey page as it first loads marks no field by colour.

The Home and News rows are F73 on links whose underline is removed (Home's "Read More..." links, the links in News's main column), which `visual/link-color-only` reads; the last run matched both.

Neither missed row is a link that shows its underline only on hover or focus: the Survey page's main column has no link at all, and Tickets' text links keep their underline. That case is covered anyway: a link under 3:1 against the text is reported as F73 whatever its hover and focus styles add, and `fixtures/site/visual/link-color-only.html` seeds one.

## Noise on passing pages

The 340 passing pages (ACT passed examples and the four BAD "after" pages) drew 119 findings: 99 `needs-review`, 16 `likely` and 4 `violation` (those 4 are in the table above).

- **Color contrast questions on BAD "after" pages (53).** Table cells and text blocks where axe-core can't compute the contrast and the pixel measurement doesn't settle it either. The axe-core layer alone asks 132 such questions on these pages; the pixel pass settles the rest.
- **`static/frame-title-unique` (14).** ACT iframe examples where two frames share a title on purpose because they have the same content.
- **Media and motion questions (23).** `at/media-alternative-missing`, `at/motion-actuation` and `visual/motion-without-pause` ask on ACT media examples that do have an alternative, because we can't tell whether the alternative is complete.
- **`keyboard/focus-order-backward` (4, `likely`).** One on each BAD "after" page, always on the main navigation link for the current page. The current item holds a sub-panel drawn below the menu row, and Tab goes from the sub-panel back up to the next item. That order follows the menu's structure, so since #196 the rule treats it as a return from nested navigation and no longer reports it; the CI run of 20 December 2026 had none of these findings. The rule also no longer cites 1.3.2 (#199), so a focus-order finding can't count as a reading-order match on a page scored as a whole.

`needs-review` noise costs a reviewer a yes/no answer. It never fails a build, but too many questions make people ignore them, so it is tracked.

## Results by page

The report has a "Results by page" table: for each page with expected issues, how many were found, the rules whose findings matched them, the criteria of the issues that were missed, and the criteria of found issues that no matching finding cites. `latest.json` has the same detail per issue in `overall.matched` and `overall.missed`, so a match can be traced to the rule that earned it without scanning again.

## Precision by tier and questions per page

The report has a "Reporting-only metrics (all sources)" table and a "Precision by tier" section for all sources together: precision of `likely` and `needs-review` (findings in the source's scope that match an expected issue ÷ all such findings of the tier), the same by success criterion, review questions per page, instance recall and recall by issue type. Every source's own numbers are in `latest.json` under `sources[].result`. Most external issues use the `*` selector, so instance recall covers only the few that name an element and says how many page-level issues it left out. Questions per page count every `needs-review` finding on the page, in the source's scope or not, because a reviewer answers them all. None of these numbers gates CI yet; see `tools/bench/README.md` for the definitions.

## Objective and subjective ACT rules

Some ACT rules can be decided by a tool, and some need a person: is this alt text descriptive, is this heading descriptive, is this transcript equivalent to the video. Deterministic checkers do far worse on the second kind, so one recall number over both hides where we stand. Since #187 the report has a "Results by group: W3C ACT Rules test cases" table that scores the two groups apart: pages, recall, precision of each tier and noise, then recall by success criterion for each group. The JSON has the same in `sources[].result.byGroup` (and `overall.byGroup`, which only ACT pages are in).

Each scored rule's group is in `fixtures/external/act-rules/rule-groups.json`, read from the rule's own metadata rather than our judgment. A rule is **subjective** when its [input aspects](https://www.w3.org/TR/act-rules-format-1.1/#input-aspects) include Language, Audio output or Visual output: a person has to read text for its meaning, listen or watch. For a composite rule, the input aspects of its input rules count. Every other rule is **objective**: its outcome follows from the DOM, CSS and the accessibility tree. Two rules are exceptions, each with its reason in the file:

- `e88epe` "Image not in the accessibility tree is decorative" is subjective. Its input aspects list no Language, but whether an image is purely decorative is a person's call.
- `afw4f7` "Text has minimum contrast" is objective. Language only sets aside text that is decorative or expresses no human language; the expectation is a measured ratio.

That gives 20 subjective rules (descriptive names, headings, labels, links and titles; decorative images; language of text; error messages; images of text; visual references; bypass blocks; autoplaying audio; audio and video alternatives) and 38 objective ones. The generator fails when a scored rule has no entry, an entry names no scored rule, or a group doesn't follow from its input aspects without an override. The numbers are reported, not gated.

A subjective failed example is "needs-review expected": the honest answer from a tool is a question for a person, so a `needs-review` finding on the right element counts as a match, as a finding of any tier always has. The group table is followed by "Matches by tier": for each group, how many matched issues were matched at best by a `violation`, by a `likely` finding, or only by a `needs-review` question, and the recall without those questions. For the subjective group that shows both readings: recall when a person answers the questions, and recall from the tool alone. The JSON has the same in `byGroup.<group>.matchedByTier` and `recallWithoutNeedsReview`. This is reporting only: precision of `violation` is computed as before.

## GOV.UK input purpose patterns (1.3.5)

Scanners check that an `autocomplete` token is valid; WCAG 1.3.5 Identify Input Purpose also fails when a field that collects the user's own data has no token, or a token that names the wrong purpose ([Understanding 1.3.5](https://www.w3.org/WAI/WCAG22/Understanding/identify-input-purpose.html), failure F107). The other sources test 1.3.5 only through the ACT rule for invalid values (10 failed examples). The GOV.UK Design System is the one public answer key we know of, written by people, that gives the right token for each field of common forms (#208), so `govuk-patterns` scores us on missing and wrong tokens:

- **Passing pages:** GOV.UK's own examples for names, addresses (multiple inputs and textarea), date of birth, email and phone numbers (UK and international), copied unmodified. Any 1.3.5 finding on them is noise.
- **Barrier pages:** a copy of each with every token removed (12 fields, kind `missing`), and five copies with valid tokens for the wrong purpose, such as `given-name` on a full-name field or the day and month tokens swapped (7 fields, kind `wrong`). `fixtures/external/govuk-patterns/barriers.json` lists each change, and the generator rebuilds every copy from GOV.UK's page and fails if a file differs.
- **Matching:** each expected issue names its field (`#dob-day`), unlike the other sources, so a finding must be on that field. Pages are scored on 1.3.5 only, because the guidance makes no other claim; findings on other criteria are outside scope.
- **Split recall:** the report's recall by kind for 1.3.5 shows missing and wrong tokens apart.

GOV.UK's address example gives the county field no token, so a 1.3.5 finding there counts against us. Since #443 a bare "County" label points to no purpose (`address-level1` is the top-level area, which in the UK is the post town), so the latest run has no finding there. Where the tokens come from and exactly what was changed is in [`fixtures/external/govuk-patterns/SOURCE.md`](../fixtures/external/govuk-patterns/SOURCE.md).

## 4.1.2 by name, role, state and value

The "Recall by kind" table also splits 4.1.2 Name, Role, Value into which part assistive technology gets wrong (#189): `name`, `role`, `state` and `value` (`RECALL_KINDS` in `packages/core/src/expected.ts`). The external sources mostly test names, so the split shows how little of the rest they reach:

- **W3C ACT:** the failed examples of the seven "has non-empty accessible name" rules (button, link, form field, iframe, menuitem, summary) and of 4b1c6c (iframes that share a name but not a purpose) are `name`. Those of 307n5z (focusable content inside an element whose children are presentational) and 6cfa84 (focusable content inside `aria-hidden`) are `role`: the control isn't exposed as a control. The generator reads these from `ACT_KINDS`.
- **GDS:** the eight 4.1.2 items (empty button, missing or broken labels, iframe titles) are `name`, from `kind` in `fixtures/external/alphagov/wcag-map.json`.
- **W3C BAD:** the report's 4.1.2 entry on each "before" page lists F68 and F89 (missing names) and F79 (focus state). It is one page-level issue, so it takes the kind two of its three failures share, `name` (`BAD_KINDS` in the generator).

In the latest run all 61 are found: 50 `name` and 11 `role`. States and values (stale `aria-expanded`, `aria-checked`, `aria-pressed`, `aria-valuenow`) come only from the seeded fixtures, where all 29 are found (27 `state`, 2 `value`). No external source here tests them.

### Against the axe-core layer

A second table, "4.1.2 by kind: Clear A11Y and the axe-core layer" (#189, #562), counts every issue that lists 4.1.2, including the ten that list it after another criterion (image buttons under 1.1.1, fake buttons under 2.1.1, blank links under 2.4.4), and shows for each kind how many Clear A11Y found and how many an axe-core rule (`static/`) found in the same run. Those ten have no 4.1.2 `kind`, so their kind is read from the description ("role=button", "fake button" and "aria-hidden" are `role`; "alt", "label" and "link text" are `name`), then the rule id; anything left is `other` and listed by id for a person to tag. The JSON has the same in `breakdowns.kind412`.

Recomputed from the committed results (`bench-results/external/latest.json`, main on 2027-01-02):

| Kind      | Expected | Clear A11Y | axe-core layer |
| --------- | -------- | ---------- | -------------- |
| `name`    | 58       | 58         | 57             |
| `role`    | 13       | 13         | 11             |
| All 4.1.2 | 71       | 71         | 68             |

The axe-core column matches the separate axe-only run (`axe-only.json`: 68/71, the same three issues missed): GDS's uninformative alt text on an image button (`name`), and the fake button and the `role="button"` link that Space doesn't activate (`role`). On the seeded fixtures the same table shows where the rest of the gap is: of 115 4.1.2 issues, Clear A11Y finds 114 and the axe-core rules 48, with `role` at 30 against 7, `state` at 27 against 5 and `value` at 2 against 0.

## 1.3.2 by technique

The report also splits 1.3.2 Meaningful Sequence by the failure or technique of [Understanding 1.3.2](https://www.w3.org/WAI/WCAG22/Understanding/meaningful-sequence.html) each issue is about (#199, #562): F1 (meaning changed by positioning with CSS), F32 (spaces inside a word), F33 (spaces making columns), F34 (spaces making a table), F49 (a layout table that doesn't make sense linearized), and H34 and H56 (mixed-direction text with no direction marks or `dir`). The technique comes from the entry's optional `techniques` tag, else the codes its description names, else its rule's technique; an issue about two techniques counts in both rows, and one with none is `other` and listed. The JSON has the same in `breakdowns.technique132`.

W3C BAD's report names its failures, so its home and news pages count under both F1 and F49. Its tickets and survey entries say only "fail", and the GDS item says only that the source order is wrong, so those three are `other`. In the committed results all five are found, and the axe-core layer finds none; on the seeded fixtures Clear A11Y finds all 22 scored 1.3.2 issues (F1 11, F32 2, F33 1, F34 1, F49 4, H34 1, H56 2) and the axe-core layer none.

## Gaps

The report ends with a "Gaps (ADR 0026)" section: how many page views had an engine report an unfinished check (a cap, a time budget, a failed read), and how many scans would make a run `partial`, with those page views broken down by reason, by engine, and by whether only named rules or a whole engine's checks went unchecked. Page views that were too short for a rule to judge (reason `too-little-text`, such as the many W3C ACT examples with a few words of text that language detection can't read) are not counted as gaps or as partial: a separate "Too little text" line counts them by rule (ADR 0026 Amendment 1). It is counting only and never changes recall or precision. The JSON has the same numbers in `gaps`, overall and for each source. Each row also has an Examples column that names up to 3 of its page views as `source/page` (plus `+N more`), so you can see which pages had the gap; the JSON lists them all in `views`.

## Caveats

- **Issues with several criteria.** Since #187, an issue counts under every criterion it lists, and as matched under a criterion only when a matching finding cites it. Before that, it counted only under its first criterion, matched or not by findings on any of them. The tables above are from a run before the change; the next run's per-criterion rows and the ranked misses will move, while overall recall stays the same.
- **`*` selectors.** The GDS, BAD and ACT sources don't name elements in a form we can match, so any finding with the right success criterion on the right page counts. On single-barrier GDS and ACT pages that is close to exact. On BAD pages, several barriers under one criterion count once, in both directions.
- **Our mapping of GDS barriers to WCAG.** GDS doesn't give criteria. `fixtures/external/alphagov/wcag-map.json` maps each test from its name and markup, written before any scan. Changing it changes the score, visibly in review.
- **ACT examples are fragments.** Many have no title, language or landmarks. Findings outside the rule's success criteria are reported as "outside scope" (577 on ACT pages) and not counted as noise.
- **BAD reports predate WCAG 2.1.** Findings on criteria added later are outside scope (79 on BAD pages).
- **No AI provider.** The default configuration; see miss group 1.
- **Not a real audit.** These are demonstration and test pages. The number that matters for your team comes from your own audit: [Score against your own audit](audit-import.md).

## 2.4.1 diagnostic: one row per bypass mechanism

Five 2.4.1 issues across the scored sources don't say much about how each way past a repeated block is handled. W3C ACT splits Bypass Blocks (`cf77f2`, scored) into four atomic rules, one per mechanism: a block that can be collapsed (`3e12e1`), an instrument to move focus such as a skip link (`ye5d6e`), a heading at the start of the content (`047fe0`) and a landmark around it (`b40fd1`). They map to no WCAG criterion on their own, so they are excluded from scoring, but their 38 passed and failed examples are vendored in `fixtures/external/act-rules` and run as an unscored diagnostic with the ACT source (#206).

Each example is scanned on its own and sorted by what the scan said about 2.4.1: **flagged** (a `violation` or `likely` finding), **asked** (a `needs-review` question), **verified** (an engine operated a bypass and recorded a pass, [ADR 0003](adr/0003-engine-pass-records.md)) or **silent**. On passed examples, every "asked" is a question a reviewer answers for nothing; on failed examples, "verified" or "silent" is a miss. The report is `bench-results/external/bypass-diagnostic.{md,json}`, separate from recall and precision, and the external workflow adds it to the job summary.

The heading and landmark rows are expected to stay mostly silent on passed examples: headings and landmarks satisfy axe's `bypass` rule, and Clear A11Y doesn't yet navigate them the way a screen reader user does (the issue's follow-up on virtual screen reader navigation).

## Reproduce it

```sh
pnpm install && pnpm exec playwright install chromium
pnpm nx run bench:run -- --suite=external                    # all four sources
pnpm nx run bench:run -- --suite=external --engines=static   # axe-core layer only
pnpm nx run bench:run -- --suite=external --sources=w3c-bad --filter=before
```

Results are written to `bench-results/external/latest.{json,md}`, and the 2.4.1 diagnostic to `bench-results/external/bypass-diagnostic.{json,md}` (when the ACT source runs). The expected findings are rebuilt from the vendored sources by `node fixtures/scripts/external-expected.mjs`; the fixtures test fails if they drift.

The external run also writes `bench-results/external/target-size-disagreements.{json,md}` (#562), and the seeded run writes `bench-results/target-size-disagreements.{json,md}`: the targets where axe-core's `target-size` and `visual/target-size` disagree, for the adjudicated head-to-head in #502. Each list has the targets only one rule reported, and, in their own table, the targets axe-core reported that engine-visual measured and passed (a click area of at least 24 by 24 CSS px, the spacing test, the inline or user-agent exception, or an equivalent link), with axe-core's tier, the measured size and engine-visual's reason. The runner resolves those axe-core findings before scoring ([ADR 0034](adr/0034-settling-rules.md)), so they are in no score; the list reads the runner's record of them. On the external list, the "Expected files" column says whether the source lists a 2.5.8 barrier on that target. It is reporting only: it changes no score, no match and no field of `latest.json`. The external workflow's `bench-results-external` artifact carries it (see `tools/bench/README.md`).

## In CI, and refreshing the committed results

The `External benchmark` workflow (`.github/workflows/bench-external.yml`) runs `bench:run -- --suite=external` on GitHub Actions. It needs no network beyond installing dependencies and Chromium, uses no secrets, and runs:

- on every push to `main` that changes something the results depend on (the engines, `core`, `browser`, `ai`, `crawler`, `runner`, `test-utils`, `fixtures/external`, `fixtures/expected/external`, `tools/bench`, or the lockfile);
- on demand: `gh workflow run bench-external.yml` (add `-f ref=<branch, tag or commit>` to benchmark something other than `main`, and `-f engines=<engines> -f label=<name>` to measure only some engines under a label).

Each run writes `latest.md` to its job summary and uploads `bench-results/external/` as the artifact `bench-results-external`. The seeded benchmark runs in `ci.yml` and uploads `bench-results/` as the artifact `bench-results`.

### Comparing a branch with main

Before merging a change that can move the external results, start a full run on the branch: `gh workflow run bench-external.yml --ref <branch> -f ref=<branch>`. When the run is started by hand, has no label and benchmarks a ref other than `main`, its last step downloads the `bench-results-external` artifact of main's latest successful push run and adds a comparison to the job summary, below the branch's own results:

- matched / expected, recall, `violation` findings, false positives and partial page views for main and the branch;
- matched issues lost and gained (by expected issue id);
- false positives, correct-pattern noise and unmatched findings, removed and new (by page, rule and selector);
- the gap rows (engine, reason, rule) with the page views each had on main and on the branch.

It opens with one line saying whether the branch lost a matched issue or added a false positive or noise. Look at those first. The comparison only counts: it never rescores either run. It uses only the run's `GITHUB_TOKEN` (with `actions: read`). When main's artifact isn't there, for example on a fork or after the artifact expired, the step adds a notice and the run still passes. Main's latest push run can be a commit or two behind the branch's base, and the summary names the commit it compared with.

To compare two results yourself, for example two downloaded artifacts:

```sh
pnpm nx run bench:compare -- --base=<main's folder or latest.json> --head=bench-results/external
```

It prints the same markdown (`--out=<file>` writes it to a file; `--base-label` and `--head-label` name the two sides).

A refresh PR (`chore(bench): refresh benchmark results`) takes both from CI instead of running them locally. Use a CI run and an external run for the same `main` commit: the external run's title and job summary name the commit it benchmarked.

```sh
gh run list --workflow=ci.yml --branch=main --status=success --limit=5
gh run list --workflow=bench-external.yml --status=success --limit=5

tmp=$(mktemp -d)
gh run download <ci-run-id> -n bench-results -D "$tmp/seeded"
gh run download <external-run-id> -n bench-results-external -D "$tmp/external"

cp "$tmp"/seeded/latest.json "$tmp"/seeded/latest.md bench-results/
cp "$tmp"/external/latest.json "$tmp"/external/latest.md bench-results/external/
```

Download into an empty folder and copy only `latest.*`: `gh run download` can refuse to overwrite files that already exist, and the `bench-results` artifact also carries copies of the other committed files from its checkout. Then update the numbers in the README benchmark block and on this page from the new `latest.md` files. A full run doesn't write the axe-core-only comparison (`axe-only.*`). If that row needs refreshing, start a labelled run that uses only the axe-core layer:

```sh
gh workflow run bench-external.yml -f engines=static -f label=axe-only
gh run list --workflow=bench-external.yml --status=success --limit=5   # its title ends in ", axe-only"
gh run download <axe-only-run-id> -n bench-results-external-axe-only -D "$tmp/axe-only"
cp "$tmp"/axe-only/axe-only.json "$tmp"/axe-only/axe-only.md bench-results/external/
```

A labelled run uploads its results as the artifact `bench-results-external-<label>` (here `bench-results-external-axe-only`), on the run's summary page under Artifacts, and its job summary names the label and engines. Copy only `axe-only.*` from it: the artifact also holds a `latest.*` with the same axe-only numbers, which must not replace the full run's `latest.*`. A labelled run has its own concurrency group, so it doesn't cancel a full run of the same ref, and `engines` needs a `label`, so a one-layer run never uploads under the full run's artifact name.
