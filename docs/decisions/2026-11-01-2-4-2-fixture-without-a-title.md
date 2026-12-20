## 2026-11-01: 2.4.2 fixture without a title

- **Decision:** `wcag/2-4-2-page-titled.html` has no `<title>`; the fixtures test that requires a title on every page exempts this one file, as it already exempts `static/missing-lang.html` from the `lang` check.
- **Why:** A missing title is the barrier axe can decide; an unhelpful title ("Untitled") is a judgment call already representable by the AI layer.
- **Alternatives:** A vague title (no deterministic detection, so the static layer's recall on 2.4.2 would be untestable).
