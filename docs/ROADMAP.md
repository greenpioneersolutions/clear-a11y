# Roadmap

Clear A11Y tests like a human accessibility expert: it measures behavior (keyboard, states, reflow, the accessibility tree) in code, and uses AI only for judgment calls. Our target is **80%+ of what a human audit finds**, proven by benchmark against seeded and real (sanitized) audit findings.

Progress through the bootstrap is tracked in [PROGRESS.md](PROGRESS.md). Detailed build plans are in [slices/](slices/README.md).

## Milestones

### v0.1: Bootstrap (waves 0–7)

| Wave | Theme              | Slices      | Outcome                                                                                                                          |
| ---- | ------------------ | ----------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 0    | Plan               | –           | ADRs, roadmap, slice files                                                                                                       |
| 1    | Foundation         | S00a–d, S01 | Nx workspace, generators, Finding schema, fixtures, benchmark, OSS skeleton, first axe-based scan and the **baseline benchmark** |
| 2    | Behavioral engines | S02–S05     | Keyboard, states, visual, accessibility-tree and widget engines                                                                  |
| 3    | Reports and AI     | S06, S07    | SARIF + accessible HTML report; provider adapters and AI judges                                                                  |
| 4    | Personas and repos | S08–S10     | Task-based persona agents; static and runtime repo scanning                                                                      |
| 5    | Shells             | S11–S13     | GitHub Action, queue + API server, MCP server                                                                                    |
| 6    | Desktop and docs   | S14, S15    | Electron app; documentation site                                                                                                 |
| 7    | Harden             | –           | Wider WCAG 2.2 fixtures, release readiness, final benchmark                                                                      |

Every wave must improve or hold recall against the S01 axe-only baseline, and hold precision of `violation` at or above 0.95.

### Continuous checks (2026-12)

Find issues while people work, not only when someone remembers to run a scan. Self-hosted only: no SaaS and no default call to anyone else's server.

- [x] Compare runs: `clear-a11y diff` and `diffScans` (new, fixed, recurring).
- [x] Watch mode for localhost development (`clear-a11y watch`).
- [x] Scheduled discovery scans on the self-hosted server, with run history, diffs and webhooks.
- [x] Remote MCP endpoint on the self-hosted server.
- [x] Browser-level SSRF guard for redirects and every request during a scan.

### After v0.1: assistive-technology depth

Testing the way people who use voice control, screen readers and keyboards actually work, deterministic first. Progress and benchmark deltas per phase are in [PROGRESS.md](PROGRESS.md).

- [x] Overlapping rules across engines report one finding (ADR 0005); fixes the `label-in-name` double report with axe-core 4.14.
- [x] Voice control engine (`engine-voice`) and a voice-control persona (ADR 0009).
- [x] Offline virtual screen reader layer in `engine-at` (reading order, headings, landmarks, announcements).
- [x] APG keyboard contracts for slider, radio group and tree (ADR 0014).
- [x] Optional: real screen reader confirmation (VoiceOver, NVDA) in an opt-in workflow (ADR 0015).

### Since v0.1

- Shipped: accessibility knowledge tied to findings. Coding agents (MCP) and the CLI (`clear-a11y explain`) can explain any rule or WCAG 2.2 criterion, give code-level fix guidance for a specific finding with a correct-pattern example, and give the re-scan that verifies the fix. Answers come from our own rule docs, link to the W3C and APG text, and never claim conformance ([ADR 0008](adr/0008-finding-linked-knowledge.md)).
- Shipped: opt-in run analytics to your own server (`analytics.endpoint`, `POST /runs`, `GET /runs/summary`; [ADR 0004](adr/0004-run-analytics.md)), so accessibility teams can see scans ran before handoff and which rules recur.
- Shipped: run analytics v2 ([ADR 0026](adr/0026-run-analytics-v2.md)). Every entry point reports (CLI scan, retest, watch and fix, the GitHub Action, the Playwright reporter, scheduled scans and desktop reviews) with its source and coverage scope, plus opt-in salted page hashes. The server works out each finding's lifecycle (fixed, reopened, time to fix) and a weekly trend (`GET /runs/lifecycle`), exports runs and findings as CSV or JSON, deletes runs on demand and prunes them with `CLEAR_A11Y_ANALYTICS_RETENTION_DAYS`. `clear-a11y analytics` writes an accessible HTML dashboard.
- Shipped: run events from the Chrome extension's Local mode and the MCP server ([ADR 0031](adr/0031-extension-and-mcp-run-events.md)). MCP runs move the finding lifecycle; extension runs are counted but never mark a finding fixed.
- Shipped: a local scan index and coverage map ([RFC 0002](rfcs/0002-scan-index-and-coverage.md)). Every entry point except the GitHub Action adds one line per saved scan to `.clear-a11y/index.jsonl`; `clear-a11y history` lists and prunes it, and `clear-a11y coverage <site>` marks each page view of a site covered, partial, stale or not scanned. Next: team coverage on the server from salted page hashes, which needs its own ADR.
- Next: curated fix guidance (with code) for the most common axe-core rules, which today link to Deque University.

### v0.2: Real-world calibration

- [x] External baseline: the GDS accessibility tool audit, W3C BAD and W3C ACT Rules test cases, scored against their own issue lists (`bench:run -- --suite=external`, [gap report](benchmark-external.md), [ADR 0024](adr/0024-external-benchmark.md)).
- [x] Score against your own sanitized audit: `clear-a11y bench import-audit` ([guide](audit-import.md)).
- Close the top gaps from the external report, each proven with a seeded fixture first: language of content vs `lang` (3.1.1, 3.1.2), use of color (1.4.1), the keyboard-trap and text-resize false positives, page-level criteria on realistic sites (2.4.1, 3.2.1, 3.3.2), and an external run with a configured AI provider for the judgment criteria.
- Seed fixtures from sanitized real audit reports.
- Use needs-review answers from the desktop app and guided review verdicts (`calibration.json`) as calibration data for tier thresholds.
- **Shipped:** guided review (`clear-a11y review`, `@clear-a11y/review`): a tester confirms or rejects findings on the live page, logs missed issues and exports an audit report; the desktop app starts the same review with **Review live**. Next: reading calibration data back to tune tiers, and measuring time per item with real testers.
- Recorded flows (login, checkout) in the crawler.

### v0.2: Auditor workflow

Review content the way a human auditor does, and make retests nearly free.

- [x] **Retest against a previous report** (`clear-a11y retest`, `scan --previous`, MCP `retest`): six statuses, element relocation, fix checks for the recommended fix, a "Since your last report" section. No AI, no database. [ADR 0016](adr/0016-retest-status-model.md), [guide](retest.md).
- [x] **Holistic image review** (`ai/alt-text-set`): one AI request per page reads all content images together (alt, file name, size, link or button, caption, nearby text, reading order, crops) and flags repeated alts, alts that miss the purpose, should-be-decorative and meaningful-but-decorative images, and sequences that can't be followed. Images judged fine are recorded as "checked: sufficient". [ADR 0017](adr/0017-ai-set-judges.md), [rule](rules/ai/alt-text-set.md).
- [x] **ARIA and message communication review** (`ai/aria-communication`): one AI request per page reviews suspicious ARIA labels, descriptions and status, alert and live region messages (including those heard after pressing buttons and submitting forms) against three questions: does it communicate, is it right for this control or state, does it help the user follow the process. [ADR 0018](adr/0018-engine-observations.md), [rule](rules/ai/aria-communication.md).
- [x] **Optional AI recommendations** (`ai.recommend`, `--recommend`): suggested alt text, labels and messages on failing elements, one per image in a set, written to work together. Marked as AI-generated in JSON, SARIF, HTML and text; never changes a tier. [ADR 0020](adr/0020-ai-recommendations.md).
- [x] **Ticket export** (`clear-a11y issues`): file findings in Jira Cloud, Azure DevOps, GitHub Issues or a CSV file with evidence, fix guidance and the retest command; no duplicates; close tickets a retest proves fixed. Dry run by default. [ADR 0022](adr/0022-ticket-export.md), [guide](tickets.md).
- [x] **Fix pull requests verified by retest**: your agent or model drafts the patch, retest proves it, a person approves. `clear-a11y fix` writes verified `.patch` files or draft pull requests labeled `ai-suggested`; `fix_context` gives a coding agent the same context with no AI. [ADR 0025](adr/0025-fix-pull-requests.md), [guide](fixes.md).

### v0.2: Where teams already test

Meet teams in the tools and documents they already have.

- [x] **Playwright fixture** (`@clear-a11y/playwright`): an `a11y` fixture, automatic scans after each navigation or at the end of each test, `toHaveNoA11yViolations()`, tests that fail on new violations (tier and baseline configurable), and a reporter that merges every test's findings into JSON, SARIF and HTML. Read-only engines scan the test's page in place, with its login and state; interactive engines are opt-in and run on a new tab in the same context. [ADR 0021](adr/0021-playwright-fixture.md), [guide](playwright.md).
- [x] **PDF checks with veraPDF** (`engines.pdf`, opt-in): PDFs linked from scanned pages and PDFs in repos, validated against PDF/UA-1 and mapped to WCAG where the mapping is sound, with a PDF benchmark layer. [ADR 0023](adr/0023-pdf-checks-verapdf.md), [guide](pdf.md). Next: veraPDF's WCAG profile once it is stable and bundled, PDF/UA-2, page numbers for tag-tree findings, and AI review of PDF alt text and reading order.
- [x] **Chrome extension and local bridge** (`apps/extension`, `@clear-a11y/bridge`): audit the tab you are looking at, signed in and in any state. Solo mode runs axe-core in the page; Local mode pairs with `clear-a11y connect` and runs every engine, with interactive engines in an isolated copy of your session. Saved scans work with `review`, `retest`, `issues` and `fix`. [ADR 0027](adr/0027-chrome-extension.md), [guide](extension.md).
- [ ] Extension Team mode: connect to the self-hosted server with per-user identity.
- [x] Extension bridge challenge-response: after pairing the session token never crosses the socket; on each reconnect the bridge proves it holds the token before the extension does, so a program squatting on the port can neither collect the token nor pass as the bridge ([ADR 0027](adr/0027-chrome-extension.md), bridge protocol 2).
- [ ] Guided review inside the extension.
- [ ] Flow recording in the extension into Playwright tests and scheduled scans.
- [x] Extension bridge hardening: the relay forwards only an allow-list of CDP methods, the user's live tab gets no evidence screenshots, the relay reports the real Chrome version, an expired pairing code is replaced at once, and a connection that never pairs is closed after 5 minutes ([ADR 0027](adr/0027-chrome-extension.md)).
- [ ] Chrome Web Store listing: work through the listing checklist in [ADR 0027](adr/0027-chrome-extension.md) first (an optional `debugger` permission, the store build's extension ID).
- [ ] Cypress adapter: the same fixture, matcher and merged report for Cypress suites.

### Native apps (2026-12)

Scan iOS and Android apps the way we scan the web: capture each screen through Appium, then check the captures.

- [x] **Decision records and guide**: [RFC 0001](rfcs/0001-native-app-scanning.md), [ADR 0028](adr/0028-native-app-scanning.md), [slice S17](slices/S17-native-apps.md) and the [native apps guide](native.md).
- [x] **Contract and foundation** (`@clear-a11y/device`, `@clear-a11y/engine-native`, `@clear-a11y/native-testing`): one normalized accessibility tree for Android and iOS, a plain-data screen capture, the `native` config section and the `native` benchmark layer.
- [x] **Native checks**: labels, roles, reading order, target size, contrast, text scaling, orientation, keyboard walk (Android) and the iOS platform audit; an AI judge for label quality; React Native `testID` source mapping.
- [x] **Entry points**: `clear-a11y scan app://<appId>`, MCP `scan_app`, server and desktop app targets, and test-runner adapters (WebdriverIO and a runner-neutral API). Desktop app targets still need a platform setting; until then, scan apps with the CLI.
- [x] **Fixture app, recordings and benchmark**: an Expo app with seeded barriers, committed recordings so the native benchmark layer runs with no device, and live emulator and simulator jobs in CI.
- Deferred until 1.0 or a real app team asks ([decision](decisions/2027-01-01-native-maintenance-hold.md)): Android's Accessibility Test Framework through instrumentation, iOS keyboard walks (Full Keyboard Access), Flutter semantics. Until then native scanning is kept at maintenance level: bug fixes, CI green and recordings kept current.

### v0.3: Depth

- More APG widget contracts (treegrid, carousel, feed).
- NVDA on Windows runners: give the page OS keyboard focus reliably before reading (VoiceOver works; see the engine-at README).
- Source mapping for Vue, Svelte and Angular runtime findings.

### v1.0: Stable API

- Finding schema frozen under semver.
- Published benchmark against human audits with a reproducible method.
- Independent versioning reconsidered once packages stabilize.

## Non-goals

- A hosted SaaS. Self-hosting must always be first-class.
- Features that run on a consumer chat subscription login.
- Replacing human audits. We aim to make them faster and catch regressions between them.
