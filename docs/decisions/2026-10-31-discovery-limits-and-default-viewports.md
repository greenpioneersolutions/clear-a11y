## 2026-10-31: Discovery limits and default viewports

- **Decision:** `states.maxStates` defaults to 10 (slice text said 20), `maxCandidates` 60, `maxForms` 5, `candidateTimeoutMs` 2000, `settleMs` 150, total `budgetMs` 80% of `timeoutMs`. Discovery runs on every viewport the scan uses; `states.viewports` can restrict it. It does not add a mobile viewport the user did not ask for.
- **Why:** Cost is states x engines x viewports. The task brief asked for a default of 10. Silently scanning a viewport outside `config.viewports` would surprise users and double the cost of the default desktop-only scan.
- **Alternatives:** Slice text's default of `['desktop', 'mobile']` for discovery; rejected for the reasons above (users who want mobile menus add the mobile viewport to `config.viewports`).
