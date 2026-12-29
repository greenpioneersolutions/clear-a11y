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

The converter is a follow-up, not part of the first flow PRs.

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

## Amendment 1 (Proposed, 2026-12-29): no replays by default after a step that presses a commit-like control, or one the check can't judge

- Status: Proposed (2026-12-29, #119, PR #473). Held for the maintainer; PR #473 is not merged until this is accepted or changed.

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
