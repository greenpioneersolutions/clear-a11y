## 2026-10-31: Fixture names follow the rule generator

- **Decision:** New fixtures are named `<rule>.html` / `<rule>-ok.html`, as the rule generator creates them, instead of the slice's names (`tabs-ok.html`, `menu-button-broken.html`, ...). The existing seeds (`at/disclosure-no-state.html`, `at/status-message.html`, `widgets/tabs-no-arrow-keys.html`) are kept and also covered.
- **Why:** The bootstrap brief requires every rule to be created with the generator.
- **Alternatives:** Rename after generation. Rejected: no benefit, and the expected files would drift from the generator convention.
