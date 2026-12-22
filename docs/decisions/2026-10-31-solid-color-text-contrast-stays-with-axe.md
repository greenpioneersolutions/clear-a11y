## 2026-10-31: Solid-color text contrast stays with axe

- **Decision:** The visual engine only measures text whose background is not one solid color: an ancestor (up to the first opaque background) has a `background-image`, or a non-ancestor element (media, background image, painted box) sits between the text and its opaque ancestor at the text's position (`elementsFromPoint`).
- **Why:** axe-core already computes solid-color contrast deterministically; measuring it again would duplicate every finding. Verified: no visual finding on `static/low-contrast.html`.
- **Alternatives:** Measuring all text by pixels (slower, duplicates axe).
