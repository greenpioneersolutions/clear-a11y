## 2026-12-04: Correct-pattern pages and the desktop lists reflow with any font

- **Decision:** The orientation correct-pattern fixture stacks to one column below 40rem, the Storybook stand-in's tablist wraps, the desktop item lists use `grid-template-columns: minmax(0, 1fr)`, and the desktop renderer test polls for the browser notice instead of counting it once.
- **Why:** On the CI runner's Linux fonts those layouts were 332 to 356 px wide at 320 px, so the reflow check (SC 1.4.10) correctly flagged pages meant to be correct, and the desktop dogfood failed. Layouts must not depend on narrow fonts. The notice appears after an async status check, so a one-shot count raced it.
- **Alternatives:** Pinning fonts in CI (hides real reflow bugs users with other fonts would hit); relaxing the reflow tolerance (loosens a check).
