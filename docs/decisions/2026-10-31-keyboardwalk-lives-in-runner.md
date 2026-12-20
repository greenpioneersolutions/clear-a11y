## 2026-10-31: keyboardWalk lives in runner

- **Decision:** `packages/runner/src/keyboard-walk.ts` exports `keyboardWalk(url, { viewport?, maxStops?, timeoutMs?, session? })` and the pure `backwardJumpsOf(stops)`. It loads the page, installs the browser helpers and runs engine-keyboard's `walkFocus`, marking backward stops with engine-keyboard's `isBackwardJump` (the same check its rule uses) and reporting `detectCycle` members when the walk ends in a cycle. It returns what happened; it creates no findings.
- **Why:** Apps may not import engine internals; runner is where engines are wired. Reusing the engine's own geometry keeps `keyboard_walk` and `keyboard/focus-order-backward` consistent.
- **Alternatives:** Running the whole keyboard engine and extracting `focusPath` from findings (only shows windows around findings, never the full path). The slice's `state?` option is not implemented: replaying a state needs state discovery first; use `scan_url` for states.
