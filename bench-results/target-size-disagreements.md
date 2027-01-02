# Target size: where axe-core and engine-visual disagree

Targets where axe-core's `target-size` (`static/target-size`) and engine-visual's `visual/target-size` disagree: one reported the target and the other didn't, on the same page, state, viewport and selector. It is a list for a person to judge (#502), with no verdicts, and it doesn't change the benchmark's scores. Both rules reporting a target is counted as agreement and not listed. Not in this list: axe-core findings that engine-visual measured and passed (a click area of at least 24 by 24 CSS px, or an exception), because the runner resolves those before the benchmark sees them (ADR 0034). A grouped default-size question that also names axe-core can't say which of its targets axe reported, so those targets are listed as unknown.

Pages read: 1033 · both reported: 18 · axe-core only: 0 · engine-visual only: 11 · unknown: 3

| Page | State | Viewport | Selector | axe-core | engine-visual | Tier | Size (CSS px) | Reason | Expected files |
|---|---|---|---|---|---|---|---|---|---|
| visual/target-size-click-listeners.html | default | desktop | `#photo-delete` | not reported | reported | needs-review | 14 × 14 | listener-only | barrier |
| visual/target-size-click-listeners.html | default | desktop | `#photo-like` | not reported | reported | needs-review | 14 × 14 | listener-only | barrier |
| visual/target-size-click-listeners.html | default | desktop | `#photo-share` | not reported | reported | needs-review | 14 × 14 | listener-only | barrier |
| visual/target-size-custom-checkbox.html | default | desktop | `#pick-1` | not reported | reported | violation | 1248 × 16 | measured | barrier |
| visual/target-size-custom-checkbox.html | default | desktop | `#pick-2` | not reported | reported | violation | 1248 × 16 | measured | barrier |
| visual/target-size-custom-checkbox.html | default | desktop | `#pick-3` | not reported | reported | violation | 1248 × 16 | measured | barrier |
| visual/target-size-default-links.html | default | desktop | `#guide-planting` | unknown | reported | needs-review | 53 × 17 | default-size | barrier |
| visual/target-size-default-links.html | default | desktop | `#guide-pruning` | unknown | reported | needs-review | 51 × 17 | default-size | barrier |
| visual/target-size-default-links.html | default | desktop | `#guide-watering` | unknown | reported | needs-review | 58 × 17 | default-size | barrier |
| visual/target-size-star-rating.html | default | desktop | `#star-1` | not reported | reported | violation | 14 × 14 | measured | barrier |
| visual/target-size-star-rating.html | default | desktop | `#star-2` | not reported | reported | violation | 14 × 14 | measured | barrier |
| visual/target-size-star-rating.html | default | desktop | `#star-3` | not reported | reported | violation | 14 × 14 | measured | barrier |
| visual/target-size-star-rating.html | default | desktop | `#star-4` | not reported | reported | violation | 14 × 14 | measured | barrier |
| visual/target-size-star-rating.html | default | desktop | `#star-5` | not reported | reported | violation | 14 × 14 | measured | barrier |
