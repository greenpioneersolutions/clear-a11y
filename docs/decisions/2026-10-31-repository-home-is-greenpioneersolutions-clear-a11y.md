## 2026-10-31: Repository home is greenpioneersolutions/clear-a11y

- **Decision:** All `repository`, `homepage`, `bugs`, docs and Action `uses:` references point at `github.com/greenpioneersolutions/clear-a11y` (docs: `greenpioneersolutions.github.io/clear-a11y`), matching the checkout's git remote.
- **Why:** Placeholders used `clear-a11y/clear-a11y`, which would make npm, docs and Action links fail. If the project moves to a dedicated org later, it is one search-and-replace.
- **Alternatives:** Keeping the placeholder org; rejected because links must resolve at first release.
