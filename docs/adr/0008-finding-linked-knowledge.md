# ADR 0008: Accessibility knowledge tied to findings

- Status: Accepted
- Date: 2026-12-04

## Context

Developers ask their coding agents accessibility questions ("what does 2.4.7 require?", "how do I fix this finding?") and expect help fixing code. Plain WCAG lookup servers already exist, including Deque's axe MCP server and several open-source WCAG and ARIA servers. What only Clear A11Y can offer is knowledge joined to its own findings: the rule that fired, the WCAG criterion behind it, a code-level fix, a correct-pattern example that the engines verify produces no findings, and the exact re-scan that checks the fix.

The material already exists, spread out: 58 rule pages in `docs/rules/` (most with "How to fix" code and links to barrier and correct-pattern fixtures), `RuleMeta` in each engine, the WCAG 2.2 table in `@clear-a11y/core` (titles, levels, Understanding URLs; no body text), the repo lint rule map, the axe-core rule list, and the APG keyboard contracts as code in `@clear-a11y/engine-widgets`. The npm packages don't ship `docs/` or `bench-results/`, so none of it reaches a user's agent today.

Constraints:

- AGENTS.md: apps are thin; no detection logic or analysis in `apps/`; engines never import each other.
- Licensing: W3C Understanding, Techniques and APG prose may not be copied, paraphrased or chunked. Our own rule docs are ours to serve.
- Trust: an answer must never say a page "passes" or "conforms" to WCAG. Automated checks cover part of WCAG.
- The MCP server never calls a model; the user's agent does the reasoning. No network, no secrets.

## Decision

### A `@clear-a11y/knowledge` package

A new public library (`type:feature`, `scope:shared`) holds the knowledge and the queries. Its runtime depends only on `@clear-a11y/core`. The data is a JSON index generated at build time by `nx run knowledge:generate` (a dependency of `build` and `test`) from:

- `allRules()` (registered engine rules) and the AI judge rules, merged with `docs/rules/**` (sections: what it catches, who it affects, tiers, how to fix with code blocks, how it's detected, limitations; fixture links classified as barrier or correct pattern);
- the repo lint rule map (`RULE_MAP`) and a new `axeRuleCatalog()` in `@clear-a11y/engine-static` (rule id, WCAG SCs from its tags, Deque help URL; no Deque prose);
- a new `KEYBOARD_CONTRACTS` export in `@clear-a11y/engine-widgets`: one plain-data summary per widget kind, declared next to the driver code and built from the same key constants the driver presses;
- `bench-results/latest.json`: recall by WCAG SC, snapshotted with its label and date.

The index is gitignored and generated into `src/generated/`; `tsc` copies it into `dist/`, so it ships in the npm package. The generator fails on drift: a registered rule with no doc page, a doc page with no rule, an engine rule page without "How to fix" or a correct-pattern fixture, a WCAG SC that isn't in `wcag.ts`, a fixture link to a missing file, or a widget contract naming an unknown rule. Drift tests check the same against the live sources.

Queries (pure functions over the index): `explainRule`, `lookupWcag`, `ariaPattern`, `listRules`, `fixGuidance(finding, context)`, `verifyPlan`, `explain` (rule or SC), and Markdown renderers shared by the MCP server and the CLI.

### Answers

Every answer names its WCAG success criteria with a link to the W3C Understanding document. Widget answers link to the APG pattern page and describe only what Clear A11Y presses and expects, in our own words. Every answer carries one fixed note: a clean result means these checks found nothing, not that the page meets WCAG. `lookup_wcag` reports coverage as "N rules test part of this criterion" plus seeded-fixture recall, and says plainly when a criterion has no automated check.

### Surfaces

- MCP (`apps/mcp`, stdio): tools `fix_guidance`, `explain_rule`, `lookup_wcag`, `aria_pattern`, `list_rules`; resources `clear-a11y://rules/{+ruleId}` and `clear-a11y://wcag/{sc}`. The app only wires tools to the package and marks finding text as untrusted.
- CLI: `clear-a11y explain <ruleId|SC|words>` with `--json`.
- SKILL.md teaches the loop scan → `fix_guidance` → fix → re-scan, and `lookup_wcag` for standards questions.

## Consequences

- Agents get grounded, finding-specific fix guidance offline, and the CLI gets the same answers.
- Rule docs become a product surface. A rule page without "How to fix" or a correct-pattern fixture now fails the build, and wording in rule pages must not read as a conformance verdict (two pages were reworded).
- `@clear-a11y/engine-static` and `@clear-a11y/engine-widgets` gain public exports (`axeRuleCatalog`, `AXE_VERSION`, `KEYBOARD_CONTRACTS` and their types). The Finding schema does not change.
- Coverage numbers in the package are as fresh as the last build; they describe the seeded benchmark, not a user's site.
- New widget kinds must add a `KeyboardContract`; the widgets test and the generator enforce it.

## Alternatives considered

- **Knowledge inside `@clear-a11y/reporter`.** The reporter turns results into files; rule explanations and WCAG lookups are a different concern with different consumers (agents, CLI). A separate package keeps the reporter small and lets the MCP server and CLI depend on knowledge alone.
- **Read `docs/rules` and `bench-results` at runtime.** Neither ships in the npm packages, so it would only work from a clone.
- **Commit the generated JSON.** Reviewable diffs, but it can go stale between a doc edit and a regenerate, and the build would need a second drift check. Generating it as part of `build` keeps one source of truth.
- **Include W3C or APG text, or axe-core's rule descriptions.** Licensing (W3C), MPL-2.0 file scope (axe-core) and freshness all argue for links. The facts we need (titles, levels, SC mapping, URLs) are already in code.
- **Answer with an LLM in the server.** Breaks "deterministic first", needs keys, and the user's agent is already a capable reasoner.
