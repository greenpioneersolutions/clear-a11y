## 2026-10-31: Time budgets and navigation guards in both engines

- **Decision:** Both engines stop starting new probes or widget scripts after a budget (`at.budgetMs` and `widgets.budgetMs`, default 20 s; engine-at also caps it at 70% of `config.timeoutMs`). If a press or key navigates the main frame, the current probe or widget is discarded and the page reloaded.
- **Why:** The runner's per-engine timeout is 30 s, and observations from another document would be wrong.
- **Alternatives:** None considered.
