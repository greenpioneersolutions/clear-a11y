# P8 (#135): form errors shown by colour alone

> Per-PR plan under the program plan `2026-12-12-external-gaps-and-axe-guidance.md`. Branch `feat/135-error-color-only`, base `origin/main` (54b1115b). Lane: visual/states.

## Investigation (why the external rows miss)

- **GDS "Forms: Errors identified by colour only"** (1.4.1, 3.3.1). The page _loads_ in its error state: a generic `role="alert"` summary ("You need to fix the errors on this page before continuing.") and two of three text fields with a red border and pink background (`.has-errors`). There is no submit button. `engine-states` only looks at errors after it submits a form (`collectForms` needs a submit control), so nothing ever looks at this page's fields. The existing `states/error-not-in-text` would also not fire after a submit, because it needs _no_ new text on the page, and a generic summary is text.
- **W3C BAD before/survey 1.4.1** (F73 and F81). The F81 part is the error page the server returns from `survey.php`. The mirror has no `survey.php`, so the submit navigates away and the route guard stops it. Nothing on the offline page shows a field in error or a required field by colour, so this row can't be matched offline. P7 found the F73 part has no inline link either. Documented, not fixed.
- **3.3.1 rows.** GDS "Errors are not identified" uses the same generic summary but marks _no_ field at all, by colour or otherwise: it is not this pattern (no colour), so it stays a miss (follow-up below). The five ACT `36b590` rows are about messages that don't describe the error: not this pattern. BAD has no 3.3.1 rows.

## Design

New rule `states/error-color-only` (1.4.1, 3.3.1, `likely`). One pure decision function, two ways to get its input:

1. **After submit** (the states engine's existing empty/invalid submissions). The valid look is the field's look before the submit. Runs only when new text appeared on the page (otherwise `states/error-not-in-text` covers it, so the two never fire on the same field) and the browser didn't block the submit with its own bubbles.
2. **Rendered error state** (the default page, before anything is clicked). Fields of the same kind in the same form are compared: fields with an error colour (red hue) are compared with the most common look among the fields without one. Only when the page shows some sign of an error state: the field is `aria-invalid="true"`, the field or its wrapper has an `err`/`invalid` class or id, or an alert (`role="alert"`, `aria-live="assertive"`) with text is visible. Fields that fail native constraint validation in a form that validates are skipped (the browser describes those in its own bubble on submit).

`detectErrorColorOnly` reports when:

- the field isn't focused (focus styles change colours too);
- the border, outline, background, shadow or text colour turned to an error colour (red hue, not grey) that the valid look doesn't have;
- the visible edge didn't get thicker by 1px or more (a shape change isn't colour alone);
- no icon appeared (img, svg, `role="img"`, CSS generated content, or a new background image on the field);
- no text identifies the field: no text next to it (new text in its own container after a submit; in the rendered state any text in its container outside the label, or a label with more than one piece of text), no text elsewhere on the page that names its label or links to `#id` (an error summary entry), and not `aria-invalid="true"` together with `aria-describedby`/`aria-errormessage` pointing at visible text.

Both criteria are always reported together: if no text identifies the field, the error isn't described in text (3.3.1) and colour is the only cue (1.4.1).

**Overlap with `ai/color-only`.** The judge looks at labels (required markers), inline links and status indicators, never at the form control itself. This rule only reports the control (`input`, `select`, `textarea`) and only looks at the control's own colours, so the two never report the same element and runner dedupe doesn't need a new group.

## Files

- `packages/engines/states/src/rules/error-color-only.ts`: rule meta; `parseColor`, `isErrorColor`, `toLook`, `errorColorChannels`, `detectErrorColorOnly`, `pickRenderedErrors` (pure).
- `packages/engines/states/src/rules/error-color-only.test.ts`: unit tests.
- `packages/engines/states/src/lib/in-page.ts`: `readLooks` (raw computed styles), `fieldCues` (icons, nearby text, named elsewhere, linked message), `collectRenderedFields` (default-state candidates); `observeFields` keeps working as before.
- `packages/engines/states/src/lib/forms.ts`: `submitAndObserve` also records looks and cues.
- `packages/engines/states/src/lib/engine.ts`: `checkRenderedErrors` (default page) and the after-submit branch in `checkForms`.
- `packages/engines/states/test/engine.integration.test.ts`: barrier and correct-pattern cases.
- Fixtures (`fixtures/site/states/`, `fixtures/expected/states/`): `error-color-only.html` (after submit, generic summary), `error-color-only-rendered.html` (loads with errors, generic summary), `error-color-only-ok.html` (after submit, summary that names and links each field, red border), `error-color-only-inline-ok.html` (after submit, generic summary plus linked inline text), `error-color-only-rendered-ok.html` (loads with errors, summary links plus inline text).
- `docs/rules/states/error-color-only.md`, `docs/rules/states/error-not-in-text.md` (cross-link), `docs/DECISIONS.md`.

## Tests

Unit: error colours (GOV.UK red, pale pink background, grey, transparent), channel diff, thicker edge, focus, each cue, rendered-state picking (majority look among non-red fields, single-field groups, no error sign, native invalid). Integration: both barrier pages report the red fields (and only those), the three correct pages report nothing, and the existing correct-pattern sweep stays empty.

## Benchmarks

Baseline main @54b1115b (shared). After: full seeded and full external suites. Expected: GDS "Errors identified by colour only" missed → matched; BAD survey 1.4.1 stays missed (explained above); no new noise, no `violation` change.

## Follow-ups (not in this PR)

- A generic error summary that names no field and no field marked in any way (GDS "Errors are not identified", 3.3.1).
- A field whose look changes by shape and colour with only a generic summary (3.3.1 without 1.4.1).
