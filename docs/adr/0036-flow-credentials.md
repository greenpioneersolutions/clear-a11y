# ADR 0036: Credentials in recorded flows

- Status: Accepted (2026-12-28, accepted by the maintainer)
- Date: 2026-12-22

## Context

A recorded flow ([ADR 0035](0035-recorded-flow-format.md)) usually starts by signing in. Flow files are meant to be committed next to the code they test, and they are untrusted input: they can come from a cloned repo, a teammate, an issue or an AI agent. So a flow file must never hold a password, and a flow must never be able to make the scanner give away a secret.

What exists today:

- **Storage state.** `auth.storageState` in the config points at a Playwright storage-state file with a signed-in session. The docs say never to commit it. The server's API refuses it, because it is a path on the server ([decision of 2026-10-31](../decisions/2026-10-31-server-api-env-names-and-security-defaults.md)).
- **The extension's bridge** copies the scanned tab's cookies and localStorage for one origin into a temporary file (mode 0600) that it deletes after the scan, and removes it at the next start if it crashed (ADR 0027).
- **Environment variable names, not values, in config.** `ai.apiKeyEnv` names the variable that holds an AI key; the key is never in the config. The server only accepts names from the operator's `CLEAR_A11Y_AI_KEY_ENVS` list.
- **`.clear-a11y/`**, the default report folder, is already in this repo's `.gitignore`, and the docs tell users to ignore it.
- **Evidence.** Findings carry DOM snippets, accessibility-tree text, announcements and screenshots. Reports (JSON, SARIF, HTML), run events, logs and, when a provider is configured, AI judges all see them. The runner doesn't record Playwright traces or videos today.

## Decision

### 1. Values come from placeholders, resolved at run time

The `value` of a `type` step is either literal text or exactly one placeholder. Literal text is for test data that isn't secret, such as a search term or a test postcode.

- **`${env:NAME}`** reads the environment variable `NAME` when the run starts. Only names that begin with `CLEAR_A11Y_FLOW_` resolve, for example `${env:CLEAR_A11Y_FLOW_SHOP_PASSWORD}`. Any other name is refused at validation. This stops a flow file from someone else typing an unrelated variable from your shell or CI (`AWS_SECRET_ACCESS_KEY`, `GITHUB_TOKEN`, or our server's own `CLEAR_A11Y_TOKEN`) into a field on a page they can read.
- **`${secret:name}`** reads `name` from the local secrets file (section 2). Names are letters, digits, dashes and underscores, up to 64 characters.

A placeholder is the whole value. Text that should start with `${` is written `$${`. All placeholders a flow uses are resolved before its first step. If one is missing, the flow doesn't start, and the run records a scan error naming the flow and the missing name, never a value. Its `scan` steps are listed as not scanned in coverage (ADR 0026), the same as a page that failed to load, so a fork's CI run without secrets reports a gap rather than a pass.

**Placeholders where they're needed.** The runner refuses to type literal text into a field that is clearly for a secret: `<input type="password">`, or `autocomplete` of `current-password`, `new-password`, `one-time-code` or a `cc-` payment token. The flow stops with an error asking for a placeholder.

**Where a value may be typed.** A value from a placeholder is typed only into an element in the top document, or in a frame on an allowed origin (ADR 0035, section 3). Before each `type` step the runner checks the page's origin again, so a redirect or a third-party frame can't receive it.

### 2. An optional local secrets file

For people running flows on their own machine, `${secret:name}` values come from a JSON file of names and values:

```json
{ "shop-password": "correct horse battery staple" }
```

- Default path `.clear-a11y/secrets.json`, or `flows.secretsFile` in the config.
- **Not tracked by git.** When the file is inside a git repository, the runner refuses to read it if git tracks it (`git ls-files`) or wouldn't ignore it (`git check-ignore`), and says how to add it to `.gitignore`. It asks git directly rather than parsing ignore files.
- **Readable only by you.** On macOS and Linux the runner refuses a file that other users can read (like `ssh` does with keys) and says which `chmod` fixes it. On Windows this check is skipped.
- The file is read once per run, and only the names the run's flows use are kept in memory.

### 3. Reuse storage state

Signing in by typing is one way. Starting from a saved session is often better, because it skips the sign-in page (and any CAPTCHA or second factor on it):

- When `auth.storageState` is set, every flow starts from that session. Flows that need to start signed out (to scan the sign-in page itself) set `"startSignedOut": true`.
- Flows never write storage-state files in version 1. A run that signs in once and reuses that session across flows is a possible follow-up; it would use the bridge's temporary-file approach (0600, deleted after the run, cleaned up after a crash), never a file in the report folder.

### 4. Typed values never reach evidence, reports or logs

For each run the runner keeps a **redaction set**: every value it resolved from a placeholder. Everything it writes passes through that set:

- **Findings and evidence.** Before a finding is created, text fields (message, target name, selector, DOM and accessibility-tree snippets, announcements, `page.url`, source snippets) have each value replaced with `[redacted]`. This happens before the finding id is computed, so ids don't change when a password changes. Field values that engines read (an input's `value`) are covered too.
- **Screenshots.** At a flow's `scan` steps, screenshots mask the fields the flow typed into, and any element whose visible text contains a redacted value (Playwright's `mask` option), before the image is cropped or saved. A value shown inside a canvas or an image can't be found this way; the docs say so.
- **Reports and run events.** JSON, SARIF and HTML reports, the scan index, run analytics events (ADR 0004, ADR 0026) and ticket exports are built from redacted findings. A flow's steps appear with their placeholders (`type into "Password": ${secret:shop-password}`), never values.
- **Logs and errors.** The logger and error messages pass through the redaction set. Step logs show placeholders only.
- **AI judges and personas.** Everything sent to a configured model (DOM text, screenshots) is redacted first. AI providers never see placeholder values.
- **Traces and video.** Playwright traces store typed text and DOM snapshots in a form we can't reliably redact. Trace and video recording stay off for any flow that uses a placeholder, with no option to turn them on in version 1.
- **Short values.** Values shorter than 4 characters are still masked in the fields they were typed into, but are not replaced in free text, where they would mangle ordinary words. The run logs a warning naming the placeholder.

Redaction is a safety net, not a guarantee. The docs say to use test accounts with test data, so a value that slips through (for example, printed into a page by the site and then shown in an image) exposes nothing real.

### 5. Never committed

- Flow files hold placeholders only. The docs, the CLI's flow messages and the flow reference say so, and show `.gitignore` lines for `.clear-a11y/`.
- The secrets file is refused when git would commit it (section 2).
- Fixtures and the example flow use made-up accounts on the local fixture site, with values set by the test harness in `CLEAR_A11Y_FLOW_` variables. No real credentials, auth state or real-site data are in the repo.

### 6. CI

In CI, values come from the CI system's secret store through environment variables. For GitHub Actions:

```yaml
- run: npx clear-a11y scan --flow flows/checkout.flow.json
  env:
    CLEAR_A11Y_FLOW_SHOP_USER: ${{ secrets.SHOP_USER }}
    CLEAR_A11Y_FLOW_SHOP_PASSWORD: ${{ secrets.SHOP_PASSWORD }}
```

Variables set on the step reach our GitHub Action's scan the same way. GitHub masks secrets in its logs, but not inside uploaded artifacts such as our report; section 4 covers those. Pull requests from forks don't get secrets, so their flows don't start and show as gaps (section 1), not failures of the scan itself.

### 7. What each app may do

- **CLI** and **scheduled scans run by the CLI**: everything above.
- **Local MCP server** (stdio, on the user's machine): a scan tool may take a flow by file path or as inline JSON. Values come only from the MCP server process's environment and the local secrets file. **No tool takes a secret value as an argument**, so passwords never pass through the agent's conversation or the model. A tool may report which placeholders a flow needs and whether each is set (names only). No tool reads, lists or writes the secrets file. Tool results are redacted findings.
- **Server API and remote MCP endpoint** (ADR 0010, ADR 0011): flows come inline in the request body, never as server file paths. `${secret:}` is refused (there is no local file). `${env:}` resolves only names in an operator list, `CLEAR_A11Y_FLOW_ENVS` (empty by default, so placeholders are refused until the operator opts in), and those names must still start with `CLEAR_A11Y_FLOW_`. `auth.storageState` stays refused. The egress guard (ADR 0012) applies. Values the operator provides are the operator's test accounts, shared by everyone who can start a scan.
- **Desktop app**: may let the user choose a flow file and a secrets file. When a placeholder is missing it may ask for the value in a password field. That value is kept in memory for one run only, never written to disk, settings or logs. Saving values between runs (for example in the operating system's keychain) needs its own decision.
- **Chrome extension**: doesn't run flows in version 1. If it records flows later, the recording writes a placeholder for every value typed into a field, never the text, and asks the user to name it.

## Consequences

- Teams can commit flows next to their tests and run them locally and in CI without a password in the repo.
- **Public API changes, all additive** (changelog): placeholder syntax in flow `type` steps, `flows.secretsFile` and the `.clear-a11y/secrets.json` default, `startSignedOut` in flow files, the `CLEAR_A11Y_FLOW_` prefix, and the server's `CLEAR_A11Y_FLOW_ENVS` list.
- The redaction set has to be threaded through the runner, the reporter, the logger, run events and AI requests. That is more work than the flow runner itself, and it needs tests that seed a known value and assert it appears in no output: JSON, SARIF, HTML, logs, run events, and screenshot masks over the typed fields.
- The `CLEAR_A11Y_FLOW_` prefix makes variable names long, and CI configs must map their secrets to those names. That is the price of not letting a flow read any variable.
- The git and file-permission checks on the secrets file mean the runner calls `git` when it finds a repository. Without git installed, it only checks permissions and warns that it couldn't check git.
- Security-sensitive: per the ADR process this needs two maintainer approvals.

## Alternatives considered

- **Passwords in the flow file, or in the config.** Simple, and the most common way passwords end up on GitHub. Rejected.
- **Any `${env:NAME}`.** Easier to set up, but a flow file from someone else could type `GITHUB_TOKEN` or a cloud key into a field on a page they can read. A prefix, plus an operator list on the server, closes that with no effect on honest use.
- **Storage state only, no typing.** Safe and already supported, but sessions expire, CI can't easily produce one, and the sign-in page itself, a common place for barriers, would never be reached the way a person reaches it. Kept as the preferred option where it works (section 3), not the only one.
- **The operating system's keychain or a secrets manager** (1Password, Vault, cloud secret stores). Better storage for desktop users and large teams, but each one is an integration with its own dependencies, and none works offline in a fresh fork. CI already turns any of them into environment variables. A keychain for the desktop app can come later.
- **Take secret values as MCP tool arguments.** Convenient for agents, but the value would pass through the conversation and the model provider. Rejected: agents name the placeholders, and the user sets the values outside the conversation.
- **Leave values in evidence and trust users not to share reports.** Reports are made to be shared: attached to tickets, uploaded as CI artifacts, posted in pull requests. Redaction has to happen before they're written.
