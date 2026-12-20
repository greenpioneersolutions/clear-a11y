## 2026-10-31: One engine `ai-judges`, findings carry `ai-<judge>`

- **Decision:** `createAiEngine(config, provider, { judges? })` returns one `Engine` named `ai-judges` with `mutatesPage: false`; its findings use engine `ai-<judge>` and rule id `ai/<judge>` (`ai/alt-text`, `ai/label-in-name`, `ai/link-purpose`, `ai/descriptive-headings-labels`, `ai/error-clarity`, `ai/color-only`, `ai/focus-order`). The runner registers it (registry key `ai`, new optional `enabled(config)` on `EngineRegistration`) only when `config.ai.provider !== 'none'`.
- **Why:** One engine shares the per-page call cap, time budget and concurrency across judges; per-judge engine names keep `layerOf()` = `ai` and let core's `enforceTierPolicy` cap them.
- **Alternatives:** One engine per judge (the slice's `createJudgeEngines`): caps and budgets would have to be coordinated across engines.
