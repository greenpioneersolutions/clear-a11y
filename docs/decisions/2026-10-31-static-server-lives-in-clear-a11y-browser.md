## 2026-10-31: Static server lives in @clear-a11y/browser

- **Decision:** The localhost static server moved from `test-utils` to `@clear-a11y/browser`; `test-utils` re-exports it.
- **Why:** The CLI's `bench` command and repo scanning (serving `storybook-static`) need it at runtime, and apps may not import `type:test` projects.
- **Alternatives:** A copy in `runner`; rejected as duplication. Slice S00c's text predates this.
