## 2026-10-31: engine-widgets merges problems into one finding per rule and target

- **Decision:** Problems with the same rule and selector become one finding. The most severe tier and its SCs lead. Less severe problems are added to the message ("Also worth reviewing: ...") and kept in `evidence.data.problems`. Key/step traces become `evidence.focusPath`.
- **Why:** The finding id is hash(rule, selector, state), so the runner's dedupe would otherwise silently drop all but one.
- **Alternatives:** Custom ids per problem. Rejected: it would break id stability across runs.
