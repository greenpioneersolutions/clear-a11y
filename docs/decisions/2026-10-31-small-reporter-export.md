## 2026-10-31: Small reporter export

- **Decision:** `@clear-a11y/reporter` now exports `screenshotDataUri` (and `MAX_SCREENSHOT_BYTES`), already used internally by `toHtml`.
- **Why:** The desktop main process inlines screenshot crops for the report and focus views with the same path-escape and size checks as the HTML report, instead of duplicating them in an app.
