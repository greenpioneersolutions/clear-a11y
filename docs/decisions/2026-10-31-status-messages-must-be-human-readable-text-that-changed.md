## 2026-10-31: Status messages must be human-readable text that changed

- **Decision:** engine-at's recorder snapshots every element's text when a probe starts. A changed element (or an element created during the probe, judged by its nearest pre-existing ancestor) whose text equals its text before the press is not a candidate; elements shown again after being hidden still are. Candidates also need at least one letter or digit (`isReadableText`).
- **Why:** S14 dogfood: Preact rewrites `0` and empty text nodes on every render, reported as `at/status-message-not-announced`. Fixture `at/status-rerender-ok.html` reproduced it. Digit-only changes still count when the value changed (a cart badge going from 2 to 3 is a status message in the sense of Understanding 4.1.3).
- **Alternatives:** Requiring a letter (would miss count-only badges); ignoring characterData mutations (misses real messages written into an existing text node).
