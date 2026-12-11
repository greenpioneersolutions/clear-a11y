# Clear A11Y external benchmark

Generated 2026-12-11T03:29:27.917Z. Test material we did not write: 3 source(s), 695 scored pages (340 passing examples), 427 expected issues taken from each source's own published issue list. Scanned offline. Seeded results are reported separately (`bench-results/latest.md`).

| Source | Pages (passing) | Recall (any tier) | Precision of `violation` | Noise on passing pages | Findings outside the source's scope | Excluded list items |
|---|---|---|---|---|---|---|
| [W3C ACT Rules test cases](https://www.w3.org/WAI/standards-guidelines/act/rules/) | 608 (336) | 72.8% (198/272) | 97.9% (188/192) | 54 of 336 pages (64 findings) | 578 | 30 |
| [GDS accessibility tool audit test pages](https://github.com/alphagov/accessibility-tool-audit) | 79 (0) | 52.4% (43/82) | 93.4% (85/91) | n/a (no passing pages) | 0 | 60 |
| [W3C WAI Before and After Demonstration (BAD)](https://www.w3.org/WAI/demos/bad/) | 8 (4) | 37.0% (27/73) | 100.0% (171/171) | 4 of 4 pages (56 findings) | 79 | 37 |
| **All external sources** | 695 (340) | 62.8% (268/427) | 97.8% (444/454) | 58 of 340 pages (120 findings) | 657 | 127 |

Findings: 734 counted (violation 454, likely 106, needs-review 174).

## Recall by expected layer

| Layer | Recall | Matched / expected |
|---|---|---|
| ai | 23.2% | 16/69 |
| at | 81.0% | 115/142 |
| keyboard | 35.9% | 14/39 |
| persona | 0.0% | 0/4 |
| states | 45.5% | 5/11 |
| static | 60.0% | 54/90 |
| visual | 85.7% | 48/56 |
| voice | 100.0% | 16/16 |

## Issues found, by the layer that found them

| Layer | Issues |
|---|---|
| at | 27 |
| keyboard | 14 |
| states | 5 |
| static | 220 |
| visual | 16 |
| voice | 1 |

## Recall by WCAG success criterion

| SC | Title | All sources | act-rules | alphagov | w3c-bad |
|---|---|---|---|---|---|
| 1.1.1 | Non-text Content | 67.5% (27/40) | 19/26 | 4/10 | 4/4 |
| 1.2.1 | Audio-only and Video-only (Prerecorded) | 71.4% (5/7) | 4/6 | 1/1 | – |
| 1.2.2 | Captions (Prerecorded) | 100.0% (2/2) | 2/2 | – | – |
| 1.2.3 | Audio Description or Media Alternative (Prerecorded) | 60.0% (3/5) | 2/4 | 1/1 | – |
| 1.2.5 | Audio Description (Prerecorded) | 66.7% (2/3) | 2/3 | – | – |
| 1.3.1 | Info and Relationships | 68.4% (26/38) | 20/21 | 6/13 | 0/4 |
| 1.3.2 | Meaningful Sequence | 80.0% (4/5) | – | 0/1 | 4/4 |
| 1.3.3 | Sensory Characteristics | 0.0% (0/5) | 0/4 | 0/1 | – |
| 1.3.4 | Orientation | 100.0% (4/4) | 4/4 | – | – |
| 1.3.5 | Identify Input Purpose | 100.0% (10/10) | 10/10 | – | – |
| 1.4.1 | Use of Color | 0.0% (0/8) | – | 0/4 | 0/4 |
| 1.4.2 | Audio Control | 100.0% (2/2) | 2/2 | – | – |
| 1.4.3 | Contrast (Minimum) | 88.9% (16/18) | 11/11 | 3/3 | 2/4 |
| 1.4.4 | Resize Text | 71.4% (10/14) | 9/12 | 1/2 | – |
| 1.4.5 | Images of Text | 0.0% (0/9) | 0/5 | – | 0/4 |
| 1.4.10 | Reflow | 100.0% (1/1) | – | 1/1 | – |
| 1.4.12 | Text Spacing | 92.9% (13/14) | 13/14 | – | – |
| 2.1.1 | Keyboard | 38.5% (5/13) | 2/3 | 3/6 | 0/4 |
| 2.1.2 | No Keyboard Trap | 66.7% (4/6) | 3/5 | 1/1 | – |
| 2.1.4 | Character Key Shortcuts | 0.0% (0/2) | 0/2 | – | – |
| 2.2.1 | Timing Adjustable | 80.0% (4/5) | 4/4 | 0/1 | – |
| 2.2.2 | Pause, Stop, Hide | 75.0% (3/4) | 1/1 | 2/3 | – |
| 2.4.1 | Bypass Blocks | 20.0% (1/5) | 1/1 | – | 0/4 |
| 2.4.2 | Page Titled | 50.0% (8/16) | 6/9 | 2/3 | 0/4 |
| 2.4.3 | Focus Order | 50.0% (2/4) | – | 1/3 | 1/1 |
| 2.4.4 | Link Purpose (In Context) | 26.1% (6/23) | 0/14 | 2/5 | 4/4 |
| 2.4.6 | Headings and Labels | 0.0% (0/15) | 0/10 | 0/1 | 0/4 |
| 2.4.7 | Focus Visible | 28.6% (2/7) | 1/1 | 1/2 | 0/4 |
| 2.5.3 | Label in Name | 100.0% (16/16) | 16/16 | – | – |
| 2.5.4 | Motion Actuation | 100.0% (2/2) | 2/2 | – | – |
| 2.5.8 | Target Size (Minimum) | 100.0% (1/1) | – | 1/1 | – |
| 3.1.1 | Language of Page | 71.4% (15/21) | 8/13 | 3/4 | 4/4 |
| 3.1.2 | Language of Parts | 62.5% (10/16) | 9/13 | 1/3 | – |
| 3.2.1 | On Focus | 0.0% (0/4) | – | – | 0/4 |
| 3.2.2 | On Input | 100.0% (5/5) | – | 1/1 | 4/4 |
| 3.2.4 | Consistent Identification | 0.0% (0/4) | – | – | 0/4 |
| 3.3.1 | Error Identification | 0.0% (0/6) | 0/5 | 0/1 | – |
| 3.3.2 | Labels or Instructions | 20.0% (1/5) | – | 1/1 | 0/4 |
| 3.3.3 | Error Suggestion | 0.0% (0/1) | – | 0/1 | – |
| 4.1.2 | Name, Role, Value | 95.1% (58/61) | 47/49 | 7/8 | 4/4 |

## False positives (`violation` that matches no expected issue), by rule

| Rule | Findings | Pages |
|---|---|---|
| static/aria-required-attr | 2 | 2 |
| static/target-size | 2 | 1 |
| visual/target-size | 2 | 1 |
| static/frame-title | 1 | 1 |
| static/label-content-name-mismatch | 1 | 1 |
| static/scrollable-region-focusable | 1 | 1 |
| visual/reflow-horizontal-scroll | 1 | 1 |

## Noise on passing examples, by rule

| Rule | Findings | Pages | Tiers |
|---|---|---|---|
| static/color-contrast | 53 | 5 | needs-review 53 |
| static/frame-title-unique | 14 | 7 | needs-review 14 |
| at/media-alternative-missing | 11 | 10 | needs-review 11 |
| at/motion-actuation | 7 | 7 | needs-review 7 |
| visual/motion-without-pause | 5 | 5 | likely 5 |
| keyboard/focus-order-backward | 4 | 4 | likely 4 |
| static/bypass | 4 | 4 | needs-review 4 |
| at/alt-text-suspicious | 2 | 2 | likely 2 |
| at/character-key-shortcut | 2 | 2 | needs-review 2 |
| at/label-in-name | 2 | 2 | likely 2 |
| static/aria-required-attr | 2 | 2 | violation 2 |
| static/label-content-name-mismatch | 2 | 2 | violation 1, needs-review 1 |
| visual/text-resize-clipped | 2 | 2 | needs-review 2 |
| at/audio-autoplay-no-control | 1 | 1 | likely 1 |
| at/media-captions-missing | 1 | 1 | likely 1 |
| at/placeholder-only-label | 1 | 1 | likely 1 |
| keyboard/keyboard-trap | 1 | 1 | needs-review 1 |
| static/aria-hidden-focus | 1 | 1 | needs-review 1 |
| static/frame-title | 1 | 1 | violation 1 |
| static/no-autoplay-audio | 1 | 1 | needs-review 1 |
| static/th-has-data-cells | 1 | 1 | needs-review 1 |
| static/video-caption | 1 | 1 | needs-review 1 |
| voice/no-visible-label | 1 | 1 | needs-review 1 |

## Missed issues, by success criterion

| Rank | SC | Title | Missed / expected | By source | Examples |
|---|---|---|---|---|---|
| 1 | 2.4.4 | Link Purpose (In Context) | 17/23 | act-rules 14, alphagov 3 | act-rules: Link in context is descriptive: Failed Example 5<br>act-rules: Link in context is descriptive: Failed Example 6<br>act-rules: Link in context is descriptive: Failed Example 4 |
| 2 | 2.4.6 | Headings and Labels | 15/15 | act-rules 10, alphagov 1, w3c-bad 4 | act-rules: Heading is descriptive: Failed Example 3<br>act-rules: Heading is descriptive: Failed Example 1<br>act-rules: Heading is descriptive: Failed Example 2 |
| 3 | 1.1.1 | Non-text Content | 13/40 | act-rules 7, alphagov 6 | act-rules: Image not in the accessibility tree is decorative: Failed Example 4<br>act-rules: Image not in the accessibility tree is decorative: Failed Example 2<br>act-rules: Image not in the accessibility tree is decorative: Failed Example 5 |
| 4 | 1.3.1 | Info and Relationships | 12/38 | act-rules 1, alphagov 7, w3c-bad 4 | act-rules: Table header cell has assigned cells: Failed Example 3<br>alphagov: CSS: Non-decorative content inserted using CSS<br>alphagov: Forms: Field hint not associated with input |
| 5 | 1.4.5 | Images of Text | 9/9 | act-rules 5, w3c-bad 4 | act-rules: HTML images contain no text: Failed Example 2<br>act-rules: HTML images contain no text: Failed Example 5<br>act-rules: HTML images contain no text: Failed Example 1 |
| 6 | 1.4.1 | Use of Color | 8/8 | alphagov 4, w3c-bad 4 | alphagov: Colour and Contrast: Colour alone is used to convey content<br>alphagov: Forms: Errors identified by colour only<br>alphagov: Links: Identifying links by colour alone |
| 7 | 2.1.1 | Keyboard | 8/13 | act-rules 1, alphagov 3, w3c-bad 4 | act-rules: Iframe with interactive elements is not excluded from tab-order: Failed Example 1<br>alphagov: Keyboard Access: Dropdown navigation - only the top level items receive focus<br>alphagov: Keyboard Access: Lightbox - close button doesn't receive focus |
| 8 | 2.4.2 | Page Titled | 8/16 | act-rules 3, alphagov 1, w3c-bad 4 | act-rules: HTML page title is descriptive: Failed Example 2<br>act-rules: HTML page title is descriptive: Failed Example 1<br>act-rules: HTML page title is descriptive: Failed Example 3 |
| 9 | 3.1.1 | Language of Page | 6/21 | act-rules 5, alphagov 1 | act-rules: HTML page language subtag matches default language: Failed Example 3<br>act-rules: HTML page language subtag matches default language: Failed Example 2<br>act-rules: HTML page language subtag matches default language: Failed Example 5 |
| 10 | 3.1.2 | Language of Parts | 6/16 | act-rules 4, alphagov 2 | act-rules: HTML element language subtag matches language: Failed Example 1<br>act-rules: HTML element language subtag matches language: Failed Example 4<br>act-rules: HTML element language subtag matches language: Failed Example 3 |
| 11 | 3.3.1 | Error Identification | 6/6 | act-rules 5, alphagov 1 | act-rules: Error message describes invalid form field value: Failed Example 1<br>act-rules: Error message describes invalid form field value: Failed Example 2<br>act-rules: Error message describes invalid form field value: Failed Example 5 |
| 12 | 1.3.3 | Sensory Characteristics | 5/5 | act-rules 4, alphagov 1 | act-rules: Content has alternative for visual reference: Failed Example 3<br>act-rules: Content has alternative for visual reference: Failed Example 2<br>act-rules: Content has alternative for visual reference: Failed Example 4 |
| 13 | 2.4.7 | Focus Visible | 5/7 | alphagov 1, w3c-bad 4 | alphagov: Colour and Contrast: Focus not visible<br>w3c-bad: 2.4.7 Focus Visible: Failure F55 - Failure of Success Criteria 2.1.1, 2.4.7, and 3.2.1 due to using script to remove focus when ...<br>w3c-bad: 2.4.7 Focus Visible: Failure F55 - Failure of Success Criteria 2.1.1, 2.4.7, and 3.2.1 due to using script to remove focus when ... |
| 14 | 1.4.4 | Resize Text | 4/14 | act-rules 3, alphagov 1 | act-rules: Zoomed text node is not clipped with CSS overflow: Failed Example 3<br>act-rules: Meta viewport allows for zoom: Failed Example 7<br>act-rules: Meta viewport allows for zoom: Failed Example 3 |
| 15 | 2.4.1 | Bypass Blocks | 4/5 | w3c-bad 4 | w3c-bad: 2.4.1 Bypass Blocks: fail<br>w3c-bad: 2.4.1 Bypass Blocks: fail<br>w3c-bad: 2.4.1 Bypass Blocks: fail |
| 16 | 3.2.1 | On Focus | 4/4 | w3c-bad 4 | w3c-bad: 3.2.1 On Focus: fail<br>w3c-bad: 3.2.1 On Focus: fail<br>w3c-bad: 3.2.1 On Focus: fail |
| 17 | 3.2.4 | Consistent Identification | 4/4 | w3c-bad 4 | w3c-bad: 3.2.4 Consistent Identification: fail<br>w3c-bad: 3.2.4 Consistent Identification: fail<br>w3c-bad: 3.2.4 Consistent Identification: fail |
| 18 | 3.3.2 | Labels or Instructions | 4/5 | w3c-bad 4 | w3c-bad: 3.3.2 Labels or Instructions: fail<br>w3c-bad: 3.3.2 Labels or Instructions: fail<br>w3c-bad: 3.3.2 Labels or Instructions: fail |
| 19 | 4.1.2 | Name, Role, Value | 3/61 | act-rules 2, alphagov 1 | act-rules: Iframe elements with identical accessible names have equivalent purpose: Failed Example 3<br>act-rules: Iframe elements with identical accessible names have equivalent purpose: Failed Example 2<br>alphagov: Frames: iframe title attribute does not describe the content or purpose of the iframe |
| 20 | 1.2.1 | Audio-only and Video-only (Prerecorded) | 2/7 | act-rules 2 | act-rules: Video element visual-only content has accessible alternative: Failed Example 1<br>act-rules: Video element visual-only content has accessible alternative: Failed Example 4 |
| 21 | 1.2.3 | Audio Description or Media Alternative (Prerecorded) | 2/5 | act-rules 2 | act-rules: Video element visual content has accessible alternative: Failed Example 2<br>act-rules: Video element visual content has accessible alternative: Failed Example 4 |
| 22 | 1.4.3 | Contrast (Minimum) | 2/18 | w3c-bad 2 | w3c-bad: 1.4.3 Contrast (Minimum): The visual presentation of text does not have a contrast ratio of at least 4.5:1; Failure F24 - Failur...<br>w3c-bad: 1.4.3 Contrast (Minimum): The visual presentation of text does not have a contrast ratio of at least 4.5:1; Failure F24 - Failur... |
| 23 | 2.1.2 | No Keyboard Trap | 2/6 | act-rules 2 | act-rules: Focusable element has no keyboard trap: Failed Example 2<br>act-rules: Focusable element has no keyboard trap: Failed Example 1 |
| 24 | 2.1.4 | Character Key Shortcuts | 2/2 | act-rules 2 | act-rules: No keyboard shortcut uses only printable characters: Failed Example 1<br>act-rules: No keyboard shortcut uses only printable characters: Failed Example 2 |
| 25 | 2.4.3 | Focus Order | 2/4 | alphagov 2 | alphagov: Keyboard Access: Lightbox - focus is not moved immediately to lightbox<br>alphagov: Keyboard Access: Lightbox - focus is not retained within the lightbox |
| 26 | 1.2.5 | Audio Description (Prerecorded) | 1/3 | act-rules 1 | act-rules: Video element visual content has strict accessible alternative: Failed Example 3 |
| 27 | 1.3.2 | Meaningful Sequence | 1/5 | alphagov 1 | alphagov: Content: Content is not in correct reading order in source code |
| 28 | 1.4.12 | Text Spacing | 1/14 | act-rules 1 | act-rules: Important line height in style attributes is wide enough: Failed Example 2 |
| 29 | 2.2.1 | Timing Adjustable | 1/5 | alphagov 1 | alphagov: Keyboard Access: Alert shows for a short time |
| 30 | 2.2.2 | Pause, Stop, Hide | 1/4 | alphagov 1 | alphagov: Images: A distraction is present, an animated gif |
| 31 | 3.3.3 | Error Suggestion | 1/1 | alphagov 1 | alphagov: Forms: Error messages - no suggestion for corrections given, e.g. required format |

## Gaps (ADR 0026)

8 of 702 page views (1.1%) had a gap; 8 page views in 8 of 695 scans would make a run partial.

| Engine | Reason | Rule | Page views | Examples |
|---|---|---|---|---|
| engine-keyboard | incomplete | (engine-wide) | 8 | `act-rules/WAI/content-assets/wcag-act-rules/testcases/6cfa84/d343bc6a2877b62d80153453c3781debc33e0b1d.html`, `act-rules/WAI/content-assets/wcag-act-rules/testcases/80af7b/62fd24e73ea55f55ad45de392128a816a6f03526.html`, `act-rules/WAI/content-assets/wcag-act-rules/testcases/80af7b/7dcc4ae00712889d448ecbcba200e032dca59bf0.html` +5 more |
