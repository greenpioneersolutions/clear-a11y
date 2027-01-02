# Clear A11Y benchmark

Generated 2027-01-02T03:06:42.406Z. Fixture pages: 1033 (552 correct-pattern).

| Metric | Value |
|---|---|
| Recall (any tier) | 98.7% (750/760) |
| Precision of `violation` | 100.0% (262/262) |
| Findings | 951 (violation 262, likely 424, needs-review 265) |
| Precision of `likely` (reporting only) | 100.0% (424/424) |
| Precision of `needs-review` (reporting only) | 98.9% (262/265) |
| Review questions per page | mean 0.26, max 8 (`at/image-of-text.html`); 265 on 175 of 1033 pages |
| Instance recall | 98.7% (750/760) |
| Recall by issue type | 99.1% (531/536) |
| Noise on correct-pattern pages | 0 |

## Recall by expected layer

| Layer | Recall | Matched / expected |
|---|---|---|
| ai | 50.0% | 9/18 |
| at | 100.0% | 276/276 |
| keyboard | 100.0% | 106/106 |
| persona | 100.0% | 4/4 |
| states | 100.0% | 83/83 |
| static | 100.0% | 79/79 |
| visual | 99.2% | 123/124 |
| voice | 100.0% | 17/17 |
| widgets | 100.0% | 53/53 |

## Issues found, by the layer that found them

| Layer | Issues |
|---|---|
| at | 275 |
| keyboard | 111 |
| persona | 4 |
| runner | 20 |
| states | 84 |
| static | 112 |
| visual | 118 |
| voice | 31 |
| widgets | 62 |

## Recall by WCAG success criterion

An issue counts under every success criterion it lists, and as matched under a criterion only when a matching finding cites that criterion. Overall recall counts each issue once, so these rows can add up to more than the totals.

| SC | Title | Recall | Matched / expected |
|---|---|---|---|
| 1.1.1 | Non-text Content | 91.8% | 45/49 |
| 1.2.1 | Audio-only and Video-only (Prerecorded) | 100.0% | 1/1 |
| 1.2.2 | Captions (Prerecorded) | 100.0% | 2/2 |
| 1.2.3 | Audio Description or Media Alternative (Prerecorded) | 100.0% | 2/2 |
| 1.2.4 | Captions (Live) | 100.0% | 1/1 |
| 1.2.5 | Audio Description (Prerecorded) | 100.0% | 3/3 |
| 1.3.1 | Info and Relationships | 92.0% | 46/50 |
| 1.3.2 | Meaningful Sequence | 100.0% | 22/22 |
| 1.3.3 | Sensory Characteristics | 100.0% | 7/7 |
| 1.3.4 | Orientation | 100.0% | 1/1 |
| 1.3.5 | Identify Input Purpose | 100.0% | 32/32 |
| 1.4.1 | Use of Color | 100.0% | 33/33 |
| 1.4.2 | Audio Control | 100.0% | 1/1 |
| 1.4.3 | Contrast (Minimum) | 100.0% | 22/22 |
| 1.4.4 | Resize Text | 100.0% | 15/15 |
| 1.4.5 | Images of Text | 100.0% | 11/11 |
| 1.4.8 | Visual Presentation | 100.0% | 1/1 |
| 1.4.10 | Reflow | 95.8% | 23/24 |
| 1.4.11 | Non-text Contrast | 100.0% | 19/19 |
| 1.4.12 | Text Spacing | 100.0% | 17/17 |
| 1.4.13 | Content on Hover or Focus | 100.0% | 16/16 |
| 2.1.1 | Keyboard | 98.5% | 64/65 |
| 2.1.2 | No Keyboard Trap | 100.0% | 6/6 |
| 2.1.4 | Character Key Shortcuts | 100.0% | 2/2 |
| 2.2.1 | Timing Adjustable | 100.0% | 4/4 |
| 2.2.2 | Pause, Stop, Hide | 100.0% | 6/6 |
| 2.3.1 | Three Flashes or Below Threshold | 0.0% | 0/1 |
| 2.4.1 | Bypass Blocks | 100.0% | 13/13 |
| 2.4.2 | Page Titled | 100.0% | 10/10 |
| 2.4.3 | Focus Order | 100.0% | 31/31 |
| 2.4.4 | Link Purpose (In Context) | 95.8% | 23/24 |
| 2.4.5 | Multiple Ways | 100.0% | 2/2 |
| 2.4.6 | Headings and Labels | 92.0% | 23/25 |
| 2.4.7 | Focus Visible | 100.0% | 17/17 |
| 2.4.11 | Focus Not Obscured (Minimum) | 100.0% | 2/2 |
| 2.5.1 | Pointer Gestures | 100.0% | 1/1 |
| 2.5.2 | Pointer Cancellation | 100.0% | 1/1 |
| 2.5.3 | Label in Name | 100.0% | 14/14 |
| 2.5.4 | Motion Actuation | 100.0% | 1/1 |
| 2.5.7 | Dragging Movements | 100.0% | 6/6 |
| 2.5.8 | Target Size (Minimum) | 100.0% | 14/14 |
| 3.1.1 | Language of Page | 100.0% | 19/19 |
| 3.1.2 | Language of Parts | 100.0% | 7/7 |
| 3.2.1 | On Focus | 100.0% | 14/14 |
| 3.2.2 | On Input | 100.0% | 28/28 |
| 3.2.3 | Consistent Navigation | 100.0% | 1/1 |
| 3.2.4 | Consistent Identification | 100.0% | 4/4 |
| 3.2.6 | Consistent Help | 100.0% | 3/3 |
| 3.3.1 | Error Identification | 100.0% | 13/13 |
| 3.3.2 | Labels or Instructions | 90.5% | 19/21 |
| 3.3.3 | Error Suggestion | 100.0% | 4/4 |
| 3.3.4 | Error Prevention (Legal, Financial, Data) | 100.0% | 2/2 |
| 3.3.7 | Redundant Entry | 100.0% | 1/1 |
| 3.3.8 | Accessible Authentication (Minimum) | 100.0% | 1/1 |
| 4.1.2 | Name, Role, Value | 99.1% | 114/115 |
| 4.1.3 | Status Messages | 93.1% | 27/29 |

## Recall by kind

Recall of a criterion split by the `kind` its expected entries are tagged with in `fixtures/expected/`: for 4.1.3 the action that shows the status message, for 1.3.5 what is wrong with the autocomplete token, for 4.1.2 whether the name, role, state or value is wrong. An issue counts under its primary criterion only, as matched when a matching finding cites that criterion. Entries of the criterion with no kind count as "other". Reported, not gated.

| SC | Title | Kind | Recall | Matched / expected |
|---|---|---|---|---|
| 1.3.5 | Identify Input Purpose | Missing token (`missing`) | 100.0% | 13/13 |
| 1.3.5 | Identify Input Purpose | Token turned off (`off`) | 100.0% | 2/2 |
| 1.3.5 | Identify Input Purpose | Valid token, wrong purpose (`wrong`) | 100.0% | 12/12 |
| 1.3.5 | Identify Input Purpose | Tokens that contradict each other (`conflicting`) | 100.0% | 2/2 |
| 1.3.5 | Identify Input Purpose | Invalid token (`invalid`) | 100.0% | 3/3 |
| 4.1.2 | Name, Role, Value | Name or description missing or wrong (`name`) | 100.0% | 35/35 |
| 4.1.2 | Name, Role, Value | Role missing, wrong or hidden (`role`) | 100.0% | 16/16 |
| 4.1.2 | Name, Role, Value | State missing, invalid or not updated (`state`) | 100.0% | 27/27 |
| 4.1.2 | Name, Role, Value | Value missing or not updated (`value`) | 100.0% | 2/2 |
| 4.1.3 | Status Messages | Button press (`press`) | 86.7% | 13/15 |
| 4.1.3 | Status Messages | Form submit (`submit`) | 100.0% | 4/4 |
| 4.1.3 | Status Messages | Typing in a field (`input`) | 100.0% | 2/2 |
| 4.1.3 | Status Messages | Changing a select or checkbox (`change`) | 100.0% | 2/2 |
| 4.1.3 | Status Messages | Loading that finishes (`load`) | 100.0% | 1/1 |
| 4.1.3 | Status Messages | Timer (`timer`) | 100.0% | 5/5 |

## 4.1.2 by kind: Clear A11Y and the axe-core layer

Every expected issue that lists 4.1.2 Name, Role, Value, at any position, split by the part assistive technology gets wrong. An issue whose first criterion is 4.1.2 takes its `kind` tag (the "Recall by kind" table counts only these); an issue that lists 4.1.2 after another criterion takes its kind from its description, then its rule id, or counts as "other". Found means matched by a finding that cites 4.1.2. The axe-core column counts the issues an axe-core rule (`static/`) matched in the same run. It can differ slightly from a separate axe-only run (`--engines=static`), where no other engine opens menus or dialogs first. Reporting only.

| Kind | Expected | Clear A11Y | axe-core layer |
|---|---|---|---|
| Name or description missing or wrong (`name`) | 54 | 98.1% (53/54) | 66.7% (36/54) |
| Role missing, wrong or hidden (`role`) | 30 | 100.0% (30/30) | 23.3% (7/30) |
| State missing, invalid or not updated (`state`) | 27 | 100.0% (27/27) | 18.5% (5/27) |
| Value missing or not updated (`value`) | 2 | 100.0% (2/2) | 0.0% (0/2) |
| Other (`other`) | 2 | 100.0% (2/2) | 0.0% (0/2) |
| **All 4.1.2** | 115 | 99.1% (114/115) | 41.7% (48/115) |

Kind from: the `kind` tag 80 · the description 33 · nothing (other) 2.

Not classified (2), counted as "other"; tag them to move them to a kind:

- `widgets/carousel-keyboard#1`: The Featured trips arrows are <div>s with click handlers only: a click changes the trip, but they can't take focus and no key changes it, s…
- `widgets/custom-control-keyboard#4`: The newsletter switch toggles with a click and Enter but not with Space, the key people expect to toggle a switch.

## 1.3.2 by technique: Clear A11Y and the axe-core layer

Every expected issue that lists 1.3.2 Meaningful Sequence, split by the failure or sufficient technique of Understanding 1.3.2 it is about. The technique comes from the entry's optional `techniques` tag, else the codes its description names, else its rule id; an issue about two techniques counts in both rows, so the rows can add up to more than the total. H34 and H56 rows are text whose direction needs marks or `dir` and has neither. Found means matched by a finding that cites 1.3.2; the axe-core column counts issues an axe-core rule matched in the same run. Reporting only.

| Technique | What it is about | Expected | Clear A11Y | axe-core layer |
|---|---|---|---|---|
| F1 | Changing the meaning of content by positioning information with CSS | 11 | 100.0% (11/11) | 0.0% (0/11) |
| F32 | White space characters to control spacing within a word | 2 | 100.0% (2/2) | 0.0% (0/2) |
| F33 | White space characters to create multiple columns in plain text | 1 | 100.0% (1/1) | 0.0% (0/1) |
| F34 | White space characters to format tables in plain text | 1 | 100.0% (1/1) | 0.0% (0/1) |
| F49 | An HTML layout table that does not make sense when linearized | 4 | 100.0% (4/4) | 0.0% (0/4) |
| H34 | Unicode right-to-left or left-to-right marks to mix text direction inline (missing) | 1 | 100.0% (1/1) | 0.0% (0/1) |
| H56 | The dir attribute to resolve nested directional runs (missing) | 2 | 100.0% (2/2) | 0.0% (0/2) |
| **All 1.3.2** | each issue once | 22 | 100.0% (22/22) | 0.0% (0/22) |

Technique from: the `techniques` tag 1 · the description 13 · the rule id 8.

## Precision by tier

Precision of a tier = findings of that tier that match an expected issue ÷ all findings of that tier; findings on correct-pattern pages count against it. For `likely` and `needs-review` it is a lower bound: an unmatched finding on a barrier page may be a real barrier with no expected entry yet (see "Unmatched findings"). These numbers are reported, not gated: no threshold fails CI yet.

| Tier | Precision | Matched / findings | Unmatched on barrier pages | On correct-pattern pages |
|---|---|---|---|---|
| violation | 100.0% | 262/262 | 0 | 0 |
| likely | 100.0% | 424/424 | 0 | 0 |
| needs-review | 98.9% | 262/265 | 3 | 0 |

### Precision by WCAG success criterion

A finding counts under every criterion it cites. Each cell is precision (matched / findings); – means no findings of that tier.

| SC | Title | violation | likely | needs-review |
|---|---|---|---|---|
| 1.1.1 | Non-text Content | 100.0% (10/10) | 100.0% (7/7) | 100.0% (28/28) |
| 1.2.1 | Audio-only and Video-only (Prerecorded) | – | – | 100.0% (3/3) |
| 1.2.2 | Captions (Prerecorded) | – | – | 100.0% (3/3) |
| 1.2.3 | Audio Description or Media Alternative (Prerecorded) | – | – | 100.0% (2/2) |
| 1.2.4 | Captions (Live) | – | – | 100.0% (2/2) |
| 1.2.5 | Audio Description (Prerecorded) | – | – | 100.0% (3/3) |
| 1.3.1 | Info and Relationships | 100.0% (19/19) | 100.0% (24/24) | 100.0% (18/18) |
| 1.3.2 | Meaningful Sequence | – | 100.0% (5/5) | 100.0% (17/17) |
| 1.3.3 | Sensory Characteristics | – | – | 100.0% (11/11) |
| 1.3.4 | Orientation | 100.0% (1/1) | – | – |
| 1.3.5 | Identify Input Purpose | 100.0% (3/3) | 100.0% (71/71) | 100.0% (5/5) |
| 1.4.1 | Use of Color | 100.0% (5/5) | 100.0% (16/16) | 100.0% (18/18) |
| 1.4.2 | Audio Control | – | 100.0% (1/1) | 100.0% (1/1) |
| 1.4.3 | Contrast (Minimum) | 100.0% (18/18) | 100.0% (2/2) | 100.0% (10/10) |
| 1.4.4 | Resize Text | 100.0% (7/7) | 100.0% (4/4) | 100.0% (5/5) |
| 1.4.5 | Images of Text | – | – | 100.0% (11/11) |
| 1.4.8 | Visual Presentation | – | – | 100.0% (1/1) |
| 1.4.10 | Reflow | 100.0% (12/12) | 100.0% (7/7) | 100.0% (8/8) |
| 1.4.11 | Non-text Contrast | – | 100.0% (18/18) | 100.0% (3/3) |
| 1.4.12 | Text Spacing | 100.0% (12/12) | 100.0% (5/5) | 100.0% (1/1) |
| 1.4.13 | Content on Hover or Focus | 100.0% (7/7) | 100.0% (9/9) | – |
| 2.1.1 | Keyboard | 100.0% (25/25) | 100.0% (42/42) | 81.3% (13/16) |
| 2.1.2 | No Keyboard Trap | 100.0% (5/5) | – | 100.0% (1/1) |
| 2.1.3 | Keyboard (No Exception) | – | – | 100.0% (1/1) |
| 2.1.4 | Character Key Shortcuts | – | – | 100.0% (2/2) |
| 2.2.1 | Timing Adjustable | 100.0% (1/1) | 100.0% (3/3) | – |
| 2.2.2 | Pause, Stop, Hide | 100.0% (2/2) | 100.0% (3/3) | 100.0% (2/2) |
| 2.4.1 | Bypass Blocks | 100.0% (2/2) | 100.0% (3/3) | 100.0% (12/12) |
| 2.4.2 | Page Titled | 100.0% (1/1) | 100.0% (4/4) | 100.0% (5/5) |
| 2.4.3 | Focus Order | – | 100.0% (29/29) | 100.0% (4/4) |
| 2.4.4 | Link Purpose (In Context) | 100.0% (5/5) | 100.0% (21/21) | 100.0% (6/6) |
| 2.4.5 | Multiple Ways | – | – | 100.0% (2/2) |
| 2.4.6 | Headings and Labels | – | 100.0% (10/10) | 100.0% (15/15) |
| 2.4.7 | Focus Visible | 100.0% (9/9) | 100.0% (7/7) | 100.0% (3/3) |
| 2.4.11 | Focus Not Obscured (Minimum) | 100.0% (8/8) | – | – |
| 2.5.1 | Pointer Gestures | – | – | 100.0% (8/8) |
| 2.5.2 | Pointer Cancellation | – | 100.0% (2/2) | – |
| 2.5.3 | Label in Name | 100.0% (7/7) | 100.0% (8/8) | 100.0% (1/1) |
| 2.5.4 | Motion Actuation | – | – | 100.0% (1/1) |
| 2.5.7 | Dragging Movements | – | 100.0% (4/4) | 100.0% (9/9) |
| 2.5.8 | Target Size (Minimum) | 100.0% (26/26) | – | 100.0% (4/4) |
| 3.1.1 | Language of Page | 100.0% (3/3) | 100.0% (10/10) | 100.0% (7/7) |
| 3.1.2 | Language of Parts | 100.0% (1/1) | 100.0% (2/2) | 100.0% (4/4) |
| 3.2.1 | On Focus | 100.0% (7/7) | 100.0% (7/7) | 100.0% (1/1) |
| 3.2.2 | On Input | – | 100.0% (25/25) | 100.0% (3/3) |
| 3.2.3 | Consistent Navigation | – | 100.0% (1/1) | – |
| 3.2.4 | Consistent Identification | – | 100.0% (1/1) | 100.0% (3/3) |
| 3.2.6 | Consistent Help | – | 100.0% (3/3) | – |
| 3.3.1 | Error Identification | 100.0% (7/7) | 100.0% (15/15) | 100.0% (4/4) |
| 3.3.2 | Labels or Instructions | – | 100.0% (12/12) | 100.0% (8/8) |
| 3.3.3 | Error Suggestion | – | – | 100.0% (4/4) |
| 3.3.4 | Error Prevention (Legal, Financial, Data) | – | – | 100.0% (2/2) |
| 3.3.7 | Redundant Entry | – | – | 100.0% (1/1) |
| 3.3.8 | Accessible Authentication (Minimum) | – | 100.0% (1/1) | – |
| 4.1.2 | Name, Role, Value | 100.0% (78/78) | 100.0% (50/50) | 100.0% (10/10) |
| 4.1.3 | Status Messages | – | 100.0% (27/27) | 100.0% (5/5) |

## Unmatched findings (likely and needs-review)

3 findings on pages with seeded barriers match no expected issue. They are not scored; add an expected entry when one is a real barrier.

- `states/modal-focus.html`
  - keyboard/escape-does-not-close [needs-review] on `#settings-dialog` (2.1.1, state `dialog:open#settings-dialog`)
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

## Gaps (ADR 0026)

0 of 1393 page views (0.0%) had a gap; 0 page views in 0 of 1033 scans would make a run partial.

Too little text: 6 page views had too little text for a rule to judge (by rule: at/page-language-mismatch 6). Not counted as gaps: they don't make a run partial.

## Repo layer (source scanning)

10 sample repo(s) in `fixtures/repos/`: static lint of 162 source files, scored by file and line (±2) plus WCAG SC, and the runtime layer on 8 Storybook stories (full engine set), scored by story id, selector and WCAG SC. Separate from the site numbers above.

| Metric | Value |
|---|---|
| Recall (any tier) | 100.0% (98/98) |
| Precision of `violation` | 100.0% (16/16) |
| Findings | 108 (violation 16, likely 55, needs-review 37) |
| Noise in correct-pattern files and stories | 0 |
| Unmatched findings (likely and needs-review, not scored) | 0 |

| Repo | Recall | Matched / expected |
|---|---|---|
| context-images-sample | 100.0% | 12/12 |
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
| repo | 100.0% | 92/92 |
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
| 3.2.2 | On Input | 100.0% | 5/5 |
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

## Flash layer (opt-in, visual.flash)

3 fixture page(s) listed in `fixtures/expected-flash/`, scanned with `visual.flash` on and only engine-visual running (SC 2.3.1, pages recorded at 30 frames a second of page time). Separate from the site numbers above, which leave the flash barrier page out.

| Metric | Value |
|---|---|
| Recall (any tier) | 100.0% (1/1) |
| Precision of `violation` | 100.0% (1/1) |
| Findings | 1 (violation 1, likely 0, needs-review 0) |
| Noise on correct-pattern pages | 0 |

## OCR layer (opt-in, engines.ocr)

2 fixture page(s) listed in `fixtures/expected-ocr/`, scanned with `engines.ocr` on and only engine-ocr running (tesseract.js, offline). Separate from the site numbers above, which leave the OCR barrier pages out.

| Metric | Value |
|---|---|
| Recall (any tier) | 100.0% (3/3) |
| Precision of `violation` | n/a (0/0) |
| Findings | 3 (violation 0, likely 2, needs-review 1) |
| Noise on correct-pattern pages | 0 |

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

## Tab walk time at 320 CSS px (#507)

The runner walks the Tab order again at 320 × 256 CSS px and with text at 200%, and compares it with the walk at the scan viewport (`keyboard/reflow-tab-stop-lost`, `keyboard/text-resize-tab-stop-lost`). It runs by default. A read-only pre-check let it walk 33 of 1033 page views. Each walk stops after 60 Tab presses (`keyboard.zoomWalkMaxStops`). Times are summed over page views; pages are scanned 4 at a time, so they cost less wall time than the sums. Timings vary from run to run and are not scored.

| Viewport | Layout | Walks | Skipped | Hit the cap | Walk time | With layout change and toggles | Mean walk | Longest walk |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| desktop | Scan viewport | 33 | 0 | 0 | 7.0 s | 7.0 s | 0.21 s | 0.53 s (keyboard/reflow-tab-stop-lost-menu-ok.html) |
| desktop | 320 × 256 CSS px | 31 | 0 | 0 | 5.3 s | 15.0 s | 0.17 s | 0.49 s (visual/hover-content-many-icons.html) |
| desktop | 200% text | 5 | 26 | 0 | 0.70 s | 12.6 s | 0.14 s | 0.23 s (keyboard/text-resize-tab-stop-lost-ok.html) |

320 px layouts: 15.0 s summed, against 7.0 s for the walks at the scan viewport. Whole step (pre-checks 1.1 s and every layout): 35.8 s summed; the site scan took 4068.9 s of wall time (shards added up).

| Shard | Site scan (wall) | Tab walk step (summed) | 320 px layouts (summed) | 320 px layouts ÷ concurrency |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 1005.6 s | 8.4 s | 3.4 s | 0.84 s |
| 2 | 993.6 s | 3.5 s | 1.4 s | 0.36 s |
| 3 | 1017.9 s | 10.1 s | 4.6 s | 1.2 s |
| 4 | 1051.8 s | 13.7 s | 5.6 s | 1.4 s |

The last column estimates the wall time the 320 px layouts add to a shard, assuming the pages running at the same time overlap fully.
