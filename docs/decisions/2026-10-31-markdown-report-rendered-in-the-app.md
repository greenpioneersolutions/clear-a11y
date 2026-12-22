## 2026-10-31: Markdown report rendered in the app

- **Decision:** `toMarkdown(result)` lives in `apps/mcp/src/format.ts`, not in `@clear-a11y/reporter`.
- **Why:** S11 (GitHub Action) runs in parallel and may add a markdown renderer to the reporter for PR comments; editing the reporter here would collide. It is presentation only (no detection logic).
- **Alternatives:** Add `toMarkdown` to the reporter now. Follow-up: once S11 merges, move to a shared reporter function if one exists and delete this copy.
