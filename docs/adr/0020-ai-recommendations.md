# ADR 0020: AI recommendations are opt-in and always marked

- Status: Accepted
- Date: 2026-12-04

## Context

When an AI judge flags alt text, a label or a message, the model can usually also write a better one. That saves the reader time, and for image sets (ADR 0017) the suggestions are most useful written together so they don't repeat each other. But a suggestion is the model's own words about a page the user may not have checked:

- It can be wrong, or plausible but wrong for this page (the model sees a crop, not the product).
- If it reads like Clear A11Y's advice, people will paste it in without looking, which recreates the problem auditors complain about with overlay products.
- It is extra output from the model, so it costs tokens on every failing item.
- Some teams must not put generated text into their product without review.

Until now the judges' JSON schema had an optional `suggestion` field, and the mapping put it at the front of `finding.fix` with nothing to say where it came from.

## Decision

1. **Off by default.** New config key `ai.recommend` (boolean, default `false`); CLI flag `--recommend` on `scan` and `retest`. Without a provider it has no effect (the CLI says so).
2. **Off means verdict and reason only.** The request's JSON schema has no `suggestion` field, so the model is not asked for one (`VERDICT_JSON_SCHEMA_NO_SUGGESTION`, `SET_VERDICT_JSON_SCHEMA_NO_SUGGESTION`). If a model sends one anyway, the mapping drops it. `finding.fix` is the rule's own fix.
3. **On means one recommendation per failing element.** For a fail verdict with a suggestion, the finding gets `evidence.data.recommendation`:

   ```ts
   interface AiRecommendation {
     text: string; // "" = make it decorative (alt="")
     aiGenerated: true; // always the literal true
     provider: string; // e.g. "anthropic", "ollama", "mock"
     model?: string;
     judge: string; // e.g. "alt-text-set"
   }
   ```

   Set judges write one per member, asked to work together. Passes and uncertain answers never carry one.

4. **Always marked as AI-generated.**
   - JSON: `evidence.data.recommendation.aiGenerated: true` (the reader `recommendationOf` in `@clear-a11y/core` rejects anything else).
   - `finding.fix` starts with `AI-generated suggestion: "…"` so plain consumers of `fix` still see the label.
   - HTML: a separate "AI-generated suggestion" fact, naming the provider and model, next to the rule's own "How to fix".
   - SARIF: `result.properties.suggestion` plus `aiGenerated: ["suggestion"]`.
   - Text output: one marked line under the finding.
5. **Never changes the tier.** Tier, confidence and finding id are computed before the recommendation is attached and do not depend on it. A recommendation does not turn a `needs-review` into `likely`, and AI findings stay out of `violation` as before (AGENTS.md principle 2).

## Consequences

- The Finding schema is unchanged: `evidence.data` was already an open record. `recommendation` is a documented key in it, validated by `AiRecommendationSchema`.
- New config key `ai.recommend`. Reports from runs with it off are smaller and have no generated text in them.
- With it off, findings no longer carry the model's suggestion in `fix` or `evidence.data.suggestion` (they used to). That is a visible change to AI findings for anyone already running a provider; the changelog says so.
- Prompts still describe the `suggestion` field as optional. The schema decides whether the model can send it, so prompt versions did not change.
- Retest (ADR 0016) does not compare recommendations; it re-runs the rule.

## Alternatives considered

- **Always ask for suggestions and hide them in the report.** Rejected: it still costs tokens and still stores generated text in `report.json`.
- **A new top-level `Finding.suggestion` field.** Rejected for now: it changes the public schema for an opt-in AI feature. `fix` keeps working for every existing consumer, and `evidence.data.recommendation` carries the structured, marked version.
- **Let a high-confidence recommendation raise the tier.** Rejected: the suggestion is the model's opinion of a fix, not evidence that the issue exists.
