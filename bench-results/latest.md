# Clear A11Y benchmark

Generated 2026-12-23T02:44:00.647Z. Fixture pages: 905 (483 correct-pattern).

| Metric | Value |
|---|---|
| Recall (any tier) | 98.2% (655/667) |
| Precision of `violation` | 100.0% (211/211) |
| Findings | 833 (violation 211, likely 396, needs-review 226) |
| Precision of `likely` (reporting only) | 100.0% (396/396) |
| Precision of `needs-review` (reporting only) | 98.2% (222/226) |
| Review questions per page | mean 0.25, max 8 (`at/image-of-text.html`); 226 on 154 of 905 pages |
| Instance recall | 98.2% (655/667) |
| Recall by issue type | 98.5% (463/470) |
| Noise on correct-pattern pages | 0 |

## Recall by expected layer

| Layer | Recall | Matched / expected |
|---|---|---|
| ai | 52.6% | 10/19 |
| at | 100.0% | 251/251 |
| keyboard | 100.0% | 103/103 |
| persona | 66.7% | 4/6 |
| states | 100.0% | 71/71 |
| static | 100.0% | 61/61 |
| visual | 99.0% | 97/98 |
| voice | 100.0% | 17/17 |
| widgets | 100.0% | 41/41 |

## Issues found, by the layer that found them

| Layer | Issues |
|---|---|
| at | 250 |
| keyboard | 106 |
| persona | 4 |
| runner | 15 |
| states | 76 |
| static | 92 |
| visual | 93 |
| voice | 29 |
| widgets | 49 |

## Recall by WCAG success criterion

An issue counts under every success criterion it lists, and as matched under a criterion only when a matching finding cites that criterion. Overall recall counts each issue once, so these rows can add up to more than the totals.

| SC | Title | Recall | Matched / expected |
|---|---|---|---|
| 1.1.1 | Non-text Content | 90.5% | 38/42 |
| 1.2.1 | Audio-only and Video-only (Prerecorded) | 100.0% | 1/1 |
| 1.2.2 | Captions (Prerecorded) | 100.0% | 2/2 |
| 1.2.3 | Audio Description or Media Alternative (Prerecorded) | 100.0% | 2/2 |
| 1.2.4 | Captions (Live) | 100.0% | 1/1 |
| 1.2.5 | Audio Description (Prerecorded) | 100.0% | 3/3 |
| 1.3.1 | Info and Relationships | 91.7% | 44/48 |
| 1.3.2 | Meaningful Sequence | 100.0% | 20/20 |
| 1.3.3 | Sensory Characteristics | 100.0% | 4/4 |
| 1.3.4 | Orientation | 100.0% | 1/1 |
| 1.3.5 | Identify Input Purpose | 100.0% | 32/32 |
| 1.4.1 | Use of Color | 100.0% | 32/32 |
| 1.4.2 | Audio Control | 100.0% | 1/1 |
| 1.4.3 | Contrast (Minimum) | 100.0% | 19/19 |
| 1.4.4 | Resize Text | 100.0% | 15/15 |
| 1.4.5 | Images of Text | 100.0% | 9/9 |
| 1.4.8 | Visual Presentation | 100.0% | 1/1 |
| 1.4.10 | Reflow | 95.8% | 23/24 |
| 1.4.11 | Non-text Contrast | 100.0% | 15/15 |
| 1.4.12 | Text Spacing | 100.0% | 10/10 |
| 1.4.13 | Content on Hover or Focus | 100.0% | 12/12 |
| 2.1.1 | Keyboard | 98.2% | 54/55 |
| 2.1.2 | No Keyboard Trap | 100.0% | 6/6 |
| 2.1.4 | Character Key Shortcuts | 100.0% | 2/2 |
| 2.2.1 | Timing Adjustable | 100.0% | 4/4 |
| 2.2.2 | Pause, Stop, Hide | 100.0% | 6/6 |
| 2.3.1 | Three Flashes or Below Threshold | 0.0% | 0/1 |
| 2.4.1 | Bypass Blocks | 100.0% | 13/13 |
| 2.4.2 | Page Titled | 100.0% | 10/10 |
| 2.4.3 | Focus Order | 100.0% | 29/29 |
| 2.4.4 | Link Purpose (In Context) | 95.8% | 23/24 |
| 2.4.5 | Multiple Ways | 100.0% | 2/2 |
| 2.4.6 | Headings and Labels | 92.0% | 23/25 |
| 2.4.7 | Focus Visible | 100.0% | 16/16 |
| 2.4.11 | Focus Not Obscured (Minimum) | 100.0% | 1/1 |
| 2.5.1 | Pointer Gestures | 100.0% | 1/1 |
| 2.5.2 | Pointer Cancellation | 100.0% | 1/1 |
| 2.5.3 | Label in Name | 100.0% | 13/13 |
| 2.5.4 | Motion Actuation | 100.0% | 1/1 |
| 2.5.7 | Dragging Movements | 100.0% | 6/6 |
| 2.5.8 | Target Size (Minimum) | 100.0% | 7/7 |
| 3.1.1 | Language of Page | 100.0% | 14/14 |
| 3.1.2 | Language of Parts | 100.0% | 7/7 |
| 3.2.1 | On Focus | 100.0% | 14/14 |
| 3.2.2 | On Input | 100.0% | 24/24 |
| 3.2.3 | Consistent Navigation | 100.0% | 1/1 |
| 3.2.4 | Consistent Identification | 100.0% | 4/4 |
| 3.2.6 | Consistent Help | 100.0% | 1/1 |
| 3.3.1 | Error Identification | 100.0% | 13/13 |
| 3.3.2 | Labels or Instructions | 89.5% | 17/19 |
| 3.3.3 | Error Suggestion | 0.0% | 0/1 |
| 3.3.4 | Error Prevention (Legal, Financial, Data) | 0.0% | 0/1 |
| 3.3.7 | Redundant Entry | 0.0% | 0/1 |
| 3.3.8 | Accessible Authentication (Minimum) | 100.0% | 1/1 |
| 4.1.2 | Name, Role, Value | 99.0% | 95/96 |
| 4.1.3 | Status Messages | 92.0% | 23/25 |

## Recall by kind

Recall of a criterion split by the `kind` its expected entries are tagged with in `fixtures/expected/`: for 4.1.3 the action that shows the status message, for 1.3.5 what is wrong with the autocomplete token, for 4.1.2 whether the name, role, state or value is wrong. An issue counts under its primary criterion only, as matched when a matching finding cites that criterion. Entries of the criterion with no kind count as "other". Reported, not gated.

| SC | Title | Kind | Recall | Matched / expected |
|---|---|---|---|---|
| 1.3.5 | Identify Input Purpose | Missing token (`missing`) | 100.0% | 13/13 |
| 1.3.5 | Identify Input Purpose | Token turned off (`off`) | 100.0% | 2/2 |
| 1.3.5 | Identify Input Purpose | Valid token, wrong purpose (`wrong`) | 100.0% | 12/12 |
| 1.3.5 | Identify Input Purpose | Tokens that contradict each other (`conflicting`) | 100.0% | 2/2 |
| 1.3.5 | Identify Input Purpose | Invalid token (`invalid`) | 100.0% | 3/3 |
| 4.1.2 | Name, Role, Value | Name or description missing or wrong (`name`) | 100.0% | 28/28 |
| 4.1.2 | Name, Role, Value | Role missing, wrong or hidden (`role`) | 100.0% | 13/13 |
| 4.1.2 | Name, Role, Value | State missing, invalid or not updated (`state`) | 100.0% | 21/21 |
| 4.1.2 | Name, Role, Value | Value missing or not updated (`value`) | 100.0% | 2/2 |
| 4.1.3 | Status Messages | Button press (`press`) | 86.7% | 13/15 |
| 4.1.3 | Status Messages | Form submit (`submit`) | 100.0% | 4/4 |
| 4.1.3 | Status Messages | Typing in a field (`input`) | 100.0% | 2/2 |
| 4.1.3 | Status Messages | Changing a select or checkbox (`change`) | 100.0% | 2/2 |
| 4.1.3 | Status Messages | Loading that finishes (`load`) | 100.0% | 1/1 |
| 4.1.3 | Status Messages | Timer (`timer`) | 100.0% | 1/1 |

## Precision by tier

Precision of a tier = findings of that tier that match an expected issue ÷ all findings of that tier; findings on correct-pattern pages count against it. For `likely` and `needs-review` it is a lower bound: an unmatched finding on a barrier page may be a real barrier with no expected entry yet (see "Unmatched findings"). These numbers are reported, not gated: no threshold fails CI yet.

| Tier | Precision | Matched / findings | Unmatched on barrier pages | On correct-pattern pages |
|---|---|---|---|---|
| violation | 100.0% | 211/211 | 0 | 0 |
| likely | 100.0% | 396/396 | 0 | 0 |
| needs-review | 98.2% | 222/226 | 4 | 0 |

### Precision by WCAG success criterion

A finding counts under every criterion it cites. Each cell is precision (matched / findings); – means no findings of that tier.

| SC | Title | violation | likely | needs-review |
|---|---|---|---|---|
| 1.1.1 | Non-text Content | 100.0% (8/8) | 100.0% (7/7) | 100.0% (23/23) |
| 1.2.1 | Audio-only and Video-only (Prerecorded) | – | – | 100.0% (3/3) |
| 1.2.2 | Captions (Prerecorded) | – | – | 100.0% (3/3) |
| 1.2.3 | Audio Description or Media Alternative (Prerecorded) | – | – | 100.0% (2/2) |
| 1.2.4 | Captions (Live) | – | – | 100.0% (2/2) |
| 1.2.5 | Audio Description (Prerecorded) | – | – | 100.0% (3/3) |
| 1.3.1 | Info and Relationships | 100.0% (17/17) | 100.0% (24/24) | 94.7% (18/19) |
| 1.3.2 | Meaningful Sequence | – | 100.0% (5/5) | 100.0% (15/15) |
| 1.3.3 | Sensory Characteristics | – | – | 100.0% (7/7) |
| 1.3.4 | Orientation | 100.0% (1/1) | – | – |
| 1.3.5 | Identify Input Purpose | 100.0% (3/3) | 100.0% (72/72) | 100.0% (5/5) |
| 1.4.1 | Use of Color | 100.0% (4/4) | 100.0% (16/16) | 100.0% (18/18) |
| 1.4.2 | Audio Control | – | 100.0% (1/1) | 100.0% (1/1) |
| 1.4.3 | Contrast (Minimum) | 100.0% (15/15) | 100.0% (1/1) | 100.0% (10/10) |
| 1.4.4 | Resize Text | 100.0% (7/7) | 100.0% (4/4) | 100.0% (5/5) |
| 1.4.5 | Images of Text | – | – | 100.0% (9/9) |
| 1.4.8 | Visual Presentation | – | – | 100.0% (1/1) |
| 1.4.10 | Reflow | 100.0% (12/12) | 100.0% (7/7) | 100.0% (8/8) |
| 1.4.11 | Non-text Contrast | – | 100.0% (17/17) | – |
| 1.4.12 | Text Spacing | 100.0% (9/9) | 100.0% (1/1) | 100.0% (1/1) |
| 1.4.13 | Content on Hover or Focus | 100.0% (6/6) | 100.0% (6/6) | – |
| 2.1.1 | Keyboard | 100.0% (18/18) | 100.0% (36/36) | 78.6% (11/14) |
| 2.1.2 | No Keyboard Trap | 100.0% (5/5) | – | 100.0% (1/1) |
| 2.1.3 | Keyboard (No Exception) | – | – | 100.0% (1/1) |
| 2.1.4 | Character Key Shortcuts | – | – | 100.0% (2/2) |
| 2.2.1 | Timing Adjustable | 100.0% (1/1) | 100.0% (3/3) | – |
| 2.2.2 | Pause, Stop, Hide | 100.0% (2/2) | 100.0% (3/3) | 100.0% (2/2) |
| 2.4.1 | Bypass Blocks | 100.0% (2/2) | 100.0% (3/3) | 100.0% (12/12) |
| 2.4.2 | Page Titled | 100.0% (1/1) | 100.0% (4/4) | 100.0% (5/5) |
| 2.4.3 | Focus Order | – | 100.0% (27/27) | 100.0% (4/4) |
| 2.4.4 | Link Purpose (In Context) | 100.0% (5/5) | 100.0% (21/21) | 100.0% (6/6) |
| 2.4.5 | Multiple Ways | – | – | 100.0% (2/2) |
| 2.4.6 | Headings and Labels | – | 100.0% (10/10) | 100.0% (15/15) |
| 2.4.7 | Focus Visible | 100.0% (9/9) | 100.0% (7/7) | 100.0% (3/3) |
| 2.4.11 | Focus Not Obscured (Minimum) | 100.0% (2/2) | – | – |
| 2.5.1 | Pointer Gestures | – | – | 100.0% (8/8) |
| 2.5.2 | Pointer Cancellation | – | 100.0% (2/2) | – |
| 2.5.3 | Label in Name | 100.0% (6/6) | 100.0% (7/7) | 100.0% (1/1) |
| 2.5.4 | Motion Actuation | – | – | 100.0% (1/1) |
| 2.5.7 | Dragging Movements | – | 100.0% (4/4) | 100.0% (9/9) |
| 2.5.8 | Target Size (Minimum) | 100.0% (19/19) | – | 100.0% (1/1) |
| 3.1.1 | Language of Page | 100.0% (3/3) | 100.0% (9/9) | 100.0% (3/3) |
| 3.1.2 | Language of Parts | 100.0% (1/1) | 100.0% (2/2) | 100.0% (4/4) |
| 3.2.1 | On Focus | 100.0% (8/8) | 100.0% (7/7) | 100.0% (1/1) |
| 3.2.2 | On Input | – | 100.0% (23/23) | 100.0% (1/1) |
| 3.2.3 | Consistent Navigation | – | 100.0% (1/1) | – |
| 3.2.4 | Consistent Identification | – | 100.0% (1/1) | 100.0% (3/3) |
| 3.2.6 | Consistent Help | – | 100.0% (1/1) | – |
| 3.3.1 | Error Identification | 100.0% (7/7) | 100.0% (15/15) | 100.0% (4/4) |
| 3.3.2 | Labels or Instructions | – | 100.0% (12/12) | 100.0% (6/6) |
| 3.3.8 | Accessible Authentication (Minimum) | – | 100.0% (1/1) | – |
| 4.1.2 | Name, Role, Value | 100.0% (60/60) | 100.0% (44/44) | 100.0% (8/8) |
| 4.1.3 | Status Messages | – | 100.0% (25/25) | 100.0% (3/3) |

## Unmatched findings (likely and needs-review)

4 findings on pages with seeded barriers match no expected issue. They are not scored; add an expected entry when one is a real barrier.

- `states/modal-focus.html`
  - keyboard/escape-does-not-close [needs-review] on `#settings-dialog` (2.1.1, state `dialog:open#settings-dialog`)
- `static/role-img-no-name.html`
  - at/fake-heading [needs-review] on `body > main > p:nth-of-type(1)` (1.3.1)
- `widgets/dialog-initial-focus.html`
  - keyboard/escape-does-not-close [needs-review] on `#filters-dialog` (2.1.1, state `dialog:open#filters-dialog`)
  - keyboard/escape-does-not-close [needs-review] on `#share-dialog` (2.1.1, state `dialog:open#share-dialog`)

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
- `wcag/2-3-1-three-flashes.html` (2.3.1, visual): The sale animation flashes a large red and white area about six times per second, above the general and red flash thresholds.
- `wcag/3-3-4-error-prevention/checkout.html` (3.3.4, persona): Pressing "Pay £184.00 now" places a financial commitment immediately: no review or confirmation step, and the confirmation page says the order cannot be cancelled.
- `wcag/3-3-7-redundant-entry/billing.html` (3.3.7, persona): The billing step asks for the address entered in step 1 again, with no option to reuse it (no "same as delivery address" and no prefill).

## Gaps (ADR 0026)

2 of 1232 page views (0.2%) had a gap; 2 page views in 2 of 905 scans would make a run partial.

Page views that would make a run partial, by reason: incomplete 2; by engine: engine-keyboard 2. A page view with gaps of two reasons or engines counts under each.

0 of the 2 left only named rules unchecked (every other check finished); 2 left a whole engine's checks unchecked.

Too little text: 6 page views had too little text for a rule to judge (by rule: at/page-language-mismatch 6). Not counted as gaps: they don't make a run partial.

| Engine | Reason | Rule | Page views | Examples |
|---|---|---|---|---|
| engine-keyboard | incomplete | (engine-wide) | 2 | `keyboard/overlay-beside-trigger-ok.html` (disclosure:open#photo-viewer), `keyboard/overlay-focus-not-contained-ok.html` (disclosure:open#promo) |

## Repo layer (source scanning)

10 sample repo(s) in `fixtures/repos/`: static lint of 160 source files, scored by file and line (±2) plus WCAG SC, and the runtime layer on 8 Storybook stories (full engine set), scored by story id, selector and WCAG SC. Separate from the site numbers above.

| Metric | Value |
|---|---|
| Recall (any tier) | 100.0% (97/97) |
| Precision of `violation` | 100.0% (16/16) |
| Findings | 107 (violation 16, likely 55, needs-review 36) |
| Noise in correct-pattern files and stories | 0 |
| Unmatched findings (likely and needs-review, not scored) | 0 |

| Repo | Recall | Matched / expected |
|---|---|---|
| context-images-sample | 100.0% | 11/11 |
| fix-sample | 100.0% | 9/9 |
| forms-sample | 100.0% | 7/7 |
| i18n-sample | 100.0% | 13/13 |
| react-native-sample | 100.0% | 3/3 |
| react-sample | 100.0% | 15/15 |
| route-titles-sample | 100.0% | 11/11 |
| storybook-sample | 100.0% | 7/7 |
| svelte-sample | 100.0% | 15/15 |
| vue-sample | 100.0% | 6/6 |

| Layer | Recall | Matched / expected |
|---|---|---|
| keyboard | 100.0% | 3/3 |
| repo | 100.0% | 91/91 |
| static | 100.0% | 2/2 |
| widgets | 100.0% | 1/1 |

| SC | Title | Recall | Matched / expected |
|---|---|---|---|
| 1.1.1 | Non-text Content | 100.0% | 10/10 |
| 1.2.2 | Captions (Prerecorded) | 100.0% | 1/1 |
| 1.3.1 | Info and Relationships | 100.0% | 7/7 |
| 1.3.5 | Identify Input Purpose | 100.0% | 9/9 |
| 1.4.2 | Audio Control | 100.0% | 1/1 |
| 1.4.3 | Contrast (Minimum) | 100.0% | 1/1 |
| 1.4.5 | Images of Text | 100.0% | 5/5 |
| 2.1.1 | Keyboard | 100.0% | 11/11 |
| 2.4.2 | Page Titled | 100.0% | 13/13 |
| 2.4.3 | Focus Order | 100.0% | 9/9 |
| 2.4.4 | Link Purpose (In Context) | 80.0% | 4/5 |
| 3.1.1 | Language of Page | 100.0% | 16/16 |
| 3.2.1 | On Focus | 100.0% | 2/2 |
| 3.2.2 | On Input | 100.0% | 4/4 |
| 4.1.2 | Name, Role, Value | 100.0% | 10/10 |

### Repo scan errors and notices

- `context-images-sample`: repo:/home/runner/work/clear-a11y/clear-a11y/fixtures/repos/context-images-sample: Angular templates were not linted: the Angular template rules must be loaded from the repo's own node_modules, which runs code from the repo. Set repo.trustRepoPlugins to true in your config (or pass --trust-repo-plugins) for repos you trust.
- `forms-sample`: repo:/home/runner/work/clear-a11y/clear-a11y/fixtures/repos/forms-sample: Angular templates were not linted: the Angular template rules must be loaded from the repo's own node_modules, which runs code from the repo. Set repo.trustRepoPlugins to true in your config (or pass --trust-repo-plugins) for repos you trust.
- `route-titles-sample`: repo:/home/runner/work/clear-a11y/clear-a11y/fixtures/repos/route-titles-sample: Angular templates were not linted: the Angular template rules must be loaded from the repo's own node_modules, which runs code from the repo. Set repo.trustRepoPlugins to true in your config (or pass --trust-repo-plugins) for repos you trust.

## PDF layer (veraPDF)

2 fixture PDF(s) in `fixtures/site/pdf/`, found through links on fixture pages and validated with veraPDF's PDF/UA-1 profile, scored by PDF, PDF page (or the whole document) and WCAG SC. Separate from the site numbers above.

| Metric | Value |
|---|---|
| Recall (any tier) | 100.0% (8/8) |
| Precision of `violation` | 100.0% (1/1) |
| Findings | 8 (violation 1, likely 7, needs-review 0) |
| Noise in correct-pattern PDFs | 0 |

| PDF | Recall | Matched / expected |
|---|---|---|
| pdf/accessible.pdf | 100.0% | 0/0 |
| pdf/barriers.pdf | 100.0% | 8/8 |

| SC | Title | Recall | Matched / expected |
|---|---|---|---|
| 1.1.1 | Non-text Content | 100.0% | 1/1 |
| 1.3.1 | Info and Relationships | 100.0% | 2/2 |
| 2.4.2 | Page Titled | 100.0% | 1/1 |
| 2.4.3 | Focus Order | 100.0% | 1/1 |
| 2.4.4 | Link Purpose (In Context) | 100.0% | 1/1 |
| 3.1.1 | Language of Page | 100.0% | 2/2 |
| 4.1.2 | Name, Role, Value | 100.0% | 1/1 |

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
