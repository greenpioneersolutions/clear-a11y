## 2026-10-31: engine-at probes buttons and forms itself in the default state

- **Decision:** In the default state, engine-at reloads the page with the announcement recorder (`page.addInitScript` installs a `MutationObserver`, so it runs before page scripts). It then presses up to `at.probeButtons` (default 20) plain buttons, and submits up to `at.probeForms` (default 3) forms empty. In `form-invalid`/`form-empty` states it replays `stateMeta.replay` with the recorder instead. Other states run only the accessibility-tree checks.
  - Buttons excluded: submit/reset buttons inside forms, `aria-haspopup`, and buttons inside dialogs and composite widgets.
  - Forms whose native constraint validation blocks the submit are skipped, because browsers announce their own messages.
  - A submit the page doesn't handle is stopped by a bubbling `submit` listener on `window` (it runs after the page's own handlers and only acts when none of them called `preventDefault`), so nothing navigates.
- **Why:** S03's state explorer runs in parallel and isn't merged, and the benchmark has no `form-invalid` states yet. Probing in the default state finds `states/form-errors` issue #2 now. Probing from a fresh load keeps results independent of other engines.
- **Alternatives:** Only analyze `form-invalid` states. That finds nothing until S03 lands. Once S03 produces `form-invalid` states, the same form issue is reported in both states with different ids. The coordinator may set `probeForms: 0` when the state explorer is on, or make runner-level dedupe ignore state for engine-at form rules.
