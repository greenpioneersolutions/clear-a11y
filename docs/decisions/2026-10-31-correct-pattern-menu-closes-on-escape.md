## 2026-10-31: Correct-pattern menu closes on Escape

- **Decision:** `states/menu-hidden-link-no-name-ok.html` closes its menu on Escape and returns focus to the toggle.
- **Why:** After merging S02 + S03, the keyboard engine's needs-review Escape check fired on this correct-pattern page. Correct patterns model the APG disclosure-navigation behavior.
- **Alternatives:** Exempting disclosure menus from the Escape check; rejected because Escape-to-close is the expected pattern.
