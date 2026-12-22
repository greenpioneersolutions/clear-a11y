## 2026-11-01: Extra barrier fixtures

- **Decision:** Besides the generated barrier/ok pairs, added `keyboard/context-change-on-focus-navigation.html` (section links load their page on focus; `violation` path) and `visual/motion-without-pause-carousel.html` (timer carousel that only reduced motion stops; `needs-review` path), both with the fixture generator.
- **Why:** Each tier path the rules can take is exercised end-to-end by the benchmark, not only by unit tests.
- **Alternatives:** Unit tests only for those paths.
