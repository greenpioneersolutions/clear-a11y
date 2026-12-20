## Benchmark result (S09)

- Site benchmark unchanged: recall 0.973 (72/74), precision of `violation` 1.0 (64/64), noise on correct-pattern pages 6 (same as main).
- New repo layer (`fixtures/repos/react-sample`, `vue-sample`, 13 source files): recall 1.0 (14/14), precision of `violation` 1.0 (4/4), 18 findings (4 violation, 12 likely, 2 needs-review), 0 findings in correct-pattern files. These are seeded barriers written alongside the rules, so they show the layer works, not real-audit recall.
