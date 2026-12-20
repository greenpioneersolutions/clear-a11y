## 2026-10-31: Follow-ups for wave 7

- **keyboard/focus-obscured** doesn't apply the 2.4.11 exception for content the user opened that can be dismissed without moving focus (Understanding 2.4.11). The docs site avoids the case (the mobile table of contents now closes on focus out), but an Escape-dismissible user-opened panel should not be a `violation`.
- **CLI package name:** `apps/cli/package.json` is `@clear-a11y/clear-a11y`, while ADR 0001, AGENTS.md and the READMEs say the public package is `clear-a11y`. The docs say `npx clear-a11y` (once released), matching the ADR; the package name should be settled at release readiness.
- Publish the site URL in the README once Pages is enabled for the repository.
