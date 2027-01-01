# ADR 0035: Recorded flows: our own versioned JSON format

- Status: Accepted (2026-12-28, accepted by the maintainer)
- Date: 2026-12-22

## Context

Many real barriers sit behind a sign-in, a basket or a multi-step form. Today a scan reaches only the URLs you list and, with crawling on, the same-origin links it finds from them (`packages/crawler`). It can't fill in a form or press "Continue", so checkout, sign-up and account settings, which are the pages audits care most about, are out of reach (#119, part B; ROADMAP v0.2 "Recorded flows (login, checkout) in the crawler").

What exists already:

- **Signed-in scans.** `auth.storageState` in the config points at a Playwright storage-state file (cookies and localStorage of a signed-in session). The browser context starts from it. The Chrome extension's bridge writes a temporary copy of the tab's session for its interactive engines (ADR 0027).
- **Page states.** Every finding carries `page.state` (`"default"`, or a state id from the state explorer such as `dialog:open#settings`). The finding id is a hash of rule, selector, URL, state and viewport, so a finding keeps its id across runs while those stay the same.
- **Persona tasks** (`docs/personas.md`) try one task on one page and find where they get stuck. Their step hints already name controls by role and accessible name (`{ "role": "button", "name": "Pay now" }`).
- **Scans inside a team's own Playwright tests** (ADR 0021). That covers flows for teams that have good end-to-end tests. It doesn't help a tester or an accessibility team scanning a site whose tests they don't own.

We need a way to describe a journey ("sign in, add a book to the basket, check out") that a scan can replay, scanning the pages along the way. AGENTS.md sets the limits: repo and page content is untrusted data, never instructions; we scan only the targets the user listed; nothing may require a network service or a secret to build and test.

How a flow signs in without anyone committing a password is decided separately, in [ADR 0036](0036-flow-credentials.md).

## Decision

### 1. A flow is a small JSON file in our own versioned format

A flow file is plain JSON, conventionally named `*.flow.json`. It is data, not code: it lists steps, and the runner decides how to carry each one out.

```json
{
  "format": "clear-a11y-flow",
  "version": 1,
  "id": "checkout",
  "name": "Sign in, add a book to the basket and check out",
  "start": "https://shop.example.test/",
  "steps": [
    { "do": "go", "url": "/sign-in" },
    { "do": "scan", "state": "sign-in" },
    { "do": "type", "target": { "label": "Email" }, "value": "${env:CLEAR_A11Y_FLOW_SHOP_USER}" },
    {
      "do": "type",
      "target": { "label": "Password" },
      "value": "${secret:shop-password}"
    },
    { "do": "click", "target": { "role": "button", "name": "Sign in" } },
    { "do": "waitFor", "text": "Your account" },
    { "do": "go", "url": "/books/1" },
    { "do": "click", "target": { "role": "button", "name": "Add to basket" } },
    { "do": "waitFor", "url": "/basket" },
    { "do": "scan", "state": "basket" },
    { "do": "click", "target": { "role": "link", "name": "Check out" } },
    { "do": "select", "target": { "label": "Delivery" }, "option": "Standard" },
    { "do": "check", "target": { "label": "I accept the terms" } },
    { "do": "scan", "state": "review" }
  ]
}
```

**Top-level fields.** `format` (always `"clear-a11y-flow"`), `version` (an integer), `id` (letters, digits and dashes; unique within a run), `name` (plain words, shown in reports), `start` (the URL the flow opens first), `steps`. Optional: `viewports` (names from the config's `viewports`; the flow runs only at those, for flows whose controls differ on small screens), `restore` (`"replay"`, the default, or `"none"`; see section 4) and `startSignedOut` (see ADR 0036).

**Steps (version 1).**

| Step      | Fields                                      | What the runner does                                                                                    |
| --------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `go`      | `url`                                       | Loads the URL, resolved against `start` when relative, and waits for the page to settle as a scan does. |
| `click`   | `target`                                    | Clicks the target.                                                                                      |
| `type`    | `target`, `value`                           | Clears the field and types the value. Values and placeholders are decided in ADR 0036.                  |
| `select`  | `target`, `option`                          | Chooses an option of a `<select>` by its visible text or its value.                                     |
| `check`   | `target`, optional `checked` (default true) | Checks or unchecks a checkbox or radio button.                                                          |
| `press`   | `key`, optional `target`                    | Presses one key (`Enter`, `Escape`, `Tab`, `ArrowDown`...), on the target when given.                   |
| `waitFor` | one of `target`, `text`, `url`              | Waits until the target is visible, the text is visible, or the address contains `url`.                  |
| `scan`    | `state`                                     | Scans the page as it is now (section 4).                                                                |

Every step may also have `timeoutMs` (default 10,000, at most 60,000) and `note` (a comment for people, ignored by the runner).

**Targets.** A target names one element in one of four ways, in this order of preference:

- `{ "role": "button", "name": "Sign in" }`: ARIA role and accessible name, the same shape as persona step hints.
- `{ "label": "Email" }`: a form field by its label.
- `{ "text": "Your account" }`: an element by its visible text.
- `{ "css": "#email" }`: a CSS selector, for elements with no usable name.

Role, label and text matches are exact after trimming spaces and ignoring case. If a target matches no element, or more than one, the step fails (section 3). The docs recommend role and label targets: a flow that can find its controls by name is also checking that those controls have names, and it keeps working when class names change.

**Versioning.** The format is versioned as a whole. Any new step kind or field raises `version`. A reader refuses a file whose `format` it doesn't know or whose `version` is newer than it supports, with a message naming both, rather than skipping steps it doesn't understand. Older versions stay readable.

**Schema.** The schema is a Zod schema in `@clear-a11y/core` (`FlowSchema`, `parseFlow`), next to the config schema, with no browser dependency. A JSON Schema file generated from it ships with the package so editors can complete and check flow files. The user docs get a flow reference page generated from the schema, like the config reference.

### 2. Flow files are untrusted input

A flow file may come from a cloned repo, a teammate, an issue or an AI agent. We treat it the way we treat page content:

- **Validated before anything runs.** The whole file is parsed and checked against the schema first. Unknown fields are refused, not ignored. Limits: 256 KiB per file, 200 steps, 50 `scan` steps, labels and names up to 200 characters, `state` labels of letters, digits and dashes up to 40 characters.
- **No code.** There is no step that runs JavaScript, evaluates an expression, loads a script, uploads a file, downloads a file or changes browser settings. Templates are limited to the whole-value placeholders in ADR 0036.
- **Selectors only.** The runner builds every locator itself from the target's typed fields. A `css` value is always used as CSS, never as a Playwright selector string, so a flow can't reach Playwright's other selector engines or chain them (`>>`, `xpath=`, `internal:`).
- **Only web addresses.** `start` and `go` URLs must be `http:` or `https:`. `javascript:`, `data:`, `vbscript:`, `file:`, `blob:` and others are refused at validation.

### 3. Flows run only against the user's own target list

The allowed origins for a flow are the origins of the run's targets (the config's `targets` plus the URLs on the command line), plus any origins the user adds in their own config with `flows.allowOrigins`. That second list is for sign-in pages on another origin, such as a company's identity provider. A flow file can't add origins to it.

- `start`, every `go` URL and every page the flow lands on after a click, a key press or a redirect must be on an allowed origin. If a step lands anywhere else, the flow stops there, and the run records a scan error naming the step and the origin it reached. Nothing on that page is scanned or typed into.
- On the server and the remote MCP endpoint, the browser egress guard (ADR 0012) also applies, exactly as for any other scan.
- Pages the flow passes through load their third-party resources (fonts, scripts, images) as they do in any scan.

**When a step fails** (a target not found or ambiguous, a timeout, a disallowed origin), the flow stops at that step. Scan steps already done keep their findings. The run records a scan error (`ScanResult.errors`) with the flow id, the step number and the reason, and the run's coverage lists the remaining `scan` steps as not scanned, so a diff or retest doesn't count their earlier findings as fixed (ADR 0026). A failed step is never itself a finding: the tool can't tell a barrier from a stale flow.

### 4. Each `scan` step becomes a page state

At a `scan` step the runner runs the enabled engines on the live page, as it does for a listed URL, with:

- `page.url`: the page's address at that moment.
- `page.state`: `<flow id>/<state label>`, for example `checkout/basket`. States the state explorer opens from there are written `checkout/basket>dialog:open#terms`.
- `page.viewport`: as today. A flow runs once per configured viewport (or per viewport in its own `viewports` list), each run from the start in a fresh browser context.

Because the user writes both parts of the state, finding ids stay stable across runs as long as the flow keeps its id and labels. **The Finding schema doesn't change:** `page.state` is already a free string.

**Engines that reset the page.** Some engines reload the page to start from a clean state (for example the keyboard engine's load-time windows and the state explorer's reset). Reloading the address of step 7 of a checkout usually doesn't bring back step 7. So at a flow step the runner gives engines a `restore` function in the page context instead of letting them reload the URL. By default it replays the flow from the start up to that `scan` step in a fresh browser context, at most 3 times per `scan` step. A flow file can set `"restore": "none"` for journeys with side effects that must not be repeated; then engines skip the work that needs a reset and record it as `incomplete` (ADR 0026), so the report shows what wasn't checked. Engines that don't reset, which is most rules, are unaffected.

### 5. How flows are found and run

- **Only flows you name are run.** Flows are listed in the config (`"flows": { "files": ["flows/checkout.flow.json"] }`) or on the command line (`clear-a11y scan --flow flows/checkout.flow.json`). Nothing scans a folder for flow files and runs what it finds.
- **Where the code lives.** The schema and pure validation live in `@clear-a11y/core`. Step execution (finding targets, typing, waiting, checking origins) lives in `@clear-a11y/crawler` as `replayFlow`, which calls back at each `scan` step. `@clear-a11y/runner` orchestrates: it builds the allowed origins, replays each flow, runs engines at each `scan` step, provides `restore`, and adds flow results to the scan result. Engines don't know about flows; they see a `PageContext` with a state, as today.
- **Order and budget.** Flows run after the listed URLs and any crawl, and their time counts toward the run's `timeoutMs`. Flows don't start a crawl from the pages they reach.
- **Report.** `ScanResult` gets an optional `flows` list: per flow, its id and name, the steps run, where it stopped and why, and the state of each `scan` step. Typed values appear only as their placeholders (ADR 0036). The HTML report shows each flow as a list of steps, with the findings of each `scan` step under it.
- **Who can run them.** The CLI, scheduled scans and the desktop app first. What the MCP server, the server's API and the desktop app may do with credentials is in ADR 0036. The extension may later record flows; if it does, it writes this format.
- **Personas stay separate** for now. A later decision can let a persona task start at a flow's `scan` step (for example, keyboard-only through checkout).

### 6. Converters, not other formats

Other recordings are turned into our format by an explicit, offline conversion that writes a flow file for a person to read before using it. They are never run directly:

- `clear-a11y flow import <recording.json>` converts a **Chrome DevTools Recorder** export. Recorder steps map to ours (`navigate` to `go`, `click` to `click`, `change` to `type` or `select`, `keyDown` to `press`, `waitForElement` to `waitFor`). From Recorder's alternative selectors it keeps `aria/` ones as role and name targets, and CSS ones as `css`. `xpath/`, `pierce/` and `text/` selectors without an equivalent, `customStep`, and steps in other frames or tabs are refused with a message naming the step. Typed text is replaced by placeholders (ADR 0036), never copied. The converter adds `scan` steps after each navigation for the person to rename or remove.

The converter is a follow-up, not part of the first flow PRs. (Done in #119: `clear-a11y flow import`, also called `flow convert`, with the conversion in `recorderToFlow` in `@clear-a11y/core`; see [Recorded flows](../flows.md). A refused step is written into the flow as a TODO step that validation refuses, so the file can't run until a person replaces it, and the command prints a warning naming the step.)

## Consequences

- Scans reach pages behind sign-in, basket and multi-step forms, scanned at the step the user chose, with findings labelled by flow and step.
- Flow-only checks become possible later, each as its own rule with fixtures: 3.3.7 Redundant Entry (asking again for something entered earlier in the flow), 3.3.4 Error Prevention (no review or confirm step before a legal or financial commitment), and 2.4.5 Multiple Ways with the site map. They need observations from several `scan` steps, so they run in the runner over engine observations (ADR 0018), not inside one engine.
- **Public API changes, all additive** (changelog): a `flows` section in the config (`files`, `allowOrigins`), the `--flow` CLI option, the flow file format, `FlowSchema`/`parseFlow` from core, `replayFlow` from crawler, an optional `restore` in `PageContext`, and an optional `flows` list in `ScanResult`. No Finding schema change.
- The same page reached as a listed URL and as a flow step gives two sets of findings with different states and ids, as states from the state explorer already do. Grouping them is a report concern for later.
- Engines that reset pages need a small change to call `restore` when it is there. Until they do, the runner can't offer flows with `restore` safely, so that change is part of the first flow PRs. (Done in the third flow PR, #119: `PageContext.restore` and `reloadPageView` in `@clear-a11y/browser`, engines that declare `runsOnFlowSteps`, and the runner's replays in `@clear-a11y/runner`; see [the decision of 2026-12-29](../decisions/2026-12-29-flow-step-replays.md).)
- A flow acts with whatever account it signs in as. The state explorer and the keyboard engine already click and press things on signed-in pages; on a flow step that could mean pressing "Place order". The docs will say to run flows against a test or staging account, never a real customer's, and `restore: "none"` stops replays. On flow pages the state explorer skips controls that look like a commit, matched by accessible name ("Pay", "Buy", "Place order", "Delete", "Remove", "Close account"), so exploring a signed-in step never places an order or deletes data (decided by the maintainer on 2026-12-28). A flow's own steps can still press such a control, because the person who recorded the flow chose that step. The report lists each skipped control, so it never reads as if that state was explored. The implementation batch sets the exact word list, with unit tests and a seeded flow fixture.
- Flow files are not secrets and are meant to be committed next to the tests they support. The validator and the step executor need hostile-input unit tests (oversized files, unknown fields, refused URL schemes, CSS strings with `>>`).
- Proof: an example flow on the fixture site (sign in, add to basket, check out), scanned at every step, with expected findings in `fixtures/expected/`.

## Alternatives considered

- **Run Playwright codegen scripts directly.** Powerful and familiar, but a script is code. Running a script from a cloned repo or an issue would run arbitrary code on the user's machine or our server, and no schema can check what it does. Teams who already have Playwright tests can scan inside them with ADR 0021. Parsing a subset of codegen's TypeScript into our format is possible later but brittle, so it isn't planned.
- **Run Chrome DevTools Recorder JSON directly.** It is JSON and close to our steps, but it includes `customStep`, steps across frames and tabs, selector kinds we don't want to run (`pierce/`, `xpath/`), and it stores typed text, including passwords, in the file. Its format belongs to Chrome and can change. Importing it once through a converter keeps those risks out of the runner.
- **Replay a HAR file.** A HAR records network traffic, not what a person did. Replaying requests doesn't produce the page states a person sees, can't press keys or open menus, and HAR files contain cookies, tokens and form bodies, so they are full of secrets.
- **Extend persona tasks.** Persona tasks are one goal on one page with a constraint (keyboard-only, screen reader, voice). A flow is a fixed route across many pages. They share the target shape, but merging them would make both harder to read. A persona can start from a flow step later.
- **YAML instead of JSON.** Easier to write by hand, but it adds a parser, and its implicit typing turns values like `no` or `0123` into something else. JSON with a published JSON Schema gives editor completion and matches the config file.
- **Find flow files automatically** (for example everything under `flows/`). Convenient, but it would run files a person didn't choose, which matters when the repo isn't theirs. Naming flows explicitly costs one line of config.

## Amendment 1 (Accepted, 2026-12-29): no replays by default after a step that presses a commit-like control, or one the check can't judge

- Status: Accepted (2026-12-29, accepted by the maintainer; #119, PR #473).

### Context

Section 4 says `restore` defaults to `"replay"`: at each `scan` step the runner may replay the flow from its start up to that step, at most 3 times, to give the engines that change the page a fresh copy of the step. The third flow PR builds that. A security review of it pointed out what the default means for a common flow: one that presses "Place order" and then scans the confirmation page. Each replay presses "Place order" again, so the default places up to 3 more orders per viewport. A flow that signs in repeats the sign-in 3 × scan steps × viewports times, which can lock an account. The ADR's consequence already says the state explorer never presses commit-like controls on a flow page; the flow's own steps were left out because "the person who recorded the flow chose that step", but they chose it once, not four times.

### Decision

- **The default becomes per step, and fails closed.** When the flow file doesn't set `restore`, a `scan` step gets no replays if any step before it could commit something on a replay (`flowStepRisk`, `riskyStepBefore` in `@clear-a11y/core`):
  - **commit:** a `click`, or a `press` of Enter or Space on a target, where the target's role name, label or text, or the name the live run read from the element it acted on, matches the commit-like word list (`isCommitLikeName`, `COMMIT_PHRASES`, now in `@clear-a11y/core` with the flow format). During the live run the replay reads each clicked or pressed element's name parts (aria-label, aria-labelledby, text, a button input's value, alt text, title) and whether it is a form field, just before acting. Page data is only compared, never logged or reported.
  - **unknown:** no name could be read (a `css` target, and nothing read from the element); a `press` with no target (the key goes to whatever has focus); or Enter or Space on a form field (a text field, select or other input that isn't a button), where Enter submits the form.
  - Steps before the first such step are replayed as before. Keys other than Enter and Space on a target, and `go`, `type`, `select`, `check` and `waitFor` steps, don't count.
- **The word list** covers at least every word engine-at's probes treat as unsafe (`UNSAFE_CONTROL_NAME`: order, send, submit, cancel, clear, reset and the rest), plus confirm, reserve and book. Single words match as whole words, ignoring case, after the name is normalized to NFC and zero-width characters are dropped. It leans to caution: a sign-in button named "Submit" loses replays by default too, and the flow file can set `"restore": "replay"`.
- **Recorded, not silent.** The engines that change the page are then listed in the step's `enginesNotRun` and in `incompletePages` (`incomplete`, ADR 0026), the step's record says why in a new optional `replaysSkipped` field of `ScanResult.flows[].scans[]`, and the run logs a warning naming the step (with its target, never a typed value).
- **An explicit `"restore": "replay"`** in the flow file keeps the replays at every step, for journeys whose commit-like steps are safe to repeat (a test shop that accepts any number of orders). `"restore": "none"` is unchanged.
- **Engines on flow pages.** The rule the state explorer follows also applies to every engine that runs on a flow page or a replay of one: controls with commit-like names are not pressed (engine-visual's reflow toggles and carousel buttons), and an exit key the page advises is not pressed on such a control or in a text field when it ends in Enter or Space (engine-keyboard's trap check). The work skipped is reported as `incomplete` for its rule.

### Consequences

- A flow like `fixtures/flows/shop-checkout.flow.json`, which presses "Check out" before its last `scan` step, gets no replays at that step by default: the keyboard, visual and accessibility-tree engines don't run there unless the flow sets `"restore": "replay"`.
- Signing in isn't a commitment, so a sign-in button named "Sign in" or "Log in" is still replayed: up to 3 times per `scan` step and viewport. For an account that locks after repeated sign-ins, the docs say to start from `auth.storageState` (ADR 0036, section 3) or set `"restore": "none"`.
- The word list is shared, so a change to it (a new phrase, a language) changes the state explorer, the engines and the replay default together.
- Flows that submit a form with Enter in a field, press keys without a target or click `css` targets lose replays after those steps by default. That is deliberate: the check can't see what they do.
- Each `scan` step's replays have their own time, `timeoutMs` per replay, counted from when the engines on the live page finish.
- Public API, additive: `flowStepRisk`, `riskyStepBefore`, `FlowControlSeen`, `COMMIT_PHRASES`, `isCommitLikeName` and `nameWords` from `@clear-a11y/core` (engine-states re-exports the last three); `FlowElement.describe` and `ReplayFlowOptions.onControl` in `@clear-a11y/crawler`; and `replaysSkipped` in the flow scan record.

### Alternatives considered

- **Keep the default as written.** Simplest, but a checkout flow's default would place extra orders.
- **Make `"none"` the default.** Safest, but most flows (search, sign-in, form steps without a commitment) would lose the engines that change the page for no reason.
- **Skip only the commit-like step during a replay.** The pages after it usually depend on it (no confirmation page without the order), so the replay would not reach the step.

## Amendment 2 (Accepted, 2026-12-29): a configurable replay limit, so the state explorer, widgets and three join steps can run on flow steps

- Status: Accepted (2026-12-29, accepted by the maintainer; #119).

### Context

Section 4 allows at most 3 replays per `scan` step. The third flow PR (#473, [decision of 2026-12-29](../decisions/2026-12-29-flow-step-replays.md)) reads that literally: 3 replays in all per step and viewport, counting both the fresh page each engine that changes the page gets and the engines' own `ctx.restore` calls. With the default engines, engine-keyboard, engine-visual and engine-at take one replay each, in that order, and use all 3. Everything else that changes the page is listed in the step's `enginesNotRun` and in `incompletePages` (`incomplete`):

- **engine-states** (its own checks: rendered and hidden errors, form submits, typed labels, focus loss, 3.2.2 input changes). It also returns nothing outside a page's own state (`ctx.state !== 'default'`), and a flow step's state is `<flow id>/<label>`.
- **engine-widgets** (ARIA Authoring Practices keyboard contracts). Its `runsInState` also requires the default state.
- **The runner's state discovery** (`discoverStates` on its own page, then one scan per state it found).
- **The runner's join steps** (`CrossEngineStep` in `packages/runner/src`): hover-revealed links (`hover-links.ts`), stale titles after a client-side route change (`route-titles.ts`), the Tab walk at 320 px and at 200% text (`tab-walk-zoom.ts`) and bypass navigation (`bypass-navigation.ts`). They run on a fresh page in a page's default state, each only when its read-only `worthRunning` check says the page needs it. The after-scan menu pass at 320 px (`reflow-menu.ts`) and the cross-page comparisons (page titles, repeated blocks, consistency, multiple ways) don't run on flow pages either.

So on the pages audits care most about, the ones behind a sign-in or a basket, form error handling (3.3.1, 3.3.3), widget keyboard support (2.1.1, 4.1.2) and opened states are not checked at all. The report says so, but the gap is large.

**How many replays each would need.** On an ordinary page every reset is a reload of the address, which takes about a second. On a flow step every reset is a replay of the journey up to the step in a fresh browser context, so a reset costs as much as the journey: typically 5 to 15 seconds for a sign-in and a few pages. Counted from the code, per `scan` step and viewport:

| Engine or step                       | Replays it needs                                                                                                                                                                                                                                                                                                                                                                                      | Typical checkout step                                     |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| keyboard, visual, at                 | 1 each (today)                                                                                                                                                                                                                                                                                                                                                                                        | 3                                                         |
| engine-states                        | 1, plus 1 for each action that leaves the page changed: each collapsed control (`aria-expanded="false"`) among up to 60 candidates (`states.maxCandidates`), up to 6 image-swap controls, each focus-loss control, 2 submits per form for up to 5 forms (`states.maxForms`), the typed-label check, and each control changed for 3.2.2, up to 25 (`states.maxInputs`), with the states that hide them | about 15 (6 fields, 4 toggles, 1 form); over 100 at worst |
| State discovery                      | 1 page to explore on, plus 1 for each candidate that leaves the page changed (any click, and any candidate that reveals something, among up to 60 candidates and 5 forms), then for each state kept, up to 10 (`states.maxStates`): 1 for the state's own page and 1 for each engine that changes the page and runs in opened states (keyboard, visual, at with the defaults), so 4 per state         | about 27 (10 candidates, 4 states); up to 100 at worst    |
| engine-widgets                       | 1, plus 1 for each contract script that starts after an earlier one touched the page (1 to 6 per widget: menu button 6, dialog and tree 3, tabs, combobox and disclosure 2, the others 1), for up to 5 widgets of each of 16 kinds (`widgets.maxPerKind`), up to 8 dialog probes (`widgets.maxDialogProbes`), and 1 for the evidence                                                                  | about 8 (a combobox, a disclosure, a dialog)              |
| Join steps                           | hover links 1 (plus 1 for each hover that leaves the page), Tab walk at zoom 2 (one page, one reset between its two modes), bypass navigation 1, route titles 1 (first viewport only); each only when its `worthRunning` check passes                                                                                                                                                                 | about 4                                                   |
| Menu pass at 320 px (after the scan) | 1 page at 320 × 256 to discover menus on, plus 1 for each menu state, up to 8 (`MAX_DISCOVERED_STATES`)                                                                                                                                                                                                                                                                                               | up to 9                                                   |
| Cross-page views                     | 0: titles, control names and consistency views are read on the page as it is                                                                                                                                                                                                                                                                                                                          | 0                                                         |

Running everything on a typical checkout step would take about 55 replays per step and viewport, roughly 5 to 14 minutes. The engines' own time budgets (`states.budgetMs`, 80% of `timeoutMs`; `widgets.budgetMs`, 20 s) were sized for reloads: at 10 seconds a replay they would allow 2 or 3 resets and then report `time-budget`, so raising the limit alone would buy little.

**What each replay repeats.** Amendment 1 already stops replays after a step that presses a commit-like control, or one the check can't judge. What a replay still repeats is everything before that:

- **The sign-in.** A flow that types credentials signs in once per replay. The ADR's example flow has 3 `scan` steps; Amendment 1 leaves 2 replayable. At 2 viewports that is 2 live sign-ins plus 2 × 3 × 2 = 12 replayed sign-ins per run today. With 50 replays per step it would be 2 + 2 × 50 × 2 = 202. Identity providers rate-limit, ask for a CAPTCHA or a second factor, send "new sign-in" emails, or lock the account well below that. A flow that starts from `auth.storageState` (ADR 0036, section 3) and has no sign-in step doesn't sign in at all.
- **State kept on the server.** "Add to basket" isn't commit-like, so it is replayed, and a basket kept per account grows by one item per replay. Later replays, and the live flow's later steps, then see a different basket. More replays make that drift larger.

### Options

- **(a) Raise the limit and make it configurable,** for example `flows.maxReplaysPerScan`. It runs more engines with no new engine logic, but a high default multiplies sign-ins, server-side drift and time, and on its own it runs into the engines' time budgets.
- **(b) One replay per engine, shared in sequence where safe.** Fewer replays. But every engine assumes a fresh load, nothing declares that it leaves the page as it found it, and the decision of 2026-12-29 already turned down a shared replay because one engine's open dialog or pressed key changes what the next one sees. It could save 2 or 3 replays later among join steps that only press Tab and move the pointer, and only once each of them restores the page and proves it does.
- **(c) On flow steps, the state explorer explores only what it can reach without a reset, up to K states.** This cuts discovery's cost from one replay per changed candidate to about one per state kept, but it needs a small undo step: after a candidate, press Escape, move the pointer away, blur, and compare the visible set with the one it started from (`snapshot`, `visibleSetDiff`, which discovery already uses). The 4 replays each kept state needs to be scanned stay.
- **(d) Keep them off and say so.** Safest and honest: the step's record already lists `enginesNotRun`. Signed-in pages that a URL can bring back (account settings, order history) can already be scanned with every engine by listing the URL and setting `auth.storageState`, which needs no replays. But checkout and multi-step forms, where state lives in the journey, stay unchecked for form errors, widgets and opened states.

### Decision

Mostly (a), combined with (c). The default stays at 3, so nothing new runs unless the user raises the limit in their own config.

- **`flows.maxReplaysPerScan`** in the user's config (an integer from 0 to 50, default 3). It sets the replays per `scan` step and viewport, counted as today (fresh pages and `ctx.restore` calls, failed replays included). Only the user's config can set it, like `flows.allowOrigins`; a flow file can't raise it. `"restore": "none"` still gives 0, and so does Amendment 1's default after a commit-like or unreadable step. An explicit `"restore": "replay"` in the flow file gets the configured limit, never more.
- **Who gets replays, in order:** engine-keyboard, engine-visual and engine-at (as today), then engine-states, engine-widgets, state discovery, and the join steps whose `worthRunning` check passes. Each gets its first page in that order while replays last. The replays left after the first pages are shared equally among the engines and steps that got one. Each may use up to its share for its own resets, and a share left unused passes to the next. This extends `planFlowStep` and `mayRestore`; it stays a pure function with unit tests. An engine or step that gets no first page is in `enginesNotRun`, as today. One that runs out of its share is reported `cap` (ADR 0026) for the rule it couldn't finish.
- **engine-states and engine-widgets on flow steps** treat `stateMeta.kind === 'flow'` as the page's own state, declare `runsOnFlowSteps`, and make every reset through `reloadPageView` (`ctx.restore` on a flow step), never through their own reload of `ctx.url`. engine-states keeps its route guard (no non-GET requests, no navigation away), so a form submitted on a replay is never sent.
- **State discovery on flow steps** (option (c)) explores on a replay of the step. After each candidate it tries to undo it without a reset and checks the visible set against the one it started from. It takes another replay only when the page stays changed and its share allows, and otherwise stops and reports `cap` for engine-states. It keeps at most 3 states (the lower of `states.maxStates` and 3). Each state kept is scanned on its own replays, with the state's `replay` and `verify` run on top of the journey, by the engines that change the page and run in opened states. Their findings carry states written like `checkout/basket>dialog:open#terms`, as section 4 says.
- **Join steps** that run on replays: hover-revealed links, the Tab walk at zoom (its reset between modes goes through `reloadPageView`) and bypass navigation.
- **Time.** Time an engine or step spends waiting for `ctx.restore` doesn't count toward its own budget (`states.budgetMs`, `widgets.budgetMs`, the discovery and zoom-walk budgets). It counts toward the step's replay budget, which stays `timeoutMs` per replay allowed (`stepReplayBudgetMs`), with the flow's deadline moved as today (`flowDeadlineExtensionMs`). A small helper in `@clear-a11y/browser` measures that wait.
- **Before the run,** when a flow may replay more than 3 times at a step, the run log names the flow and the most replays it may make in the run (viewports × replayable `scan` steps × the limit), and, when the flow types into a field, warns that each replay repeats the sign-in.

**Every existing guard stays.** For each replay: the allowed origins, checked before, during and after it and after each engine (`replayedPageProblem`); the step's address; a fresh browser context, closed when the step ends; the flow's abort signal; values typed only through `replayFlow`. Redaction of logs, findings and errors; no screenshots stored for flows with placeholders (ADR 0036). Amendment 1's default, and its rule that no engine presses a commit-like control on a flow page or a replay of one. That rule now also covers engine-states' own checks, engine-widgets' key presses (an Enter on a menu item named "Delete" is skipped and the contract reported `incomplete` for its rule), and the join steps, each with unit tests. Also the per-step replay deadline and `"restore": "none"`.

**What stays off:**

- **AI judges and personas on flow steps** (`sendsPageContent`). That is a separate decision (ADR 0036, section 4) and doesn't depend on replays.
- **Route titles.** It clicks links that the page's own script takes, and on a flow page a client-side route can carry the journey on. It is also a site-level check that listed URLs already cover.
- **The menu pass at 320 px.** It runs after the scan by URL and would need replays at another viewport. It only settles or raises engine-visual's lost-content questions, so on flow steps those stay questions (`needs-review`), never violations.
- **Cross-page comparisons of flow pages** (titles, repeated blocks, consistency, multiple ways). They need no replays, but comparing a signed-in step with signed-out listed pages differs by design. That is a separate decision.
- **Exploring opened states for their own states** (more than one level deep), as on ordinary pages.

**What the report shows.**

- Each `scan` step record (`ScanResult.flows[].scans[]`) gets an optional `replays` field: `{ limit, used, failed }`. This is an additive ScanResult change for the changelog; the Finding schema doesn't change.
- `enginesNotRun` keeps listing engines and steps that got no first page. `incompletePages` lists them as `incomplete`, and the ones that ran out of their share as `cap` with the rule when known. Diffs and retests don't count their earlier findings as fixed (ADR 0026).
- `replaysSkipped` and `skippedControls` are unchanged.
- When the HTML report renders flows (section 5), each step shows "replays used of limit", the engines not run, and the setting that would run them.

### Consequences

- With the default (3), nothing changes: the same engines run, with the same sign-ins and time.
- With a raised limit, a checkout step can get its form errors, widgets and up to 3 opened states checked. A guide in the docs gives the rough numbers from the table above, recommends a test account whose basket and orders are reset, and recommends `auth.storageState` for accounts that lock. As a starting point: about 20 replays lets engine-states, engine-widgets and the join steps run with some resets, and about 45 covers a typical step.
- A run with a raised limit takes much longer: each replay costs a journey. That shows in the run's time and in the log line before the run.
- Engines that run out of replays report `cap`, so the run is `partial` (ADR 0026) rather than looking complete.
- The benchmark has no per-page config, and barriers seeded only for these engines at a flow step are not found with the default limit. Flow fixtures for them are checked by runner integration tests that set the limit, not scored by `bench:run` as misses.
- Public API, additive: `flows.maxReplaysPerScan` in the config (config reference regenerated), `replays` in the flow scan record, and `runsOnFlowSteps` on engine-states and engine-widgets.

### Alternatives considered

- **Raise the default to cover a typical step (about 50).** More coverage out of the box, but every flow that signs in would sign in about 200 times per run at 2 viewports. That repeats the account lockout Amendment 1 was written to avoid, and grows server-side state such as baskets.
- **Let the flow file set its own limit.** Flow files are untrusted input (section 2). A file from a cloned repo shouldn't decide how many times a user's account signs in.
- **Start replays from the live run's session** (cookies and storage after the sign-in) instead of from the start. That saves the sign-in, but it isn't a fresh context: the live run, the replays and the engines would share server-side session state, so one engine's changes leak into the next and into the live flow. It would also keep a signed-in session in memory that ADR 0036 doesn't cover. Users who want to skip the sign-in can already use `auth.storageState`.
- **Share one replay among engines (b).** See the options above: not safe until engines prove they restore the page.
- **Keep everything off (d).** Still the default behavior. The amendment only adds an opt-in.

## Amendment 3 (Accepted, 2026-12-30): masked screenshots on flow steps, in place of "no screenshots stored"

- Status: Accepted (2026-12-30, accepted by the maintainer; #119).

### Context

Amendment 2's "Every existing guard stays" lists "no screenshots stored for flows with placeholders (ADR 0036)" among the guards each replay keeps. That describes the first flow PR's stopgap ([decision of 2026-12-28](../decisions/2026-12-28-flow-replay-first-version.md): a null artifact sink, "Masking can replace this later"), not what ADR 0036 decided. ADR 0036, section 4, says: "At a flow's `scan` steps, screenshots mask the fields the flow typed into, and any element whose visible text contains a redacted value (Playwright's `mask` option), before the image is cropped or saved."

Since #473 and Amendment 2, engine-keyboard, engine-visual, engine-at, engine-states, engine-widgets and the join steps run on replays of flow steps. All of their screenshots go through `ctx.artifacts`, which is the null sink when the flow types a value from a placeholder, so their findings on the pages audits care most about (sign-in, basket, checkout) have no image at all.

### Decision

Replace that guard with ADR 0036's masking, on the live page and on every replay of a `scan` step of a flow that types a value from a placeholder:

- **What is masked** (Playwright's `mask`, solid black, drawn before any crop): every field that could hold typed text (each `<input>` except buttons, checkboxes, radios and hidden inputs; `<textarea>`; `<select>`; `contenteditable`; the `textbox` and `searchbox` roles), whether or not the flow typed into it; the text of every element that shows a value of the run's redaction set, matched as redaction matches (ignoring case, encoded forms, a cut-off start, runs of whitespace as one) and also with whitespace and ` - . ( ) /` removed on both sides, counting a button's `value` and an image's `alt` as text: the smallest element that holds the whole value, plus a box over each piece of its text that lies outside that element's own box; and embedded documents (`iframe`, `frame`, `object`, `embed`) and hosts of closed shadow roots (found over CDP) whole; a closed root that draws outside its host's box, or whose host has no box of its own, refuses the shot. The text is read from the page and matched in the runner, so values never go into the page.
- **No mask, no screenshot.** If the mask can't be computed (an error, more than 3 seconds, a page over 20,000 elements or 500,000 characters of text, more than 2 million characters of matching, a box that doesn't land on its text, a closed shadow root that draws outside its host or has no box of its own, or no CDP), the screenshot isn't taken. A full-page capture is never taken on these steps: Chromium lays the page out again for it, so an element crop is scrolled into view and taken from the viewport, in the layout the masks were measured in, and a crop larger than the viewport isn't taken. The page is read again right after each shot, and the image is dropped unless every piece of text that then shows a value lies inside a masked box and every closed shadow root's host is marked.
- **Only masked images are stored.** The step's artifact sink stores only images taken with the mask (or a copy made only from one), and drops anything else. A capture an engine takes another way, such as a raw `page.screenshot` or a CDP capture, is dropped by construction, not by trusting each engine. Captures measured for their pixels (engine-keyboard's focus crops, engine-visual's covered area) stay unmasked for the measurement and are therefore not stored on these steps.
- Every other guard in Amendment 2's list stays as it is.

### Consequences

- Findings on flow steps get screenshots again, with typed fields and shown values painted over. A finding about a field has the field black in its crop.
- **What masking can't cover**, listed in the docs too:
  - **Partial reveals.** A site that shows only part of a value ("card ending 1234", "•••• 1234", "r…@example.test") isn't matched; only the whole value, or its start cut off before an ellipsis, is.
  - **Short values.** Values under 4 characters (a card security code, a PIN) shown in text aren't matched, as for redaction; only the fields they were typed into are masked.
  - **Values that aren't page text.** A value drawn into an image, a canvas, a video or an SVG image, written by CSS `content`, rendered by a plug-in, or changed beyond case, encoding and separators (spelled out, reordered, translated) isn't found.
  - **A second copy inside a match.** A copy of a value that starts in an element's own text and ends in a child that shows the value too can leave its first characters visible.
  - **Fields and text inside closed shadow roots** are covered only by masking the whole host, so a finding there has no visible evidence of its own. A closed root that draws outside its host (a dropdown, a tooltip, a fixed toast) refuses the shot, so no evidence at all.
  - **Refusals, not leaks.** Pages over the limits, crops taller than the viewport, very short values that would need more than 500 boxes, and every shot in a browser without CDP get no screenshot.

  As ADR 0036 says, redaction is a safety net, not a guarantee; the docs say to use test accounts with test data.

- `PageContext` gains an optional `screenshotMasking`, and `@clear-a11y/browser` exports `takeScreenshot`, `createScreenshotMasking`, `maskedArtifactSink` and `markMaskedCopy` (additive). The Finding schema and `ScanResult` don't change.
- Each screenshot on such a step costs two extra reads of the page's text and two CDP reads of the DOM (a few milliseconds each on typical pages).

### Alternatives considered

- **Keep no screenshots.** Safest, and what runs today, but it leaves every engine's findings on flow steps without visual evidence, which ADR 0036 already decided against.
- **Mask only the fields the flow typed into.** Closer to ADR 0036's wording, but a site often copies a typed value into another field (a confirmation field, a summary form); masking every field costs little evidence and covers those.
- **Mask in each engine.** Every engine would have to remember to do it, and a new capture path would leak by default. A sink that stores only images it saw masked fails closed.
- **Paint over the PNG after capture.** Would need the element boxes in the capture's coordinates for every crop and zoom level; Playwright's `mask` does that before the crop.

## Amendment 4 (Accepted, 2026-12-31): masked focus crops on flow steps

- Status: Accepted (2026-12-31, accepted by the maintainer; #119).

### Context

Amendment 3 says: "Captures measured for their pixels (engine-keyboard's focus crops, engine-visual's covered area) stay unmasked for the measurement and are therefore not stored on these steps." So on the live page and replays of a `scan` step of a flow that types a value from a placeholder, `keyboard/focus-not-visible`, `keyboard/focus-indicator-contrast` and `keyboard/focus-not-visible-forced-colors` findings have no image at all. Those are the steps audits care most about (sign-in, basket, checkout), and a reviewer answering "Can you see where focus is on this control?" has only numbers to go on.

engine-visual already keeps evidence on these steps for hover content: its covered-area capture is measured without the mask and not stored, and the capture of the content itself is a separate one taken with the mask.

### Decision

engine-keyboard does the same for focus crops:

- **The measurement doesn't change.** The focused and unfocused crops (and the whole-viewport captures when a crop shows nothing) are taken without the mask, as on any page, because the mask would change the pixels being measured. They stay in the engine's memory and are never handed to `ctx.artifacts`, the report, a log or evidence. The step's sink, which stores only masked images, is still the backstop.
- **A separate masked crop is the evidence.** For a stop whose measurement may become a finding (its crops were kept, or it is hidden), right after the measurement puts focus back, the engine takes one more capture of the same viewport clip through `takeScreenshot` from `@clear-a11y/browser`, with the step's mask. It is a viewport crop, never a full-page capture, and every refusal rule of Amendment 3 applies. The finding stores that image alone, without the before-and-after panels, and marks it `evidence.data.screenshotMasked`.
- **Same focus state, or no crop.** Where the stop is (whether it has focus, the window's scroll position and its box) is read right before its focused crop is measured, and again before and after the masked capture. If focus moved, the window scrolled, or the box moved or changed size by more than half a pixel, or masking refuses the shot, no crop is stored and the finding keeps its focus path and measurements, as today. The check covers only focus, the window's scroll and the element's box. Other changes inside the clip aren't detected: a ring a script draws or removes, content redrawn in place, fixed or sticky content, or a scroll container that moved without moving the element. So a crop that matches the measured state is best effort; the measurement itself never comes from the masked crop.
- **A small cap.** At most 3 masked focus crops attempted per `scan` step and viewport, counted across the live page, its replays and the states opened on it. An attempt counts whether or not a crop is stored: a crop masking refused, one dropped because focus or layout moved while it was taken, and a hidden stop's whole-viewport crop each use one. Each one reads the page's text twice to build and check the mask, so the extra work per step stays bounded. Findings past the cap keep their focus path and measurements without a crop.
- **Forced colors.** The crop for `keyboard/focus-not-visible-forced-colors` is taken while `forced-colors: active` is still emulated, so it shows the forced-colors rendering that was measured. The mask stays black instead of taking the theme's background colour: the crop's style sets `forced-color-adjust: none` on Playwright's own mask overlay (`x-pw-glass`) only, and the browser package sets it inline on the boxes it draws over text. Page elements that carry the mask's mark (elements showing a value, closed shadow hosts) keep their forced-colors rendering, so a ring forced colors removed doesn't come back outside a masked box.
- **Numbers come from the unmasked crops.** Every number in a finding's evidence and message (changed and strong pixel counts, ring, inside and outside colours, contrast ratios, the clip) is measured from the unmasked captures, as on any page. Only the image comes from the masked capture.
- **Focus inside an iframe** gets no crop on these steps: the frame is masked whole, and the place check can't see focus inside it.
- **Arrow-key focus inside composite widgets** (tabs, listboxes, grids) gets no crop on these steps: the moved-to item's focused state is gone once the probe presses the keys back, and pressing them again would change the page once more.
- Off flow steps, and on flow steps that typed only literal text (no masking), focus crops are stored as before.

### Consequences

- Focus findings on masked flow steps get a crop again, with typed fields and shown values painted over.
- **The mask may cover the focus ring itself** where the ring touches a field or a shown value (a field's own ring is inside its masked box). That is acceptable: the measurement came from the unmasked captures, so the finding's tier and numbers are unaffected. The docs say so.
- The crop is the focused state only; the before-and-after panels and the diff aren't available on these steps.
- No API change in `@clear-a11y/browser`, the Finding schema or `ScanResult`. `evidence.data.screenshotMasked` is a new free-form evidence key.
- Up to 3 extra masked captures per step, each costing what Amendment 3 lists for one screenshot.

### Alternatives considered

- **Keep no focus crops (today).** Safest, but focus findings on the steps that matter most stay without an image.
- **Mask the measured crops and store them.** The mask would change the pixels the indicator is measured from, and a ring next to a field would read as changed or unchanged depending on the mask.
- **Paint the mask onto the measured crops after the measurement.** Would need the mask's boxes in the crop's coordinates and a new path that turns an unmasked capture into a stored one, which is exactly what Amendment 3's sink refuses by construction.
- **Take the masked crop before blurring, for every measured stop.** No need to check the focus state again, but it spends a masked capture (and the cap) on every stop whose indicator turns out visible, and the mask's marks would be on the page during the unfocused capture's setup.

## Amendment 5 (Accepted, 2027-01-01): take masked screenshots on a frozen page with our own boxes, and check the images

- Status: Accepted (2027-01-01, by the maintainer; proposed 2026-12-31; #119).

### Context

Amendments 3 and 4 check masked screenshots by reading the page: before the shot every field and every element showing a value is marked, and right after it the page is read again to check that text showing a value lies inside a marked box. Nothing checks the image. Playwright's `mask` option paints its overlay (`x-pw-glass`, a top-layer popover, with `x-pw-highlight` boxes inside it in playwright-core 1.61) as an ordinary element of the page, so the page's own CSS applies to it. `x-pw-glass { display: none !important }`, an `opacity`, a `clip-path` or a `mask-image` on it, or the common loading rule `:not(:defined) { visibility: hidden }` (the overlay is an undefined custom element, so the rule matches it) leaves the DOM exactly as masked while the image shows the fields and values. CSS can also move a field only while the overlay exists and back afterwards (`html:has(> x-pw-glass) input { translate: 0 300px; transition: translate 0s 30ms }`): Playwright adds, measures and removes the overlay inside one call, so no read from outside it sees the move. Paint effects draw a copy of a value outside any box, while every box stays solid: an ancestor's `filter: url(#f)` with an SVG `feOffset`, an ancestor's `filter: drop-shadow(...)` over a field with no background, `-webkit-box-reflect` on a field, a `text-shadow` on text showing a value, a `backdrop-filter` on an element over a field, or a `::backdrop` rule on the mask's own popover, which draws the page again in the top layer. Security reviews of #493 and of two versions of this amendment found these gaps (main has them too, through Playwright's mask).

### Decision

On masked flow steps the screenshot is no longer taken with Playwright's `mask`. `PreparedMask.capture` takes it on a frozen page with boxes we draw ourselves, checks that every masked area is solid mask colour in the image, and compares it with a capture of the same area with the masked content hidden, painting over what can't be compared. Any failure drops the screenshot like any other refusal (`ScreenshotMaskError`, counted as not taken). Over the Chrome DevTools Protocol (CDP), so Chromium only, as masked shots already were, and one capture per page at a time (a per-page lock, so captures never overlap and one capture's clean-up can't unfreeze the page under the next):

0. **View transitions.** While a view transition runs, the browser draws snapshots of the old page (`::view-transition-old`) above the page, or above the element a scoped transition runs on, typed values included; hiding the masked elements doesn't change them, and the freeze would hold them on screen. Before freezing, from the isolated world, the capture checks `document.activeViewTransition`, `:active-view-transition` and running animations of `::view-transition-*` pseudo-elements in the document and in every open shadow root, and the `activeViewTransition` of every element, walking the document through open shadow roots (at most 200,000 elements, `SCREENSHOT_MASK_MAX_NODES`; more refuses the shot). A running transition is waited for, its `finished` and then until none is found, for at most 4.5 seconds (`MASK_VIEW_TRANSITION_WAIT_MS`), and the shot is refused if one still runs. A browser that can start a kind of transition (`startViewTransition` on the document, or on elements) but doesn't have `activeViewTransition` for that kind is refused too: the selector and the animations only ever add a running transition, because a selector that parses may not match in a given browser version and a transition's animations may not have started yet, so neither can show that none runs. The same check, without the wait, runs again right before and right after the stored capture, so a transition that starts meanwhile refuses the shot. Closed shadow roots can't be seen from the page; their hosts are masked whole (Amendment 3), with the scoped transition's snapshots drawn over the host. In headless Chromium a cross-document transition stays active for about 4 seconds whatever its duration: a shot taken while it still runs after the wait is refused. In headless Chromium 149 the page can't be captured even after that (Playwright's own `page.screenshot` times out there too, with or without masking), so its masked shots are refused when the capture times out (10 seconds each); that is a browser fault, not a masking rule, and shots on other pages are unaffected.
1. **Freeze.** `Animation.setPlaybackRate(0)` pauses the page's animation timeline: no CSS animation or transition moves anything during the capture, including one that starts while frozen. That covers a transition our own layer or our hiding styles trigger (`html:has(...)`, `:popover-open`, `[popover]` rules reacting to them). SVG (SMIL) animations run on their own clock, so every outermost `<svg>` whose animations run is paused too (`pauseAnimations`). The rate is put back to what it was in a `finally`, after the layer is removed and the SVGs resume, on success, error and timeout alike, each clean-up step bounded to 2 seconds; a capture that found the rate already 0 leaves it alone.
2. **Boxes.** In an isolated world (`Page.createIsolatedWorld`), every masked element is found (fields matching the field selector, through open shadow roots, and every element carrying the one-off mark: elements showing a value, hosts of closed shadow roots and the boxes drawn over text) and measured with `getBoundingClientRect`. An opaque box of the mask colour is drawn over each one in a manual popover shown in the top layer (above modal dialogs and the page's own popovers). Every style of the layer and its boxes is set inline with `!important` (no transform, filter, opacity, clip, mask, blend, zoom, transition or animation, and `forced-color-adjust: none`, so the boxes keep the mask colour in forced colours while the page keeps its own). A hidden probe in the layer measures the layer's origin and zoom, so boxes land where the elements are on a zoomed page. The popover's `::backdrop` can't be styled inline, so its computed style must be harmless (`backdrop-filter`, `filter`, `background-image`, `mask-image` and `clip-path` none, a transparent `background-color`, `opacity` 1), and the layer's `::before` and `::after` must have no content, or the shot is refused.
3. **Measure around every capture.** The boxes are read right before the first `Page.captureScreenshot` and again after every capture, all while frozen, from the isolated world. Each capture is a PNG of the requested area in whole CSS pixels, from the visual viewport (`captureBeyondViewport: false`), at device resolution as Playwright's screenshot is (`clip.scale` is the device pixel ratio times the visual viewport's scale; with `scale: 'css'`, the visual viewport's scale alone). The shot is refused if any box differs by more than half a CSS pixel from one read to the next (starting from where it was drawn), if a box is missing or zero-sized in one read and not another, or if the set of masked elements changed. At most 200,000 elements walked and 20,000 masked boxes per read, and 10 seconds per capture (`SCREENSHOT_MASK_CAPTURE_TIMEOUT_MS`), or the shot is refused.
4. **Pixel check.** On the first capture (the one stored), every box from the reads is placed in the image (image pixels per CSS pixel are read from the image's own size; an image whose size doesn't fit the area is refused). Each is shrunk by 1 image pixel per side for anti-aliasing and rounding; every pixel whose centre lies in what is left is checked, so a pattern that leaves gaps (a striped `mask-image`) can't pass. When fewer than 3 columns or rows are left, the pixel at the centre of the box's part inside the image is checked; a part under 1 pixel holds no pixel of its own and is skipped. Overlapping boxes are checked as their union, each image pixel at most once; more than 16 million pixels refuses the shot. The colour is the exact mask colour (`#rgb` or `#rrggbb`), within 2 units per channel, and opaque.
5. **Differential capture: every pixel accounted for.** After the first capture, the masked content is hidden with inline `!important` styles, transitions off. Text inputs, text areas and drop-down selects get transparent text (`color`, `-webkit-text-fill-color`, `caret-color`, stroke, decoration and emphasis colours, no `text-shadow`; a select's options are checked too), so their box, border, shadow and focus ring stay as they are. In forced colors, which paint text in a system colour whatever its fill, a text field's text is drawn as discs (`-webkit-text-security`) instead. Every other masked element (elements showing a value, list-box and customizable selects, date and other non-text inputs, editable regions, embedded documents, hosts of closed shadow roots, the boxes over text) and every element in the top layer inside one (an open popover, a modal dialog, a full-screen element, which escape an ancestor's opacity) is hidden whole (`opacity: 0`). A text field whose text would stay visible (an author `::selection` colour with a selection, or a selection that can't be read, as in `email` fields; a background clipped to the text) is hidden whole too. Each style is checked in the computed style afterwards; an element that can't be hidden refuses the shot. For each element hidden whole, and each element inside one (a focused link's focus ring, a badge's shadow), the paint it draws outside its box is measured from its computed style: each outer `box-shadow` (offsets plus blur plus spread), the outline (width plus offset, 3 more pixels for a focus ring drawn `auto`), and, for a list item, a band beside its box for the marker (at least 40 px or 3 em wide, on the inline-start side; above and below in vertical writing), each with 2 more pixels. The same area is captured again, the boxes are read, and the page's own inline styles are put back, the transition switch last, so putting them back starts no transition. Then every pixel of the stored image is one of three kinds: **(a)** inside a masked box, checked to be the mask colour (item 4); **(c)** painted over with the mask colour in the stored image: the measured paint outside the boxes, and changing content (below); or **(b)** identical between the two captures (exactly, no tolerance: two captures of an unchanged page are identical), so hiding the masked content didn't change it. Boxes and painted areas are grown to their enclosing whole image pixels plus 1 pixel. A pixel of none of these kinds refuses the shot. When the two captures differ outside (a) and (c), two more captures with nothing hidden are taken, each followed by a read of the boxes. Every pixel that differs between any two of the three captures with nothing hidden (the first and the two new ones) is changing content (video, animated images, a canvas loop: the paused timeline doesn't stop them). Each connected area of it, grown by 2 image pixels, is taken to its bounding rect and painted over in the stored image, so a copy of a value drawn under changing content is painted over with it: nothing is left out of the check. More than 25% of the image painted over (outside the boxes) refuses the shot; the evidence would be useless.
6. **Decoding.** An in-house PNG decoder on `node:zlib`, as engine-keyboard, engine-states and engine-visual already use, but stricter: every chunk's length and checksum are checked, the image is bounded to 20 million pixels before anything is allocated, rows are unfiltered straight into RGBA, and the inflated data must be exactly the size the header promises. Any decode error refuses the shot.
7. **Options.** Only `clip` and `scale` are used on masked steps; `animations` and `caret` are ignored (the page is frozen, and a caret sits inside a masked field). A JPEG `type`, a `path` (the file would exist before the check could drop the image), a `quality`, extra `mask` locators, a `style` and `omitBackground` are refused before the mask is prepared. A fractional clip is grown to the enclosing whole-pixel rect first.

Every refusal rule of Amendments 3 and 4 stays, and so do their work budgets, the read of the page right after the shot and the forced-colours behaviour.

The page's scripts keep running during the capture. Switching them off (`Emulation.setScriptExecutionDisabled`) was tried: timers and animation-frame callbacks that come due meanwhile are dropped for good, so a page's animation loop stops and the page is broken for the engines that run after the shot.

### Consequences

- A page whose CSS hides, changes or moves the mask gets no screenshots on masked flow steps, instead of unmasked ones. CSS that moves a masked element while our layer is shown is paused by the freeze; an instant move (no transition) shows as a moved box in the second read and refuses the shot.
- **The layer can be targeted.** The top-layer element is a `div` with a fixed attribute, `data-clear-a11y-mask-layer`, and `popover="manual"`, so page CSS can match it, or react to it with `:has()`, `:popover-open` or `[popover]`. The inline `!important` styles cover the properties that hide or move a box, and the popover's `::backdrop` and pseudo-elements are checked. What a page's CSS does in response is checked, not assumed harmless: a transition can't run (the freeze), an instant move shows in the reads, a box that isn't painted or is drawn over fails the pixel check, and a copy of a value drawn elsewhere is painted over or fails the differential capture. The attribute isn't secret and doesn't need to be.
- **What the differential capture can't see.** A value that hiding the masked elements doesn't change: a value that isn't page text, one written by CSS `content`, or one shown in an element that wasn't masked (Amendment 3 already lists these). A copy drawn under another masked box is covered by that box. It compares what is painted; it doesn't prove that every way a page could show a value was masked.
- **What the page's own CSS can read from a field.** Page CSS can react to a field's state, and the reaction isn't hidden. `:valid`/`:invalid` (whether the value passes the field's rules), `:placeholder-shown` (whether the field is empty) and `field-sizing: content` (how long the value is, through the field's width) show a yes/no answer or a length. **Attribute selectors can show the whole value** when the page's own code copies the typed value into the field's `value` attribute, as some frameworks (React, for one) do for controlled inputs: `input[value$='t']`, `input[value^='r']` and so on can show substrings in another element's styles, and enough of them spell out the value (the "CSS keylogger"). Like other behaviour of the page's own code, this is out of scope and not detected; masking hides the text that shows a value, not every effect of the page's CSS on it.
- **Out of scope: a page script that moves content during the capture.** A script that runs between the reads and the capture, or replaces what the reads would see from the main world, can still move a field or a value out from under a box for the moment of the capture. The page already holds the values it would expose. The checks are aimed at what a page's CSS and its ordinary behaviour (animations, video, layout) can do to the mask, within the limits listed here, not at a script built to defeat it. Redaction stays a safety net, not a guarantee: use test accounts with test data.
- **Chromium only.** The capture needs CDP; masked shots in other browsers were already refused.
- **New refusals:** a masked area covered during the shot by something the page draws above the top layer, a masked element that a script moves while the shot is taken, a custom mask colour a headed browser converts to another colour profile, and, in a headed browser, a masked area under a scrollbar (headless Chromium hides scrollbars). From the differential capture: a masked element hidden whole whose paint outside its box isn't a shadow, outline or list marker (positioned children, glyphs overflowing a tight line height, a `border-image-outset`), a masked element inside an ancestor's `drop-shadow` or similar filter, changing content over more than 25% of the image, and any `::backdrop` rule that matches the popover. The refusal says it could not verify the area outside the masked boxes, not that a value showed. **Painted over, not refused:** changing content (it shows as mask-coloured rects in the stored image) and the shadows, outlines and list markers of masked elements hidden whole.
- **API change.** `PreparedMask` is now `{ capture(shot), verify(), cleanup() }`: `capture` (with `MaskedShotRequest`, `clip` and `scale`) replaces the `locators` handed to Playwright's `mask`. `ScreenshotMasking` implementations outside the package must provide it. `@clear-a11y/browser` exports `captureFrozen`, `MASK_LAYER_ATTRIBUTE`, `SCREENSHOT_MASK_CAPTURE_TIMEOUT_MS`, `SCREENSHOT_MASK_CLEANUP_MS` (with the `cleanupTimeoutMs` option), `MASK_VIEW_TRANSITION_WAIT_MS`, `MaskCleanupError`, `SCREENSHOT_MASK_MAX_NODES`, `SCREENSHOT_MASK_MAX_CHECKED_BOXES` and the `MaskedShotRequest`, `FrozenCapture`, `FrozenCaptureRequest` and `FrozenCapturer` types. engine-keyboard's `MASK_FORCED_COLORS_STYLE` is removed: the browser package's own boxes ignore forced colours. The Finding schema and `ScanResult` don't change.
- Each masked screenshot costs a CDP session, two captures (four when the first two differ outside the boxes and painted areas), up to six reads of the masked elements in the isolated world, up to six PNG decodes (tens of milliseconds each for a full viewport at device pixel ratio 2), a few passes over the image's pixels, and a PNG encode when something is painted over. The page's animations stand still for the length of the capture and then carry on where they stopped. Hiding the masked content changes inline styles for a moment, which a page's mutation observers can see. A capture that runs past its backstop is waited for while it cleans up (up to `SCREENSHOT_MASK_CLEANUP_MS`, 10 seconds), so the check after the shot and later screenshots don't run on a frozen or hidden page; the page gets no more screenshots for the step in that case, and also when any clean-up step (putting styles back, removing the layer, putting the playback rate back, closing the session) fails or times out (`MaskCleanupError`), since the page may still be frozen or hidden.

### Alternatives considered

- **Keep Playwright's `mask` and check the image after.** Closes hiding and recolouring, but not move and return: the overlay exists only inside Playwright's call, so no read sees the moved element.
- **Also switch scripts off during the capture** (`Emulation.setScriptExecutionDisabled`). Would put page scripts in scope, but drops timers and animation-frame callbacks for good and breaks the page (above).
- **Sample a grid inside large boxes.** Cheaper, but a page that knows the grid can leave most of the box transparent between sample points (a striped `mask-image`).
- **Paint the mask onto the PNG ourselves after capture.** Doesn't depend on page CSS at all, but needs a path that turns an unmasked capture into a stored one, which Amendment 3's sink refuses by construction, and the boxes would still have to be measured on a page that can move.
- **A random tag or attribute for the layer.** Would stop exact selectors, but not `:popover-open`, `[popover]` or `:has(> div:last-child)`; the freeze, the reads, the pixel check and the differential capture are what defend, so a fixed, documented name is simpler.
- **Block each paint effect by name** (filters, reflections, shadows and backdrop filters on ancestors and neighbours). Every effect would have to be found on every element and kept up to date with what browsers add; comparing two captures catches the whole class at once.
- **Hide every masked element with `opacity: 0`, text fields too.** Simpler, but a field's focus ring and shadow lie outside its box, so ordinary pages and every masked focus crop of a field would be refused; only the text of a text field or select holds the value, and the paint of elements that must be hidden whole is painted over instead.
- **Leave changing pixels out of the comparison, up to a share of the image** (the second version of this amendment, 1%). A page can put a copy of a value under faint changing content (an animated image at 25% opacity): every copy pixel then counts as changing and is skipped while the stored image shows the value. Painting changing areas over leaves nothing unchecked.
- **Always take the plain captures.** Two more captures on every shot, for no gain on pages where nothing differs.
- **Add an image dependency (pngjs, sharp).** The repo has none and decodes Chromium's PNGs in-house already; a small, strict decoder is enough for one producer's output.

## Amendment 6 (Accepted, 2027-01-01): replay the journey with WCAG text spacing on, and report a step that fails only with it

- Status: Accepted (2027-01-01, by the maintainer; #212, lead 2, PR #528).

### Context

SC 1.4.12 Text Spacing forbids losing content **or functionality** when a person sets line height 1.5, paragraph spacing 2, letter spacing 0.12 and word spacing 0.16 times the font size ([Understanding 1.4.12](https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html)). People who need that spacing set it once, in a user style sheet or an extension, and it applies to every page of a journey.

What runs today: engine-visual's text spacing checks (`visual/text-spacing-clipped`, `visual/text-spacing-control-lost`, `visual/text-spacing-inline-important`) run on its replay of each `scan` step (section 4), and the fixture flows `library-loans.flow.json` and `library-loans-ok.flow.json` show it (#522). So each scanned step is checked as the journey leaves it. What isn't checked is the journey itself. A "Continue" button covered by a label that grew, a link pushed outside a clipping box, or a field hidden behind a taller heading on step 4 can stop a person with text spacing from ever reaching step 5, and no scan step sees it: every replay walks the journey with the page's own styles, and `visual/text-spacing-control-lost` looks only at the controls of the scanned step.

Issue #212 (lead 2) asks for a task check: replay the flow with the spacing on, and when a step fails with it but works without it, report lost function as `likely`. Task-based checks find barriers that only show up through interaction (TaskAudit, CHI '26: 48 errors where existing checkers found 4 to 20, on a small mobile sample). Two parts of this ADR stand in the way:

- **Section 3:** "A failed step is never itself a finding: the tool can't tell a barrier from a stale flow." This check makes a finding out of a failed step.
- **Amendment 2** lists who gets replays, in order. This check needs replays and isn't on the list.

### Decision (proposed)

- **One spacing replay per flow and viewport, last in replay order.** The check runs at the flow's last `scan` step that gets replays (so never past a step Amendment 1 stops replays at), because the journey to that step passes through every earlier step that can be replayed. It joins Amendment 2's order after the join steps: engine-keyboard, engine-visual and engine-at, then engine-states, engine-widgets, state discovery, the join steps, then this check. With the default limit of 3 it never gets a replay, so nothing changes unless the user raises `flows.maxReplaysPerScan`, and it is listed as not run (`text-spacing-journey` in `enginesNotRun`, `incomplete` in `incompletePages`), like the other join steps. It takes one replay; when that replay fails a step, one more for the control below. Both count against the step's limit and replay budget, failed replays included.
- **The spacing replay.** A fresh browser context, as for every replay. Before the journey starts, the runner adds the WCAG spacing as a style sheet to every document the context loads (an init script adding the same rules engine-visual injects: `line-height: 1.5`, `letter-spacing: 0.12em`, `word-spacing: 0.16em` on every element and pseudo-element, `margin-bottom: 2em` on `p`, all `!important`). Then `replayFlow` runs the steps exactly as any replay does. Nothing else differs: the same targets, the same values, the same waits, the same step timeouts.
- **The control.** The live run already completed every step up to the scan step without the spacing. When the spacing replay fails step _n_, one more replay runs without the spacing, up to step _n_. A finding is reported only when that control replay completes step _n_ and the spacing replay failed it with the same target found on the page: the target was found but not usable (covered by another element, outside the viewport and can't be scrolled to, hidden, or outside a clipping box), or a `waitFor` target or text that the control found is never visible. A timeout with no target found, an origin problem, a different address, or a control replay that fails too is not a finding: the flow is recorded as checked with no result for that step, and the step is `incomplete` for the rule.
- **The finding.** A new rule, `visual/text-spacing-step-blocked` (the rule id follows the criterion's layer; the finding's `engine` is the runner's join step, as for the other join steps), WCAG 1.4.12, tier **`likely`**, never `violation`: flows can break for reasons the control doesn't rule out (timing, a page that answers a second sign-in differently). `page.url` is the address where the step failed; `page.state` is `<flow id>/<label of the next scan step>` with `>text-spacing#step-<n>` added, so the id stays stable while the flow keeps its id, labels and step order. The target is the step's element as the control replay found it (selector, role and name). Evidence: the step's description with placeholders only (never a typed value), a fixed reason category (`covered`, `out-of-view`, `hidden`, `clipped`, `never-visible`), and for `covered` the selector of the element that received the hit test at the control's centre, measured as `visual/text-spacing-control-lost` measures it. The raw Playwright error is never stored or logged, because it can quote page markup that holds typed values.
- **Every existing guard stays.** The allowed origins (checked before, after each step and at the end), the step's address, a fresh context closed as soon as the check is done, the flow's abort signal, values typed only through `replayFlow`, Amendment 1's default (the check never replays past a commit-like or unreadable step), the replay limit and budget, and the redaction of logs, findings and errors (ADR 0036). Clicks keep Playwright's actionability and hit-target checks (no `force`), so a click that would land on the element covering the target is refused instead of pressing something else: the spacing can make a step fail, never make it press a different control. After the first failed step nothing more is pressed or typed on that replay; it is closed. No screenshot is taken on either replay, so no masking is needed. The request guard is put on the context, as on every replay, once the journey ends; a replay that fails ends there, and its context is closed without any engine seeing it.
- **Section 3 changes** to: "A failed step is never itself a finding, with one exception: a step that the live run and a control replay both complete, and that fails only with WCAG text spacing applied, is a `likely` 1.4.12 finding (Amendment 6). The tool can't otherwise tell a barrier from a stale flow."

### Consequences

- With the default limit, nothing changes. With a raised limit, each flow and viewport costs one more replay, or two when a step fails under the spacing; the check runs after everything else, so it gets replays only when the others left some.
- The check finds lost function on the steps before a scan step, which today nothing checks. It can't see steps after a commit-like step (Amendment 1), steps in flows with `"restore": "none"`, or barriers that don't stop the step (text cut off on a step that still works, which the scan steps' own checks cover).
- The benchmark has no per-page config and scores pages by URL, so the check's fixture (a flow whose middle step has a button covered under the spacing, and a correct-pattern flow) is checked by a runner integration test that raises the limit, not scored by `bench:run`, as Amendment 2 says for flow-only barriers.
- Public API, additive: the rule `visual/text-spacing-step-blocked` (rule page, knowledge entry), `text-spacing-journey` as a name in `enginesNotRun`, and an exported spacing style from engine-visual for the runner to inject. The Finding schema and `ScanResult` don't change.
- A raised limit already repeats sign-ins (Amendment 2); this adds up to 2 per flow and viewport.
- Added with the build (#528, security review): the spacing can move a control that sits inside the target, such as an icon-only "Delete" button in a clickable card, under the click point. Playwright's hit test accepts any element inside the target. So every replay clicks only at a point the browser's own hit test puts on the target itself. There is no trial click, because that sends real mouse events the page can see. The replay waits for the element states, then finds the element at a whole CSS pixel on one of the target's boxes, using `DOM.getNodeForLocation` over the DevTools protocol (Chromium, the only browser the scanner launches; in another browser the step fails). It then walks from that element up to the target in an isolated world. No other control, label of another control, frame or shadow host may sit between them. If none does, the replay clicks with the mouse at exactly that pixel. The replay then moves the mouse to that pixel, waits for the page's animations (at most a second) and two animation frames, and checks the same pixel again, so a control that only shows on hover is caught. The second check must pass at the same pixel. Then the mouse is pressed and released there with no further move. This hardens live replays as much as spaced ones. Every element between the hit and the target is also read over the DevTools protocol: a shadow host, open or closed, or an element with its own click, pointer or touch listener fails the step, because slotted text inside a custom element can be wrapped in a button in its shadow tree. The target is pinned by identity for the walk: a random attribute finds it, the replay checks it is still on exactly one element, and the attribute is removed at once, so a page that moves it makes the step fail. Two limits remain. A layout change in the moment between the second check and the press isn't caught. And **a listener on the document or another ancestor, as React and other frameworks install for delegated events, fired by a nested element with no role, `tabindex` or `onclick` attribute (for example a `<div>Remove</div>` in a clickable card), can't be told apart from plain content**: the listener isn't on any element between the hit and the target. If the spacing moves such a `<div>` under the click point, the replay presses it. The live run reads the `<div>`'s text as part of the target's name, so a commit-like word there ("Remove", "Delete") makes the step commit-like and no replay is made past it by default; a flow file that sets `"restore": "replay"` removes that guard. The live run reads the names of controls inside the target separately from the target's own name (`nestedNames`), and judges each one for the commit-like check. A nested control whose name has no letter or digit makes the step `unknown`, so no replays are made past it. So do a shown custom element with no open shadow root, a nested control hidden until hover whose name can't be read, and a failed read. Text is read with a space at each element's edge, so names in markup with no spaces between elements aren't glued together.

### Alternatives considered

- **No control replay; use the live run as the only control.** One replay cheaper, but the live run ran earlier, possibly with a different server state (a second sign-in, a basket that grew), so a step that fails on any replay would read as a text spacing barrier.
- **Apply the spacing to the live run.** No extra replay, but the read-only engines would then scan every step with the spacing on, and a failure would stop the flow and lose every later scan step.
- **Run it within the default limit of 3.** It would take a replay from engine-at (or another first-page engine) on every flow, for a check that finds something only when a step breaks.
- **One spacing replay per `scan` step.** The journey to the last replayable step already passes through the earlier ones; per step would cost a replay each for no new steps.
- **Report as `violation` when the control passes.** The control rules out a stale flow, not every cause (timing, server state), so the tier stays `likely`, as #212 proposes.
- **Don't build it; rely on `visual/text-spacing-control-lost` at each scan step.** That rule sees only the scanned step's controls, not the ones the journey presses on the way.
