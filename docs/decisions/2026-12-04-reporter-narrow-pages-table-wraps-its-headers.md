## 2026-12-04: Reporter: narrow pages table wraps its headers

- **Decision:** Below 34rem the pages table's header cells may wrap anywhere (`#pages thead th { overflow-wrap: anywhere; }`), the same fix as on the `feature/finding-knowledge-tools` branch.
- **Why:** The Dogfood workflow on `main` failed: at 320 px the HTML report was 321 px wide (WCAG 1.4.10). Every phase of this work must land on a green `main`.
- **Alternatives:** Shorter column headings (changes the report for everyone to fix one viewport).
