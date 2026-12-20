## 2026-10-31: Visual check of the report

- **Decision:** The generated report was opened in Playwright at 1280 px (light and dark), at 320 px and without JavaScript, and the full-page screenshots were reviewed. Fixes made from that review: removed `loading="lazy"` (images below the fold never loaded in full-page captures and print), lists of targets as a real list, the review-queue "Details" link on its own line, the "Principle" column dropped from the SC table (headers broke mid-word at 320 px), and smaller stop circles below 34rem.
- **Why:** AGENTS.md requires looking at UI changes, not only testing them.
- **Alternatives:** None.
