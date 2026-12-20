## 2026-10-31: Fixture names follow the rule generator

- **Decision:** Fixture pages are named by the rule generator (`<rule>.html` / `<rule>-ok.html`): `click-not-focusable.html` (slice: `click-div-button.html`), `escape-does-not-close.html` (slice: `modal-escape.html`), `skip-link-broken-ok.html` (slice: `skip-link-ok.html`), plus `overlay-focus-not-moved*.html`, `skip-link-missing*.html`. Extra pages via the fixture generator: `focus-low-contrast.html`, `focus-order-two-column-ok.html`, `modal-contained-ok.html`. Overlay fixture triggers carry `aria-haspopup="dialog"` but no `aria-controls` (axe reports `aria-valid-attr-value` as needs-review when it points at a hidden element, which was noise on correct pages).
- **Why:** The generator is the source of truth for rule scaffolding.
- **Alternatives:** Renaming generated files by hand.
