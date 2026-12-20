## 2026-10-31: Dogfood result: zero findings of any tier on all six views

- **Decision:** `test/dogfood.integration.test.ts` scans Targets, Scans, Report, Focus path, Review and Settings (fake bridge with real scan data) with all engines and asserts zero findings of any tier (the requirement is zero violations). Fixes made on the way: the scan picker made the page 633px wide at 320px (1.4.10 violation); focus-path numbers became CSS generated content like the HTML report's (they overlapped at small scale); `<details>` replaced by button disclosures; zero counts and empty messages rendered as strings or nothing (see below).
- **Why:** Practice what we test.
