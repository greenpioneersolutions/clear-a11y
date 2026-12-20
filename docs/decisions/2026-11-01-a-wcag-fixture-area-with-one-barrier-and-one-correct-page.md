<!-- From wave 7c-1 (WCAG fixtures + static/at rules) -->
<!-- From wave 7c-1 (WCAG 2.2 A/AA fixture expansion + engine-at detections) -->

## 2026-11-01: A wcag/ fixture area with one barrier and one correct page per criterion

- **Decision:** `fixtures/site/wcag/` holds a barrier page and a `-ok` page for each of the 30 WCAG 2.2 A/AA criteria that had no seeded issue yet (all except 3.2.1, 3.2.2, 2.2.2 and 1.3.4, which wave 7c-2 owns). Expected issues are written as a human auditor would log them, with the layer that _should_ catch the barrier: `ai` for judgment-only criteria (1.3.3, 1.4.5, 2.4.6, 3.1.2, 3.3.3), `persona` for criteria that need several pages or a whole flow (2.4.5, 3.2.3, 3.2.4, 3.2.6, 3.3.4, 3.3.7), `visual` for 1.3.2 (reading order versus visual order) and 2.3.1 (flash analysis), and `static`/`at` where a deterministic check exists or is added here. Multi-page criteria use a small set under `wcag/<slug>/` with the issue on the page an auditor would log it; the other pages of a barrier set are `correctPattern` on their own.
- **Why:** The benchmark only covered 21 of 55 A/AA criteria as a primary SC, so "recall on seeded barriers" said nothing about the other 34. Seeding undetected criteria makes the gap visible in the per-SC and per-layer tables (recall drops on purpose).
- **Alternatives:** Seeding only what we can detect (keeps recall high, hides the gap); one combined page per criterion group (barriers interfere with each other and selectors get ambiguous).
