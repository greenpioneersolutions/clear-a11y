## 2026-12-12: F24 (text color without a background) is not built (#139)

- **Decision:** No F24 check for now. #139 stays open for the maintainer to decide.
- **Why:** A prototype of the W3C F24 test found nothing on the two BAD pages it was meant for (news and survey set `<body text bgcolor>` and put content in `<table bgcolor=white>`, so every text element has an author color and an author background). It would also have reported 394 findings on 92 of the 123 seeded correct-pattern pages, which set `body { color }` and rely on the browser's white canvas.
- **Alternatives:** An opt-in check, off by default; one `needs-review` finding per page; rewriting the seeded fixtures to set a background.
- **Superseded:** on 2026-12-21 by [F24 as a `needs-review` question for colors set in HTML](2026-12-21-f24-needs-review.md).
