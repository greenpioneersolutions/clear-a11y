## 2026-12-04: APG contracts for sliders, radio groups and tree views (ADR 0014)

- **Decision:** engine-widgets adds `widgets/slider-keyboard`, `widgets/radio-group-keyboard` and `widgets/tree-keyboard` (2.1.1, 4.1.2), detected by explicit ARIA role only. Unreachable or inoperable widgets, and ARIA state that doesn't follow what the keys do on screen, are `violation`. Working widgets that differ from the APG's recommended keys are `needs-review` with a question.
- **Why:** These custom widgets are often mouse-only or announce a stale value. Measured key presses and state are deterministic. The APG is guidance, so a difference from it alone does not fail CI.
- **Alternatives:** Every APG deviation as `violation` (a Tab-only radio group passes 2.1.1); testing native range and radio inputs (the browser provides their keys).
