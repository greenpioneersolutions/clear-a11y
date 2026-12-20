## 2026-10-31: UI with Preact 10 + Vite; renderer talks only to window.clearA11y

- **Decision:** Preact 10 (native elements first, hooks), built by the workspace's Vite 8 (oxc JSX transform, no plugin). The renderer imports no Node or core runtime code; main enriches data (WCAG titles via `getSuccessCriterion`, focus layout via the reporter's `layoutFocusPath`, screenshots via `screenshotDataUri`). One `createBridge(invoke, subscribe)` builds `window.clearA11y` for the preload and for the test stand-ins.
- **Why:** Small (about 15 kB gzipped JS), no extra build plugins; one bridge implementation keeps tests honest.
- **Alternatives:** React 19 (bigger, needs `@vitejs/plugin-react` for the usual setup); plain DOM code (more code for the same views).
