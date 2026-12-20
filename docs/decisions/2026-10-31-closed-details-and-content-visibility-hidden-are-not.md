## 2026-10-31: Closed details and content-visibility: hidden are not rendered

- **Decision:** engine-visual's render check treats everything inside a closed `<details>` except its own summary, and the contents of any element with `content-visibility: hidden` (`hidden="until-found"`), as not rendered.
- **Why:** S14 dogfood: Chrome lays out closed details content under `content-visibility: hidden`, so the boxes look real and produced `text-overlap` / `text-spacing-clipped` false positives. Fixture `visual/details-closed-ok.html` reproduced four `likely` findings before the fix.
- **Alternatives:** `checkVisibility({ contentVisibilityAuto: true })` (did not hide this content in the S14 investigation); fixing the shared `PageHelpers.isVisible` too (affects every engine; not needed for this fix, left as a possible follow-up).
