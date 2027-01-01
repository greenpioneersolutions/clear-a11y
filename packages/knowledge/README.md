# @clear-a11y/knowledge

Accessibility knowledge tied to [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y) findings: what each rule checks and why, how to fix it in code, correct-pattern example pages, how to verify a fix, WCAG 2.2 lookups with automated coverage, and the keyboard contracts Clear A11Y tests for custom widgets.

It powers the MCP server's knowledge tools (`fix_guidance`, `fix_context`, `explain_rule`, `lookup_wcag`, `aria_pattern`, `list_rules`) and the CLI's `clear-a11y explain`. It runs offline: no browser, no network, no AI.

- **Grounded in our own docs.** The data is an index generated at build time from the rule pages in [`docs/rules/`](../../docs/rules/), the rule metadata of every engine, the repo lint rule map, the axe-core rule list, the widget keyboard contracts and `bench-results/latest.json`. It ships inside the package.
- **Linked, not copied.** Answers name their WCAG success criteria with a link to the W3C Understanding document, link to the ARIA Authoring Practices patterns and to Deque University for axe-core rules, and never include W3C, APG or Deque prose. The axe-core rules we have written our own page for (`docs/rules/static/<axe-id>.md`) get that page's guidance, code and correct pattern instead of only a link.
- **No conformance claims.** Answers never say a page passes or conforms to WCAG. Each one carries `NOT_CONFORMANCE`: a clean result means these checks found nothing.

## Install

```sh
npm install @clear-a11y/knowledge
```

## Example

```ts
import {
  explainRule,
  fixGuidance,
  lookupWcag,
  ariaPattern,
  renderRuleExplanation,
} from '@clear-a11y/knowledge';

// A rule: what, why, who, how to fix (with code), how to verify.
const rule = explainRule('keyboard/focus-not-visible');
console.log(renderRuleExplanation(rule!));

// A WCAG criterion: level, Understanding link, the rules that test it, coverage.
const { matches } = lookupWcag('focus visible');
console.log(matches[0]?.understanding, matches[0]?.coverage.summary);

// A widget's keyboard contract and its APG pattern page.
console.log(ariaPattern('tabs')?.checks);

// One finding from a scan joined with its rule's fix and the re-scan that verifies it.
// `finding` is a Finding from @clear-a11y/core (for example from report.json).
const guidance = fixGuidance(finding, { scanKind: 'url' });
console.log(guidance.steps, guidance.verify.cli);
```

| Function                                       | Returns                                                                                                       |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `explainRule(id)`                              | `RuleExplanation`, or `undefined`. Accepts full ids, lint ids without `repo/`, or a unique last segment.      |
| `lookupWcag(query, { limit })`                 | `WcagLookup`: criteria matching a number (`2.4.7`), a prefix (`2.4`) or title words, with rules/coverage.     |
| `ariaPattern(name)`                            | `PatternExplanation` for a widget (tabs, menu-button, combobox, dialog, tree...): keys, relationships, rules. |
| `listRules(filter)`                            | Rules filtered by `engine`, `wcag`, `tier`, `source` (`engine`, `ai`, `axe`, `lint`) or `query`.              |
| `fixGuidance(finding, { scanKind, repoRoot })` | `FixGuidance`: location, WCAG links, how to fix with code, correct pattern, steps and a `VerifyPlan`.         |
| `fixBundle(finding, { findings, sourceText })` | `FixBundle` for a repo finding: every finding at its line, guidance, correct-pattern code, numbered source.   |
| `readRepoSource(repoRoot, file)`               | The source file, read safely (relative path inside the repo, source extensions, at most 1 MB).                |
| `explain(query)`                               | A rule, a WCAG lookup, or suggestions: the logic behind `clear-a11y explain`.                                 |
| `render*`                                      | Markdown for each answer, as the MCP server and CLI print it.                                                 |

`KNOWLEDGE` is the raw index (`KnowledgeIndex`): every rule with its doc sections, code examples and fixture links, the keyboard contracts, and the benchmark coverage snapshot (label and date included).

## Building it

`nx run knowledge:generate` writes `src/generated/knowledge.json` (gitignored); `build` and `test` run it first. It fails on drift: a registered rule without a doc page, a doc page without a rule, an engine rule page without "How to fix" or a correct-pattern fixture, a WCAG criterion missing from `@clear-a11y/core`, a fixture link to a missing file, or a keyboard contract naming an unknown rule. See [ADR 0008](../../docs/adr/0008-finding-linked-knowledge.md).

## Documentation

- MCP guide: [docs/mcp.md](../../docs/mcp.md)
- Website: https://greenpioneersolutions.github.io/clear-a11y/ (why it matters, how it works, where it is going)
- Docs: https://greenpioneersolutions.github.io/clear-a11y/docs/
- Rules reference: https://greenpioneersolutions.github.io/clear-a11y/reference/rules/

## License

Apache-2.0
