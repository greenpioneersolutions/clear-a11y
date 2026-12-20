## 2026-10-31: S08 benchmark result

- **Decision:** Recorded `bench-results/s08-personas.{json,md}`: recall 0.974 (75/77, was 72/74), persona layer 3/3, violation precision 1.0 (65/65, was 64/64; the extra true positive is axe `button-name` on `#signup`), noise on correct pages 6 (unchanged, all pre-existing `static/color-contrast` needs-review on visual pages). No new findings of any tier on the new correct-pattern pages. Still missed: the two `ai/prompt-injection` issues (need a provider).
- **Why:** Benchmark is the judge.
- **Alternatives:** None.
