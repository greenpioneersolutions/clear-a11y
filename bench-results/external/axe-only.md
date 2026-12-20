# Clear A11Y external benchmark: axe-only

Generated 2026-12-14T13:12:16.633Z. Test material we did not write: 3 source(s), 695 scored pages (340 passing examples), 427 expected issues taken from each source's own published issue list. Scanned offline. Seeded results are reported separately (`bench-results/latest.md`).

| Source | Pages (passing) | Recall (any tier) | Precision of `violation` | Noise on passing pages | Findings outside the source's scope | Excluded list items |
|---|---|---|---|---|---|---|
| [W3C ACT Rules test cases](https://www.w3.org/WAI/standards-guidelines/act/rules/) | 608 (336) | 64.0% (174/272) | 97.8% (178/182) | 23 of 336 pages (30 findings) | 350 | 30 |
| [GDS accessibility tool audit test pages](https://github.com/alphagov/accessibility-tool-audit) | 79 (0) | 34.1% (28/82) | 94.9% (56/59) | n/a (no passing pages) | 0 | 60 |
| [W3C WAI Before and After Demonstration (BAD)](https://www.w3.org/WAI/demos/bad/) | 8 (4) | 27.4% (20/73) | 100.0% (171/171) | 4 of 4 pages (129 findings) | 16 | 37 |
| **All external sources** | 695 (340) | 52.0% (222/427) | 98.3% (405/412) | 27 of 340 pages (159 findings) | 366 | 127 |

Findings: 597 counted (violation 412, likely 0, needs-review 185).

## Recall by expected layer

| Layer | Recall | Matched / expected |
|---|---|---|
| ai | 23.2% | 16/69 |
| at | 67.6% | 96/142 |
| keyboard | 7.7% | 3/39 |
| persona | 0.0% | 0/4 |
| states | 0.0% | 0/11 |
| static | 57.8% | 52/90 |
| visual | 69.6% | 39/56 |
| voice | 100.0% | 16/16 |

## Issues found, by the layer that found them

| Layer | Issues |
|---|---|
| static | 222 |

## Recall by WCAG success criterion

| SC | Title | All sources | act-rules | alphagov | w3c-bad |
|---|---|---|---|---|---|
| 1.1.1 | Non-text Content | 62.5% (25/40) | 18/26 | 3/10 | 4/4 |
| 1.2.1 | Audio-only and Video-only (Prerecorded) | 0.0% (0/7) | 0/6 | 0/1 | – |
| 1.2.2 | Captions (Prerecorded) | 100.0% (2/2) | 2/2 | – | – |
| 1.2.3 | Audio Description or Media Alternative (Prerecorded) | 20.0% (1/5) | 0/4 | 1/1 | – |
| 1.2.5 | Audio Description (Prerecorded) | 0.0% (0/3) | 0/3 | – | – |
| 1.3.1 | Info and Relationships | 60.5% (23/38) | 20/21 | 3/13 | 0/4 |
| 1.3.2 | Meaningful Sequence | 0.0% (0/5) | – | 0/1 | 0/4 |
| 1.3.3 | Sensory Characteristics | 0.0% (0/5) | 0/4 | 0/1 | – |
| 1.3.4 | Orientation | 0.0% (0/4) | 0/4 | – | – |
| 1.3.5 | Identify Input Purpose | 100.0% (10/10) | 10/10 | – | – |
| 1.4.1 | Use of Color | 0.0% (0/8) | – | 0/4 | 0/4 |
| 1.4.2 | Audio Control | 100.0% (2/2) | 2/2 | – | – |
| 1.4.3 | Contrast (Minimum) | 100.0% (18/18) | 11/11 | 3/3 | 4/4 |
| 1.4.4 | Resize Text | 35.7% (5/14) | 5/12 | 0/2 | – |
| 1.4.5 | Images of Text | 0.0% (0/9) | 0/5 | – | 0/4 |
| 1.4.10 | Reflow | 0.0% (0/1) | – | 0/1 | – |
| 1.4.12 | Text Spacing | 92.9% (13/14) | 13/14 | – | – |
| 2.1.1 | Keyboard | 15.4% (2/13) | 2/3 | 0/6 | 0/4 |
| 2.1.2 | No Keyboard Trap | 0.0% (0/6) | 0/5 | 0/1 | – |
| 2.1.4 | Character Key Shortcuts | 0.0% (0/2) | 0/2 | – | – |
| 2.2.1 | Timing Adjustable | 80.0% (4/5) | 4/4 | 0/1 | – |
| 2.2.2 | Pause, Stop, Hide | 50.0% (2/4) | 0/1 | 2/3 | – |
| 2.4.1 | Bypass Blocks | 20.0% (1/5) | 1/1 | – | 0/4 |
| 2.4.2 | Page Titled | 50.0% (8/16) | 6/9 | 2/3 | 0/4 |
| 2.4.3 | Focus Order | 0.0% (0/4) | – | 0/3 | 0/1 |
| 2.4.4 | Link Purpose (In Context) | 26.1% (6/23) | 0/14 | 2/5 | 4/4 |
| 2.4.6 | Headings and Labels | 0.0% (0/15) | 0/10 | 0/1 | 0/4 |
| 2.4.7 | Focus Visible | 0.0% (0/7) | 0/1 | 0/2 | 0/4 |
| 2.5.3 | Label in Name | 100.0% (16/16) | 16/16 | – | – |
| 2.5.4 | Motion Actuation | 0.0% (0/2) | 0/2 | – | – |
| 2.5.8 | Target Size (Minimum) | 100.0% (1/1) | – | 1/1 | – |
| 3.1.1 | Language of Page | 71.4% (15/21) | 8/13 | 3/4 | 4/4 |
| 3.1.2 | Language of Parts | 62.5% (10/16) | 9/13 | 1/3 | – |
| 3.2.1 | On Focus | 0.0% (0/4) | – | – | 0/4 |
| 3.2.2 | On Input | 0.0% (0/5) | – | 0/1 | 0/4 |
| 3.2.4 | Consistent Identification | 0.0% (0/4) | – | – | 0/4 |
| 3.3.1 | Error Identification | 0.0% (0/6) | 0/5 | 0/1 | – |
| 3.3.2 | Labels or Instructions | 0.0% (0/5) | – | 0/1 | 0/4 |
| 3.3.3 | Error Suggestion | 0.0% (0/1) | – | 0/1 | – |
| 4.1.2 | Name, Role, Value | 95.1% (58/61) | 47/49 | 7/8 | 4/4 |

## False positives (`violation` that matches no expected issue), by rule

| Rule | Findings | Pages |
|---|---|---|
| static/aria-required-attr | 2 | 2 |
| static/target-size | 2 | 1 |
| static/frame-title | 1 | 1 |
| static/label-content-name-mismatch | 1 | 1 |
| static/scrollable-region-focusable | 1 | 1 |

## Noise on passing examples, by rule

| Rule | Findings | Pages | Tiers |
|---|---|---|---|
| static/color-contrast | 132 | 7 | needs-review 132 |
| static/frame-title-unique | 14 | 7 | needs-review 14 |
| static/bypass | 4 | 4 | needs-review 4 |
| static/aria-required-attr | 2 | 2 | violation 2 |
| static/label-content-name-mismatch | 2 | 2 | violation 1, needs-review 1 |
| static/aria-hidden-focus | 1 | 1 | needs-review 1 |
| static/frame-title | 1 | 1 | violation 1 |
| static/no-autoplay-audio | 1 | 1 | needs-review 1 |
| static/th-has-data-cells | 1 | 1 | needs-review 1 |
| static/video-caption | 1 | 1 | needs-review 1 |

## Missed issues, by success criterion

| Rank | SC | Title | Missed / expected | By source | Examples |
|---|---|---|---|---|---|
| 1 | 2.4.4 | Link Purpose (In Context) | 17/23 | act-rules 14, alphagov 3 | act-rules: Link in context is descriptive: Failed Example 5<br>act-rules: Link in context is descriptive: Failed Example 6<br>act-rules: Link in context is descriptive: Failed Example 4 |
| 2 | 1.1.1 | Non-text Content | 15/40 | act-rules 8, alphagov 7 | act-rules: Image not in the accessibility tree is decorative: Failed Example 4<br>act-rules: Image not in the accessibility tree is decorative: Failed Example 2<br>act-rules: Image not in the accessibility tree is decorative: Failed Example 5 |
| 3 | 1.3.1 | Info and Relationships | 15/38 | act-rules 1, alphagov 10, w3c-bad 4 | act-rules: Table header cell has assigned cells: Failed Example 3<br>alphagov: CSS: Non-decorative content inserted using CSS<br>alphagov: Forms: Field hint not associated with input |
| 4 | 2.4.6 | Headings and Labels | 15/15 | act-rules 10, alphagov 1, w3c-bad 4 | act-rules: Heading is descriptive: Failed Example 3<br>act-rules: Heading is descriptive: Failed Example 1<br>act-rules: Heading is descriptive: Failed Example 2 |
| 5 | 2.1.1 | Keyboard | 11/13 | act-rules 1, alphagov 6, w3c-bad 4 | act-rules: Iframe with interactive elements is not excluded from tab-order: Failed Example 1<br>alphagov: Keyboard Access: Concertina items don't get keyboard focus<br>alphagov: Keyboard Access: Dropdown navigation - only the top level items receive focus |
| 6 | 1.4.4 | Resize Text | 9/14 | act-rules 7, alphagov 2 | act-rules: Zoomed text node is not clipped with CSS overflow: Failed Example 5<br>act-rules: Zoomed text node is not clipped with CSS overflow: Failed Example 2<br>act-rules: Zoomed text node is not clipped with CSS overflow: Failed Example 1 |
| 7 | 1.4.5 | Images of Text | 9/9 | act-rules 5, w3c-bad 4 | act-rules: HTML images contain no text: Failed Example 2<br>act-rules: HTML images contain no text: Failed Example 5<br>act-rules: HTML images contain no text: Failed Example 1 |
| 8 | 1.4.1 | Use of Color | 8/8 | alphagov 4, w3c-bad 4 | alphagov: Colour and Contrast: Colour alone is used to convey content<br>alphagov: Forms: Errors identified by colour only<br>alphagov: Links: Identifying links by colour alone |
| 9 | 2.4.2 | Page Titled | 8/16 | act-rules 3, alphagov 1, w3c-bad 4 | act-rules: HTML page title is descriptive: Failed Example 2<br>act-rules: HTML page title is descriptive: Failed Example 1<br>act-rules: HTML page title is descriptive: Failed Example 3 |
| 10 | 1.2.1 | Audio-only and Video-only (Prerecorded) | 7/7 | act-rules 6, alphagov 1 | act-rules: Video element visual-only content has accessible alternative: Failed Example 3<br>act-rules: Video element visual-only content has accessible alternative: Failed Example 2<br>act-rules: Video element visual-only content has accessible alternative: Failed Example 1 |
| 11 | 2.4.7 | Focus Visible | 7/7 | act-rules 1, alphagov 2, w3c-bad 4 | act-rules: Element in sequential focus order has visible focus: Failed Example 1<br>alphagov: Colour and Contrast: Focus not visible<br>alphagov: Keyboard Access: Keyboard focus is not indicated visually |
| 12 | 2.1.2 | No Keyboard Trap | 6/6 | act-rules 5, alphagov 1 | act-rules: Focusable element has no keyboard trap: Failed Example 2<br>act-rules: Focusable element has no keyboard trap: Failed Example 5<br>act-rules: Focusable element has no keyboard trap: Failed Example 3 |
| 13 | 3.1.1 | Language of Page | 6/21 | act-rules 5, alphagov 1 | act-rules: HTML page language subtag matches default language: Failed Example 3<br>act-rules: HTML page language subtag matches default language: Failed Example 2<br>act-rules: HTML page language subtag matches default language: Failed Example 5 |
| 14 | 3.1.2 | Language of Parts | 6/16 | act-rules 4, alphagov 2 | act-rules: HTML element language subtag matches language: Failed Example 1<br>act-rules: HTML element language subtag matches language: Failed Example 4<br>act-rules: HTML element language subtag matches language: Failed Example 3 |
| 15 | 3.3.1 | Error Identification | 6/6 | act-rules 5, alphagov 1 | act-rules: Error message describes invalid form field value: Failed Example 1<br>act-rules: Error message describes invalid form field value: Failed Example 2<br>act-rules: Error message describes invalid form field value: Failed Example 5 |
| 16 | 1.3.2 | Meaningful Sequence | 5/5 | alphagov 1, w3c-bad 4 | alphagov: Content: Content is not in correct reading order in source code<br>w3c-bad: 1.3.2 Meaningful Sequence: Failure F1 - Failure of Success Criterion 1.3.2 due to changing the meaning of content by positioning...<br>w3c-bad: 1.3.2 Meaningful Sequence: Reading order of the content does not make sense when linearized; Failure F1 - Failure of Success Cri... |
| 17 | 1.3.3 | Sensory Characteristics | 5/5 | act-rules 4, alphagov 1 | act-rules: Content has alternative for visual reference: Failed Example 3<br>act-rules: Content has alternative for visual reference: Failed Example 2<br>act-rules: Content has alternative for visual reference: Failed Example 4 |
| 18 | 3.2.2 | On Input | 5/5 | alphagov 1, w3c-bad 4 | alphagov: Forms: Form control that changes context without warning<br>w3c-bad: 3.2.2 On Input: fail<br>w3c-bad: 3.2.2 On Input: fail |
| 19 | 3.3.2 | Labels or Instructions | 5/5 | alphagov 1, w3c-bad 4 | alphagov: Forms: Placeholder no label<br>w3c-bad: 3.3.2 Labels or Instructions: fail<br>w3c-bad: 3.3.2 Labels or Instructions: fail |
| 20 | 1.2.3 | Audio Description or Media Alternative (Prerecorded) | 4/5 | act-rules 4 | act-rules: Video element visual content has accessible alternative: Failed Example 2<br>act-rules: Video element visual content has accessible alternative: Failed Example 1<br>act-rules: Video element visual content has accessible alternative: Failed Example 3 |
| 21 | 1.3.4 | Orientation | 4/4 | act-rules 4 | act-rules: Orientation of the page is not restricted using CSS transforms: Failed Example 2<br>act-rules: Orientation of the page is not restricted using CSS transforms: Failed Example 1<br>act-rules: Orientation of the page is not restricted using CSS transforms: Failed Example 4 |
| 22 | 2.4.1 | Bypass Blocks | 4/5 | w3c-bad 4 | w3c-bad: 2.4.1 Bypass Blocks: fail<br>w3c-bad: 2.4.1 Bypass Blocks: fail<br>w3c-bad: 2.4.1 Bypass Blocks: fail |
| 23 | 2.4.3 | Focus Order | 4/4 | alphagov 3, w3c-bad 1 | alphagov: Keyboard Access: Focus order in wrong order<br>alphagov: Keyboard Access: Lightbox - focus is not moved immediately to lightbox<br>alphagov: Keyboard Access: Lightbox - focus is not retained within the lightbox |
| 24 | 3.2.1 | On Focus | 4/4 | w3c-bad 4 | w3c-bad: 3.2.1 On Focus: fail<br>w3c-bad: 3.2.1 On Focus: fail<br>w3c-bad: 3.2.1 On Focus: fail |
| 25 | 3.2.4 | Consistent Identification | 4/4 | w3c-bad 4 | w3c-bad: 3.2.4 Consistent Identification: fail<br>w3c-bad: 3.2.4 Consistent Identification: fail<br>w3c-bad: 3.2.4 Consistent Identification: fail |
| 26 | 1.2.5 | Audio Description (Prerecorded) | 3/3 | act-rules 3 | act-rules: Video element visual content has strict accessible alternative: Failed Example 1<br>act-rules: Video element visual content has strict accessible alternative: Failed Example 2<br>act-rules: Video element visual content has strict accessible alternative: Failed Example 3 |
| 27 | 4.1.2 | Name, Role, Value | 3/61 | act-rules 2, alphagov 1 | act-rules: Iframe elements with identical accessible names have equivalent purpose: Failed Example 3<br>act-rules: Iframe elements with identical accessible names have equivalent purpose: Failed Example 2<br>alphagov: Frames: iframe title attribute does not describe the content or purpose of the iframe |
| 28 | 2.1.4 | Character Key Shortcuts | 2/2 | act-rules 2 | act-rules: No keyboard shortcut uses only printable characters: Failed Example 1<br>act-rules: No keyboard shortcut uses only printable characters: Failed Example 2 |
| 29 | 2.2.2 | Pause, Stop, Hide | 2/4 | act-rules 1, alphagov 1 | act-rules: Text content that changes automatically can be paused, stopped or hidden: Failed Example 1<br>alphagov: Images: A distraction is present, an animated gif |
| 30 | 2.5.4 | Motion Actuation | 2/2 | act-rules 2 | act-rules: Device motion based changes to the content can also be created from the user interface: Failed Example 1<br>act-rules: Device motion based changes to the content can be disabled: Failed Example 1 |
| 31 | 1.4.10 | Reflow | 1/1 | alphagov 1 | alphagov: Page Layout: Wide page forces users to scroll horizontally |
| 32 | 1.4.12 | Text Spacing | 1/14 | act-rules 1 | act-rules: Important line height in style attributes is wide enough: Failed Example 2 |
| 33 | 2.2.1 | Timing Adjustable | 1/5 | alphagov 1 | alphagov: Keyboard Access: Alert shows for a short time |
| 34 | 3.3.3 | Error Suggestion | 1/1 | alphagov 1 | alphagov: Forms: Error messages - no suggestion for corrections given, e.g. required format |

## Gaps (ADR 0026)

0 of 693 page views (0.0%) had a gap; 0 page views in 0 of 695 scans would make a run partial.
