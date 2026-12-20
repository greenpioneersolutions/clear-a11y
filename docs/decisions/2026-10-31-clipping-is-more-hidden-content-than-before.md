## 2026-10-31: Clipping is "more hidden content than before"

- **Decision:** For elements with `overflow: hidden | clip` (per axis) that contain visible text, the engine measures `scrollWidth - clientWidth` and `scrollHeight - clientHeight` before and after a change. A finding needs the hidden amount to grow by more than 2px. Already-clipped text that gets clipped further counts. Visually hidden elements (client size <= 2px, `clip: rect(0...)`, `clip-path: inset(50%)`), form controls and media are skipped; elements the page re-creates during the change are ignored.
- **Why:** "New clipping" alone missed the S00 `text-spacing.html` fixture, whose text is already cut off at baseline and loses another line under the spacing overrides. The 2px margin absorbs rounding.
- **Alternatives:** Comparing only clipped/not clipped (misses growth); measuring glyph rects outside the box (expensive, same result).
