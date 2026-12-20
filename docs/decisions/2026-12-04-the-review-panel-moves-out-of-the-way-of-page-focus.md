## 2026-12-04: The review panel moves out of the way of page focus

- **Decision:** The panel stays in its corner while the tester works, and moves only for a new item, a view change, Move panel or a resize, or when it would cover the page element that has keyboard focus. In that case it moves at once, on `focusin`, to the first corner that doesn't cover it. Choosing a corner, it avoids page focus first, then the item, then as many focus path stops as it can.
- **Why:** The dogfood scan of `keyboard/ok.html` found that the fixed panel completely covered "Continue" and "Pay now" when they got focus (2.4.11). The overlay is our UI on someone's page, so it must not hide focus. A first version re-placed the panel on every frame; it jumped corners when focus moved into the panel, which is disorienting and also made the focus-visible measurement unstable.
- **Alternatives:** Leave it to the tester to press Move panel (it's still hidden focus, and the page's scan results change).
