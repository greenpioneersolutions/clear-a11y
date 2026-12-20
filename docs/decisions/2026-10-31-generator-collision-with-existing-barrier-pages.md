## 2026-10-31: Generator collision with existing barrier pages

- **Decision:** For `focus-order-backward`, `focus-not-visible` and `keyboard-trap`, the existing barrier page and expected file were moved aside with `git mv`, the rule generator was run, and the originals were restored byte-for-byte over the generated barrier stubs (the generated `-ok` pages were kept and filled in). Their expected files gained `ruleId`.
- **Why:** The rule generator refuses to overwrite an existing fixture.
- **Alternatives:** Editing the generator in this slice; out of scope (see requested changes).
