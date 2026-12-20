## 2026-10-31: Rule metadata is passed in; runner exports allRules()

- **Decision:** `@clear-a11y/runner` exports `allRules()` (all engines' `rules`, sorted by id). Reporters take `{ rules?: RuleMeta[] }`; without it, titles come from the rule id ("keyboard/focus-order-backward" -> "Focus order backward") and fixes from the finding. The CLI passes `allRules()` to `writeReports` for both `scan` and `report`.
- **Why:** Reporter is `type:feature` and must not import engines. engine-static exports no rule metadata (axe rules are dynamic), so static findings use the derived title plus axe's message.
- **Alternatives:** A rule registry in core (would make core depend on engine content).
