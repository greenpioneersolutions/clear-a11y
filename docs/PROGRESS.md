# Clear A11Y bootstrap progress

## Run summary (2026-11-01)

**Status: all waves complete (0–7). Nothing is marked BLOCKED.** One item is skipped by the offline policy (Electron smoke test, see below). `main` is green: `run-many -t lint typecheck test build e2e`, `sync:check`, `format:check`, `nx release 0.1.0 --dry-run --first-release --yes`, every `test-integration` suite (17 projects, including the self-scans of the HTML report, docs site and desktop UI) and `bench:run`.

### What was built

- Nx monorepo (pnpm workspaces + TS project references, ESM, strict TS, catalog), 24 projects, every one tagged; module boundaries enforced by lint; local generators for engines, rules and fixtures.
- Deterministic engines: static (axe-core), keyboard, states, visual, at, widgets; 58 registered rules plus axe-core's WCAG rules, the repo lint rule map and 7 AI judges. ADR 0003 pass records resolve needs-review findings that another deterministic engine verified.
- AI (off by default): BYO providers (Anthropic, OpenAI, Azure, Ollama; Bedrock/Vertex config-only), 7 judges with versioned prompts and prompt-injection hardening, keyboard-only and screen-reader persona agents.
- Repo scanning: jsx-a11y / vuejs-accessibility lint without running repo code, Storybook story scanning, opt-in `--boot` dev server, runtime-to-source mapping.
- Shells: CLI (`clear-a11y scan|bench|report`), MCP server + SKILL.md, GitHub Action, NestJS server with SQLite/BullMQ queue and Dockerfile, Electron desktop app, Astro Starlight docs site with generated references.
- Reports: canonical JSON, SARIF 2.1.0, self-contained accessible HTML.
- Open-source skeleton, CI (affected checks, integration, bench summary), CodeQL, dogfood, docs and release workflows (npm provenance, CI only).

### Benchmark (final, seeded fixtures)

|                                                                         | Recall             | Precision of `violation` | Noise on correct pages |
| ----------------------------------------------------------------------- | ------------------ | ------------------------ | ---------------------- |
| axe-core only, S01 (22 issues)                                          | 0.273 (6/22)       | 1.000 (8/8)              | 1                      |
| axe-core only, final fixture set (113 issues, all 55 WCAG 2.2 A/AA SCs) | 0.142 (16/113)     | 1.000 (14/14)            | 1                      |
| **Clear A11Y, final (no AI provider)**                                  | **0.858 (97/113)** | **1.000 (72/72)**        | **0 of 120 pages**     |
| Repo layer (React, Vue, Storybook samples)                              | 1.000 (20/20)      | 1.000 (7/7)              | 0                      |

By layer (final): at 31/31, keyboard 16/16, states 8/8, widgets 11/11, visual 18/20, static 8/9, persona 3/9, ai 2/9. Missed: 1.3.1 (table with bold-cell headers), 1.3.2 (reading order), 2.3.1 (flashes), judgment-only SCs needing a model (1.1.1 and 2.4.4 on the prompt-injection page, 1.3.3, 1.4.5, 2.4.6, 3.1.2, 3.3.3) and multi-page SCs needing persona tasks (2.4.5, 3.2.3, 3.2.4, 3.2.6, 3.3.4, 3.3.7). Reports: `bench-results/final.md`, `bench-results/axe-only/final-axe-only.md`, per-wave files `bench-results/wave*.md`.

**Caveat:** fixtures were written alongside the engines that detect them. These numbers show the engines catch the barriers we designed; they are not yet recall against human audits, and the 80% target is not yet proven.

### Skipped / blocked and why

- **Electron smoke test and packaging:** skipped. The Electron binary downloads from GitHub releases, which the bootstrap's network policy (package registries only) forbids. `pnpm nx run desktop:fetch-electron` enables it (users, CI).
- **Bedrock and Vertex providers:** config validation only; they need AWS SigV4 / Google auth.
- **Real Redis for BullMQ:** tests skip unless `REDIS_URL` is set (contract tests run against a fake).
- **Docker image:** Dockerfile and `docker-build` target exist; the image was not built offline.

### Open TODO placeholders

- `CODE_OF_CONDUCT.md`: contact `TODO-maintainer-email`; text written from memory, diff against the official Contributor Covenant 2.1.
- `.github/CODEOWNERS`: `@TODO-*` handles; `GOVERNANCE.md` maintainers table.
- Repo settings before the first release: `npm` environment with `NPM_TOKEN` and reviewers, GitHub Pages enabled, Actions allowed to push to protected `main`.
- `v0.1.0` is tagged in git with every public package at 0.1.0, but nothing is on npm yet. The first npm publish is the Release workflow with **Publish only** ticked (see `docs/release.md`).

### Top 5 next steps before announcing publicly

1. **Measure against real audits.** Done for public sources (the external baseline below: 62.8% recall on GDS, W3C BAD and W3C ACT Rules pages). Still to do: score against sanitized human audit reports with `clear-a11y bench import-audit`, and only then talk about the 80% target.
2. **Run the CI-only paths once with network:** Electron smoke test + packaging, Docker image build, BullMQ against real Redis, the release workflow in dry-run mode, and the docs Pages deploy.
3. **Close the deterministic gaps:** a reading-order vs visual-order check (1.3.2), a header-row heuristic for tables axe treats as layout (1.3.1), a flash detector (2.3.1), and persona tasks for the multi-page fixture sets.
4. **Validate the AI layer with a real provider** (opt-in, recorded) to measure judge precision on the ai/ fixtures, keeping AI findings capped at `likely`.
5. **Finish the community setup:** maintainers, CODEOWNERS, contact email, verified Code of Conduct text, and the reports showing `resolved` (pass-record) items.

### Shipped since v0.1

- **Knowledge tied to findings** ([ADR 0008](adr/0008-finding-linked-knowledge.md)): new `@clear-a11y/knowledge` package (index generated at build time from `docs/rules/`, rule metadata, the repo lint map, the axe-core rule list, the widget keyboard contracts and `bench-results/latest.json`, with drift checks); MCP tools `fix_guidance`, `explain_rule`, `lookup_wcag`, `aria_pattern`, `list_rules` and resources `clear-a11y://rules/{ruleId}`, `clear-a11y://wcag/{sc}`; CLI `clear-a11y explain`; SKILL.md loop scan → fix_guidance → fix → re-scan. No detection change: benchmark unchanged.

## After v0.1: voice control, screen reader and keyboard depth (2026-12)

Goal: deepen testing for people who use voice control, screen readers and keyboards, deterministic first, measured with the benchmark. One PR per phase, each merged on a green `main` before the next.

| Phase                               | Precision (violation) | Recall (overall) | Findings (v / l / nr) | Noise | Notes                                                                                                                                                                                                                                                                |
| ----------------------------------- | --------------------- | ---------------- | --------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Before (main at 6d2a244)            | 1.000 (72/72)         | 0.858 (97/113)   | 168 (72 / 66 / 30)    | 0     | Same as the v0.1 final run.                                                                                                                                                                                                                                          |
| A: label-in-name double report      | 1.000 (72/72)         | 0.858 (97/113)   | 167 (72 / 65 / 30)    | 0     | axe-core 4.14 runs `label-content-name-mismatch` by default; it and `at/label-in-name` now merge into one finding (ADR 0005).                                                                                                                                        |
| B: voice control engine and persona | 1.000 (72/72)         | 0.866 (103/119)  | 177 (72 / 73 / 32)    | 0     | New `engine-voice` (5 rules, voice layer 5/5) and a voice-control persona (persona 4/10). 6 new expected issues; voice findings that repeat `at/role-missing` or the label-in-name group merge into one.                                                             |
| C: virtual screen reader            | 1.000 (72/72)         | 0.881 (111/126)  | 186 (72 / 75 / 39)    | 0     | Virtual screen reader in `engine-at` (5 rules; at layer 38/38). 7 new expected issues; `at/reading-order` also finds the CSS-reordered steps on the 1.3.2 page that no layer found before (visual 19/20). The screen-reader persona hears live-region announcements. |
| D: keyboard widget contracts        | 1.000 (75/75)         | 0.884 (114/129)  | 189 (75 / 75 / 39)    | 0     | APG contracts for slider, radio group and tree view in `engine-widgets` (widgets layer 14/14, 2.1.1 13/13). 3 new expected issues, each found as a `violation` by a measured key press.                                                                              |
| E: real screen reader confirmation  | 1.000 (75/75)         | 0.884 (114/129)  | 189 (75 / 75 / 39)    | 0     | No change by design: a real reader (VoiceOver or NVDA through Guidepup) is off by default and can only raise confidence on existing findings. It runs in the opt-in `screen-reader.yml` workflow, never in `ci.yml` (ADR 0015).                                      |

- [x] A: label-in-name double report (`bench-results/phase-a-label-in-name.md`)
- [x] B: voice control engine and voice persona (`bench-results/phase-b-voice.md`)
- [x] C: virtual screen reader layer (`bench-results/phase-c-virtual-screen-reader.md`)
- [x] D: keyboard widget contracts (slider, radio group, tree) (`bench-results/phase-d-widgets.md`)
- [x] E (optional): real screen reader confirmation (`bench-results/phase-e-screen-reader.md`)

## After v0.1: auditor workflow (2026-12)

Four parts, one PR each, in this order (retest first: it needs no AI).

- [x] **D. Retest against a previous report.** `clear-a11y retest <report.json>`, `scan --previous`, `--review <export>`, MCP `retest`. Six statuses (ADR 0016), relocation by selector, source, role and name, then text; fix checks for `keyboard/click-not-focusable`; "Since your last report" in HTML, text and Markdown; SARIF `baselineState`. Fixtures `fixtures/site/retest/` (before, after, ok). Benchmark: recall 0.868 (112/129), `violation` precision 1.000 (73/73), noise 0.
- [x] **A. Holistic image review** (`ai/alt-text-set`). A page-level judge reviews all meaningful images together (repeated alts, accurate but off-purpose alts, decorative vs meaningful, unfollowable sequences), with per-image findings at `likely` or `needs-review` and "checked: sufficient" records (ADR 0017). `bench --ai=mock` measures the AI layer offline. Fixtures `fixtures/site/ai/image-set-*.html`. Benchmark: no AI 0.855 (124/145), noise 0; mock provider 0.903 (131/145), AI 10/15; `violation` precision 1.000 (76/76) both.
- [x] **B. ARIA and message communication review** (`ai/aria-communication`). One request per page reviews the names, descriptions and messages a screen reader user hears (vague or generic names, descriptions that point elsewhere, status messages that don't say what happened), using what the announcement recorder heard: engines share observations on the page context, and the runner runs engines that read observations last (ADR 0018). Findings `likely` or `needs-review`. Fixtures `fixtures/site/ai/aria-communication*.html`. Benchmark: no AI 0.828 (125/151), noise 0; mock provider 0.907 (137/151), AI 15/20; `violation` precision 1.000 (77/77) both.
- [x] **C. Recommendations toggle** (`ai.recommend`, `--recommend`). Off by default: judges are not asked for a suggestion and findings carry the verdict and a short reason. On: each failing element gets `evidence.data.recommendation`, marked AI-generated with provider and model in JSON, HTML, SARIF and text, and `fix` starts with "AI-generated suggestion". Never changes a tier (ADR 0020). Benchmark unchanged: no AI 0.828 (125/151), mock 0.907 (137/151), `violation` precision 1.000 (77/77).

## After v0.1: where teams already test (2026-12)

Two parts, one PR each, the first merged on a green `main` before the second starts.

- [x] **Playwright fixture** (`@clear-a11y/playwright`, ADR 0021). `scanLivePage` in the runner scans a page someone else is driving: read-only engines (`static`, `voice`, `ai`) in place, interactive engines opt-in on a new tab of the same context. Fixture (`a11y.scan`, `findings`, `settled`), `autoScan` (`off`, `navigation`, `end`), `toHaveNoA11yViolations()`, `failOn` by tier, `baseline`, and `@clear-a11y/playwright/reporter` merging findings by id into JSON, SARIF and HTML. `engine-static` now runs under a strict CSP without `bypassCSP`. Example: `fixtures/playwright-example` (sign-in flow, new tag `type:example`). Benchmark unchanged, as expected (the fixture adds no detection): recall 0.828 (125/151), `violation` precision 1.000 (77/77), noise 0 on 138 correct-pattern pages. The example project is not benchmarked.
- [x] **PDF checks with veraPDF** (`@clear-a11y/engine-pdf`, ADR 0023). Opt-in (`engines.pdf`), read-only: PDFs linked from scanned pages (same origin, downloaded through the page's browser context and so the egress guard) and PDFs in repo scans, validated with the veraPDF CLI's PDF/UA-1 profile (`pdf.profile` for the experimental WCAG 2.2 machine profile; the CLI bundles no WCAG profile). 14 grouped rules mapped to WCAG only where W3C's PDF techniques support it; `pdf/figure-alt` is the only `violation`. Without veraPDF: one line, no findings, never a failed scan. Findings are reported on the PDF (`page N` or `document`), and checked PDFs are listed as scanned pages (`Engine.takeDocuments`). Self-made fixture PDFs (`fixtures/scripts/build-pdfs.mjs`), PDF benchmark layer and a CI `pdf` job with Java and veraPDF. Benchmark: site numbers unchanged, recall 0.828 (125/151), `violation` precision 1.000 (77/77), noise 0 on 140 correct-pattern pages (2 new PDF link pages); PDF layer (veraPDF 1.30.4) recall 1.000 (8/8), `violation` precision 1.000 (1/1), noise 0 on the accessible PDF.
- [x] **Chrome extension and local bridge** (`apps/extension`, `@clear-a11y/bridge`, ADR 0027). A Chrome side panel audits the tab you are looking at, signed in and in any state. Solo mode runs axe-core in the page; Local mode pairs (8-character code) with `clear-a11y connect`, which runs every engine through the bridge, interactive engines in an isolated copy of the tab's session. Saved scans land in `.clear-a11y/extension/` and work with `review`, `retest`, `issues` and `fix`. No detection change, so the benchmark is unchanged.

## After v0.1: native apps (2026-12)

- [x] **Native app scanning** (RFC 0001, ADR 0028, slice S17). `clear-a11y scan app://<appId>` drives an Android or iOS app through Appium 3 (plain W3C WebDriver HTTP, no webdriverio dependency) screen by screen (`--screen <deep link>`), captures each screen (page source normalized to `NativeNode`, screenshots, text size 200%, landscape, an optional Tab walk on Android, the iOS Xcode audit, opt-in TalkBack speech) and runs the pure `engine-native` on the capture. New packages: `@clear-a11y/device` (sessions, capture, recordings), `@clear-a11y/engine-native` (14 rules), `@clear-a11y/native-testing` (`createNativeA11y` and a WebdriverIO service). Also: `ai/native-label-quality` (never `violation`), React Native lint rules and `testID` source mapping in `@clear-a11y/repo`, `scan_app` in MCP, app scans in the server queue (off unless `allowAppScans`), the desktop app (app targets there still need a platform setting) and reports. Findings use `app://<appId>/<screen>` URLs; the Finding schema is unchanged.
- [x] **Fixture app and benchmark.** An Expo app in `fixtures/native/app` with 10 barrier screens and 3 correct-pattern screens, expected findings in `fixtures/expected-native/`, and real recordings in `fixtures/native/recorded/` (Android 15 emulator with the keyboard walk; iOS 27.2 simulator with the Xcode audit). The benchmark scores them offline as a separate native layer: Android recall 1.000 (12/12), iOS recall 1.000 (8/8), `violation` precision 1.000 (1/1) on each, noise 0 on the correct-pattern screens. Site, repo and PDF numbers are unchanged. CI's `native.yml` builds the app and runs a live scan on an Android emulator and an iOS simulator.
- Found only on real devices and fixed before recording: the scan captured the launch screen because a deep link sent at cold start was lost (the session now waits for app content and for the screen to change); Android focuses the first control when a screen opens out of touch mode, so the keyboard walk now records it as stop 0; a walk on a screen with one control pressed Tab 60 times (it now ends after 6 presses in a row on the same node); iOS 27 lists each text twice (labeled copies are merged); React Native reports `accessibilityRole="link"` as a plain `android.view.View`, so missing-role asks for review there instead of reporting `likely`.

---

This file is the run's memory. Resume from the first unticked task. Do not redo ticked work.

Status legend: `[ ]` todo, `[x]` done, `[~]` in progress, `BLOCKED` = failed 3 times (see notes).

## After v0.1: external proof (2026-12)

- [x] **External benchmark** ([ADR 0024](adr/0024-external-benchmark.md)). GDS accessibility tool audit, W3C BAD and W3C ACT Rules test cases vendored in `fixtures/external/` with licenses and NOTICE entries; expected findings from each source's own issue list in `fixtures/expected/external/`; `bench:run -- --suite=external` (offline). First run, no engine tuned: recall 0.628 (268/427; ACT 0.728, GDS 0.524, BAD 0.370), `violation` precision 0.963 (444/461; GDS 0.904, below target), noise on 59 of 340 passing pages. axe-core layer alone: 0.520 (222/427). Gap report: [benchmark-external.md](benchmark-external.md); results `bench-results/external/`.
- [x] **Audit import.** `clear-a11y bench import-audit <file.csv|json>` scores a sanitized human audit locally, with a mapping file for issues without a selector ([guide](audit-import.md)).
- Seeded benchmark unchanged by this work (on current `main`): recall 0.828 (125/151), `violation` precision 1.000 (77/77), noise 0.
- [x] **False `violation`s from the external run** ([decision](decisions/2026-12-07-false-violations-found-by-the-external-benchmark.md)). `keyboard/keyboard-trap` presses exit keys the page advises (ACT 80af7b); `visual/text-resize-clipped` makes clean truncation `needs-review` and skips marquee text (ACT 59br37); `keyboard/focus-not-visible` makes an unchanged iframe box `needs-review`. External `violation` precision 0.963 → 0.978 (444/454; ACT 0.979, GDS 0.934), recall unchanged at 0.628. Seeded: recall 0.828 (125/151) → 0.830 (127/153), `violation` precision 1.000 (78/78), noise 0; `fixtures/site/visual/text-resize-clipped.html` (an ellipsis button) is now `needs-review` instead of `violation`.

## Benchmark progression

| Wave                                               | Precision (violation) | Recall (overall)                      | Notes                                                                                                                                                                                                                                                                |
| -------------------------------------------------- | --------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S01 baseline (axe only)                            | 1.000 (8/8)           | 0.273 (6/22)                          | static 4/4, visual 2/4, all other layers 0. 1 needs-review on visual/ok (gradient contrast).                                                                                                                                                                         |
| W2 + S02 keyboard                                  | 1.000 (15/15)         | 0.500 (15/30)                         | keyboard 9/14; original 22 issues: 10/22. Modal issues wait for S03.                                                                                                                                                                                                 |
| W2 + S03 states                                    | 1.000 (24/24)         | 0.750 (27/36)                         | states 7/7; dialog states now feed keyboard checks; noise 1 (axe gradient needs-review).                                                                                                                                                                             |
| W2 + S04 visual                                    | 1.000 (39/39)         | 0.851 (40/47)                         | visual 15/15 + 4 new; cross-slice FPs fixed at merge (65% -> 100%); noise 6 (axe contrast needs-review).                                                                                                                                                             |
| **Wave 2 final** (+ S05 at/widgets)                | 1.000 (63/63)         | 0.970 (65/67)                         | static/keyboard/states/visual/at/widgets 100%; ai 0/2 (wave 3). Seeded, self-authored fixtures: not yet a human-audit number.                                                                                                                                        |
| W3 + S06 reporter (+ strict-CSP fixture)           | 1.000 (64/64)         | 0.971 (66/68)                         | unchanged detection; bypassCSP regression page added.                                                                                                                                                                                                                |
| **Wave 3 final** (+ S07 ai)                        | 1.000 (64/64)         | 0.973 (72/74)                         | provider none; 2 deterministic ai-layer rules in engine-at; misses = 2 judgment calls on ai/prompt-injection (need a real model).                                                                                                                                    |
| W4 + S09 repo static + S08 personas                | 1.000 (65/65)         | 0.974 (75/77)                         | persona 3/3; repo layer (separate): recall 14/14, violation precision 4/4.                                                                                                                                                                                           |
| **Wave 4 final** (+ S10 repo runtime)              | 1.000 (65/65)         | 0.974 (75/77)                         | repo layer: 20/20 recall, 7/7 precision, 0 noise (storybook-sample stand-in).                                                                                                                                                                                        |
| **Wave 5 final** (action, queue/server, mcp)       | 1.000 (65/65)         | 0.974 (75/77)                         | shells only, numbers unchanged.                                                                                                                                                                                                                                      |
| **Wave 6 final** (desktop, docs)                   | 1.000 (65/65)         | 0.974 (75/77)                         | +3 correct-pattern pages from docs dogfood FPs (all silent); noise 6.                                                                                                                                                                                                |
| W7a hardening                                      | 1.000 (65/65)         | 0.974 (75/77)                         | noise 0 (10 needs-review resolved by pass records); 139 pages.                                                                                                                                                                                                       |
| W7c-2 behaviour (3.2.1, 3.2.2, 2.2.2, 1.3.4)       | 1.000 (69/69)         | 0.976 (81/83)                         | 4 new rules, noise 0; bench now ~9 min; found + fixed a real 3.2.2 bug in the desktop UI.                                                                                                                                                                            |
| **Wave 7 final** (+ W7c-1: all 55 A/AA SCs)        | 1.000 (72/72)         | 0.858 (97/113)                        | recall drops by design (judgment-only and multi-page SCs now expected); 225 pages, noise 0; axe-only on same set: 0.142 (16/113).                                                                                                                                    |
| D retest (`fixtures/site/retest/`)                 | 1.000 (76/76)         | 0.885 (123/139)                       | Before: 0.884 (114/129) on `main` with the keyboard widget contracts. +3 pages, +10 expected issues, 9 found; miss = `retest/after.html` #notify (focusable but Enter/Space do nothing: only the retest fix check catches it). Noise 0 on 136 correct-pattern pages. |
| A alt-text-set (no AI provider)                    | 1.000 (76/76)         | 0.855 (124/145)                       | Before: 0.885 (123/139). +5 pages, +6 expected issues that need a model; 1 of them (icons whose alt repeats the adjacent text) is also caught by the virtual screen reader's `at/announcement-redundant`. Noise 0 on 137 correct-pattern pages.                      |
| A alt-text-set, `--ai=mock`                        | 1.000 (76/76)         | 0.903 (131/145)                       | Before (main, mock): 0.899 (125/139), AI 4/9. After: AI 10/15, all 6 new found. Noise 2, both there before (`ai/focus-order` on two keyboard -ok pages).                                                                                                             |
| B aria-communication (no AI provider)              | 1.000 (77/77)         | 0.828 (125/151)                       | Before: 0.855 (124/145). +2 pages, +6 expected issues: 5 need a model; 1 (visible "Continue", name "Submit form", 2.5.3) is caught without AI, as a `violation`, by axe-core's `label-content-name-mismatch`. Noise 0 on 138 correct-pattern pages.                  |
| B aria-communication, `--ai=mock`                  | 1.000 (77/77)         | 0.907 (137/151)                       | Before (A, mock): 0.903 (131/145), AI 10/15. After: AI 15/20, all 5 new found. Noise 2, both there before (`ai/focus-order` on two keyboard -ok pages).                                                                                                              |
| C recommendations (no AI provider and `--ai=mock`) | 1.000 (77/77)         | 0.828 (125/151); mock 0.907 (137/151) | Same as B: suggestions change what a finding says, not what is detected or its tier. The bench runs with `ai.recommend` off (the default). Noise 0 (no AI) and 2 (mock, both there before).                                                                          |

## Wave 0: Plan (serial)

- [x] W0 ROADMAP, ADR 0001 architecture, ADR 0002 Nx workspace, slice files S00–S15

## Wave 1: Foundation (serial)

- [x] S00a Workspace (pnpm + TS project refs, ESM, catalog, Nx plugins, ESLint boundaries, Prettier, named inputs, nx release dry-run)
- [x] S00b Workspace plugin (engine, rule, fixture generators + tests)
- [x] S00c Core, test-utils, fixtures, bench
- [x] S00d Open-source skeleton (root files, .github, ci.yml, codeql.yml, AGENTS.md commands)
- [x] S01 First scan (browser, crawler, engine-static, reporter JSON, runner, cli scan/bench, axe-only baseline)

## Wave 2: Behavioral engines (parallel)

- [x] S02 engines/keyboard (merged; 10 rules; bench recall 0.500 = 15/30, precision 1.000 = 15/15)
- [x] S03 engines/states (merged; state explorer + runner replay; bench with S02: recall 0.750 = 27/36, precision 1.000 = 24/24)
- [x] S04 engines/visual (merged; 11 rules; with S02+S03: recall 0.851 = 40/47, precision 1.000 = 39/39)
- [x] S05 engines/at + engines/widgets (merged; 18 rules)
- [x] Wave 2 merge + bench (recall 0.970 = 65/67, precision 1.000 = 63/63, noise 6 needs-review)

## Wave 3: Reports and AI foundation (parallel)

- [x] S06 reporter SARIF + HTML (merged; dogfood: report.html scanned by every engine, zero findings)
- [x] S07 packages/ai providers + judges (merged; 7 judges, BYO providers, injection hardening; bedrock/vertex config-only)
- [x] Wave 3 merge + bench (recall 0.973 = 72/74, precision 1.000 = 64/64, noise 6 needs-review; AI recall not measured offline)

## Wave 4: Personas and repos (parallel)

- [x] S08 Persona agents (merged; keyboard-only + screen-reader personas, deterministic + AI planners; persona layer 3/3)
- [x] S09 packages/repo static layer (merged; repo bench recall 1.000 = 14/14, violation precision 1.000 = 4/4)
- [x] S10 Repo runtime layer (merged; Storybook stories + opt-in --boot dev server; repo layer 20/20)
- [x] Wave 4 merge + bench (site recall 0.974 = 75/77, precision 1.000 = 65/65; repo recall 1.000 = 20/20, precision 1.000 = 7/7)

## Wave 5: Shells (parallel)

- [x] S11 apps/action (merged; node24 esbuild bundle, changed files -> routes/stories/files, SARIF + job summary)
- [x] S12 packages/queue + apps/server (merged; memory + node:sqlite + BullMQ queues, NestJS API with SSRF guard, Dockerfile)
- [x] S13 apps/mcp (merged; 5 tools over stdio, SKILL.md, AI forced off, untrusted page text marked)
- [x] Wave 5 merge + bench (no detection change: site 0.974 / 1.000, repo 20/20 / 7/7)

## Wave 6: Desktop and docs site (parallel)

- [x] S14 apps/desktop (merged; renderer dogfood 0 findings; Electron smoke test SKIPPED offline: binary from GitHub releases; run desktop:fetch-electron)
- [x] S15 apps/docs (merged; Astro Starlight, generated rule/CLI/config references with drift checks, docs.yml, dogfood 0 findings)
- [x] Wave 6 merge + bench (site 0.974 / 1.000 on 136 pages; repo 20/20 / 7/7; 3 engine FPs fixed via docs dogfood)

## Wave 7: Harden and finish (serial)

- [x] W7a engine hardening (merged: ADR 0003 pass records, closed-details / re-render / 2.4.11 exception fixes, action via Storybook layer, ConfigSchema descriptions; noise 6 -> 0)
- [x] W7c fixture expansion across WCAG 2.2 A/AA (merged: 76 + 9 pages, 13 new rules; every A/AA SC has expected issues)

- [x] Retry BLOCKED tasks (none marked BLOCKED; Electron smoke test remains skipped by offline policy)
- [x] Expand fixtures across WCAG 2.2 A/AA; final bench vs S01 baseline (0.858 vs axe-only 0.142 on the same 113 issues)
- [x] Release readiness (merged: 16 public packages verified with pnpm pack; CLI published as `clear-a11y`; release.yml with provenance; action ships from `action-v0` branch; dogfood.yml; `nx release 0.1.0 --dry-run --first-release --yes` passes)
- [x] Final README
- [x] Repo hygiene pass (root clean; no build output, secrets or real-site screenshots tracked (only synthetic test keys in redaction tests and one generated texture); 24/24 projects tagged; graph acyclic (enforced by lint); 0 broken relative doc links; tmp/ ignored)
- [x] Final full checks + run summary at top of this file

## Continuous scans (2026-12)

Find issues while people work: compare runs, a localhost watch mode, scheduled discovery scans and a remote MCP endpoint on the self-hosted server. One pull request per phase, each merged on a green `main`.

- [x] A. Compare runs: `diffScans` in core (new, fixed, recurring, plus unverified for places not re-checked), `diffToText` in reporter, `clear-a11y diff` (ADR 0006). Also fixed the 1 px reflow overflow that failed Dogfood on `main`.
- [x] B. `clear-a11y watch`: re-scans only the localhost routes a source change affects (route map, Next.js, fallback routes) with one open browser and prints new and fixed findings; refuses non-loopback URLs; `--boot` starts the dev script (ADR 0007).
- [x] C. Scheduled discovery on the server: schedules in SQLite with UTC cron, a scheduler loop next to the worker, `crawl.sitemap` and `crawl.robots` in the crawler, run history with a diff per run, `GET /schedules/:id/latest-diff`, and webhooks for new violations behind `ALLOWED_WEBHOOKS` (ADR 0010).
- [x] D. Remote MCP at `/mcp` on the server: tools moved to `@clear-a11y/mcp-tools` and shared with the stdio server; Streamable HTTP (stateless), bearer token always, Origin allowlist, `ALLOWED_TARGETS` mandatory off the loopback, `scan_url`/`keyboard_walk`/`get_findings`/`get_report` only, no server paths, progress notifications (ADR 0011).
- [x] E. SSRF hardening: server scans run behind a browser egress guard (a local forwarding proxy) that checks every request, redirect hop, frame and socket and pins it to the checked address; pages that land outside the allowed targets are reported, not scanned (ADR 0012).

## After v0.1

- [x] Opt-in run analytics (ADR 0004): `analytics.endpoint` config (off by default, `DO_NOT_TRACK=1` respected), run event builder and sender in runner, `clear-a11y scan` sends one event per run, server `POST /runs` and `GET /runs/summary` on SQLite. No detection change, no benchmark delta.
- [x] Run analytics v2 (ADR 0026): event schema v2 in core (source, coverage scope, opt-in salted page hashes, retest/review/fix outcome blocks; v1 still accepted), finding lifecycle and weekly trend computed at read time, events from `retest`, `watch`, `fix`, the GitHub Action, the Playwright reporter (`analytics` option), server schedules (`schedules/<id>`) and desktop guided reviews (Settings → Run analytics); server `GET /runs/summary` filters and outcomes, `GET /runs/lifecycle`, `GET /runs/export` (CSV with formula guard, or JSON), `DELETE /runs` and `/runs/:runId`, `CLEAR_A11Y_ANALYTICS_RETENTION_DAYS`, automatic `analytics.db` migration; `clear-a11y analytics` writes `analytics.html` and `analytics.json`. No detection change, no benchmark delta.
- [x] Extension and MCP run events (ADR 0031): `extension` and `mcp` sources in core, `mcp` in the lifecycle sources; `clear-a11y connect` sends one event per Local-mode scan (always `partial`, never marks a finding fixed); the MCP server sends one per scan or retest tool run when started with `--config`; shared `scanNarrowing`/`scanScope` in runner. Old servers refuse the new sources, so upgrade the server first. No detection change, no benchmark delta.
- [x] Local scan index and coverage map (RFC 0002, #66, #67): `.clear-a11y/index.jsonl` written under a lock by the CLI (`scan`, `retest`, `watch`), the bridge, the MCP tools, the Playwright reporter and the desktop app (`<userData>/.clear-a11y/index.jsonl`, Settings → Record scans in the scan index); `clear-a11y history` and `history prune`; `clear-a11y coverage <site>` (sitemap + link discovery, `--urls`, `--no-discover`) writes `coverage.json` and `coverage.html`, which joins the dogfood scan. End-to-end acceptance test: scan, `history --json`, `coverage`, then an engine-narrowed scan shown as partial. No detection change, no benchmark delta.

## After v0.1: Guided review

- [x] `@clear-a11y/review` package: review session model (JSON, resumable), queue order, verdict layer (ADR 0019), calibration export, HTML report answer import, manual findings (engine `human`), audit report (HTML + JSON)
- [x] Live headed review: overlay via `addInitScript` + `exposeBinding` in a shadow root, state replay from the states engine, route guard on, focus path drawn on the page; overlay dogfood scan with zero findings
- [x] CLI `clear-a11y review <report.json | session | urls>`
- [x] Desktop "Review live" button: headed review window from the Review questions view, sessions per scan under `review/<scan id>/`, verdicts stored as calibration rows (new `verdict` column, migrated in place)
- [ ] Measure time per item with real testers (the scripted demo only proves the flow)

## Tickets and fixes (2026-12)

From finding to tracked to fixed. One pull request per task, each merged on a green `main`.

- [x] 1. Ticket export (ADR 0022): `@clear-a11y/tickets` and `clear-a11y issues <report|retest|diff>` file findings in GitHub Issues, Jira Cloud, Azure DevOps or a CSV file. Dry run by default (`--create` writes); credentials only from environment variables named in the `tickets` config; tracking keys (GitHub hidden marker + `clear-a11y` label, Jira label, Azure DevOps tag, CSV key) so nothing is filed twice; `--close-resolved` comments on and closes tickets a retest or diff marks fixed; tier filter, grouping per finding or per rule and page, routes for project, labels and assignee; screenshots attached in Jira and Azure DevOps after a path check. Tests: body building, escaping, dedup and mocked HTTP for all three trackers (no network). No detection change: benchmark unchanged.
- [x] 2. Fix pull requests verified by retest (ADR 0025): `@clear-a11y/fix` and `clear-a11y fix <report.json>` draft a patch per source location with the configured model (versioned prompts `fix-system.v1` and `fix-patch.v1`; repo text only in the delimited data block; instruction-like source is never sent), apply it in a scratch copy of the repo, run a deterministic patch guard (no URLs, scripts, imports, raw HTML, network, silenced checks or hidden semantics; at most 30 changed lines) and keep it only when retest says every finding there is resolved and no new `violation` or `likely` appears. Output: `.patch` files and `fix-summary.md`/`.json`, or draft pull requests labeled `ai-suggested` (`--pr`, GitHub REST, token from `fix.github.tokenEnv`; new branches only, never the default branch, no merge). Off by default (`fix.enabled`), 10 locations per run (at most 50). Without a model: `--context` and the local MCP tool `fix_context` return a fix context bundle (findings, guidance, correct-pattern code, numbered source, retest steps), no AI. Fixture repo `fixtures/repos/fix-sample` with both prompt-injection attacks; synthetic recorded answers include a patch that fails retest and one that adds a finding, and tests prove both are dropped. Fix success rate on `fix-sample` with the recorded answers: 50% of locations (4/8), 57.1% of drafted patches (4/7).

## Notes

- S01 baseline by layer: static 100% (4/4), visual 50% (2/4), ai 0/2, at 0/4, keyboard 0/6, states 0/1, widgets 0/1. Report: bench-results/s01-axe-baseline.md.
- Playwright pinned to 1.61.1 to match locally cached Chromium 1228 (see [`docs/decisions/2026-10-31-playwright-pinned-to-1-61-x.md`](decisions/2026-10-31-playwright-pinned-to-1-61-x.md)).
