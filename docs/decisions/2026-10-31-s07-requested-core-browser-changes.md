## Requested core/browser changes

None required. Nice to have:

- **Runner/engine contract (needs an ADR):** an optional way for an engine to receive the findings already produced for the same page and state (for example `run(ctx, { priorFindings })`, or a runner `runJudges` step after mutating engines). The AI focus-order judge could then use engine-keyboard's real Tab path (`evidence.focusPath`) and the AI layer could skip candidates a deterministic rule already reported.
- **core `config.ai`:** document `judges: []` as "all judges" (it is how `@clear-a11y/ai` reads it), and consider moving `AiOptionsSchema` defaults (caps, thresholds) into core's schema so the CLI can print them.
- **core `isAiEngine`:** `ai-judges` (the engine name) and `ai-<judge>` (finding engines) are both covered by the `ai-` prefix already; no change needed.
