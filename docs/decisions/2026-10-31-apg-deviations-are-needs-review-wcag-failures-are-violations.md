<!-- From slice S05 (at + widgets) -->

## 2026-10-31: APG deviations are needs-review; WCAG failures are violations

- **Decision:** In both engines, `violation` is used only when keyboard operation is actually blocked (2.1.1), or when the state exposed to assistive technology is wrong or missing (4.1.2: stale `aria-selected`/`aria-expanded`, an active option shown only visually, a nameless dialog, a disclosure with no expanded state, no selected tab). Other deviations from the ARIA Authoring Practices are `needs-review` with a yes/no question: Tab-only widgets, missing Space or Down Arrow, Escape not closing a menu or combobox. Focus not moved into a dialog is `likely`.
- **Why:** The APG is guidance, not a WCAG requirement. Keeping violations to observed failures keeps violation precision high.
- **Alternatives:** Treat every APG deviation as a violation. Rejected: too many false positives on widgets that work.
