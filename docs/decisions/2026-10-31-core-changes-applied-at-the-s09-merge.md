## 2026-10-31: Core changes applied at the S09 merge

- **Decision:** `RuleMetaSchema.id` accepts multi-segment ids (`repo/jsx-a11y/alt-text`); `layerOf('repo-*')` returns `repo`.
- **Why:** Requested by S09: repo rule ids carry the plugin name, and S10's runtime repo engines should group under the same layer.
- **Alternatives:** Flattening repo rule ids (`repo/jsx-a11y-alt-text`); loses the plugin/rule split used in docs and SARIF.
