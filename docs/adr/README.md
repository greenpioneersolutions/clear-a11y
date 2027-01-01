# Architecture Decision Records (ADRs)

An ADR records one significant decision: the context, what we decided, the consequences, and the alternatives we rejected. ADRs are short and they don't change once accepted. To change a decision, write a new ADR that supersedes the old one.

## When you need an ADR

Write an ADR when a change affects:

- the architecture (layers, module boundaries, the engine contract),
- the Finding schema, which is a public API,
- the AI provider policy,
- any other public API (CLI flags, config file, package exports).

Small decisions made along the way go in [`docs/decisions/`](../decisions/), one file per decision (see [`docs/DECISIONS.md`](../DECISIONS.md) for the convention), instead. Large new capabilities start as an [RFC](../rfcs/README.md).

## Process

1. Copy [`template.md`](template.md) to `NNNN-short-title.md` with the next free number.
2. Open a pull request with the ADR, alongside or before the change it describes.
3. ADRs touching the Finding schema, provider policy or security need two maintainer approvals; others need one.

## Index

| ADR                                             | Title                                                                   | Status             |
| ----------------------------------------------- | ----------------------------------------------------------------------- | ------------------ |
| [0001](0001-architecture.md)                    | Architecture                                                            | Accepted           |
| [0002](0002-nx-workspace.md)                    | Nx workspace setup                                                      | Accepted           |
| [0003](0003-engine-pass-records.md)             | Engines can report verified passes                                      | Accepted           |
| [0004](0004-run-analytics.md)                   | Opt-in run analytics sent to your own server                            | Accepted           |
| [0005](0005-overlapping-rules.md)               | Overlapping rules across engines report one finding                     | Accepted           |
| [0006](0006-run-diff.md)                        | Comparing runs (new, fixed, recurring)                                  | Accepted           |
| [0007](0007-watch-mode.md)                      | Watch mode for local development                                        | Accepted           |
| [0008](0008-finding-linked-knowledge.md)        | Accessibility knowledge tied to findings                                | Accepted           |
| [0009](0009-voice-control-engine.md)            | A voice control engine and persona                                      | Accepted           |
| [0010](0010-scheduled-scans.md)                 | Scheduled scans on the server                                           | Accepted           |
| [0011](0011-remote-mcp.md)                      | Remote MCP on the self-hosted server                                    | Accepted           |
| [0012](0012-browser-egress-guard.md)            | Browser egress guard for server scans                                   | Accepted           |
| [0013](0013-virtual-screen-reader.md)           | A virtual screen reader layer in engine-at                              | Accepted           |
| [0014](0014-apg-slider-radio-tree.md)           | Keyboard contracts for sliders, radio groups and tree views             | Accepted           |
| [0015](0015-real-screen-reader-confirmation.md) | A real screen reader only confirms findings                             | Accepted           |
| [0016](0016-retest-status-model.md)             | Retest against a previous report                                        | Accepted           |
| [0017](0017-ai-set-judges.md)                   | AI set judges and "checked: sufficient" records                         | Accepted           |
| [0018](0018-engine-observations.md)             | Engines share observations through the runner                           | Accepted           |
| [0019](0019-human-verdict-layer.md)             | Human verdicts are a separate layer                                     | Accepted           |
| [0020](0020-ai-recommendations.md)              | AI recommendations are opt-in and always marked                         | Accepted           |
| [0021](0021-playwright-fixture.md)              | Scanning inside a user's Playwright tests                               | Accepted           |
| [0022](0022-ticket-export.md)                   | Ticket export to Jira, Azure DevOps and GitHub Issues                   | Accepted           |
| [0023](0023-pdf-checks-verapdf.md)              | PDF checks with veraPDF                                                 | Accepted           |
| [0024](0024-external-benchmark.md)              | External benchmark method                                               | Accepted           |
| [0025](0025-fix-pull-requests.md)               | Fix pull requests, drafted by your model, verified by retest            | Accepted           |
| [0026](0026-run-analytics-v2.md)                | Run analytics v2: source, coverage and outcomes                         | Accepted           |
| [0027](0027-chrome-extension.md)                | Chrome extension and local bridge                                       | Accepted           |
| [0028](0028-native-app-scanning.md)             | Native app scanning with Appium, captures and pure checks               | Accepted           |
| [0029](0029-container-runtimes.md)              | Docker and Podman are both supported container runtimes                 | Accepted           |
| [0030](0030-cli-providers.md)                   | AI judges through a command-line tool you're already logged into        | Accepted           |
| [0031](0031-extension-and-mcp-run-events.md)    | Run events from the Chrome extension and the MCP server                 | Accepted           |
| [0032](0032-page-facts.md)                      | Page facts in the scan result                                           | Proposed, deferred |
| [0033](0033-website-demo-target.md)             | The website's marketing pages are a demo target with known issues       | Accepted           |
| [0034](0034-settling-rules.md)                  | A rule that measures a criterion's exceptions settles its overlap group | Accepted           |
| [0035](0035-recorded-flow-format.md)            | Recorded flows: our own versioned JSON format                           | Accepted           |
| [0036](0036-flow-credentials.md)                | Credentials in recorded flows                                           | Accepted           |
| [0037](0037-offline-ocr-engine.md)              | Offline OCR in an opt-in engine                                         | Accepted           |
