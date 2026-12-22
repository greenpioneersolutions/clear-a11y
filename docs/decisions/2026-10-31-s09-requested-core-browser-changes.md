## Requested core/browser changes

- **core `ExpectedIssueSchema`:** optional `source: { file: string; line: number }` (and `ExpectedPage.page` values like `repos/<name>/<file>`) if we later want one expected-findings format for site and repo layers. Not needed now; the repo benchmark has its own schema in the runner.
- **core `RuleMetaSchema.id`:** the regex `^[a-z0-9-]+\/[a-z0-9-]+$` allows one slash, but repo rule ids have two (`repo/jsx-a11y/alt-text`). Repo rules are therefore not added to `allRules()` (reports fall back to finding fields, which carry title-like messages and fixes). Allowing `^[a-z0-9-]+(\/[a-z0-9-]+)+$` would let `@clear-a11y/repo` export `RuleMeta` for every mapped rule.
- **core `layerOf`:** maps `repo-eslint` to `repo-eslint`; returning `repo` for engines starting with `repo-` would make "found by" tables group repo engines (S10 will add `repo-storybook`/runtime engines).
