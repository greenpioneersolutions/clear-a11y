## 2026-12-04: The announcement recorder moves to @clear-a11y/browser

- **Decision:** `installAtRecorder` and its types move from engine-at to `@clear-a11y/browser`; engine-at re-exports them from `lib/recorder.ts`. The screen-reader persona installs the recorder and its observations include the live-region announcements since the last action.
- **Why:** The persona (in `@clear-a11y/ai`) must hear what a screen reader would announce, and engines never import each other. `browser` is the data-access layer both already depend on.
- **Alternatives:** Copy the recorder into `ai` (two copies of a 350-line in-page script would drift); let the runner pass announcements to the persona (the persona needs them after each of its own actions, inside its loop).
