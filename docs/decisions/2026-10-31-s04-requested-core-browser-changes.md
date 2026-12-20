## Requested core/browser changes

- **Engine pass records (browser + core):** let `Engine.run` optionally report what it measured and found compliant, e.g. `run(ctx): Promise<Finding[] | { findings: Finding[]; passes?: PassRecord[] }>` with `PassRecord { ruleId; wcag: string[]; selector; page; evidence? }` in core. The runner could then drop `static/color-contrast` `needs-review` findings that a deterministic real-pixel pass covers (and later use passes for coverage reporting). Needs an ADR (Finding-adjacent public API).
- **Optional, browser:** `PageHelpers.isVisible` ignores ancestor opacity and visually-hidden clipping. The visual engine works around it with its own `isRendered()` check; a shared helper would help other engines (AT, states) too.
