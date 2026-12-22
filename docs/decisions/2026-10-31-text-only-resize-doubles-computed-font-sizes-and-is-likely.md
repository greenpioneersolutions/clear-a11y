## 2026-10-31: Text-only resize doubles computed font sizes and is `likely`

- **Decision:** 1.4.4 runs two checks. (a) Zoom equivalent: lay the page out at half the viewport (640 x 400 from the 1280 x 800 desktop viewport), only when the scan viewport is at least 1024px wide; new clipping is `violation`. (b) Text-only: read every element's computed `font-size` (html and body included, so `rem` scales), then set `font-size: <2x>px !important` inline on each; new clipping is `likely`. Inline styles are restored afterwards.
- **Why:** Chromium has no text-only zoom switch. Setting explicit pixel sizes on every element avoids compounding `em` sizes. The method can break layouts that browser zoom would handle (fixed `px` line heights stay fixed), so it can't be a `violation`.
- **Alternatives:** CDP `Emulation.setPageScaleFactor` or `deviceScaleFactor` (scales pixels, not CSS layout); changing only the root font size (misses `px` font sizes, which is exactly where text-only resize fails).
