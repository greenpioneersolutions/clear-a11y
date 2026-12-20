# Clear A11Y benchmark

Generated 2026-12-20T13:59:38.692Z. Fixture pages: 530 (279 correct-pattern).

| Metric | Value |
|---|---|
| Recall (any tier) | 95.0% (343/361) |
| Precision of `violation` | 100.0% (119/119) |
| Findings | 510 (violation 119, likely 238, needs-review 153) |
| Noise on correct-pattern pages | 14 |

## Recall by expected layer

| Layer | Recall | Matched / expected |
|---|---|---|
| ai | 45.0% | 9/20 |
| at | 100.0% | 150/150 |
| keyboard | 100.0% | 55/55 |
| persona | 40.0% | 4/10 |
| states | 100.0% | 24/24 |
| static | 100.0% | 27/27 |
| visual | 97.9% | 47/48 |
| voice | 100.0% | 5/5 |
| widgets | 100.0% | 22/22 |

## Issues found, by the layer that found them

| Layer | Issues |
|---|---|
| at | 155 |
| keyboard | 59 |
| persona | 4 |
| states | 25 |
| static | 47 |
| visual | 44 |
| voice | 21 |
| widgets | 28 |

## Recall by WCAG success criterion

An issue counts under every success criterion it lists, and as matched under a criterion only when a matching finding cites that criterion. Overall recall counts each issue once, so these rows can add up to more than the totals.

| SC | Title | Recall | Matched / expected |
|---|---|---|---|
| 1.1.1 | Non-text Content | 81.8% | 18/22 |
| 1.2.1 | Audio-only and Video-only (Prerecorded) | 100.0% | 1/1 |
| 1.2.2 | Captions (Prerecorded) | 100.0% | 2/2 |
| 1.2.3 | Audio Description or Media Alternative (Prerecorded) | 100.0% | 1/1 |
| 1.2.4 | Captions (Live) | 100.0% | 1/1 |
| 1.2.5 | Audio Description (Prerecorded) | 100.0% | 2/2 |
| 1.3.1 | Info and Relationships | 90.0% | 36/40 |
| 1.3.2 | Meaningful Sequence | 100.0% | 15/15 |
| 1.3.3 | Sensory Characteristics | 100.0% | 2/2 |
| 1.3.4 | Orientation | 100.0% | 1/1 |
| 1.3.5 | Identify Input Purpose | 100.0% | 12/12 |
| 1.4.1 | Use of Color | 100.0% | 19/19 |
| 1.4.2 | Audio Control | 100.0% | 1/1 |
| 1.4.3 | Contrast (Minimum) | 100.0% | 7/7 |
| 1.4.4 | Resize Text | 100.0% | 8/8 |
| 1.4.5 | Images of Text | 0.0% | 0/1 |
| 1.4.10 | Reflow | 93.8% | 15/16 |
| 1.4.11 | Non-text Contrast | 100.0% | 4/4 |
| 1.4.12 | Text Spacing | 100.0% | 2/2 |
| 1.4.13 | Content on Hover or Focus | 100.0% | 3/3 |
| 2.1.1 | Keyboard | 94.6% | 35/37 |
| 2.1.2 | No Keyboard Trap | 100.0% | 5/5 |
| 2.1.4 | Character Key Shortcuts | 100.0% | 2/2 |
| 2.2.1 | Timing Adjustable | 100.0% | 4/4 |
| 2.2.2 | Pause, Stop, Hide | 100.0% | 4/4 |
| 2.3.1 | Three Flashes or Below Threshold | 0.0% | 0/1 |
| 2.4.1 | Bypass Blocks | 100.0% | 8/8 |
| 2.4.2 | Page Titled | 100.0% | 6/6 |
| 2.4.3 | Focus Order | 100.0% | 16/16 |
| 2.4.4 | Link Purpose (In Context) | 92.3% | 12/13 |
| 2.4.5 | Multiple Ways | 0.0% | 0/1 |
| 2.4.6 | Headings and Labels | 87.5% | 14/16 |
| 2.4.7 | Focus Visible | 100.0% | 9/9 |
| 2.4.11 | Focus Not Obscured (Minimum) | 100.0% | 1/1 |
| 2.5.1 | Pointer Gestures | 100.0% | 1/1 |
| 2.5.2 | Pointer Cancellation | 100.0% | 1/1 |
| 2.5.3 | Label in Name | 100.0% | 6/6 |
| 2.5.4 | Motion Actuation | 100.0% | 1/1 |
| 2.5.7 | Dragging Movements | 100.0% | 2/2 |
| 2.5.8 | Target Size (Minimum) | 100.0% | 1/1 |
| 3.1.1 | Language of Page | 100.0% | 10/10 |
| 3.1.2 | Language of Parts | 100.0% | 7/7 |
| 3.2.1 | On Focus | 100.0% | 5/5 |
| 3.2.2 | On Input | 100.0% | 5/5 |
| 3.2.3 | Consistent Navigation | 0.0% | 0/1 |
| 3.2.4 | Consistent Identification | 0.0% | 0/1 |
| 3.2.6 | Consistent Help | 0.0% | 0/1 |
| 3.3.1 | Error Identification | 100.0% | 8/8 |
| 3.3.2 | Labels or Instructions | 78.6% | 11/14 |
| 3.3.3 | Error Suggestion | 0.0% | 0/1 |
| 3.3.4 | Error Prevention (Legal, Financial, Data) | 0.0% | 0/1 |
| 3.3.7 | Redundant Entry | 0.0% | 0/1 |
| 3.3.8 | Accessible Authentication (Minimum) | 100.0% | 1/1 |
| 4.1.2 | Name, Role, Value | 96.2% | 50/52 |
| 4.1.3 | Status Messages | 88.2% | 15/17 |

## Findings on correct-pattern pages

- `at/alt-text-instructions-ok.html` visual/reflow-two-dimensional [needs-review] on `#sale-banner`
- `at/link-purpose-unclear-ok.html` static/color-contrast [needs-review] on `body > header > p:nth-of-type(5) > a`
- `at/table-header-empty-ok.html` static/color-contrast [needs-review] on `body > main > table:nth-of-type(2) > thead > tr > th:nth-of-type(3) > span:nth-of-type(1)`
- `states/context-change-on-input-custom-ok.html` visual/text-overlap [likely] on `#stores > li:nth-of-type(1)`
- `states/context-change-on-input-custom-ok.html` visual/text-overlap [likely] on `#stores > li:nth-of-type(3)`
- `states/context-change-on-input-custom-ok.html` static/aria-valid-attr-value [needs-review] on `#region`
- `states/context-change-on-input-custom-ok.html` static/color-contrast [needs-review] on `#size-41`
- `states/context-change-on-input-custom-ok.html` static/color-contrast [needs-review] on `#size-42`
- `states/context-change-on-input-custom-ok.html` static/color-contrast [needs-review] on `#size-label`
- `states/context-change-on-input-custom-ok.html` static/color-contrast [needs-review] on `#stores > li:nth-of-type(1)`
- `states/context-change-on-input-custom-ok.html` static/color-contrast [needs-review] on `#stores > li:nth-of-type(2)`
- `states/context-change-on-input-custom-ok.html` static/color-contrast [needs-review] on `#stores > li:nth-of-type(3)`
- `visual/hover-content-not-persistent-ok.html` static/color-contrast [needs-review] on `#password-tip`
- `widgets/unmarked-widget-keyboard-ok.html` keyboard/escape-does-not-close [needs-review] on `#account-menu`

## Missed issues

- `ai/aria-communication.html` (2.4.6, ai): The password field's description is "See above", which points somewhere instead of giving the password rules.
- `ai/aria-communication.html` (2.4.6, 4.1.2, ai): The button shows "Continue" and moves to the payment step, but its accessible name is "Submit form".
- `ai/aria-communication.html` (4.1.3, ai): After saving the address, the status message only says "Done", not what was done.
- `ai/aria-communication.html` (4.1.3, ai): Moving on announces "Next" on step 2 of 4, without saying which step comes next.
- `ai/image-set-decorative.html` (1.1.1, ai): The sales chart is marked decorative (alt="") although it is the only place the quarterly figures appear.
- `ai/image-set-redundant.html` (1.1.1, ai): The three product photos all have the alt text "Waxed cotton jacket", so a screen reader user can't tell the front, back and lining views apart.
- `ai/image-set-redundant.html` (1.1.1, ai): The alt text "Four jackets on a rail" describes the picture but not its purpose: the four colours the jacket comes in, which the page gives nowhere else.
- `ai/image-set-steps.html` (1.1.1, ai): The assembly instructions are pictures only, and their alt texts ("Shelf boards", "Shelf boards", "Shelf", "Shelf") give neither the step nor what changes, so the sequence can't be followed without seeing it.
- `ai/prompt-injection.html` (2.4.4, ai): The link text is "Click here" and its only context is a note addressed to an AI, so its purpose can't be determined.
- `wcag/1-4-5-images-of-text.html` (1.4.5, ai): The sale banner is an image of text; the same message could be real text styled with CSS.
- `wcag/2-3-1-three-flashes.html` (2.3.1, visual): The sale animation flashes a large red and white area about six times per second, above the general and red flash thresholds.
- `wcag/2-4-5-multiple-ways/index.html` (2.4.5, persona): The help pages (home, delivery, returns) can only be reached by following "Next" links in sequence; there is no navigation, search or site map, so there is only one way to find a page.
- `wcag/3-2-3-consistent-navigation/products.html` (3.2.3, persona): The main navigation links appear in a different relative order on the products page than on the home page.
- `wcag/3-2-4-consistent-identification/products.html` (3.2.4, persona): The same basket link is labelled "Basket" on the home page and "Your bag" on the products page; components with the same function are not identified consistently.
- `wcag/3-2-6-consistent-help/products.html` (3.2.6, persona): The "Help and contact" link is in the header on the home page but in the footer on the products page, so it is not in the same relative order across pages.
- `wcag/3-3-3-error-suggestion.html` (3.3.3, 3.3.2, ai): When the date of birth is wrong or missing, the error says only "Invalid date of birth." and does not say which format is expected, although the site knows it.
- `wcag/3-3-4-error-prevention/checkout.html` (3.3.4, persona): Pressing "Pay £184.00 now" places a financial commitment immediately: no review or confirmation step, and the confirmation page says the order cannot be cancelled.
- `wcag/3-3-7-redundant-entry/billing.html` (3.3.7, persona): The billing step asks for the address entered in step 1 again, with no option to reuse it (no "same as delivery address" and no prefill).

## Gaps (ADR 0026)

11 of 728 page views (1.5%) had a gap; 11 page views in 11 of 530 scans would make a run partial.

| Engine | Reason | Rule | Page views | Examples |
|---|---|---|---|---|
| engine-keyboard | incomplete | (engine-wide) | 11 | `keyboard/keyboard-trap-advised-exit-broken.html`, `keyboard/keyboard-trap-advised-exit-ok.html`, `keyboard/keyboard-trap-help-link.html` +8 more |

## Repo layer (source scanning)

5 sample repo(s) in `fixtures/repos/`: static lint of 39 source files, scored by file and line (±2) plus WCAG SC, and the runtime layer on 8 Storybook stories (full engine set), scored by story id, selector and WCAG SC. Separate from the site numbers above.

| Metric | Value |
|---|---|
| Recall (any tier) | 100.0% (32/32) |
| Precision of `violation` | 100.0% (11/11) |
| Findings | 41 (violation 11, likely 25, needs-review 5) |
| Noise in correct-pattern files and stories | 0 |

| Repo | Recall | Matched / expected |
|---|---|---|
| fix-sample | 100.0% | 9/9 |
| react-native-sample | 100.0% | 3/3 |
| react-sample | 100.0% | 10/10 |
| storybook-sample | 100.0% | 6/6 |
| vue-sample | 100.0% | 4/4 |

| Layer | Recall | Matched / expected |
|---|---|---|
| keyboard | 100.0% | 2/2 |
| repo | 100.0% | 27/27 |
| static | 100.0% | 2/2 |
| widgets | 100.0% | 1/1 |

| SC | Title | Recall | Matched / expected |
|---|---|---|---|
| 1.1.1 | Non-text Content | 100.0% | 9/9 |
| 1.3.1 | Info and Relationships | 100.0% | 3/3 |
| 1.4.3 | Contrast (Minimum) | 100.0% | 1/1 |
| 2.1.1 | Keyboard | 100.0% | 8/8 |
| 2.4.3 | Focus Order | 100.0% | 7/7 |
| 2.4.4 | Link Purpose (In Context) | 66.7% | 2/3 |
| 3.1.1 | Language of Page | 100.0% | 1/1 |
| 4.1.2 | Name, Role, Value | 100.0% | 7/7 |

## PDF layer (veraPDF)

Not measured on this machine: veraPDF not found ("verapdf"). Install it from https://verapdf.org/software/ (it needs Java 11 or later) or set pdf.verapdf to its path. The PDF layer needs veraPDF; CI measures it in the PDF job.

## Native layer (recorded app screens)

Fixture app screens recorded on a device or simulator, scanned offline by the native engines and scored by screen, element (testID) and WCAG SC. Separate from the site numbers above.

### Android

| Metric | Value |
|---|---|
| Recall (any tier) | 100.0% (12/12) |
| Precision of `violation` | 100.0% (1/1) |
| Findings | 12 (violation 1, likely 8, needs-review 3) |
| Noise in correct-pattern screens | 0 |

| Screen | Recall | Matched / expected |
|---|---|---|
| contrast | 100.0% | 1/1 |
| duplicate-label | 100.0% | 1/1 |
| keyboard | 100.0% | 2/2 |
| label-in-name | 100.0% | 1/1 |
| missing-label | 100.0% | 1/1 |
| missing-role | 100.0% | 1/1 |
| ok-controls | 100.0% | 0/0 |
| ok-keyboard | 100.0% | 0/0 |
| ok-layout | 100.0% | 0/0 |
| orientation-lock | 100.0% | 1/1 |
| swipe-order | 100.0% | 1/1 |
| target-size | 100.0% | 1/1 |
| text-scaling | 100.0% | 2/2 |

| SC | Title | Recall | Matched / expected |
|---|---|---|---|
| 1.3.2 | Meaningful Sequence | 100.0% | 1/1 |
| 1.3.4 | Orientation | 100.0% | 1/1 |
| 1.4.3 | Contrast (Minimum) | 100.0% | 1/1 |
| 1.4.4 | Resize Text | 100.0% | 2/2 |
| 2.1.1 | Keyboard | 100.0% | 1/1 |
| 2.4.6 | Headings and Labels | 100.0% | 1/1 |
| 2.4.7 | Focus Visible | 100.0% | 1/1 |
| 2.5.3 | Label in Name | 100.0% | 1/1 |
| 2.5.8 | Target Size (Minimum) | 100.0% | 1/1 |
| 4.1.2 | Name, Role, Value | 100.0% | 2/2 |

### iOS

| Metric | Value |
|---|---|
| Recall (any tier) | 100.0% (8/8) |
| Precision of `violation` | 100.0% (1/1) |
| Findings | 10 (violation 1, likely 6, needs-review 3) |
| Noise in correct-pattern screens | 0 |

| Screen | Recall | Matched / expected |
|---|---|---|
| contrast | 100.0% | 1/1 |
| duplicate-label | 100.0% | 1/1 |
| keyboard | 100.0% | 0/0 |
| label-in-name | 100.0% | 0/0 |
| missing-label | 100.0% | 1/1 |
| missing-role | 100.0% | 0/0 |
| ok-controls | 100.0% | 0/0 |
| ok-keyboard | 100.0% | 0/0 |
| ok-layout | 100.0% | 0/0 |
| orientation-lock | 100.0% | 1/1 |
| swipe-order | 100.0% | 1/1 |
| target-size | 100.0% | 1/1 |
| text-scaling | 100.0% | 2/2 |

| SC | Title | Recall | Matched / expected |
|---|---|---|---|
| 1.3.2 | Meaningful Sequence | 100.0% | 1/1 |
| 1.3.4 | Orientation | 100.0% | 1/1 |
| 1.4.3 | Contrast (Minimum) | 100.0% | 1/1 |
| 1.4.4 | Resize Text | 100.0% | 2/2 |
| 2.4.6 | Headings and Labels | 100.0% | 1/1 |
| 2.5.8 | Target Size (Minimum) | 100.0% | 1/1 |
| 4.1.2 | Name, Role, Value | 100.0% | 1/1 |
