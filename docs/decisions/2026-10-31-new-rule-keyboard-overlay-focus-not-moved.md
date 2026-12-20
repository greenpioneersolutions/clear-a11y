## 2026-10-31: New rule keyboard/overlay-focus-not-moved

- **Decision:** Added `keyboard/overlay-focus-not-moved` (2.4.3, `likely`), not in the slice table, targeting the dialog element.
- **Why:** `states/modal-focus.html#1` (focus not moved into the dialog) needs its own rule; reporting it under `focus-not-returned` on the trigger would match both modal issues with one finding. Targets were chosen so the two issues stay distinct: focus-not-moved targets the overlay, focus-not-returned targets the close control used (or the overlay when Escape closed it). Menus and popovers are not checked because disclosure menus correctly keep focus on the button.
- **Alternatives:** One combined "dialog focus management" rule; rejected because the two failures have different fixes.
