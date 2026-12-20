## 2026-12-04: Voice findings join the runner's overlap table

- **Decision:** `voice/no-match` joins the 2.5.3 group with `static/label-content-name-mismatch` and `at/label-in-name`. A new group merges `at/role-missing` with `voice/non-actionable-match` and `voice/hidden-from-numbers` (4.1.2). `keyboard/click-not-focusable` on the same element stays a separate finding.
- **Why:** A full scan of the fixtures found these pairs on the same element (`#search-button`, `#in-stock-filter`): one barrier, reported by two engines. "Tab never reaches it" (2.1.1) and "voice can't say it" (4.1.2) are different barriers with different fixes.
- **Alternatives:** Merge every finding with the same selector (hides distinct barriers); leave the duplicates (one barrier counted twice in reports and CI).
