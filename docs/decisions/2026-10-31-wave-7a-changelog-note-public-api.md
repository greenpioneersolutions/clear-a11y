## Changelog note (public API)

- `@clear-a11y/browser`: `PageContext.recordPass?` and the `PassInput` type (additive).
- `@clear-a11y/core`: `PassRecord`, `ResolvedFinding` (+ schemas), `resolveWithPasses`, `passResolving`; optional `ScanResult.resolved` and `ScanSummary.resolved`; `summarize(findings, resolved?)`; `.describe()` texts on `ConfigSchema`. All additive, `schemaVersion` stays 1.
- `@clear-a11y/engine-static`: finding selectors use the shared convention; ids of affected findings change once.
- `@clear-a11y/repo`: `limitResultToFiles(result, files, { keepUrl })`, and `mergeScanResults` keeps `resolved`.
