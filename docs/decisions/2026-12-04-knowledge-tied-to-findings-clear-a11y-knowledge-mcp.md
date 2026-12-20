<!-- Finding-linked knowledge (2026-12) -->

## 2026-12-04: Knowledge tied to findings (`@clear-a11y/knowledge`, MCP knowledge tools, `clear-a11y explain`)

Architecture in [ADR 0008](../adr/0008-finding-linked-knowledge.md). Smaller decisions made while building it:

- **A new package, not part of the reporter.** Knowledge has different consumers (agents, CLI) and no file output. It is `type:feature` so its build script may read `runner`, `repo` and engine metadata; at runtime it depends only on `core`.
- **The index is generated at build time and gitignored.** `knowledge:generate` runs before `build` and `test`, and `tsc` copies the JSON into `dist/`. Committing it would need a second staleness check; generating it keeps `docs/rules/` the single source. Alternative: read `docs/rules` at runtime (doesn't ship in npm).
- **Keyboard contract summaries live next to the widget drivers** (`KEYBOARD_CONTRACTS` in `@clear-a11y/engine-widgets`) and reuse the drivers' key constants, so the summary can't list keys the engine doesn't press. Alternative: a hand-written table in the knowledge package (drifts).
- **axe-core rules carry facts and a link only**: id, WCAG SCs from the tags and the Deque University URL, through a new `axeRuleCatalog()`. No axe or Deque description text (MPL-2.0 file scope, and Deque's pages are the maintained source).
- **Engine rule pages must have "How to fix" and a correct-pattern fixture**, or the generator fails. All 58 already did.
- **Coverage is a snapshot of `bench-results/latest.json`** at build time, labelled with its run name and date, and worded as "N rules test part of this criterion; on Clear A11Y's seeded fixtures they found M of E". It measures the rules, not the user's site.
- **No answer reads as a conformance verdict.** A test renders every rule, every WCAG 2.2 SC and every widget contract and fails on phrases such as "the page passes" or "meets WCAG"; three rule pages were reworded (grid "passes", reflow "it passes", a media sentence saying a transcript "meets 1.2.3"). Each answer carries one fixed note: a clean result means these checks found nothing.
- **AI judges and persona agents are verified from the CLI only.** The MCP server never calls a model, so `fix_guidance` gives a CLI command with `--config` for those and no MCP re-scan.
- **Rule resources use `clear-a11y://rules/{+ruleId}`** (RFC 6570 reserved expansion) because rule ids contain slashes.
