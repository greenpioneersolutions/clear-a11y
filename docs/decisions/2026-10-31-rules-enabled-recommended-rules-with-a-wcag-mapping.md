## 2026-10-31: Rules enabled = recommended rules with a WCAG mapping

- **Decision:** Enable the jsx-a11y and vuejs-accessibility **recommended** sets (coordinator brief; the slice said jsx-a11y `strict`), minus `no-access-key`, `no-noninteractive-tabindex` and `no-redundant-roles`, which have no defensible WCAG failure (and `tabIndex={0}` on scrollable regions is required for 2.1.1). A unit test fails when an enabled rule has no mapping, maps to an unknown/obsolete SC, or a recommended rule is neither mapped nor listed in `SKIPPED_RULES`. `vuejs-accessibility/label-has-for` is configured to accept nesting **or** for/id (its default requires both and flagged the correct-pattern fixture).
- **Why:** Precision first; "rules without a defensible SC mapping are not enabled" (slice).
- **Alternatives:** `strict` set: stricter options on the same rules, more noise for little extra recall.
