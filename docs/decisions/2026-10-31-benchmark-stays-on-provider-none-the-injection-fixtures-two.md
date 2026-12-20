## 2026-10-31: Benchmark stays on provider none; the injection fixture's two ai issues stay unmatched there

- **Decision:** `bench:run` uses the default config (`none`). The new `ai/prompt-injection.html` has two expected issues with layer `ai` (an instruction used as alt text, 1.1.1; a lone "Click here" link whose only context is a note to an AI, 2.4.4). No deterministic rule catches them, so they show as missed in the default benchmark. No `bench --ai=mock` was added.
- **Why:** The brief: never report AI recall measured with mock responses as a real number. Recall on judgment calls must come from a real provider, reported with the provider and model named. Making a deterministic rule flag "instruction-like alt text" would put the guard's heuristics into engine-at for one fixture.
- **Alternatives:** An optional `bench --ai=mock` labelled "synthetic responses" (optional in the brief; skipped to keep scope).
