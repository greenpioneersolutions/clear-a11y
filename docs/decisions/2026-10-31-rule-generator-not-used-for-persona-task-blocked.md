## 2026-10-31: Rule generator not used for persona/task-blocked

- **Decision:** `personaRule` metadata, the rule doc `docs/rules/persona/task-blocked.md` and the fixtures were written by hand / with the fixture generator. `allRules()` in the runner now includes `personaRule` (the AI judges' rules are still not included, as before).
- **Why:** The rule generator requires an engine package under `packages/engines/<name>`; personas live in `packages/ai` per the slice. Same situation as S07's judges.
- **Alternatives:** A `persona` engine package (would split the AI provider wiring across packages).
