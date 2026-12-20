## 2026-10-31: Focus order, obscured and trap heuristics

- **Decision:**
  - Backward jump: next stop's vertical center is above prev by more than half the smaller height, or same row and more than 8 px left (LTR). Ignored: different region (closest landmark/dialog, or a fixed/sticky container), fixed/sticky stops, invisible stops, column wraps (moving up to a box entirely to the right). RTL skips same-row checks and mirrors the column wrap. The rule cites 2.4.3 and 1.3.2.
  - Obscured: 3 x 3 `elementFromPoint` grid over the on-screen part of the focused box; a point is covered only by content inside a fixed/sticky container (not the element, its label, an ancestor or descendant). All nine covered = violation. In overlay states only stops inside the overlay are checked.
  - Trap: walk stops at the first repeated stop; `detectCycle` + strict subset of tabbable count; then Shift+Tab (loop size + 2 presses) and Escape followed by Tab must both fail to leave; loops inside an open modal (`dialog[open]`, `[aria-modal=true]`) with a button are not traps.
- **Why:** Each keeps `violation` deterministic and stays at zero findings on every correct-pattern page, including `modal-contained-ok.html` (script focus trap that Escape closes) and `keyboard-trap-ok.html` (documented Escape-then-Tab exit).
- **Alternatives:** Predicting order from tabindex/DOM order; rejected (shadow DOM, inert, iframes and CSS change it).
