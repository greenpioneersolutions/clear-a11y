## 2026-10-31: Click-not-focusable and skip-link scope

- **Decision:** Click candidates come from CDP `DOMDebugger.getEventListeners` (depth -1, pierce) for click/mousedown/pointerdown/mouseup/pointerup, plus `onclick` and the topmost element of each `cursor: pointer` region. Listeners on window/document/body are delegation and ignored. Any element with a `tabindex` attribute counts as focusable, so roving-tabindex widgets (`tabindex="-1"`) are left to the widgets engine (S05). Skip links require a skip-like name (skip, jump, bypass, "go to content", "main content") in addition to an in-page `href` among the first three stops.
- **Why:** The slice's "any in-page link among the first 3 stops" would flag ordinary nav links like `href="#home"` on `focus-not-visible.html` and `keyboard/ok.html` as broken skip links (violations).
- **Alternatives:** Flagging `tabindex="-1"` elements with click listeners; rejected because correct APG tabs/menus use exactly that pattern.
