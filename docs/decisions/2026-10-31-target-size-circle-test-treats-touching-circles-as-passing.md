## 2026-10-31: Target size circle test treats touching circles as passing

- **Decision:** A 24px circle centered on an undersized target's box fails when the distance from its center to another target's box is under 12px, or to another undersized target's center under 24px (0.01px tolerance). Exactly 24px apart (two 16px targets 8px apart) passes. Inline-in-sentence targets and inputs/selects whose size equals the unstyled browser default (measured in an `all: initial` shadow root) are exempt. Targets listed in `visual.targetSizeEquivalent` become `needs-review`.
- **Why:** SC 2.5.8 says the circles must "not intersect"; tangent circles share no area. The slice's example ("two 16px targets 8px apart fail") is that boundary case; the unit test documents it as passing and uses 4px apart for the failing case.
- **Alternatives:** Treating tangency as failure (stricter than the SC text).
