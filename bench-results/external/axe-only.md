# Clear A11Y external benchmark: axe-only

Generated 2027-01-02T02:51:15.031Z. Test material we did not write: 4 source(s), 705 scored pages (339 passing examples), 445 expected issues taken from each source's own published issue list. Scanned offline. Seeded results are reported separately (`bench-results/latest.md`).

| Source | Pages (passing) | Recall (any tier) | Precision of `violation` | Noise on passing pages | Findings outside the source's scope | Excluded list items |
|---|---|---|---|---|---|---|
| [W3C ACT Rules test cases](https://www.w3.org/WAI/standards-guidelines/act/rules/) | 600 (328) | 65.8% (179/272) | 100.0% (181/181) | 8 of 328 pages (8 findings) | 338 | 38 |
| [GDS accessibility tool audit test pages](https://github.com/alphagov/accessibility-tool-audit) | 78 (0) | 35.8% (29/81) | 100.0% (56/56) | n/a (no passing pages) | 3 | 61 |
| [GOV.UK Design System patterns (input purpose)](https://design-system.service.gov.uk/) | 19 (7) | 0.0% (0/19) | n/a (0/0) | 0 of 7 pages (0 findings) | 0 | 0 |
| [W3C WAI Before and After Demonstration (BAD)](https://www.w3.org/WAI/demos/bad/) | 8 (4) | 27.4% (20/73) | 100.0% (172/172) | 4 of 4 pages (129 findings) | 16 | 37 |
| **All external sources** | 705 (339) | 51.2% (228/445) | 100.0% (409/409) | 12 of 339 pages (137 findings) | 357 | 136 |

Findings: 580 counted (violation 409, likely 4, needs-review 167).

## Recall by expected layer

| Layer | Recall | Matched / expected |
|---|---|---|
| ai | 22.5% | 16/71 |
| at | 61.1% | 99/162 |
| keyboard | 7.7% | 3/39 |
| states | 0.0% | 0/11 |
| static | 57.8% | 52/90 |
| visual | 75.0% | 42/56 |
| voice | 100.0% | 16/16 |

## Issues found, by the layer that found them

| Layer | Issues |
|---|---|
| static | 228 |

## Recall by WCAG success criterion

An issue counts under every success criterion it lists, and as matched under a criterion only when a matching finding cites that criterion. Overall recall counts each issue once, so these rows can add up to more than the totals.

| SC | Title | All sources | act-rules | alphagov | govuk-patterns | w3c-bad |
|---|---|---|---|---|---|---|
| 1.1.1 | Non-text Content | 61.0% (25/41) | 18/26 | 3/11 | – | 4/4 |
| 1.2.1 | Audio-only and Video-only (Prerecorded) | 0.0% (0/8) | 0/6 | 0/2 | – | – |
| 1.2.2 | Captions (Prerecorded) | 100.0% (3/3) | 2/2 | 1/1 | – | – |
| 1.2.3 | Audio Description or Media Alternative (Prerecorded) | 0.0% (0/5) | 0/4 | 0/1 | – | – |
| 1.2.5 | Audio Description (Prerecorded) | 0.0% (0/4) | 0/3 | 0/1 | – | – |
| 1.3.1 | Info and Relationships | 53.5% (23/43) | 20/21 | 3/18 | – | 0/4 |
| 1.3.2 | Meaningful Sequence | 0.0% (0/5) | – | 0/1 | – | 0/4 |
| 1.3.3 | Sensory Characteristics | 0.0% (0/5) | 0/4 | 0/1 | – | – |
| 1.3.4 | Orientation | 0.0% (0/4) | 0/4 | – | – | – |
| 1.3.5 | Identify Input Purpose | 34.5% (10/29) | 10/10 | – | 0/19 | – |
| 1.4.1 | Use of Color | 0.0% (0/8) | – | 0/4 | – | 0/4 |
| 1.4.2 | Audio Control | 100.0% (2/2) | 2/2 | – | – | – |
| 1.4.3 | Contrast (Minimum) | 100.0% (18/18) | 11/11 | 3/3 | – | 4/4 |
| 1.4.4 | Resize Text | 50.0% (7/14) | 7/12 | 0/2 | – | – |
| 1.4.5 | Images of Text | 0.0% (0/9) | 0/5 | – | – | 0/4 |
| 1.4.10 | Reflow | 0.0% (0/1) | – | 0/1 | – | – |
| 1.4.12 | Text Spacing | 100.0% (14/14) | 14/14 | – | – | – |
| 1.4.13 | Content on Hover or Focus | 0.0% (0/1) | – | 0/1 | – | – |
| 2.1.1 | Keyboard | 15.4% (2/13) | 2/3 | 0/6 | – | 0/4 |
| 2.1.2 | No Keyboard Trap | 0.0% (0/6) | 0/5 | 0/1 | – | – |
| 2.1.4 | Character Key Shortcuts | 0.0% (0/2) | 0/2 | – | – | – |
| 2.2.1 | Timing Adjustable | 80.0% (4/5) | 4/4 | 0/1 | – | – |
| 2.2.2 | Pause, Stop, Hide | 50.0% (2/4) | 0/1 | 2/3 | – | – |
| 2.4.1 | Bypass Blocks | 20.0% (1/5) | 1/1 | – | – | 0/4 |
| 2.4.2 | Page Titled | 50.0% (8/16) | 6/9 | 2/3 | – | 0/4 |
| 2.4.3 | Focus Order | 0.0% (0/4) | – | 0/3 | – | 0/1 |
| 2.4.4 | Link Purpose (In Context) | 50.0% (17/34) | 11/25 | 2/5 | – | 4/4 |
| 2.4.6 | Headings and Labels | 0.0% (0/16) | 0/10 | 0/2 | – | 0/4 |
| 2.4.7 | Focus Visible | 0.0% (0/7) | 0/1 | 0/2 | – | 0/4 |
| 2.5.3 | Label in Name | 100.0% (16/16) | 16/16 | – | – | – |
| 2.5.4 | Motion Actuation | 0.0% (0/2) | 0/2 | – | – | – |
| 2.5.8 | Target Size (Minimum) | 100.0% (1/1) | – | 1/1 | – | – |
| 3.1.1 | Language of Page | 71.4% (15/21) | 8/13 | 3/4 | – | 4/4 |
| 3.1.2 | Language of Parts | 62.5% (10/16) | 9/13 | 1/3 | – | – |
| 3.2.1 | On Focus | 0.0% (0/4) | – | – | – | 0/4 |
| 3.2.2 | On Input | 0.0% (0/5) | – | 0/1 | – | 0/4 |
| 3.2.4 | Consistent Identification | 0.0% (0/4) | – | – | – | 0/4 |
| 3.3.1 | Error Identification | 0.0% (0/7) | 0/5 | 0/2 | – | – |
| 3.3.2 | Labels or Instructions | 0.0% (0/10) | – | 0/6 | – | 0/4 |
| 3.3.3 | Error Suggestion | 0.0% (0/1) | – | 0/1 | – | – |
| 4.1.2 | Name, Role, Value | 95.8% (68/71) | 52/52 | 12/15 | – | 4/4 |

## Results by group: W3C ACT Rules test cases

Each group of pages scored on its own, exactly like the whole run. W3C ACT examples are grouped by their rule: "subjective" when the rule's input aspects include Language, Audio output or Visual output (a person must read for meaning, listen or watch), "objective" otherwise, with the exceptions explained in `fixtures/external/act-rules/rule-groups.json`. Reported, not gated.

| Group | Pages (passing) | Recall (any tier) | Precision of `violation` | Precision of `likely` | Precision of `needs-review` | Noise on passing pages |
|---|---|---|---|---|---|---|
| Objective: a tool can decide the outcome | 406 (214) | 88.5% (170/192) | 100.0% (180/180) | n/a (0/0) | 76.9% (10/13) | 3 of 214 pages (3 findings) |
| Subjective: the outcome needs human judgment | 194 (114) | 11.3% (9/80) | 100.0% (1/1) | 100.0% (4/4) | 50.0% (5/10) | 5 of 114 pages (5 findings) |

Matches by tier: each matched issue counts once, under the most certain tier among the findings that matched it. A `needs-review` question on the right element counts as a match (on subjective rules it is the answer we expect from a tool); the last column leaves those matches out.

| Group | Matched by `violation` | Matched by `likely` | Matched only by `needs-review` | Recall (any tier) | Recall without `needs-review` |
|---|---|---|---|---|---|
| Objective: a tool can decide the outcome | 164 | 0 | 6 | 88.5% (170/192) | 85.4% (164/192) |
| Subjective: the outcome needs human judgment | 1 | 3 | 5 | 11.3% (9/80) | 5.0% (4/80) |

| SC | Title | objective recall | subjective recall |
|---|---|---|---|
| 1.1.1 | Non-text Content | 100.0% (18/18) | 0.0% (0/8) |
| 1.2.1 | Audio-only and Video-only (Prerecorded) | – | 0.0% (0/6) |
| 1.2.2 | Captions (Prerecorded) | – | 100.0% (2/2) |
| 1.2.3 | Audio Description or Media Alternative (Prerecorded) | – | 0.0% (0/4) |
| 1.2.5 | Audio Description (Prerecorded) | – | 0.0% (0/3) |
| 1.3.1 | Info and Relationships | 95.2% (20/21) | – |
| 1.3.3 | Sensory Characteristics | – | 0.0% (0/4) |
| 1.3.4 | Orientation | 0.0% (0/4) | – |
| 1.3.5 | Identify Input Purpose | 100.0% (10/10) | – |
| 1.4.2 | Audio Control | – | 100.0% (2/2) |
| 1.4.3 | Contrast (Minimum) | 100.0% (11/11) | – |
| 1.4.4 | Resize Text | 58.3% (7/12) | – |
| 1.4.5 | Images of Text | – | 0.0% (0/5) |
| 1.4.12 | Text Spacing | 100.0% (14/14) | – |
| 2.1.1 | Keyboard | 66.7% (2/3) | – |
| 2.1.2 | No Keyboard Trap | 0.0% (0/5) | – |
| 2.1.4 | Character Key Shortcuts | 0.0% (0/2) | – |
| 2.2.1 | Timing Adjustable | 100.0% (4/4) | – |
| 2.2.2 | Pause, Stop, Hide | 0.0% (0/1) | – |
| 2.4.1 | Bypass Blocks | – | 100.0% (1/1) |
| 2.4.2 | Page Titled | 100.0% (6/6) | 0.0% (0/3) |
| 2.4.4 | Link Purpose (In Context) | 100.0% (11/11) | 0.0% (0/14) |
| 2.4.6 | Headings and Labels | – | 0.0% (0/10) |
| 2.4.7 | Focus Visible | 0.0% (0/1) | – |
| 2.5.3 | Label in Name | 100.0% (16/16) | – |
| 2.5.4 | Motion Actuation | 0.0% (0/2) | – |
| 3.1.1 | Language of Page | 100.0% (8/8) | 0.0% (0/5) |
| 3.1.2 | Language of Parts | 100.0% (9/9) | 0.0% (0/4) |
| 3.3.1 | Error Identification | – | 0.0% (0/5) |
| 4.1.2 | Name, Role, Value | 100.0% (48/48) | 100.0% (4/4) |

## Recall by kind

Recall of a criterion split by the `kind` its expected entries are tagged with in `fixtures/expected/`: for 4.1.3 the action that shows the status message, for 1.3.5 what is wrong with the autocomplete token, for 4.1.2 whether the name, role, state or value is wrong. An issue counts under its primary criterion only, as matched when a matching finding cites that criterion. Entries of the criterion with no kind count as "other". Reported, not gated.

| SC | Title | Kind | Recall | Matched / expected |
|---|---|---|---|---|
| 1.3.5 | Identify Input Purpose | Missing token (`missing`) | 0.0% | 0/12 |
| 1.3.5 | Identify Input Purpose | Valid token, wrong purpose (`wrong`) | 0.0% | 0/7 |
| 1.3.5 | Identify Input Purpose | Invalid token (`invalid`) | 100.0% | 10/10 |
| 4.1.2 | Name, Role, Value | Name or description missing or wrong (`name`) | 100.0% | 50/50 |
| 4.1.2 | Name, Role, Value | Role missing, wrong or hidden (`role`) | 100.0% | 11/11 |

## 4.1.2 by kind: Clear A11Y and the axe-core layer

Every expected issue that lists 4.1.2 Name, Role, Value, at any position, split by the part assistive technology gets wrong. An issue whose first criterion is 4.1.2 takes its `kind` tag (the "Recall by kind" table counts only these); an issue that lists 4.1.2 after another criterion takes its kind from its description, then its rule id, or counts as "other". Found means matched by a finding that cites 4.1.2. The axe-core column counts the issues an axe-core rule (`static/`) matched in the same run. It can differ slightly from a separate axe-only run (`--engines=static`), where no other engine opens menus or dialogs first. Reporting only.

| Kind | Expected | Clear A11Y | axe-core layer |
|---|---|---|---|
| Name or description missing or wrong (`name`) | 58 | 98.3% (57/58) | 98.3% (57/58) |
| Role missing, wrong or hidden (`role`) | 13 | 84.6% (11/13) | 84.6% (11/13) |
| **All 4.1.2** | 71 | 95.8% (68/71) | 95.8% (68/71) |

Kind from: the `kind` tag 61 · the description 10.

## 1.3.2 by technique: Clear A11Y and the axe-core layer

Every expected issue that lists 1.3.2 Meaningful Sequence, split by the failure or sufficient technique of Understanding 1.3.2 it is about. The technique comes from the entry's optional `techniques` tag, else the codes its description names, else its rule id; an issue about two techniques counts in both rows, so the rows can add up to more than the total. H34 and H56 rows are text whose direction needs marks or `dir` and has neither. Found means matched by a finding that cites 1.3.2; the axe-core column counts issues an axe-core rule matched in the same run. Reporting only.

| Technique | What it is about | Expected | Clear A11Y | axe-core layer |
|---|---|---|---|---|
| F1 | Changing the meaning of content by positioning information with CSS | 2 | 0.0% (0/2) | 0.0% (0/2) |
| F49 | An HTML layout table that does not make sense when linearized | 2 | 0.0% (0/2) | 0.0% (0/2) |
| Other | no technique named | 3 | 0.0% (0/3) | 0.0% (0/3) |
| **All 1.3.2** | each issue once | 5 | 0.0% (0/5) | 0.0% (0/5) |

Technique from: the description 2 · nothing (other) 3.

Not classified (3), counted as "other"; tag them to move them to a technique:

- `alphagov/content-content-is-not-in-correct-reading-order-in-source-code`: Content: Content is not in correct reading order in source code
- `w3c-bad/before-tickets/1.3.2`: 1.3.2 Meaningful Sequence: fail
- `w3c-bad/before-survey/1.3.2`: 1.3.2 Meaningful Sequence: fail

## Reporting-only metrics (all sources)

| Metric | Value |
|---|---|
| Precision of `likely` (reporting only) | 100.0% (4/4) |
| Precision of `needs-review` (reporting only) | 17.4% (29/167) |
| Review questions per page | mean 0.41, max 53 (`w3c-bad/WAI/demos/bad/after/tickets.html`); 289 on 146 of 705 pages |
| Instance recall | 0.0% (0/19); 426 page-level issues left out |
| Recall by issue type | 52.1% (228/438) |

## Precision by tier

Precision of a tier = findings of that tier that match an expected issue ÷ all findings of that tier; findings on correct-pattern pages count against it. For `likely` and `needs-review` it is a lower bound: an unmatched finding on a barrier page may be a real barrier with no expected entry yet (see "Unmatched findings"). These numbers are reported, not gated: no threshold fails CI yet.

| Tier | Precision | Matched / findings | Unmatched on barrier pages | On correct-pattern pages |
|---|---|---|---|---|
| violation | 100.0% | 409/409 | 0 | 0 |
| likely | 100.0% | 4/4 | 0 | 0 |
| needs-review | 17.4% | 29/167 | 1 | 137 |

### Precision by WCAG success criterion

A finding counts under every criterion it cites. Each cell is precision (matched / findings); – means no findings of that tier.

| SC | Title | violation | likely | needs-review |
|---|---|---|---|---|
| 1.1.1 | Non-text Content | 100.0% (143/143) | – | – |
| 1.2.2 | Captions (Prerecorded) | – | – | 75.0% (3/4) |
| 1.3.1 | Info and Relationships | 100.0% (35/35) | – | 100.0% (4/4) |
| 1.3.5 | Identify Input Purpose | 100.0% (10/10) | – | – |
| 1.4.2 | Audio Control | – | – | 100.0% (2/2) |
| 1.4.3 | Contrast (Minimum) | 100.0% (22/22) | – | 10.1% (15/148) |
| 1.4.4 | Resize Text | 100.0% (7/7) | – | – |
| 1.4.8 | Visual Presentation | – | – | 100.0% (4/4) |
| 1.4.12 | Text Spacing | 100.0% (14/14) | – | – |
| 2.1.1 | Keyboard | 100.0% (2/2) | – | – |
| 2.1.3 | Keyboard (No Exception) | 100.0% (2/2) | – | – |
| 2.2.1 | Timing Adjustable | 100.0% (4/4) | – | – |
| 2.2.2 | Pause, Stop, Hide | 100.0% (2/2) | – | – |
| 2.4.1 | Bypass Blocks | – | – | 20.0% (1/5) |
| 2.4.2 | Page Titled | 100.0% (8/8) | – | – |
| 2.4.4 | Link Purpose (In Context) | 100.0% (32/32) | – | – |
| 2.5.3 | Label in Name | 100.0% (16/16) | – | – |
| 2.5.8 | Target Size (Minimum) | 100.0% (26/26) | – | – |
| 3.1.1 | Language of Page | 100.0% (16/16) | – | – |
| 3.1.2 | Language of Parts | 100.0% (10/10) | – | – |
| 4.1.2 | Name, Role, Value | 100.0% (99/99) | 100.0% (4/4) | 100.0% (4/4) |

## Noise on passing examples, by rule

| Rule | Findings | Pages | Tiers |
|---|---|---|---|
| static/color-contrast | 132 | 7 | needs-review 132 |
| static/bypass | 4 | 4 | needs-review 4 |
| static/video-caption | 1 | 1 | needs-review 1 |

## Missed issues, by success criterion

| Rank | SC | Title | Missed / expected | By source | Examples |
|---|---|---|---|---|---|
| 1 | 1.3.1 | Info and Relationships | 20/43 | act-rules 1, alphagov 15, w3c-bad 4 | act-rules: Table header cell has assigned cells: Failed Example 3<br>alphagov: CSS: Non-decorative content inserted using CSS<br>alphagov: Forms: Field hint not associated with input |
| 2 | 1.3.5 | Identify Input Purpose | 19/29 | govuk-patterns 19 | govuk-patterns: Date input: date of birth, "Day": GOV.UK's guidance gives autocomplete="bday-day" ("To do this, set the autocomplete attr...<br>govuk-patterns: Date input: date of birth, "Month": GOV.UK's guidance gives autocomplete="bday-month" ("To do this, set the autocomplete ...<br>govuk-patterns: Date input: date of birth, "Year": GOV.UK's guidance gives autocomplete="bday-year" ("To do this, set the autocomplete at... |
| 3 | 2.4.4 | Link Purpose (In Context) | 17/34 | act-rules 14, alphagov 3 | act-rules: Link in context is descriptive: Failed Example 5<br>act-rules: Link in context is descriptive: Failed Example 6<br>act-rules: Link in context is descriptive: Failed Example 4 |
| 4 | 1.1.1 | Non-text Content | 16/41 | act-rules 8, alphagov 8 | act-rules: Image not in the accessibility tree is decorative: Failed Example 4<br>act-rules: Image not in the accessibility tree is decorative: Failed Example 2<br>act-rules: Image not in the accessibility tree is decorative: Failed Example 5 |
| 5 | 2.4.6 | Headings and Labels | 16/16 | act-rules 10, alphagov 2, w3c-bad 4 | act-rules: Heading is descriptive: Failed Example 3<br>act-rules: Heading is descriptive: Failed Example 1<br>act-rules: Heading is descriptive: Failed Example 2 |
| 6 | 2.1.1 | Keyboard | 11/13 | act-rules 1, alphagov 6, w3c-bad 4 | act-rules: Iframe with interactive elements is not excluded from tab-order: Failed Example 1<br>alphagov: Keyboard Access: Concertina items don't get keyboard focus<br>alphagov: Keyboard Access: Dropdown navigation - only the top level items receive focus |
| 7 | 3.3.2 | Labels or Instructions | 10/10 | alphagov 6, w3c-bad 4 | alphagov: Forms: Field hint not associated with input<br>w3c-bad: 3.3.2 Labels or Instructions: fail<br>w3c-bad: 3.3.2 Labels or Instructions: fail |
| 8 | 1.4.5 | Images of Text | 9/9 | act-rules 5, w3c-bad 4 | act-rules: HTML images contain no text: Failed Example 2<br>act-rules: HTML images contain no text: Failed Example 5<br>act-rules: HTML images contain no text: Failed Example 1 |
| 9 | 1.2.1 | Audio-only and Video-only (Prerecorded) | 8/8 | act-rules 6, alphagov 2 | act-rules: Video element visual-only content has accessible alternative: Failed Example 3<br>act-rules: Video element visual-only content has accessible alternative: Failed Example 2<br>act-rules: Video element visual-only content has accessible alternative: Failed Example 1 |
| 10 | 1.4.1 | Use of Color | 8/8 | alphagov 4, w3c-bad 4 | alphagov: Colour and Contrast: Colour alone is used to convey content<br>alphagov: Forms: Errors identified by colour only<br>alphagov: Links: Identifying links by colour alone |
| 11 | 2.4.2 | Page Titled | 8/16 | act-rules 3, alphagov 1, w3c-bad 4 | act-rules: HTML page title is descriptive: Failed Example 2<br>act-rules: HTML page title is descriptive: Failed Example 1<br>act-rules: HTML page title is descriptive: Failed Example 3 |
| 12 | 1.4.4 | Resize Text | 7/14 | act-rules 5, alphagov 2 | act-rules: Zoomed text node is not clipped with CSS overflow: Failed Example 5<br>act-rules: Zoomed text node is not clipped with CSS overflow: Failed Example 2<br>act-rules: Zoomed text node is not clipped with CSS overflow: Failed Example 1 |
| 13 | 2.4.7 | Focus Visible | 7/7 | act-rules 1, alphagov 2, w3c-bad 4 | act-rules: Element in sequential focus order has visible focus: Failed Example 1<br>alphagov: Colour and Contrast: Focus not visible<br>alphagov: Keyboard Access: Keyboard focus is not indicated visually |
| 14 | 3.3.1 | Error Identification | 7/7 | act-rules 5, alphagov 2 | act-rules: Error message describes invalid form field value: Failed Example 1<br>act-rules: Error message describes invalid form field value: Failed Example 2<br>act-rules: Error message describes invalid form field value: Failed Example 5 |
| 15 | 2.1.2 | No Keyboard Trap | 6/6 | act-rules 5, alphagov 1 | act-rules: Focusable element has no keyboard trap: Failed Example 2<br>act-rules: Focusable element has no keyboard trap: Failed Example 5<br>act-rules: Focusable element has no keyboard trap: Failed Example 3 |
| 16 | 3.1.1 | Language of Page | 6/21 | act-rules 5, alphagov 1 | act-rules: HTML page language subtag matches default language: Failed Example 3<br>act-rules: HTML page language subtag matches default language: Failed Example 2<br>act-rules: HTML page language subtag matches default language: Failed Example 5 |
| 17 | 3.1.2 | Language of Parts | 6/16 | act-rules 4, alphagov 2 | act-rules: HTML element language subtag matches language: Failed Example 1<br>act-rules: HTML element language subtag matches language: Failed Example 4<br>act-rules: HTML element language subtag matches language: Failed Example 3 |
| 18 | 1.2.3 | Audio Description or Media Alternative (Prerecorded) | 5/5 | act-rules 4, alphagov 1 | act-rules: Video element visual content has accessible alternative: Failed Example 2<br>act-rules: Video element visual content has accessible alternative: Failed Example 1<br>act-rules: Video element visual content has accessible alternative: Failed Example 3 |
| 19 | 1.3.2 | Meaningful Sequence | 5/5 | alphagov 1, w3c-bad 4 | alphagov: Content: Content is not in correct reading order in source code<br>w3c-bad: 1.3.2 Meaningful Sequence: Failure F1 - Failure of Success Criterion 1.3.2 due to changing the meaning of content by positioning...<br>w3c-bad: 1.3.2 Meaningful Sequence: Reading order of the content does not make sense when linearized; Failure F1 - Failure of Success Cri... |
| 20 | 1.3.3 | Sensory Characteristics | 5/5 | act-rules 4, alphagov 1 | act-rules: Content has alternative for visual reference: Failed Example 3<br>act-rules: Content has alternative for visual reference: Failed Example 2<br>act-rules: Content has alternative for visual reference: Failed Example 4 |
| 21 | 3.2.2 | On Input | 5/5 | alphagov 1, w3c-bad 4 | alphagov: Forms: Form control that changes context without warning<br>w3c-bad: 3.2.2 On Input: fail<br>w3c-bad: 3.2.2 On Input: fail |
| 22 | 1.2.5 | Audio Description (Prerecorded) | 4/4 | act-rules 3, alphagov 1 | act-rules: Video element visual content has strict accessible alternative: Failed Example 1<br>act-rules: Video element visual content has strict accessible alternative: Failed Example 2<br>act-rules: Video element visual content has strict accessible alternative: Failed Example 3 |
| 23 | 1.3.4 | Orientation | 4/4 | act-rules 4 | act-rules: Orientation of the page is not restricted using CSS transforms: Failed Example 2<br>act-rules: Orientation of the page is not restricted using CSS transforms: Failed Example 1<br>act-rules: Orientation of the page is not restricted using CSS transforms: Failed Example 4 |
| 24 | 2.4.1 | Bypass Blocks | 4/5 | w3c-bad 4 | w3c-bad: 2.4.1 Bypass Blocks: fail<br>w3c-bad: 2.4.1 Bypass Blocks: fail<br>w3c-bad: 2.4.1 Bypass Blocks: fail |
| 25 | 2.4.3 | Focus Order | 4/4 | alphagov 3, w3c-bad 1 | alphagov: Keyboard Access: Focus order in wrong order<br>alphagov: Keyboard Access: Lightbox - focus is not moved immediately to lightbox<br>alphagov: Keyboard Access: Lightbox - focus is not retained within the lightbox |
| 26 | 3.2.1 | On Focus | 4/4 | w3c-bad 4 | w3c-bad: 3.2.1 On Focus: fail<br>w3c-bad: 3.2.1 On Focus: fail<br>w3c-bad: 3.2.1 On Focus: fail |
| 27 | 3.2.4 | Consistent Identification | 4/4 | w3c-bad 4 | w3c-bad: 3.2.4 Consistent Identification: fail<br>w3c-bad: 3.2.4 Consistent Identification: fail<br>w3c-bad: 3.2.4 Consistent Identification: fail |
| 28 | 4.1.2 | Name, Role, Value | 3/71 | alphagov 3 | alphagov: Buttons: Uninformative alt attribute value on image button<br>alphagov: Keyboard Access: Fake button is not keyboard accessible<br>alphagov: Keyboard Access: Link with a role=button does not work with space bar |
| 29 | 2.1.4 | Character Key Shortcuts | 2/2 | act-rules 2 | act-rules: No keyboard shortcut uses only printable characters: Failed Example 1<br>act-rules: No keyboard shortcut uses only printable characters: Failed Example 2 |
| 30 | 2.2.2 | Pause, Stop, Hide | 2/4 | act-rules 1, alphagov 1 | act-rules: Text content that changes automatically can be paused, stopped or hidden: Failed Example 1<br>alphagov: Images: A distraction is present, an animated gif |
| 31 | 2.5.4 | Motion Actuation | 2/2 | act-rules 2 | act-rules: Device motion based changes to the content can also be created from the user interface: Failed Example 1<br>act-rules: Device motion based changes to the content can be disabled: Failed Example 1 |
| 32 | 1.4.10 | Reflow | 1/1 | alphagov 1 | alphagov: Page Layout: Wide page forces users to scroll horizontally |
| 33 | 1.4.13 | Content on Hover or Focus | 1/1 | alphagov 1 | alphagov: Keyboard Access: Tooltips don't receive keyboard focus |
| 34 | 2.2.1 | Timing Adjustable | 1/5 | alphagov 1 | alphagov: Keyboard Access: Alert shows for a short time |
| 35 | 3.3.3 | Error Suggestion | 1/1 | alphagov 1 | alphagov: Forms: Error messages - no suggestion for corrections given, e.g. required format |

## Results by page

Pages with expected issues. "Not cited" lists criteria of a found issue that no matching finding cites.

| Page | Found / expected | Rules that matched | Missed criteria | Not cited |
|---|---|---|---|---|
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/0ssw9k/5fa34d0a7eea03109cd12c0e7c21fce793c268db.html` | 1/1 | static/scrollable-region-focusable | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/0ssw9k/731acbc281943f3fef81aee32f6a553fc426e20f.html` | 1/1 | static/scrollable-region-focusable | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/0va7u6/45041ac39ebf8f9d8ff642ea0bb56e947f0ac76e.html` | 0/1 | – | 1.4.5 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/0va7u6/6a7f199a37309ccab08941b0bc64e182770c29ac.html` | 0/1 | – | 1.4.5 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/0va7u6/80ff3d6a9f2de0b2b9f179a13d91d47ce8c9ab26.html` | 0/1 | – | 1.4.5 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/0va7u6/bf023941401d04f61ce739ee10fcc15f87d298a7.html` | 0/1 | – | 1.4.5 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/0va7u6/e1d4ed7556dabfcfde47aaf4cd0861e0fdf585d9.html` | 0/1 | – | 1.4.5 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/1ec09b/4095c53d7b6550e5af6a9edf43ec7c803bc1e462.html` | 0/1 | – | 1.2.5 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/1ec09b/5168368fb6d8cc4ea41b679e312c84e283baea9f.html` | 0/1 | – | 1.2.5 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/1ec09b/92f8362bf7b6778410dd0a0f660918794c85df27.html` | 0/1 | – | 1.2.5 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/23a2a8/496963cfd35d4873c010469c47c84d4358fba035.html` | 1/1 | static/role-img-alt | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/23a2a8/8006d1541dc71b93e6ec4d101a386e0043d1a521.html` | 1/1 | static/image-alt | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/23a2a8/b0348c1e6fced2df1ebd93caef4d383f6c7a0461.html` | 1/1 | static/image-alt | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/23a2a8/d70470a37db713810be85275e5d0c698f85ab320.html` | 1/1 | static/image-alt | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/23a2a8/fef9a3ad8b2f2a6beeaf44ef7dafce08e743ea67.html` | 1/1 | static/image-alt | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/24afc2/8383685465c6a417cb86e192d1e9157bd5feee99.html` | 1/1 | static/avoid-inline-spacing | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/24afc2/9788de86b8a4e7a685d356347cc4059874ae6a38.html` | 1/1 | static/avoid-inline-spacing | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/24afc2/b5a8fe74fbbea40e8bbee407f167ae808e14ea49.html` | 1/1 | static/avoid-inline-spacing | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/24afc2/d8e379c210cdb651d28985c883fea21a4529ed59.html` | 1/1 | static/avoid-inline-spacing | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/2779a5/314d991fa5328e41f8a806bfbac84d748b41f7ed.html` | 1/1 | static/document-title | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/2779a5/4eeff9c95f15e90ca5abc972079112d1ea5c3d51.html` | 1/1 | static/document-title | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/2779a5/5fd6fda771cf8810eef5166464622d6979e0406e.html` | 1/1 | static/document-title | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/2779a5/820fb18c9bb20fb1a940a0806a87c6f6e468bb5b.html` | 1/1 | static/document-title | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/2779a5/9c5eeb535181f3709e13b548a04b9d0054532cdd.html` | 1/1 | static/document-title | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/2779a5/a14968698b0e95b6624f187d4538e320e4fa8952.html` | 1/1 | static/document-title | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/2ee8b8/20a5e321fc6a5cb2bfcd520acb8cda21e6925254.html` | 1/1 | static/label-content-name-mismatch | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/2ee8b8/2d84f4a814eeb0765868126ab9ff8ce678101e01.html` | 1/1 | static/label-content-name-mismatch | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/2ee8b8/40838e577307be46e8de7e090faf04da7787f8b0.html` | 1/1 | static/label-content-name-mismatch | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/2ee8b8/48561a6e709e2f866c9d365f930c7055d620549f.html` | 1/1 | static/label-content-name-mismatch | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/2ee8b8/4ee91039726503da19c9bc58e08e800464d94d82.html` | 1/1 | static/label-content-name-mismatch | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/2ee8b8/717b92a7cf27de3490f81971e714dfb39a1656a5.html` | 1/1 | static/label-content-name-mismatch | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/2ee8b8/76f13f1f281ce75a9ec30edf1729462ac3e0ac57.html` | 1/1 | static/label-content-name-mismatch | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/2ee8b8/8303bfbcf99b4b105928ee3ccd2bb90225cd5361.html` | 1/1 | static/label-content-name-mismatch | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/2ee8b8/8db20b5fa0a59906a7b182c5698d6a9ce7e85f10.html` | 1/1 | static/label-content-name-mismatch | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/2ee8b8/9bc0a53c1621afedb8621a4c36c01c9a5e809ea3.html` | 1/1 | static/label-content-name-mismatch | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/2ee8b8/b6d8143aab885efb58369d4b86b2e32be5a66cfb.html` | 1/1 | static/label-content-name-mismatch | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/2ee8b8/d2054fb7aaf3f6f34ec2b146add8e3cfce3409ff.html` | 1/1 | static/label-content-name-mismatch | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/2ee8b8/dd8d7419bca332d96b15ca14b9ba46e5233ab676.html` | 1/1 | static/label-content-name-mismatch | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/2ee8b8/e117393d6711d6bdf32821005219c9d9474dfeb8.html` | 1/1 | static/label-content-name-mismatch | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/2ee8b8/f57e78e77994e7a47ed101960089dacefd0786be.html` | 1/1 | static/label-content-name-mismatch | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/2ee8b8/f5c9811c984987443476760a1c5b91b1067f7e19.html` | 1/1 | static/label-content-name-mismatch | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/2t702h/a7fd233a404e737baaee10e34c35e40bbe7f14bb.html` | 1/1 | static/summary-name | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/2t702h/f0f5f9e727e46e257e5d6420a8ab11b760c75617.html` | 1/1 | static/summary-name | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/2t702h/f76f484c92eec764dbd1ee3e5ee3421f230a56d7.html` | 1/1 | static/summary-name | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/307n5z/3798f2c4c821019fe59bbcc671d46b4e9d2c9d50.html` | 1/1 | static/nested-interactive | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/307n5z/61a402c2eb82ccb8614aa62918cff81b8306ddf2.html` | 1/1 | static/label, static/nested-interactive | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/307n5z/7bfb3a2d5783ade108f4f9fee10597a2343f8665.html` | 1/1 | static/nested-interactive | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/307n5z/ad7e2441b992318debdeec5a07f92b0241f80a14.html` | 1/1 | static/nested-interactive | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/307n5z/b9f6f775efc8d7cdc38782087ccc6abaa88babb6.html` | 1/1 | static/nested-interactive | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/36b590/3bb6b76d2dd823e02cace7c6be2a7ebe535d1d97.html` | 0/1 | – | 3.3.1 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/36b590/a51e05dc7b64d927ff25bc493bb0aa069c963d29.html` | 0/1 | – | 3.3.1 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/36b590/d7863608ff2aab99c43663cb3701c65c28b75c23.html` | 0/1 | – | 3.3.1 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/36b590/ddcd6a3065a711139251df4ab4777ae096856c58.html` | 0/1 | – | 3.3.1 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/36b590/e76345ab4164567a24c0dc9dece56cee1794dc0c.html` | 0/1 | – | 3.3.1 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/4b1c6c/486f868f7a1f41507a2bc214eb94087a8e906b4c.html` | 1/1 | static/frame-same-name-different-content, static/frame-title | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/4b1c6c/4d33680e81b31e47fc46d3b6543cc050e369525b.html` | 1/1 | static/frame-same-name-different-content | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/4b1c6c/ac65ce86f38bce79d12b797567bb8d85875aab88.html` | 1/1 | static/frame-same-name-different-content | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/4b1c6c/c1cc2a71e88c5fec2bc41175d63339404747bf00.html` | 1/1 | static/frame-same-name-different-content | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/59796f/04342a3834e0003f3057807937d617e432e83d33.html` | 1/1 | static/input-image-alt | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/59796f/0bbd55ba8e418361f99f717418206a37d57fd978.html` | 1/1 | static/aria-valid-attr-value, static/input-image-alt | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/59796f/5c71cdabc04f9038e21d872e20a516cb429a7619.html` | 1/1 | static/input-image-alt | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/59br37/3665c0599c286b1b3060aee795009ab5b8942a14.html` | 0/1 | – | 1.4.4 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/59br37/758faeb173a6796691843ae93839928b23ae6378.html` | 0/1 | – | 1.4.4 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/59br37/c5cd793a4f7c929182a1302f1bb8c1e43508de1b.html` | 0/1 | – | 1.4.4 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/59br37/ef39fe61d9b0093a3a886c3482d69adc7aeabd52.html` | 0/1 | – | 1.4.4 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/59br37/fc598e8d60950941aae5070b17eb4ca1d4bd3bdf.html` | 0/1 | – | 1.4.4 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/5effbb/43730455b69439980b95151be477ca594e0d7556.html` | 0/1 | – | 2.4.4 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/5effbb/45d884e81c4ef8234cfbd85d259dd6a64685c9d2.html` | 0/1 | – | 2.4.4 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/5effbb/98f0638a038a244b0bde70ff316cde1be7ce9a3b.html` | 0/1 | – | 2.4.4 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/5effbb/b2a671d96ac510ccc6e34dd58a141d13bb196508.html` | 0/1 | – | 2.4.4 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/5effbb/bf3ba787eb7a6819ea1a6adccdfd1f30842ed788.html` | 0/1 | – | 2.4.4 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/5effbb/e6a7c924092d2351c3a5b4361ccde7917ad23c66.html` | 0/1 | – | 2.4.4 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/6cfa84/2adaacc2f7b8d7a0d2d1496ad6f56aafd171f7fe.html` | 1/1 | static/aria-hidden-focus | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/6cfa84/4e7955d592cbf361a55113fcd4524e979b16bb08.html` | 1/1 | static/aria-hidden-focus | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/6cfa84/7d1d269e9ff9a8f396b2d638103379b6cf937225.html` | 1/1 | static/aria-hidden-focus | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/6cfa84/9812d828fef2da32081f4c0acce0c58912f071cb.html` | 1/1 | static/aria-hidden-focus | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/6cfa84/9cc94f9f9549ef0c9fc0433e22e4fe59843d1b2a.html` | 1/1 | static/aria-hidden-focus | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/6cfa84/d0b1b435bb2757bab5f644e53a273a9f50c8bc2c.html` | 1/1 | static/aria-hidden-focus | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/73f2c2/130d7f761a6a43b896b2f1d0ded311da6a7aebf1.html` | 1/1 | static/autocomplete-valid | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/73f2c2/2512c24c9a793fa8a30958e203090f955a3fc262.html` | 1/1 | static/autocomplete-valid | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/73f2c2/2ed049a75aaa549c0ba477c5048f7f2bb34cb160.html` | 1/1 | static/autocomplete-valid | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/73f2c2/3d79434f382323a20bc7dda8cd01e8d084a3c3bf.html` | 1/1 | static/autocomplete-valid | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/73f2c2/512d17179ce05f1d10bccf46b7e294864bfa308d.html` | 1/1 | static/autocomplete-valid | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/73f2c2/55ce632e85a0243abf196c59242b2af699e5c0d4.html` | 1/1 | static/autocomplete-valid | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/73f2c2/7f282d49777b1261a3907ca35c6549b2210b18df.html` | 1/1 | static/autocomplete-valid | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/73f2c2/81de203102fe8bf98e7f95aa9959374c1f6a3d3b.html` | 1/1 | static/autocomplete-valid | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/73f2c2/92214e0008b9b2e7bd98d991d27c09bb33d4c92c.html` | 1/1 | static/autocomplete-valid | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/73f2c2/9a55c66417d240eec2078684cd95c37cd35660ec.html` | 1/1 | static/autocomplete-valid | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/7677a9/66dc2996d42b9dc2a5488716d8505186272d2a5b.html` | 0/1 | – | 2.5.4 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/78fd32/38a347130bce99ee98d09fbefa18adb372f4563f.html` | 1/1 | static/avoid-inline-spacing | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/78fd32/53e5a389ebf46db82a931674636809b95d2de74c.html` | 1/1 | static/avoid-inline-spacing | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/78fd32/67159173d21bc9cf00d1bb5a7ec817696ccee05c.html` | 1/1 | static/avoid-inline-spacing | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/78fd32/712289cbcfbee5cd51a332265f44369f568712d3.html` | 1/1 | static/avoid-inline-spacing | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/78fd32/bed4bc29cbcd1f681c4e0f0d7ff7e05c579fefec.html` | 1/1 | static/avoid-inline-spacing | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/78fd32/c8c447e4e9065a1f8676c78dd937486e074026f7.html` | 1/1 | static/avoid-inline-spacing | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/7d6734/2847ca922fa3564341094245c34ef3120167bc0b.html` | 1/1 | static/svg-img-alt | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/7d6734/94396aaa5928a68aba7320ea3690ca6c302fdcab.html` | 1/1 | static/svg-img-alt | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/7d6734/c65600eae4b88d275675cb976ceac01b9a4f47e4.html` | 1/1 | static/svg-img-alt | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/7d6734/e1724dd3a91aff66b84807df1b9dbbaeaf272189.html` | 1/1 | static/svg-img-alt | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/80af7b/0ec0e93e7f8ffca39e1eb58a4a8503f1bd4cb145.html` | 0/1 | – | 2.1.2 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/80af7b/62fd24e73ea55f55ad45de392128a816a6f03526.html` | 0/1 | – | 2.1.2 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/80af7b/7dcc4ae00712889d448ecbcba200e032dca59bf0.html` | 0/1 | – | 2.1.2 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/80af7b/8fba3918b361f251dab4c19bec8eddc5624218ee.html` | 0/1 | – | 2.1.2 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/80af7b/f5ea9fd3b681971b2af4953fae9bb2d319a203c6.html` | 0/1 | – | 2.1.2 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/80f0bf/968b12b14eb008b424f050ab74277426b2ea81bf.html` | 1/1 | static/no-autoplay-audio | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/80f0bf/b712209d068fff2878cceadf40efe21a3ec4f6d8.html` | 1/1 | static/no-autoplay-audio | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/8fc3b6/0f4a37cd30bd688d1a8ebbb915b2c70a4bf0272c.html` | 1/1 | static/object-alt | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/8fc3b6/4147da2dd50e2326a7985207296cfcd0ba57a1ee.html` | 1/1 | static/object-alt | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/8fc3b6/8bd420282f8209ce236004c61bc4bbd728afceb7.html` | 1/1 | static/object-alt | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/8fc3b6/a2525d7f2db0db246df0a702416606c56085a17a.html` | 1/1 | static/object-alt | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/8fc3b6/dcb42362e4cd8108444dd64c8538ef0523de0aa7.html` | 1/1 | static/object-alt | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/8fc3b6/f6b0a52f8bb37ab0a8b290237add5be669a28b2f.html` | 1/1 | static/object-alt | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/97a4e1/1a6035f4f09b339ac53bc547fc727a51ab05a3c6.html` | 1/1 | static/button-name | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/97a4e1/1ec8deb0b18514b612774d3af39b5ad41f2a792b.html` | 1/1 | static/button-name | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/97a4e1/2c5b0625e21b3503d1cd4c4daf53b15ae41c562d.html` | 1/1 | static/button-name | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/97a4e1/ac9a749a026c47209c34677ca6ac0dc093d24888.html` | 1/1 | static/button-name | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/97a4e1/ffe1796f06e1082a8ddae54a471dcca66c783c4e.html` | 1/1 | static/aria-command-name | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/9bd38c/1527ef77130c2971dc36758bdc903e4f469715a5.html` | 0/1 | – | 1.3.3 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/9bd38c/83cffb1ea6a8411d7c4a021e64f4dead893f4875.html` | 0/1 | – | 1.3.3 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/9bd38c/b98e3574a99c86e8cc5b63c6f85868ab4427f4e9.html` | 0/1 | – | 1.3.3 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/9bd38c/e25c4256ff639ea16f196a9b9fedcdabba540125.html` | 0/1 | – | 1.3.3 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/9e45ec/1134eadf72b2a40c03b8bbf486ebfd3bb34cf986.html` | 1/1 | static/avoid-inline-spacing | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/9e45ec/31d185e51a8be241f8a75d09deae69d3937f0329.html` | 1/1 | static/avoid-inline-spacing | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/9e45ec/830c047a178145d69fb7dd3fb21abae5a84f1830.html` | 1/1 | static/avoid-inline-spacing | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/9e45ec/d9fe2bdf199d96c133830ded7907a28c4c33efcc.html` | 1/1 | static/avoid-inline-spacing | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/a25f45/1bdbd209a611d68876d5b6e37541f7ddc2038f97.html` | 1/1 | static/td-headers-attr | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/a25f45/7f2be26b42fa5846a09019bb949c44be95586e0d.html` | 1/1 | static/td-headers-attr | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/a25f45/cd25fd6cc4fde1734fc90c2f11e71886e3458007.html` | 1/1 | static/td-headers-attr | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/a25f45/d0c53c06c9e0a766fd5830fbbaa7df76f8cef92a.html` | 1/1 | static/td-headers-attr, static/th-has-data-cells | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/afw4f7/19123c99ec390011b87736827720d5e1e794bad2.html` | 1/1 | static/color-contrast | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/afw4f7/308839f424ef1d9dbb5aab0cd9079827ecb00895.html` | 1/1 | static/color-contrast | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/afw4f7/41afaa9b33287aba9c608c3466e2b164f57a02ed.html` | 1/1 | static/color-contrast | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/afw4f7/7507c8139cfda2c482c394fe00aaaf69e15acabb.html` | 1/1 | static/color-contrast | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/afw4f7/7b27adc8d5a8f07dca43b0f90806f40bc2a1b15b.html` | 1/1 | static/color-contrast | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/afw4f7/8c33a0af471cc3c1abbb9f709afa6629b13daf3a.html` | 1/1 | static/color-contrast | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/afw4f7/a7d34d6d1dad765c7e444d3c3f63b18ca4742e9e.html` | 1/1 | static/color-contrast | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/afw4f7/b1a65bd18381a1ea4ad3077fd98c50368947012c.html` | 1/1 | static/color-contrast | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/afw4f7/bf47c65f2854b6ac100a6f700d354b243b069231.html` | 1/1 | static/color-contrast | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/afw4f7/e8f3acb1dc814b8b815c69b7150cdea67d5bd98e.html` | 1/1 | static/color-contrast | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/afw4f7/eaf0a926896f045a498073da42ea6263a4d6d36c.html` | 1/1 | static/color-contrast | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/akn7bn/62673162e22ee1e95e962522b1d1c3b549dbfc49.html` | 0/1 | – | 2.1.1 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/b33eff/388f97562ae3b7e3aec7ad6305df36a91b68cf77.html` | 0/1 | – | 1.3.4 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/b33eff/3b2f386c66ccb9c1a9a848017dab9b074afbf858.html` | 0/1 | – | 1.3.4 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/b33eff/8f341a73c698daf157613c32a521878ed5aa7310.html` | 0/1 | – | 1.3.4 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/b33eff/93ad10ce32325be5b7c8cbaec7254d55e8fb577c.html` | 0/1 | – | 1.3.4 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/b49b2e/6000a70ba2da9a828fa9c817ae6a0d2c092522fb.html` | 0/1 | – | 2.4.6 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/b49b2e/79cce8d89309bea03e122d2917d340a525db4de0.html` | 0/1 | – | 2.4.6 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/b49b2e/acae544ba63bf9c71988fb67d491c7d404164f52.html` | 0/1 | – | 2.4.6 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/b49b2e/d76e8834b616356b2803586a8fbd0825a84e3fc8.html` | 0/1 | – | 2.4.6 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/b4f0c3/8735b02e59dd802a5a9e9a7ea1934a106d2963eb.html` | 1/1 | static/meta-viewport | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/b4f0c3/9f288c284df9ade53aa33e50ec50c879d5aba4ef.html` | 1/1 | static/meta-viewport-zoom-blocked | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/b4f0c3/a1240b31761f65c92a8f6d08ed7105ee822d0ebc.html` | 1/1 | static/meta-viewport | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/b4f0c3/accc6adf094723693593ca3c6308f81945930dae.html` | 1/1 | static/meta-viewport | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/b4f0c3/c7e4980eb42d0b138684ac1e28318a197d86ccfc.html` | 1/1 | static/meta-viewport | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/b4f0c3/c94a59f8c3b17d722781af36da3556ff4b418776.html` | 1/1 | static/meta-viewport-zoom-blocked | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/b4f0c3/e5695989a43a3297cf6b78182014c7a3848ff7e1.html` | 1/1 | static/meta-viewport | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/b5c3f8/473352935acf2463b14dbd8e38073e913eeb5c08.html` | 1/1 | static/html-has-lang | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/b5c3f8/4ea0280617a1b71dcc327356484f8767919b0f40.html` | 1/1 | static/html-has-lang, static/html-lang-valid | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/b5c3f8/4f94c3e26f43701d91db403fe26cd8894bdc8ccf.html` | 1/1 | static/html-has-lang | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/b5c3f8/98681b2a7949e49b2da1b353f70e688528fe7ddc.html` | 1/1 | static/html-has-lang | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/bc4a75/0763ce51664b522eb3ed2c5479e11f4ed91e871c.html` | 1/1 | static/aria-required-children, static/aria-required-parent | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/bc4a75/0fd4574e8dd585f4cb14c20f9966bf94f2139ea9.html` | 1/1 | static/aria-required-children | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/bc4a75/497cd2bb724541d56e49a57e38d5a7e2fabffc6a.html` | 1/1 | static/aria-required-children, static/aria-required-parent | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/bc4a75/52c725e462af074a3559cf4bf4d4dd2386168938.html` | 1/1 | static/aria-required-children, static/aria-required-parent | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/bc4a75/5e0e88f9ed776c89735d7db606c1381a7a1fb877.html` | 1/1 | static/aria-required-children, static/aria-required-parent | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/bc4a75/874032cb82216878366f02dd2d98e6c8047a1612.html` | 1/1 | static/aria-required-children | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/bc4a75/8b65672c9aefc4957b09a338eb85ad7dff6e53de.html` | 1/1 | static/list | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/bc4a75/a50706ecd9b49e0f16b022668895c5e12cb2eeb5.html` | 1/1 | static/aria-required-children | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/bc4a75/dd4d60acdda2a92253d4fc09cff248e9e0e3eb74.html` | 1/1 | static/aria-required-children | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/bc4a75/f656ec33b2faf9fa804c61d09102fc70e1b916d2.html` | 1/1 | static/aria-required-children, static/aria-required-parent | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/bc659a/56857820788db21498e95a5cbba65d59a9a2b892.html` | 1/1 | static/meta-refresh | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/bc659a/5d4d5b214459c8a0779600ab39a5668003271c62.html` | 1/1 | static/meta-refresh | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/bc659a/96c7657d21888cd05edd297d44a8fd554b21c908.html` | 1/1 | static/meta-refresh | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/bc659a/b2e7f3e00ffce0a2a1078f860452814e6445445d.html` | 1/1 | static/meta-refresh | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/bf051a/0f73e7179e17f050380f0ea350d2551611820fd5.html` | 1/1 | static/html-lang-valid | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/bf051a/5c998eef8cb13a8f577dade1a3b9fe591bc69204.html` | 1/1 | static/html-lang-valid | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/bf051a/b64d767d873269ff00966630e34ab198fc24368f.html` | 1/1 | static/html-lang-valid | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/bf051a/b7a35f8080e756776877bca013a910dafde8ef73.html` | 1/1 | static/html-lang-valid | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/c249d5/86eae98d063a0e3c7ed92d2708b1c8e29ae3e8e9.html` | 0/1 | – | 2.5.4 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/c3232f/0f884e5935b0e6b1bd809d550738772e32f439c5.html` | 0/1 | – | 1.2.1 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/c3232f/2e9bff37ba69e76a995b6339748eaad2f7a30aca.html` | 0/1 | – | 1.2.1 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/c3232f/5ed3a98f771c2069c1d4581ff5f85cc38d9b5ec0.html` | 0/1 | – | 1.2.1 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/c3232f/91f0cca7d0cc5c6a757f72dbeed84bcc1b79625b.html` | 0/1 | – | 1.2.1 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/c487ae/3f34996d204260b1b0b50fc8f77b10ab640ba303.html` | 1/1 | static/link-name | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/c487ae/633d9136ef3e040b7653b287651c65e4302fe417.html` | 1/1 | static/link-name | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/c487ae/7b3b94c0e39bed9d432f379efa77ba9f54c81c6d.html` | 1/1 | static/link-name | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/c487ae/7b6b235a0fd8bf9b2023a5d0e446f7ed46e1a40f.html` | 1/1 | static/aria-valid-attr-value, static/link-name | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/c487ae/8816eee206375f88c562d618852cb0383b89fe6e.html` | 1/1 | static/link-name | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/c487ae/954326e5ba700d4616d924807f427002816e9fc3.html` | 1/1 | static/link-name | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/c487ae/97b115a032fc4178230306e2d0f4e334b2cfe8a9.html` | 1/1 | static/link-name | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/c487ae/c1570fd31970f22abcca6f32d75c1906058c1535.html` | 1/1 | static/area-alt | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/c487ae/cc73351605ff3dc9766ad28a1a267a96976ad77b.html` | 1/1 | static/link-name | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/c487ae/e5b522e069394fa6666bef3746705b70b4628819.html` | 1/1 | static/link-name | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/c487ae/e729027165e293dc32ea88b7264e4c62c306fdd5.html` | 1/1 | static/link-name | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/c4a8a4/1844d7bce889d85a80b620468baa804eab3ff2c8.html` | 0/1 | – | 2.4.2 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/c4a8a4/2c1397032aad720fe43dee2be0d326be56957320.html` | 0/1 | – | 2.4.2 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/c4a8a4/4c72b3b9b06bf1edc3c959070731b65871ee0c8f.html` | 0/1 | – | 2.4.2 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/c5a4ea/366b3437e37e58175a9edba0ce28a37e25d82902.html` | 0/1 | – | 1.2.3 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/c5a4ea/4095c53d7b6550e5af6a9edf43ec7c803bc1e462.html` | 0/1 | – | 1.2.3 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/c5a4ea/4b86a2baaa324f721a4bf646b87993be599b82a1.html` | 0/1 | – | 1.2.3 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/c5a4ea/92f8362bf7b6778410dd0a0f660918794c85df27.html` | 0/1 | – | 1.2.3 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/cae760/0a18c94e7b8bd8d0a54c14acbc56958918fcad2b.html` | 1/1 | static/frame-title | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/cae760/5090c2468b8947fdab34a7537029658f022e983b.html` | 1/1 | static/frame-title | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/cae760/bbbf921f8ee99ea733ef46b1e28c833ae5212abf.html` | 1/1 | static/frame-title | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/cae760/c7e0fce611f126d32f7e10200fdffd4cb5b5ceec.html` | 1/1 | static/frame-title | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/cc0f0a/1e52060759a535934176a5a981446066aad6b31f.html` | 0/1 | – | 2.4.6 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/cc0f0a/2f1d964151ff5269a6027371956ee3b4a4a23fe7.html` | 0/1 | – | 2.4.6 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/cc0f0a/3ee841b7513a315f4f5161893d1333386f0f1d21.html` | 0/1 | – | 2.4.6 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/cc0f0a/649946098faf6f36b8232ea74fc3bae3cf8997e7.html` | 0/1 | – | 2.4.6 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/cc0f0a/9b967559ff2691dc30436766f53feea55447b348.html` | 0/1 | – | 2.4.6 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/cc0f0a/fa5104f9bd07fe52813d7e511c3cc87c4c1cf232.html` | 0/1 | – | 2.4.6 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/cf77f2/55a6cc3efc35180844d75a9f207b456373b1435c.html` | 1/1 | static/bypass | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/d0f69e/1a0ee1b5549d2f1eebd337e85cae8487331ab723.html` | 0/1 | – | 1.3.1 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/d0f69e/664972feaac1097f9365d73aac844c81fa927fa2.html` | 1/1 | static/th-has-data-cells | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/d0f69e/6bb6ca5dcdbd1fef063561f61de88740db24bd5d.html` | 1/1 | static/th-has-data-cells | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/de46e4/49b66676ed867c75368e31c1e06b28255df8089e.html` | 1/1 | static/valid-lang | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/de46e4/50e733e0c505a556fc53e6265eb5b432823570f7.html` | 1/1 | static/valid-lang | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/de46e4/5ba0306adadd581e4331b9415c2ef9f8ecccc0f2.html` | 1/1 | static/valid-lang | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/de46e4/61f81c57325a77a89481f036e4e2116399fb6714.html` | 1/1 | static/valid-lang | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/de46e4/78de8b1ca470302aebb53065c32eddf08da008b5.html` | 1/1 | static/valid-lang | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/de46e4/795698c08fc5d404b649d0c367bedc3e83462d43.html` | 1/1 | static/valid-lang | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/de46e4/915cdae554a817caa4792101fde1adf14563227d.html` | 1/1 | static/valid-lang | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/de46e4/b1765660b28464b5a73e502ef30b7370ba294ff5.html` | 1/1 | static/valid-lang | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/de46e4/d8ba52b5fa5e123def1f778821219aaec20ca0fe.html` | 1/1 | static/valid-lang | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/e086e5/004258203c8bf167307b6ed79f765115d16a6357.html` | 1/1 | static/label | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/e086e5/1d9a4d0eba21c8bb02580c46142ec75842bd3557.html` | 1/1 | static/label | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/e086e5/4246616cd947040f64dc183b66e1f6c30b2d7fbb.html` | 1/1 | static/aria-input-field-name | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/e086e5/552732aff853ed413ed7b5ff4a6202d11fd0c1a5.html` | 1/1 | static/aria-input-field-name | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/e086e5/5c0ba53d53cc9fd8627f224b39db30bd9ffa5757.html` | 1/1 | static/label | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/e086e5/80a5df2346e082cd0be260143ac9090a902bcf30.html` | 1/1 | static/label | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/e086e5/a59cf1abfabcb96ab4592966bb4a78e788b41017.html` | 1/1 | static/select-name | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/e086e5/b0c554cfdddfdc0fe15923066b329868dd9e70c8.html` | 1/1 | static/aria-input-field-name | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/e086e5/bd816c3ef10b8982f18411e1623887d2444d7311.html` | 1/1 | static/label | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/e7aa44/97850b2083474a9c7b9585c2a1cb16b85b370032.html` | 0/1 | – | 1.2.1 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/e7aa44/ef13bb60f3547081df4e6e0e668ef5497644a734.html` | 0/1 | – | 1.2.1 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/e88epe/0d0061ffdf406f0d9b21aaa00f5d557e4137e0b2.html` | 0/1 | – | 1.1.1 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/e88epe/5d0c52f3b06b60f712efaa08eb6947f18494c241.html` | 0/1 | – | 1.1.1 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/e88epe/6d108d00cc7a54f66547f02d7e7606342b11f801.html` | 0/1 | – | 1.1.1 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/e88epe/9ff50232e74195770418bcfb23c1508dfcef639a.html` | 0/1 | – | 1.1.1 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/e88epe/e5b8fa7ab66409e7b52b335a8b6aebe11fd78635.html` | 0/1 | – | 1.1.1 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/eac66b/4b86a2baaa324f721a4bf646b87993be599b82a1.html` | 1/1 | static/video-caption | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/eac66b/67da88481f2c979c57d48e085146a39938d6221a.html` | 1/1 | static/video-caption | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/efbfc7/8f0a05348afb0a218f3934157dad1b4d1673ea6a.html` | 0/1 | – | 2.2.2 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/fd3a94/0b01e772dff47d4fd971ca4cfda2a9810843c10a.html` | 0/1 | – | 2.4.4 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/fd3a94/1379913f0770843f89d37ceaad3a63e36f07924e.html` | 0/1 | – | 2.4.4 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/fd3a94/7ebe961dbb4fb0e259fc3bc98a8f048170b063af.html` | 0/1 | – | 2.4.4 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/fd3a94/8dc58c481c594488a331cd267974a324b97c9c98.html` | 0/1 | – | 2.4.4 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/fd3a94/9ceacbea5df44a14dc17df2089edb134f22decd3.html` | 0/1 | – | 2.4.4 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/fd3a94/dddcd76a61f61fa6652f847b66cd77fdcf7724cf.html` | 0/1 | – | 2.4.4 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/fd3a94/ef75d42424140b163d7939aacc6a80c8dbc8816a.html` | 0/1 | – | 2.4.4 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/fd3a94/f92350be3a294ad1a41de6d7202f09bdd4e5d6c0.html` | 0/1 | – | 2.4.4 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/ff89c9/2fb70cb7f44a01a2d75f4ef7ca7992cf3fb4fe1d.html` | 1/1 | static/aria-required-children, static/aria-required-parent | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/ff89c9/52508dc0ac389108301d7cbd7f931be45a45741f.html` | 1/1 | static/aria-required-children | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/ff89c9/cd55d1d52c286ac6b342155dde8fcfa49c82ae4a.html` | 1/1 | static/aria-required-parent | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/ff89c9/f8e3dbe601969ab54954447e04ae384eb52d7082.html` | 1/1 | static/aria-required-children, static/aria-required-parent | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/ffbc54/5824a1b3c92824e9ac93f1ca91e743deb6ca795e.html` | 0/1 | – | 2.1.4 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/ffbc54/bd5c8ee943fe77cf5cd46ce0e810bd949b537050.html` | 0/1 | – | 2.1.4 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/m6b1q3/c261108b8bb62e118a47a52d0a157b4265a6e143.html` | 1/1 | static/button-name | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/m6b1q3/f3a40579bcb3cab4f12a31639bc9dd0ca5c14d87.html` | 1/1 | static/button-name | – | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/off6ek/5b88bdc5f7d936eaa1fdd2f5f8fdd4022548d5ac.html` | 0/1 | – | 3.1.2 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/off6ek/895a754e85f4fbc8e11cea52295381f41eb384ca.html` | 0/1 | – | 3.1.2 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/off6ek/d00a83015b309b51bebfc2c85f62488daec3a5d1.html` | 0/1 | – | 3.1.2 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/off6ek/ffcbd35493c91b4d8ee42c3a7fba9c2356144257.html` | 0/1 | – | 3.1.2 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/oj04fd/f1c9efb4c8d1b5f7870c693bce2e6ca046dd768d.html` | 0/1 | – | 2.4.7 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/qt1vmo/2f7d82593e287df64b7459695e355a840254255c.html` | 0/1 | – | 1.1.1 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/qt1vmo/485f10faf222cd48fea2ab3ee79c2d354e51ea33.html` | 0/1 | – | 1.1.1 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/qt1vmo/bac67a5a2ada971100bbec89961ad3e6c869f268.html` | 0/1 | – | 1.1.1 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/ucwvc8/61b97f487132c7aca3dd9787e9ff1454903d45fb.html` | 0/1 | – | 3.1.1 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/ucwvc8/6616b9ffd712e7789c50b01da8420fd665786677.html` | 0/1 | – | 3.1.1 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/ucwvc8/864ccfb9bdb2c7f797602c5e4f25d1a0ad2aad7c.html` | 0/1 | – | 3.1.1 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/ucwvc8/b1a2ce0c3435765e96d31a3262f1ed8c1d92f817.html` | 0/1 | – | 3.1.1 | – |
| `act-rules/WAI/content-assets/wcag-act-rules/testcases/ucwvc8/c4eaf50df4fa37f931374c74ac369a018b780ec6.html` | 0/1 | – | 3.1.1 | – |
| `alphagov/example-pages/empty.html` | 2/2 | static/document-title, static/html-has-lang | – | – |
| `alphagov/example-pages/inappropriate.html` | 0/2 | – | 2.4.2, 3.1.1 | – |
| `alphagov/example-pages/invalid.html` | 1/1 | static/html-lang-valid | – | – |
| `alphagov/example-pages/keyboardtrap.html` | 0/1 | – | 2.1.2 | – |
| `alphagov/example-pages/missing.html` | 2/2 | static/document-title, static/html-has-lang | – | – |
| `alphagov/tests/buttons-empty-alt-attribute-on-image-button.html` | 1/1 | static/input-image-alt | – | – |
| `alphagov/tests/buttons-empty-button.html` | 1/1 | static/button-name | – | – |
| `alphagov/tests/buttons-image-button-has-no-alt-attribute.html` | 1/1 | static/input-image-alt | – | – |
| `alphagov/tests/buttons-uninformative-alt-attribute-value-on-image-button.html` | 0/1 | – | 1.1.1, 4.1.2 | – |
| `alphagov/tests/colour-and-contrast-colour-alone-is-used-to-convey-content.html` | 0/1 | – | 1.4.1 | – |
| `alphagov/tests/colour-and-contrast-focus-not-visible.html` | 0/1 | – | 2.4.7 | – |
| `alphagov/tests/colour-and-contrast-large-text-does-not-have-a-contrast-ratio-of-at-least-31-so-does-not-meet-aa.html` | 1/1 | static/color-contrast | – | – |
| `alphagov/tests/colour-and-contrast-small-text-does-not-have-a-contrast-ratio-of-at-least-45-1-so-does-not-meet-aa.html` | 1/1 | static/color-contrast | – | – |
| `alphagov/tests/content-content-identified-by-location.html` | 0/1 | – | 1.3.3 | – |
| `alphagov/tests/content-content-is-not-in-correct-reading-order-in-source-code.html` | 0/1 | – | 1.3.2 | – |
| `alphagov/tests/css-content-is-not-readable-and-functional-when-text-is-increased.html` | 0/1 | – | 1.4.4 | – |
| `alphagov/tests/css-displaynone-used-to-visually-hide-content-when-it-should-be-available-to-screenreader.html` | 0/1 | – | 2.4.4 | – |
| `alphagov/tests/css-non-decorative-content-inserted-using-css.html` | 0/1 | – | 1.3.1 | – |
| `alphagov/tests/css-page-zoom-boxes-that-dont-expand-with-the-text.html` | 0/1 | – | 1.4.4 | – |
| `alphagov/tests/css-visibilityhidden-used-to-visually-hide-content-when-it-should-be-available-to-screenreader.html` | 0/1 | – | 2.4.4 | – |
| `alphagov/tests/forms-empty-label-found.html` | 1/1 | static/label | – | 1.3.1, 3.3.2 |
| `alphagov/tests/forms-error-messages-no-suggestion-for-corrections-given-e.g.-required-format.html` | 0/1 | – | 3.3.3 | – |
| `alphagov/tests/forms-errors-are-not-identified.html` | 0/1 | – | 3.3.1 | – |
| `alphagov/tests/forms-errors-identified-by-colour-only.html` | 0/1 | – | 1.4.1, 3.3.1 | – |
| `alphagov/tests/forms-errors-identified-with-a-poor-colour-contrast.html` | 1/1 | static/color-contrast | – | – |
| `alphagov/tests/forms-field-hint-not-associated-with-input.html` | 0/1 | – | 1.3.1, 3.3.2 | – |
| `alphagov/tests/forms-form-control-that-changes-context-without-warning.html` | 0/1 | – | 3.2.2 | – |
| `alphagov/tests/forms-form-element-has-no-label.html` | 1/1 | static/label | – | 1.3.1, 3.3.2 |
| `alphagov/tests/forms-group-of-check-boxes-not-enclosed-in-a-fieldset.html` | 0/1 | – | 1.3.1 | – |
| `alphagov/tests/forms-group-of-radio-buttons-not-enclosed-in-a-fieldset.html` | 0/1 | – | 1.3.1 | – |
| `alphagov/tests/forms-label-element-with-for-attribute-but-not-matching-id=-attribute-of-form-control.html` | 1/1 | static/label | – | 1.3.1, 3.3.2 |
| `alphagov/tests/forms-labels-missing-when-they-would-look-clumsy-for-some-form-controls.html` | 1/1 | static/label | – | 1.3.1, 3.3.2 |
| `alphagov/tests/forms-missing-labels-in-checkboxes.html` | 1/1 | static/label | – | 1.3.1, 3.3.2 |
| `alphagov/tests/forms-non-unique-field-label-found.html` | 0/1 | – | 2.4.6 | – |
| `alphagov/tests/frames-iframe-is-missing-a-title-attribute.html` | 1/1 | static/frame-title | – | – |
| `alphagov/tests/frames-iframe-title-attribute-does-not-describe-the-content-or-purpose-of-the-iframe.html` | 1/1 | static/frame-name-mismatch | – | – |
| `alphagov/tests/headings-empty-heading.html` | 0/1 | – | 1.3.1, 2.4.6 | – |
| `alphagov/tests/headings-text-formatting-used-instead-of-an-actual-heading.html` | 0/1 | – | 1.3.1 | – |
| `alphagov/tests/images-a-distraction-is-present-an-animated-gif.html` | 0/1 | – | 2.2.2 | – |
| `alphagov/tests/images-background-image-that-conveys-information-does-not-have-a-text-alternative.html` | 0/1 | – | 1.1.1 | – |
| `alphagov/tests/images-image-alt-attribute-contains-image-file-name.html` | 0/1 | – | 1.1.1 | – |
| `alphagov/tests/images-image-has-empty-alt-and-non-empty-title.html` | 0/1 | – | 1.1.1 | – |
| `alphagov/tests/images-image-that-conveys-information-has-an-empty-alt-attribute.html` | 0/1 | – | 1.1.1 | – |
| `alphagov/tests/images-image-that-conveys-information-has-inappropriate-alt-text.html` | 0/1 | – | 1.1.1 | – |
| `alphagov/tests/images-image-with-no-alt-attribute.html` | 1/1 | static/image-alt | – | – |
| `alphagov/tests/images-image-with-partial-text-alternative.html` | 0/1 | – | 1.1.1 | – |
| `alphagov/tests/keyboard-access-alert-shows-for-a-short-time.html` | 0/1 | – | 2.2.1 | – |
| `alphagov/tests/keyboard-access-concertina-items-dont-get-keyboard-focus.html` | 0/1 | – | 2.1.1 | – |
| `alphagov/tests/keyboard-access-dropdown-navigation-only-the-top-level-items-receive-focus.html` | 0/1 | – | 2.1.1 | – |
| `alphagov/tests/keyboard-access-fake-button-is-not-keyboard-accessible.html` | 0/1 | – | 2.1.1, 4.1.2 | – |
| `alphagov/tests/keyboard-access-focus-order-in-wrong-order.html` | 0/1 | – | 2.4.3 | – |
| `alphagov/tests/keyboard-access-keyboard-focus-is-not-indicated-visually.html` | 0/1 | – | 2.4.7 | – |
| `alphagov/tests/keyboard-access-lightbox-close-button-doesnt-receive-focus.html` | 0/1 | – | 2.1.1 | – |
| `alphagov/tests/keyboard-access-lightbox-focus-is-not-moved-immediately-to-lightbox.html` | 0/1 | – | 2.4.3 | – |
| `alphagov/tests/keyboard-access-lightbox-focus-is-not-retained-within-the-lightbox.html` | 0/1 | – | 2.4.3 | – |
| `alphagov/tests/keyboard-access-link-with-a-rolebutton-does-not-work-with-space-bar.html` | 0/1 | – | 2.1.1, 4.1.2 | – |
| `alphagov/tests/keyboard-access-tooltips-dont-receive-keyboard-focus.html` | 0/1 | – | 1.4.13, 2.1.1 | – |
| `alphagov/tests/language-of-content-lang-attribute-not-used-to-identify-change-of-language.html` | 0/1 | – | 3.1.2 | – |
| `alphagov/tests/language-of-content-lang-attribute-used-to-identify-change-of-language-but-with-invalid-value.html` | 1/1 | static/valid-lang | – | – |
| `alphagov/tests/language-of-content-lang-attribute-used-to-identify-change-of-language-but-with-wrong-language.html` | 0/1 | – | 3.1.2 | – |
| `alphagov/tests/links-blank-link-text.html` | 1/1 | static/link-name | – | – |
| `alphagov/tests/links-identifying-links-by-colour-alone.html` | 0/1 | – | 1.4.1 | – |
| `alphagov/tests/links-image-link-with-no-alternative-text.html` | 1/1 | static/link-name | – | 1.1.1 |
| `alphagov/tests/links-link-contains-only-a-full-stop.html` | 0/1 | – | 2.4.4 | – |
| `alphagov/tests/links-link-not-clearly-identifiable-and-distinguishable-from-surrounding-text.html` | 0/1 | – | 1.4.1 | – |
| `alphagov/tests/lists-dt-or-dd-elements-that-are-not-contained-within-a-dl-element.html` | 1/1 | static/dlitem | – | – |
| `alphagov/tests/lists-improperly-nested-lists.html` | 1/1 | static/list | – | – |
| `alphagov/tests/lists-li-element-with-no-parent.html` | 1/1 | static/listitem | – | – |
| `alphagov/tests/lists-list-not-marked-up-as-a-list.html` | 0/1 | – | 1.3.1 | – |
| `alphagov/tests/multimedia-embedded-audio-file-is-missing-text-alternative.html` | 0/1 | – | 1.2.1 | – |
| `alphagov/tests/multimedia-embedded-video-file-is-missing-text-alternative.html` | 1/1 | static/video-caption | – | 1.2.1, 1.2.3, 1.2.5 |
| `alphagov/tests/navigation-inadequately-sized-clickable-targets-found.html` | 1/1 | static/target-size | – | – |
| `alphagov/tests/page-layout-wide-page-forces-users-to-scroll-horizontally.html` | 0/1 | – | 1.4.10 | – |
| `alphagov/tests/tables-table-has-an-empty-table-header.html` | 0/1 | – | 1.3.1 | – |
| `alphagov/tests/tables-table-has-no-table-headings.html` | 0/1 | – | 1.3.1 | – |
| `alphagov/tests/tables-table-nested-within-table-header.html` | 0/1 | – | 1.3.1 | – |
| `alphagov/tests/typography-blink-element-found.html` | 1/1 | static/blink | – | – |
| `alphagov/tests/typography-marquee-element-found.html` | 1/1 | static/marquee | – | – |
| `govuk-patterns/token-removed/components/date-input/date-of-birth/index.html` | 0/3 | – | 1.3.5 | – |
| `govuk-patterns/token-removed/patterns/addresses/multiple/index.html` | 0/4 | – | 1.3.5 | – |
| `govuk-patterns/token-removed/patterns/addresses/textarea/index.html` | 0/1 | – | 1.3.5 | – |
| `govuk-patterns/token-removed/patterns/email-addresses/default/index.html` | 0/1 | – | 1.3.5 | – |
| `govuk-patterns/token-removed/patterns/names/default/index.html` | 0/1 | – | 1.3.5 | – |
| `govuk-patterns/token-removed/patterns/phone-numbers/default/index.html` | 0/1 | – | 1.3.5 | – |
| `govuk-patterns/token-removed/patterns/phone-numbers/international/index.html` | 0/1 | – | 1.3.5 | – |
| `govuk-patterns/token-wrong/components/date-input/date-of-birth/index.html` | 0/2 | – | 1.3.5 | – |
| `govuk-patterns/token-wrong/patterns/addresses/multiple/index.html` | 0/2 | – | 1.3.5 | – |
| `govuk-patterns/token-wrong/patterns/addresses/textarea/index.html` | 0/1 | – | 1.3.5 | – |
| `govuk-patterns/token-wrong/patterns/names/default/index.html` | 0/1 | – | 1.3.5 | – |
| `govuk-patterns/token-wrong/patterns/phone-numbers/international/index.html` | 0/1 | – | 1.3.5 | – |
| `w3c-bad/WAI/demos/bad/before/home.html` | 5/18 | static/color-contrast, static/color-without-background, static/html-has-lang, static/image-alt, static/link-name, static/select-name | 1.3.1, 1.3.2, 1.4.1, 1.4.5, 2.1.1, 2.4.1, 2.4.2, 2.4.6, 2.4.7, 3.2.1, 3.2.2, 3.2.4, 3.3.2 | – |
| `w3c-bad/WAI/demos/bad/before/news.html` | 5/18 | static/color-contrast, static/color-without-background, static/html-has-lang, static/image-alt, static/link-name, static/select-name | 1.3.1, 1.3.2, 1.4.1, 1.4.5, 2.1.1, 2.4.1, 2.4.2, 2.4.6, 2.4.7, 3.2.1, 3.2.2, 3.2.4, 3.3.2 | – |
| `w3c-bad/WAI/demos/bad/before/survey.html` | 5/19 | static/color-contrast, static/color-without-background, static/html-has-lang, static/image-alt, static/label, static/link-name, static/select-name | 1.3.1, 1.3.2, 1.4.1, 1.4.5, 2.1.1, 2.4.1, 2.4.2, 2.4.3, 2.4.6, 2.4.7, 3.2.1, 3.2.2, 3.2.4, 3.3.2 | – |
| `w3c-bad/WAI/demos/bad/before/tickets.html` | 5/18 | static/color-contrast, static/color-without-background, static/html-has-lang, static/image-alt, static/link-name, static/select-name | 1.3.1, 1.3.2, 1.4.1, 1.4.5, 2.1.1, 2.4.1, 2.4.2, 2.4.6, 2.4.7, 3.2.1, 3.2.2, 3.2.4, 3.3.2 | – |

## Gaps (ADR 0026)

0 of 703 page views (0.0%) had a gap; 0 page views in 0 of 705 scans would make a run partial.
