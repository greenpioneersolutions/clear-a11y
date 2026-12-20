## 2026-10-31: Fixture changes outside the visual area

- **Decision:** `keyboard/ok.html` gets `min-width: 0` on its grid items, and `keyboard/focus-order-backward.json` gets a second expected issue (1.4.10, layer visual).
- **Why:** At 320px both pages scrolled sideways by 10px: the two-column grid could not shrink below the inputs' default width. That is a real 1.4.10 failure. The correct-pattern page must be correct, so it is fixed; on the barrier page a human auditor would log it, so it is listed (the brief says to add real issues rather than suppress them). The CSS change doesn't affect the desktop layout or focus order.
- **Alternatives:** A tolerance of a few px in the reflow rule (would hide real failures).
