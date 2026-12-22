## 2026-12-04: Recommendation details

- **Decision:** `ai.recommend` is declared in `@clear-a11y/core`'s config schema (with a description, so the docs site's configuration reference lists it) and in `@clear-a11y/ai`'s options.
- **Decision:** With recommendations off, AI findings no longer carry the model's suggestion in `fix` or `evidence.data.suggestion`. Before this change they did whenever the model sent one. Called out in the commit body.
- **Decision:** Prompts keep describing `suggestion` as optional; the schema decides whether a model can send it, so no prompt version changed.
- **Decision:** `--recommend` without a provider prints a note and does nothing else.
