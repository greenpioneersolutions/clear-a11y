## 2026-10-31: Benchmark result (provider none, no AI)

- **Result:** `bench-results/s07-ai.md`: recall 97.3% (71/73), violation precision 100% (63/63), noise on correct-pattern pages 6 (unchanged, all axe `color-contrast` needs-review). Before (S05 merge): 97.0% (65/67), precision 100%, noise 6. Layer `ai`: 0/2 → 2/4 (both original ai issues found by the new deterministic engine-at rules; the two misses are the new prompt-injection page's judgment-call issues). Layer `at`: 18/18 (4 new issues). 1.1.1: 5/6, 2.4.4: 3/4.
- **Caveat:** recall on seeded barriers, not against human audits. No AI recall is reported: mock responses are synthetic.
