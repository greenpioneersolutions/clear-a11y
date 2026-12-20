## 2026-10-31: Extra engine-at rules beyond the slice table

- **Decision:** Three rules were added on top of the S05 table:
  - `at/expanded-state-missing` (4.1.2, violation): a button whose second press undoes the first, so it toggles a section, with no `aria-expanded`/`aria-pressed`.
  - `at/placeholder-only-label` (3.3.2 + 1.3.1, 4.1.2, likely): the accessible name comes only from the placeholder.
  - `at/status-message-not-announced` (4.1.3, likely): short text appears after a button press, nothing is announced, and focus does not move to it.
- **Why:** These are the existing benchmark issues owned by the `at` layer: `at/disclosure-no-state`, `static/form-missing-label` (see the 2026-10-31 "Placeholder-only labels" decision) and `at/status-message`. The S05 coordinator brief lists them explicitly.
- **Alternatives:** Fold the toggle check into `at/state-missing`. Rejected: one is a behavior probe, the other a static attribute check. They have different evidence and different false-positive profiles.
