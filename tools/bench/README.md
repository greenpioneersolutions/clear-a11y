# bench

Benchmark harness (project `bench`, private). Serves `fixtures/site` on localhost, scans every page listed in `fixtures/expected`, and scores the findings against the expected issues with the scoring module in `@clear-a11y/runner`. When `fixtures/personas.json` exists, its persona tasks run too (deterministic planner, no AI), so the `persona` layer is scored.

```sh
pnpm nx run bench:run                              # writes bench-results/latest.{json,md}
pnpm nx run bench:run -- --label=s01-axe-baseline  # also writes bench-results/s01-axe-baseline.{json,md}
pnpm nx run bench:run -- --filter=keyboard/        # only pages under keyboard/
pnpm nx run bench:run -- --suite=external          # outside test material -> bench-results/external/latest.{json,md}
pnpm nx run bench:run -- --suite=external --sources=w3c-bad --filter=w3c-bad/WAI/demos/bad/before/
```

**Suites.** `seeded` (default) scores `fixtures/site`, written alongside the engines. `external` scores `fixtures/external`: the GDS audit test pages, the W3C Before and After Demonstration and the W3C ACT Rules test cases, against each source's own published issue list (ADR 0024). Each source is served on 127.0.0.1 with every other host refused, so the run is offline. Results are per source and together, and never mixed with the seeded numbers. External pages may carry a `scope`: findings on criteria the source did not evaluate are counted as "outside the source's scope" instead of false positives or noise.

Metrics:

- **Recall**: expected issues matched by a finding of any tier / all expected issues.
- **Precision of `violation`**: `violation` findings that match an expected issue / all `violation` findings. Target: at least 0.95.
- **Recall by WCAG SC** and **by layer** (the layer we expect to catch it), plus **found by** (which layers actually caught it). An issue that lists several criteria counts under each of them, and as matched under a criterion only when a matching finding cites that criterion; overall recall and the layer table count each issue once, so the SC rows can add up to more than the totals. The rule lives in `packages/runner/src/benchmark/criteria.ts` and every scorer uses it (seeded, external, native, PDF, repo and audit import).
- **Matched issues**: `latest.json` lists every matched issue under `matched`, with the rules whose findings matched it and the criteria it lists that no matching finding cites (`uncited`). The external report turns this into a "Results by page" table (found / expected, the rules that matched, missed criteria), so a match can be traced to the rule that earned it.
- **Gaps (ADR 0026)**: how many page views had an engine report an unfinished check, and how many scans would come out `partial`, with the top 10 engine, reason and rule rows. Each row has an Examples column naming up to 3 of its page views (state in brackets, viewport only when the views differ) and `+N more`; in `latest.json` the full list is each entry's `views`. Only counted, never scored. In `latest.json` it is the optional `gaps` field (the external suite has one for each source and one overall).
- **Noise**: any finding on a correct-pattern page (also reported as the number of correct-pattern pages with at least one finding).

See `fixtures/README.md` for the matching rules.
