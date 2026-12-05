# ADR 0022: Ticket export to Jira, Azure DevOps and GitHub Issues

- Status: Accepted
- Date: 2026-12-05

## Context

Enterprises run work through ticket trackers. Clear A11Y produced JSON, SARIF and HTML, which a person then copied into tickets by hand. That is slow, loses the evidence and the fix guidance, and files the same finding again on every scan. We already have stable finding ids, fix guidance from `@clear-a11y/knowledge`, retest statuses (ADR 0016) and run diffs (ADR 0006): what was missing is a safe, repeatable way to put them in a tracker and keep the tracker in step.

Constraints: no required SaaS or secrets (principle 5), credentials never in config (like `ai.apiKeyEnv`), page and repo text is untrusted (Security and privacy), contributors build and test offline.

## Decision

- A new public package, **`@clear-a11y/tickets`** (`type:feature`), and a thin CLI command, **`clear-a11y issues <input>`**. The input is a report, a retest result or a run diff. Targets: GitHub Issues (REST), Jira Cloud (REST v3), Azure DevOps work items (REST 7.1) and a CSV file.
- **Dry run by default.** `--create` writes. A dry run reads the tracker only when credentials are present and otherwise says that existing tickets were not checked.
- **Configuration** is a `tickets` section of `ConfigSchema` in `@clear-a11y/core`: tracker, tiers (default `violation`, `likely`), grouping (`finding` or `rule-page`), labels, assignee, routes (by rule, page URL or source path prefix), `existing` (`skip` or `update`), `maxTickets` (default 50) and per-tracker settings. Credentials only through environment variable names (`tokenEnv`, `emailEnv`).
- **Tracking key**: the finding id, or `g` + a hash of rule, page, state and viewport for grouped tickets. It is stored where each tracker can search for it: a hidden HTML comment in GitHub bodies (found through the `clear-a11y` label), a `clear-a11y-id-<key>` label in Jira and a tag in Azure DevOps, and the `key` column in CSV. An open match is skipped (or rewritten with `--update`); a closed match is left closed and never filed again.
- **`--close-resolved`** comments on and closes open tickets whose findings the input marks fixed: retest `resolved` / `resolved-differently`, or diff `fixed`. `element-removed`, `not-verifiable` and diff `unverified` never close anything. A grouped ticket closes only when none of its findings remain.
- **One body, four renderers.** The body is built once as a small document model (headings, paragraphs, fields, lists, code) and rendered to Markdown, Atlassian Document Format, HTML and plain text. Untrusted text is escaped per format (no mentions, issue links, links or HTML from page text in GitHub; full HTML escaping for Azure DevOps; text nodes in ADF; formula guard in CSV). Rule guidance from our own docs is the only Markdown that is parsed.
- **Screenshots**: uploaded where the API allows (Jira attachments, Azure DevOps attachment relations). GitHub's REST API can't upload issue attachments, so the body names the file in the report folder. A screenshot path must be relative, stay inside the report folder after resolving symlinks, be an image and be at most 5 MB.
- **HTTP** through an injected `fetch` with one retry after 429/503; errors name the method, path and status and are scrubbed of credentials (raw and Base64 forms). A failed action doesn't stop the others; the command exits 1.

## Consequences

- Teams can file findings with evidence and keep the tracker in sync with retests, from a laptop or CI, with no service of ours.
- `ConfigSchema` grows a `tickets` section (documented in the generated configuration reference). The Finding schema does not change.
- The tracking label/marker is now an interface with users' trackers: renaming it would orphan existing tickets. Keep `clear-a11y`, `clear-a11y-id-` and the marker format stable.
- Follow-ups: reopening closed tickets on regression (deliberately not done: a person closed them), uploading GitHub screenshots through a repository branch or release asset, Jira Server/Data Center (REST v2, wiki markup), Linear, and a server-side scheduled export.

## Alternatives considered

- **Search by finding id through each tracker's text search** (GitHub search API, Jira `text ~`): rate-limited, eventually consistent and fuzzy; labels/tags and one listing call per run are exact.
- **One label per finding in GitHub**: would create thousands of repository labels.
- **Markdown everywhere** (Jira wiki markup, Azure DevOps Markdown): Jira Cloud v3 needs ADF, and Azure DevOps Markdown fields are not on by default; a document model keeps escaping correct per format.
- **Credentials in the config file**: rejected by the project's policy; environment variable names follow `ai.apiKeyEnv` and `analytics.tokenEnv`.
- **Writing by default**: a mistaken filter could flood a tracker; dry run plus `maxTickets` makes the first run safe.
