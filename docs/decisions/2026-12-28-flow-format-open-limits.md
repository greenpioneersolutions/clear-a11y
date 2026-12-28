## 2026-12-28: recorded flow details ADR 0035 and ADR 0036 left open take the stricter option

- **Decision:** The first flow PR (#119 part B, step 1) fills in details the accepted ADRs don't fix, each the stricter way:
  - A flow `id` is at most 40 characters, like a `scan` state label. `note`, `option` and viewport names are at most 200 characters, like labels and names. URLs (`start`, `go`, `waitFor.url`) are at most 2,048 characters, CSS selectors at most 500 and `type` values at most 1,000. A flow lists at most 20 viewport names.
  - A flow needs at least one step and at least one `scan` step, and `scan` state labels are unique within a flow (ignoring case), so two steps can't give findings the same state and id.
  - Names, labels, text, notes and URLs can't contain control characters. `start` and `go` URLs can't contain a user name or password.
  - A role target needs both `role` and `name`, and `role` is a lower-case ARIA role token.
  - `press` takes one named key (`Enter`, `Escape`, `Tab`, `Space`, `Backspace`, `Delete`, the arrow keys, `Home`, `End`, `PageUp`, `PageDown`) or one printable character. Key combinations such as `Control+A` are refused.
  - A `css` target is refused when it holds `>>` or starts like a Playwright selector engine (`xpath=`, `text=`, `internal:`, `//`, `..`, or a quote), even though the runner will only ever use it as CSS.
  - In literal `type` text, every `$${` stands for `${`, and an unescaped `${` anywhere other than as a whole placeholder is refused (ADR 0036 only says that text starting with `${` is written `$${`). A typo like `pass${env:X}` is an error, not typed as it stands.
  - `${env:}` names are `CLEAR_A11Y_FLOW_` followed by upper-case letters, digits and underscores, at most 128 characters. An environment variable or secret that is set to the empty string counts as missing.
  - The redaction set also replaces each value's URL-encoded form (`encodeURIComponent`), so a value in a query string is redacted.
  - `flows.allowOrigins` takes plain `http://` or `https://` origins only: no path, query, fragment, user name or `*` wildcard.
  - The server API refuses `flows.files` and `flows.secretsFile` now, before flows run, because both name files on the server (ADR 0036, section 7).
  - The secrets file's git checks and file reading are left to the runner (part 2). Core has the pure parts: `parseSecretsFile` and `secretsFileModeProblem`.
- **Why:** Flow files are untrusted input. Where the ADRs don't say, refusing more keeps the first version safe, and relaxing a limit later is a compatible change, while tightening one would break flow files people already wrote.
- **Alternatives:**
  - Allow key combinations in `press`. Useful for some widgets, but it widens what a flow can do; it can come with a later format version.
  - Treat `${` inside text as literal. Simpler, but a mistyped placeholder would be typed into a page as it stands.
  - Accept origins with paths or wildcards in `flows.allowOrigins`. Wildcards would let a config allow far more than one sign-in page.
