# External test material

Accessibility test pages written by other people, vendored so the external benchmark runs offline (ADR 0024). Clear A11Y's own fixtures in `../site` were written alongside the engines; these were not, so they show how the engines do on barriers we did not design.

| Folder | Source | License | Scored |
|---|---|---|---|
| [`alphagov/`](alphagov/SOURCE.md) | GDS accessibility tool audit test pages | MIT | 82 issues on 79 pages |
| [`w3c-bad/`](w3c-bad/SOURCE.md) | W3C WAI Before and After Demonstration | W3C Document and Software licenses | 73 issues on 4 pages, 4 passing pages |
| [`act-rules/`](act-rules/SOURCE.md) | W3C ACT Rules test cases | W3C Software and Document License | 272 failed examples, 333 passed examples (3 set aside in `scoring.json`) |
| [`govuk-patterns/`](govuk-patterns/SOURCE.md) | GOV.UK Design System name, address, date of birth, email and phone patterns, plus copies with their `autocomplete` tokens removed or wrong | MIT (code), Open Government Licence v3.0 (content) | 19 issues (1.3.5 only) on 12 pages, 7 passing pages |

Each folder has the source's license file and a `SOURCE.md`: where it came from, the upstream version, what changed, and how its published issue list became expected findings. The expected findings are in `../expected/external/<source>.json`, built by `node fixtures/scripts/external-expected.mjs` from each source's own list, never from Clear A11Y output. The fixtures test rebuilds them and fails on drift.

```sh
pnpm nx run bench:run -- --suite=external                    # all sources -> bench-results/external/
pnpm nx run bench:run -- --suite=external --sources=w3c-bad  # one source
pnpm nx run bench:run -- --suite=external --filter=alphagov/tests/forms
pnpm nx run bench:run -- --suite=external --sources=govuk-patterns   # input purpose (1.3.5) only
```

Rules for this folder:

- Don't edit vendored files to make a check pass, and don't tune engines to these pages. Misses go in the gap report ([docs/benchmark-external.md](../../docs/benchmark-external.md)), and fixes are proven with seeded fixtures.
- A new source needs a license that allows redistribution, its license file, a `SOURCE.md`, a NOTICE entry and a builder in `external-expected.mjs`. If a source can't be redistributed, record that in the ADR instead of vendoring it.
- Prettier, ESLint and Nx project inference skip this folder, so files stay byte-for-byte as published.
