# P3: accessibility-tree rules that miss external patterns (#129, #141)

> Per-PR plan for P3 of the #115/#120 build plan (the program plan is not committed). One PR, one commit per issue.

**Goal:** catch 3.3.2 on the four W3C BAD "before" pages (#129), and make `at/character-key-shortcut` catch ACT's two failing examples without asking about the passing ones (#141).

**Base:** `origin/main` @ 54b1115b. Branch `fix/129-141-at-external-misses`. No `packages/core` change, no schema change, no tier-policy change.

## Investigation

### #129 (3.3.2 on BAD)

- The BAD reports fail 3.3.2 with "Label is not provided for form control". The control is the same on all four pages: a quick-menu `<select>` in the header with no `<label>`, no `aria-label` and no text next to it. Its first option ("QUICKMENU ---->") is the only thing that says what it is for, and it is replaced as soon as someone picks a topic. The fixed pages add a visible `<label>`.
- axe's `select-name` reports the select, but tags it `wcag412` only, so `static/select-name` carries 4.1.2 and matches the 4.1.2 issue, not 3.3.2. `map-axe.ts` loses nothing: axe deliberately doesn't claim 3.3.2, because a field with visible but unassociated text passes 3.3.2 and fails 1.3.1/4.1.2. Adding 3.3.2 to every axe label result would be wrong.
- `at/placeholder-only-label` only looks at text fields named by their placeholder. A `<select>` has no placeholder; its "placeholder" is the option it shows.
- **Fix:** extend `at/placeholder-only-label` (3.3.2, 1.3.1, 4.1.2, `likely`) to a `<select>` with no accessible name **and** no visible text beside it (left on the same line, or just above). The text-beside check keeps `Country: <select>` (visibly labelled, only missing the association) out of 3.3.2; axe still reports that one for 4.1.2.

### #141 (2.1.4 on ACT)

- **Misses (failed examples 1 and 2):** the shortcut is `+`. The probe presses letters, digits and `/ ? . ,` only, so it never presses `+`.
- **Noise (passed examples 3 and 4):** they bind `+` and `a`, so the probe finds `a`. Both pages offer a checkbox that remaps the shortcut to Ctrl+key; WCAG 2.1.4 allows that. Passed examples 1, 2 and 6 bind only `+` (turn-off checkbox, remap checkbox, a "Control shortcuts" button that opens a dialog with those checkboxes); they become noise as soon as `+` is pressed, so the fix for the misses needs the fix for the noise.
- Passed example 5 is a focus-only shortcut: the probe presses keys with nothing focused, so it already passes.
- **Fix:**
  1. Press more punctuation: `+ - = [ ]` (and keep the existing keys).
  2. When keys fire, test whether the page itself offers a way to turn them off or remap them: flip each visible checkbox or switch named for shortcuts, keys or modifiers (at most 6), and open buttons whose name says they open shortcut settings (at most 2) to flip what they reveal. After each flip, press the keys again. A key that no longer does anything has a working off or remap control; only keys no control stops are reported. The flip is measured; names only choose which controls are safe and relevant to try (review found unrelated radios and scrolled-to checkboxes making keys no-ops).
  3. Fail 2 keeps its finding: its opener is named "Open modal", which says nothing about shortcuts, so it's not clicked, and no visible control stops `+`.

## Files

- `packages/engines/at/src/rules/placeholder-only-label.ts`: `Box`, `hasTextBeside(field, texts)`, `detectSelectOptionOnlyLabel(input)`; updated description.
- `packages/engines/at/src/rules/placeholder-only-label.test.ts`: tests for both.
- `packages/engines/at/src/lib/tree-checks.ts`: the select candidates, DOM read of tag, shown option and nearby text boxes.
- `packages/engines/at/src/rules/character-key-shortcut.ts`: `SHORTCUT_KEYS` gains `+ - = [ ]`; `isShortcutSettingsOpener(name)`; `shortcutsLeftOn(keys, trials)`.
- `packages/engines/at/src/rules/character-key-shortcut.test.ts`.
- `packages/engines/at/src/lib/interaction-probes.ts`: `probeShortcutControls(d, hits)` after `probeShortcutKeys`.
- `packages/engines/at/test/engine.integration.test.ts`: new fixtures.
- Fixtures (fixture generator): `at/select-option-only-label` + `-ok`; `wcag/2-1-4-character-key-shortcuts-symbol` (a `+` shortcut with no off switch) + `wcag/2-1-4-character-key-shortcuts-settings-ok` (shortcuts with a working off switch and a remap checkbox); expected JSON for each.
- Docs: `docs/rules/at/placeholder-only-label.md`, `docs/rules/at/character-key-shortcut.md`, engine README rows; regenerate `packages/knowledge/src/generated/knowledge.json`.

## Tests

- `hasTextBeside`: text left on the same line, text above, text far away, text to the right, no text.
- `detectSelectOptionOnlyLabel`: unnamed select with no text beside (true); named, text beside, not a select (false).
- `shortcutsLeftOn`: no trials, a control that stops one of two keys, controls that stop each key.
- `isShortcutSettingsOpener`: "Control shortcuts", "Keyboard shortcuts", "Hotkeys" (true); "Open modal", "Submit", "Delete shortcut" (false).
- `isShortcutToggle`, `continueTrial`: which toggles are tried, when a trial stops.
- Integration: the four new fixtures, plus the existing ones.

## Benchmarks

Baseline on 54b1115b (main moved since 65806361, adding visual fixtures): seeded + full external. Investigation runs narrowed to `--sources=w3c-bad` and `--sources=act-rules`. Final: full seeded + full external.
