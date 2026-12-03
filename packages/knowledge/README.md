# @clear-a11y/knowledge

Deterministic, repository-owned accessibility knowledge shared by Clear A11Y's CLI and MCP server.

```sh
pnpm add @clear-a11y/knowledge
```

```ts
import { explainRule, lookupWcag } from '@clear-a11y/knowledge';

const { rule } = explainRule('keyboard/focus-order-backward');
const matches = lookupWcag('focus order');
```

The package exports validated schema-version-1 readonly types and queries from `.` and the same generated asset from `./index.json`. Lookup is bounded and deterministic: exact SC, exact/prefix/token SC title, registered rule metadata, then repository `How to fix` prose. Matching uses a fixed literal tokenizer; fenced code, URLs, fixture labels/paths, and other document sections are excluded.

Sources are registered `RuleMeta`, repository rule docs, core WCAG metadata, committed seeded-fixture benchmark data, and executable widget-contract metadata. Generation has no network access and does not ingest standards prose. Additive optional fields/records are compatible in schema v1; breaking field or ranking changes require a new schema version and release note.

Automated findings and seeded-fixture coverage do not prove that a page is accessible or conforms to WCAG.
