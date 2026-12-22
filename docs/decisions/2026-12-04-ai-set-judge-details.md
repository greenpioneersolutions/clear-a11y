## 2026-12-04: AI set judge details

- **Decision:** If anything in a set request reads like instructions to an AI, no member is recorded as a pass. A member whose own data has the instruction-like text is at least `needs-review`. Text in the page title or heading alone gets one `needs-review` question about the set.
- **Decision:** An empty `suggestion` for a member means "make it decorative" (`alt=""`); the finding's `fix` says so.
- **Decision:** The runner's `allRules()` now includes the AI judges' rule metadata (tier `likely`), and every judge has a rule page under `docs/rules/ai/`, so the docs site's drift check covers them. `docs/rules/ai/judges.md` stays as the overview.
- **Decision:** `bench:run -- --ai=mock` measures the AI layer offline with the synthetic recordings (`reportUncertain` off, `maxCallsPerScan` 10 000), and its report says so at the top. The default benchmark and the README numbers stay without AI.
- **Decision:** Image-set fixtures use small SVG files in `fixtures/site/_assets/image-set/` so the judge sees real file names.
- **Why:** Hardening first (a fooled answer covers the whole set); docs that can't drift; benchmark numbers that never pass off synthetic answers as model quality.
- **Decision:** The OpenAI and Azure adapters turn optional schema fields into required, nullable ones (OpenAI strict structured outputs require every property in `required`), and the verdict parser reads `null` as absent. The set schema's optional `issue` and `suggestion` fields would otherwise be rejected.
