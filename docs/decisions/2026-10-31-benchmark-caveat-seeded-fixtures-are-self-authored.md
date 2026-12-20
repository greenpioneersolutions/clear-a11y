## 2026-10-31: Benchmark caveat: seeded fixtures are self-authored

- **Decision:** Benchmark numbers on `fixtures/` are reported as "recall on seeded barriers", not as recall against human audits.
- **Why:** Each engine's fixtures were written alongside the engine, so high recall shows the engines catch the barriers we designed, not that we reach 80% of a real audit. Independent fixtures (sanitized real audit findings, the alphagov accessibility-tool-audit page) are needed before making the 80% claim.
- **Alternatives:** Reporting the number without the caveat; rejected (AGENTS.md: proven by measurement, never by claim).
