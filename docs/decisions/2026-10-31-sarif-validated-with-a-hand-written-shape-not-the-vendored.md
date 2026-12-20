## 2026-10-31: SARIF validated with a hand-written shape, not the vendored official schema

- **Decision:** Unit tests validate the required SARIF 2.1.0 parts (version, runs, tool.driver, rules, results, levels, locations, regions, fingerprints) with a zod shape. No schema file is vendored, so no OASIS NOTICE entry is needed.
- **Why:** The coordinator's brief allows this, it keeps the repo offline-only with no new JSON-schema validator dependency, and it covers what GitHub code scanning actually reads.
- **Alternatives:** Vendor `sarif-schema-2.1.0.json` and add Ajv to the catalog (the slice's original plan). Worth doing if SARIF output grows (fixes, code flows); a follow-up issue is reasonable.
