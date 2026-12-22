## 2026-11-01: A toggle is only "reverted" when both halves are undone

- **Decision:** The announcement recorder now reports `reverted` only when what the previous press showed is hidden again **and** what it hid is shown again (either list may be empty). Before, either half was enough.
- **Why:** The 2.5.1 correct pattern (a carousel with Previous/Next buttons) produced two `at/expanded-state-missing` **violations**: pressing Next twice hides slide 2 again (what the first press showed) but never brings slide 1 back. That is not a disclosure. Disclosures (show/hide one panel) and swaps (A/B) still count as reverted.
- **Alternatives:** Excluding buttons with `aria-controls` pointing at a live region (narrower, misses other step-through controls).
