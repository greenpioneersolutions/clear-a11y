<!-- From slice S06 (reporter) -->

## 2026-10-31: SARIF location strategy for URL-only findings

- **Decision:** Findings with `source` get a `physicalLocation` (repo-relative `artifactLocation.uri`, `region.startLine`, `uriBaseId: SRCROOT` when `repoRoot` is given). Findings without `source` get `physicalLocation.artifactLocation.uri = page URL` plus a `logicalLocation { name: selector, kind: "element", fullyQualifiedName: "<url> [state: <state>] <selector>", properties: { state, viewport } }`. Every result carries `partialFingerprints["clearA11y/v1"] = finding.id`.
- **Why:** SARIF needs at least one location per result, and keeping URL findings in the file means SARIF never drops findings relative to the canonical JSON. GitHub code scanning only displays results with repo file locations; that limitation is documented in the reporter README.
- **Alternatives:** Dropping URL-only findings from SARIF (loses data, breaks "derived, never drops"); a fake file path such as `pages/<host>/<path>` (misleading in GitHub's UI).
