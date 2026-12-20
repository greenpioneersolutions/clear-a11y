## 2026-10-31: engine-widgets checks dialog names

- **Decision:** `widgets/dialog-initial-focus` reports a dialog with no accessible name as a 4.1.2 violation.
- **Why:** axe's `aria-dialog-name` is tagged best-practice only, so `engine-static` (WCAG tags only) never runs it.
- **Alternatives:** Leave it to axe best-practice rules, which are off by default.
