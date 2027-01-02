# Recorded flows

> **Runnable.** `clear-a11y scan <url> --flow <file>` replays a flow and scans the page at each of its `scan` steps. The engines that only read the page (axe-core, the voice engine) run on the live page. The keyboard, visual and accessibility-tree engines change the page, so they run on a copy of the step rebuilt by replaying the flow from its start, at most 3 replays per step by default (see [Engines that change the page](#engines-that-change-the-page)). Raise `flows.maxReplaysPerScan` in your configuration and the state explorer, the widgets engine and three of the runner's joined checks run there too. AI judges and personas don't run at flow steps yet. Whatever didn't run is listed as not run there, so the report never reads as if it checked the step. The design is in [ADR 0035](adr/0035-recorded-flow-format.md) (the format) and [ADR 0036](adr/0036-flow-credentials.md) (credentials).

A recorded flow describes a journey through a site, such as "sign in, add a book to the basket, check out", so a scan can reach pages that need a form filled in or a button pressed. A flow is a small JSON file, conventionally named `*.flow.json`. It is data, not code: it lists steps, and Clear A11Y decides how to carry each one out.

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
    { "do": "type", "target": { "label": "Password" }, "value": "${secret:shop-password}" },
    { "do": "click", "target": { "role": "button", "name": "Sign in" } },
    { "do": "waitFor", "text": "Your account" },
    { "do": "go", "url": "/basket" },
    { "do": "scan", "state": "basket" }
  ]
}
```

## Running a flow

```sh
export CLEAR_A11Y_FLOW_SHOP_USER=reader@example.test
export CLEAR_A11Y_FLOW_SHOP_PASSWORD='a test account password'
clear-a11y scan https://shop.example.test/ --flow flows/checkout.flow.json
```

- `--flow` can be repeated, and adds to `flows.files` in the config. Only the flows you name run.
- The URLs you list are scanned first, as always. Then each flow runs from its `start`, in a fresh browser context, once per viewport (or per viewport in its own `viewports` list). Flows don't start a crawl.
- The flow may only visit the origins of the URLs you list and the origins in `flows.allowOrigins`. If a step lands anywhere else, the flow stops there and nothing on that page is scanned or typed into. The origin is checked after every step, again just before each `type` step fills a field, and on both sides of a `scan` step: if the page moves to another address while it is being scanned (a delayed redirect, for example), that step's findings are dropped and the flow stops. After a click or a key press the flow waits briefly (up to 750 ms) for a navigation that started, then for the page to load.
- Flow time counts against the run's time limit: each flow, at each viewport, gets `timeoutMs` once for its steps plus once per `scan` step. A `scan` step's replays (below) have their own budget of `timeoutMs` per replay, counted from when the engines on the live page finish, and the time they take isn't charged to the flow's steps, so a slow replay can't leave the later steps without time. When that runs out the flow stops between steps with the reason "the flow ran out of time (timeoutMs)", and each step's own timeout is cut to what is left.
- Findings at a `scan` step get the page state `<flow id>/<state>`, for example `checkout/basket`, so their ids stay the same from run to run while the flow keeps its id and labels.
- Every placeholder is resolved before the first step. If one is missing, that flow doesn't start: the report has a scan error naming the placeholder, and the flow's scan steps are listed as not scanned, so a fork's CI run without secrets shows a gap instead of a pass.

Run flows against a test or staging account, never a real customer's: a flow acts as whatever account it signs in as.

### Engines that change the page

Loading the address of step 7 of a checkout usually doesn't bring back step 7. So engines that change the page (they press keys, move the pointer, resize the window) never run on the live page the flow goes on from, and never reload a step's address. Instead, each one gets its own copy of the step: the flow is replayed from its `start` up to that `scan` step in a fresh browser context.

- **At most 3 replays per `scan` step by default**, because each replay repeats the journey and whatever it does (signing in, adding to a basket). `flows.maxReplaysPerScan` sets the limit (below). The limit counts per `scan` step and viewport, and counts the first copy each engine gets, every further copy an engine asks for, and replays that failed.
- **Who gets replays, in order.** The keyboard, visual and accessibility-tree engines first, then the state explorer and the widgets engine, then state discovery (finding menus, dialogs and form errors), then the runner's joined checks the page needs: links shown on hover, the Tab walk at 400% zoom and with larger text, and the check for a way to skip repeated navigation, and last the [text spacing journey check](#text-spacing-along-the-journey) (only above the default limit, and only at the flow's last `scan` step that gets replays). Each gets its first copy in that order while the limit lasts. The replays left after the first copies are shared equally among those that got one; a share left unused passes to the next. With the default 3, the keyboard, visual and accessibility-tree engines take all three, as before. Anything with no first copy is listed in the step's `enginesNotRun`. An engine that needs another clean copy of the page beyond its share skips that check, and the report marks it as reaching a limit for that rule (`cap` in `incompletePages`).
- **No replays after a commitment, by default.** When the flow file doesn't set `restore`, a `scan` step gets no replays if an earlier step might commit something when it runs again:
  - it clicks a control, or presses Enter or Space on one, whose name looks like a commitment. The words are the same list the state explorer uses (below): "Place your order", "Pay", "Check out", "Submit", "Send", "Confirm", "Reserve", "Book", "Delete", "Cancel", "Clear" and more, as whole words. The name is read from both the flow file's target and the element the live run actually pressed. Each replay would press it again.
  - or the check can't tell what the step does: no name could be read (a `css` target on an element with no text or label), a key press has no target (it goes to whatever has focus), or Enter or Space lands in a form field (Enter submits the form).

  This leans to caution: a sign-in button named "Submit", or a search submitted with Enter, also stops replays. The step's record says why in `replaysSkipped`, the run logs a warning, and the engines that change the page are listed in `enginesNotRun`. Set `"restore": "replay"` to replay such steps anyway, for example a test shop that takes any number of orders. This default is set by Amendment 1 of [ADR 0035](adr/0035-recorded-flow-format.md).

- **Sign-ins are replayed.** Signing in isn't a commitment, so a flow that signs in with a button named "Sign in" or "Log in" does it again on every replay: up to `flows.maxReplaysPerScan` more times per `scan` step and viewport (3 by default). If the account locks after repeated sign-ins, use a test account, start from a saved session (`auth.storageState`) or set `"restore": "none"`.
- **`"restore": "none"`** in the flow file turns replays off, for journeys whose steps must not be repeated (a real payment, an email sent). Then the engines that change the page don't run at its steps, and the report lists them in the step's `enginesNotRun` and in `incompletePages`.
- **Replay pages close when their engine is done.** A replay an engine asked for that arrives after the engine finished (it timed out while the replay ran) is closed at once.
- **Each replay keeps the flow's guards.** It may only visit the allowed origins (checked before it starts, after each step and when it ends), it must end at the same address the flow reached (a replay that ends anywhere else isn't used), it types values only where the flow itself would, it has the step's replay budget, and its screenshots are masked when the flow typed a value ([Evidence on flow steps](#evidence-on-flow-steps)). A replay that fails is closed and still counts toward the limit. If an engine's replayed page moves to another address or origin while it works, that engine's findings at the step are dropped. Every browser context a replay opened is closed when the step's scan ends.
- **A request guard on every replay.** Each replay has its own browser context. Once its journey has run (and only then, so a sign-in still works), the runner puts a guard on that whole context before any engine or joined check sees the page. From then on, requests other than GET and HEAD are aborted from any page or frame. No frame can go to another document (the navigation gets an empty answer and the frame stays). Every new page is closed at once: a `target="_blank"` link or form, or `window.open`, which also does nothing. WebSocket messages are dropped (the replay wraps WebSocket `send` before its journey, and the guard turns the wrapper on). Replays also block service workers, whose requests a guard wouldn't see. No engine has to remember the guard, and engines that set their own guard keep it. When the guard stops something while an engine or check works, that engine is recorded as not finished at the step (`incomplete`), because it never saw what would have followed. That covers a request, a navigation, a new page or a WebSocket message, so a check that depends on a new window is recorded as not finished rather than passed. Requests the browser types as `ping` (`navigator.sendBeacon`, `<a ping>`) are aborted without being counted: telemetry fires on its own and would mark every engine as not finished. Not covered: WebRTC data channels and WebTransport. The live page the flow goes on from has no guard, because only read-only engines run there.
- **No commit-like or unreadable controls on a replay either.** Engines that press things never press a control with a commit-like name, or one whose name is empty, on a flow page: the visual engine's reflow check skips such menu toggles and carousel buttons, and the keyboard engine's trap check doesn't press an exit key the page advises when it ends in Enter or Space on such a control or in a text field. The skipped work is reported as not finished for its rule.
- **Some checks stay on the page's own load.** Checks that need a fresh load per control (the keyboard engine's pointer and overlay probes, the accessibility-tree engine's button and form probes, the widgets engine's keyboard contracts, the motion check) only run on a listed URL's default state, as before. The keyboard engine's check for a window opened while the page loads (F52) is reported as not finished at a flow step: a replay loads every page of the flow before the step, so the step's own load can't be watched alone.
- **The state explorer, widgets and state discovery on a flow step.** The step is the page's own state for them, and every reset is a replay, never a reload of the step's address. The state explorer keeps its route guard and presses no commit-like control and none with an empty name; the widgets engine's keyboard contracts press none either (a control whose name is empty or can't be read isn't pressed with Enter or Space, or clicked), and its probe that presses Enter on unlinked buttons to find hidden dialogs doesn't run there (the dialog rules are reported not finished). The Tab walk at zoom presses no nameless control and no button that would submit its form. Field values are never put in a finding's evidence on a flow step (a cut-off value could hold the start of a secret), and password, one-time-code and card field values never are anywhere. State discovery explores on a replay: after each candidate it tries to undo it without a reset (Escape, the pointer moved away, focus cleared, then what's visible compared with before). It takes another replay only when the page stays changed and its share allows, otherwise it stops and the state explorer is marked as reaching a limit. It keeps at most 3 states at a flow step. Each kept state is scanned on its own replays, by the engines that change the page and run in opened states, and its findings are labelled under the step: `checkout/basket>dialog:open#terms`.
- **Text spacing (1.4.12) at flow steps.** The visual engine's text spacing checks run on its replay of the step, as on a listed page. It applies the WCAG spacing (line height 1.5, paragraph spacing 2, letter spacing 0.12 and word spacing 0.16 times the font size) to the replayed page, reports text that is cut off or runs into other text (`visual/text-spacing-clipped`), controls that can't be clicked any more (`visual/text-spacing-control-lost`) and spacing locked by an inline `!important` (`visual/text-spacing-inline-important`), then removes what it added. So a due date on a signed-in page, or a note on a checkout step, is checked for 1.4.12 in the state the journey leaves it in, which loading its address often can't bring back. The example flows `fixtures/flows/library-loans.flow.json` (a due date cut off after signing in) and `library-loans-ok.flow.json` (the correct pattern) are scanned by the runner's flow tests. The journey itself is replayed with the page's own styles: a step before the `scan` step that would stop working only with the spacing on (a button the wider text covers, pressed on the way) isn't checked. Replaying the journey with the spacing on would change how replays work, so it needs an amendment to ADR 0035 first.
- **What stays off at flow steps.** Route-change title checks, the menu pass at 320 px, comparisons across pages (except the form checks across the steps of a flow, below), AI judges and personas (which would send the page to a model before redaction of requests exists), and states opened inside other states. The report lists engines that didn't run in the step's `enginesNotRun`.
- **Time spent waiting for a replay isn't an engine's time.** The state explorer's, the widgets engine's, state discovery's and the zoom walk's own time budgets leave out the time spent waiting for replays. The step's replays still share the step's replay budget of `timeoutMs` per replay.

#### Choosing `flows.maxReplaysPerScan`

Set it in your configuration file, never in a flow file (a flow file can't raise it):

```json
{ "flows": { "files": ["flows/checkout.flow.json"], "maxReplaysPerScan": 20 } }
```

It is a whole number from 0 to 50; the default is 3. 0 turns replays off for every flow, like `"restore": "none"` in each file. A flow file that sets `"restore": "replay"` gets the configured limit, never more. Before the run, when a flow may be replayed more than 3 times at a step, the log names the flow and the most replays it may make (viewports × `scan` steps that may replay × the limit), and warns that a sign-in is repeated each time when the flow types into a field.

As a guide, for a typical checkout step: about 20 lets the state explorer, the widgets engine and the joined checks run with some resets; about 45 covers the step, states included. Each replay repeats the journey (typically 5 to 15 seconds for a sign-in and a few pages), so a larger limit makes the scan much slower, signs in more often and repeats what the journey does on the server (a basket gains an item per replay). Use a test account whose basket and orders are reset, and start from `auth.storageState` for accounts that lock after repeated sign-ins.

### What the report shows

The JSON report has a `flows` list. For each flow and viewport it holds the steps that ran (typed values shown only as their placeholders), whether the flow completed, stopped or never started, where it stopped and why, and each `scan` step:

```json
{
  "id": "checkout",
  "viewport": "desktop",
  "status": "completed",
  "scans": [
    {
      "step": 10,
      "state": "checkout/review",
      "status": "scanned",
      "url": "https://shop.example.test/checkout",
      "enginesNotRun": ["engine-widgets", "engine-states"],
      "replays": { "limit": 3, "used": 3, "failed": 0 },
      "skippedControls": [{ "selector": "#place-order", "name": "Place order" }]
    }
  ]
}
```

- `enginesNotRun`: engines that didn't run at this step: engines left without a replay (`"restore": "none"`, an earlier commit-like step, the limit used up before their turn, or a replay that failed or ended somewhere else), engines that change the page and can't run on a replay at all, and AI judges and personas (which would send the page to a model). The runner's joined checks are listed by name when they didn't get a replay: `hover-links`, `tab-walk-zoom`, `bypass-navigation` and `text-spacing-journey`; state discovery is listed as `engine-states`. Each is also in `incompletePages`, so a diff or a retest doesn't count their earlier findings as fixed.
- `replays`: the step's replay `limit`, how many were `used` and how many `failed`. When engines didn't run and the limit was used up, a higher `flows.maxReplaysPerScan` would run more of them.
- `replaysSkipped`: why no replay of this step was made, when none was (`"restore": "none"`, or an earlier step that presses a commit-like control or one the check can't judge).
- `skippedControls`: controls the state explorer will never press on this page, because their accessible name looks like a commitment or a destructive action. The words are matched as whole words, ignoring case (`COMMIT_PHRASES` in `@clear-a11y/core`): everything no engine presses on any page (`NEVER_PRESS_PHRASES`: delete, remove, discard, erase, wipe, destroy, deactivate, reset, clear history, clear data, clear messages, clear account, close account, close my account, cancel subscription, cancel membership, cancel order, cancel account, unsubscribe, log out, logout, sign out, signout, buy, pay, make payment, purchase, checkout, check out, place order, order now, subscribe now, transfer, send money and donate), plus order, send, submit, confirm, reserve, book, subscribe, clear and cancel on their own. A flow's own steps can still press such a control: the person who wrote the flow chose that step.
- A step that fails (a target not found or matching more than one element, a timeout, another origin) stops the flow. Scan steps already done keep their findings, the run records a scan error with the flow id, the step number and the reason, and the remaining scan steps are listed as not scanned. A failed step is never a finding, with one exception: a step that the live run and a control replay both complete, and that fails only with WCAG text spacing applied ([below](#text-spacing-along-the-journey)). Otherwise the tool can't tell a barrier from a flow that is out of date.

The CLI summary prints one line per flow, for example `Flow "checkout" (desktop): 3 of 3 scan step(s) scanned.`

The other reports show the same record in words:

- **HTML report.** A "Recorded flows" section (with JavaScript, the "Flows" view in the sidebar). For each flow and viewport: its name, its result ("Finished", "Stopped at step 5" or "Did not start", with the reason), its id and file, the steps that ran in plain words (`type into label "Password": ${secret:pw}`, never the value), and each `scan` step with a status in words:
  - **Scanned by every engine**: every engine of the scan ran there and finished. That still isn't a pass: automated checks cover only part of WCAG.
  - **Partly checked**: an engine didn't run there (`enginesNotRun`), didn't finish (`incompletePages`) or failed (a scan error at that state). The step's findings come only from the engines that ran, and the report says so.
  - **Not scanned**: the flow stopped before that step, at it, or never started. It shows no findings count, because nothing checked it.

  Each scanned step links to its findings (up to 10, then a count and the state to search for), lists the engines that didn't run and why, the engines that didn't finish and why, its scan errors, why replays were skipped, the replays used of the limit (with the setting that would run more engines), and the controls the scan left alone. The status is text, with a different border style as a second cue, never colour alone.

- **Markdown** (the GitHub Action's job summary and the MCP server's `get_report` markdown): a "Recorded flows" section with the same content as lists.
- **SARIF**: the run's `properties.flows`, one entry per flow run with its status, summary, steps and scan steps. No results are added: a flow that stopped is not a finding.

Everything in these views comes from the result after redaction, so a typed value appears only as its placeholder.

### Text spacing along the journey

People who need more space between lines, letters and words set it once, in a user style sheet or a browser extension, and it applies to every page they visit. [1.4.12 Text Spacing](https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html) asks that no content or function is lost with that spacing. engine-visual checks each `scan` step as the journey leaves it. The text spacing journey check ([ADR 0035, Amendment 6](adr/0035-recorded-flow-format.md)) checks the journey itself: a "Continue" link covered by a note that grew, or a field hidden on step 4, stops a person with text spacing from ever reaching step 5, and no `scan` step sees it.

- **When it runs.** Once per flow and viewport, at the flow's last `scan` step that gets replays (so never past a commit-like step, and never with `"restore": "none"`), when engine-visual runs with its text spacing checks on (`visual.textSpacing`). It comes last in replay order and never gets a replay at the default limit of 3, so nothing changes unless you raise `flows.maxReplaysPerScan`; until then it is listed as `text-spacing-journey` in the step's `enginesNotRun` and as `incomplete` for its rule.
- **What it does.** It replays the journey up to that step in a fresh browser context, with the WCAG spacing added to every page and frame before the journey starts (line height 1.5, letter spacing 0.12em, word spacing 0.16em and 2em after paragraphs, the style sheet engine-visual uses). The steps run exactly as on any replay: the same targets, values, waits and timeouts. When every step completes, nothing was lost on the way. When a step fails, nothing more is pressed or typed on that replay; the check reads what stopped it and closes it. Then one more replay runs without the spacing (the control), up to and including that step.
- **When it reports.** Only when the control completes the step, the spacing replay failed it at the same address, and the step's target was found there but not usable: covered by another element at its centre, outside the window even after scrolling, no longer shown, or pushed outside a box that hides its overflow (or, for a `waitFor`, the content is on the page but never shows). Then it reports [`visual/text-spacing-step-blocked`](rules/visual/text-spacing-step-blocked.md) (`likely`, never `violation`: timing or server state can still differ between replays). A target not found, another origin or address, time running out, or a control that fails too is no finding: the check is recorded as run, with its rule `incomplete` for the step. No replay left for the control is `cap`.
- **Cost.** One replay, and one more when a step fails, from the step's limit and replay budget, failed replays included. Each repeats the journey and any sign-in.
- **Safety.** Both replays are ordinary replays of the step: allowed origins checked before, during and after, a fresh context closed as soon as the check is done, the flow's abort signal and deadline, values typed only by the replay, the request guard once the journey ends, and redaction of everything reported. Every replay clicks only at a point the browser's own hit test puts on the target itself, with a mouse click at exactly that point. There is no `force` and no trial click, which would send real mouse events. The hit test runs over the DevTools protocol, outside the page's scripts, and reaches into closed shadow roots. The walk from the element there up to the target runs in an isolated world. A point on an element drawn over the target is refused, and so is a point on another control inside the target, such as a "Delete" icon in a clickable card. Frames, embedded objects, labels of other controls and other components' shadow trees count as controls too. The walk follows the click's event path, so the slotted label of a web-component button counts as part of the button. Harmless things inside a target don't block a click: an SVG icon, a broken image, a tooltip's hover or touch listeners. An element inside the target with click listeners of its own (analytics, a ripple, a framework's handler on an inner `<span>`) doesn't stop a live click: the live run clicks it as a plain click would, and notes its listeners. It tries the target's padding only when every centre is covered or clipped. Before pressing, the replay moves the mouse to the point, waits for animations and two frames, and checks the point again, so a button that only shows on hover is caught. It then presses and releases without moving. A shadow host between the point and the target fails the step too, which covers slotted text inside a component's button. These checks apply to live replays as well as spaced ones. The two text spacing replays also click the same element inside the target that the flow's own run clicked. It is found again by its position under the target and a fingerprint of its attributes and text, compared after hovering, as the flow's own run recorded it. The replay tries the same place in it first. If that element changed, the click is declined. The click listeners are compared too, on each element on the way and on the target itself: each by its type, whether it captures, its place in the page's code and a hash of that code. A listener the flow's own run didn't note at the same place (a new one, a second one of the same type, an `onclick` swapped for another) declines the click. So do changed `title`, `aria-*` or `data-*` attributes on the target, and a click on a custom element's own text or slotted content when its shadow root is closed, because where a closed root puts that content can't be seen. So the spacing can't move a click onto another element inside the target, such as a `<div>` that React's delegated events handle. Live replays still click any point on the target itself; on those, such an element can't be told apart from plain content. Its text is part of the target's name, and the names of nested controls and elements with an `onclick` attribute (`aria-label`, `title` or text) are read apart, so a commit-like word there, or a nested name that can't be read, stops replays past the step (unless the flow sets `"restore": "replay"`). When the check declines a click on a text spacing replay (another control, a shadow tree, a hover change, not the live run's element), the step is not checked. It isn't reported: the rule is listed as `incomplete`, and the reason is in the step's replay failures. Only a control that the check's own measurement finds covered, clipped, out of view or hidden gives a finding. A layout change in the moment between the second check and the press isn't caught. The guarantee is against the spacing's side effects on layout and on the page's listeners, not against a page whose code picks its action from layout (sizes, overflow, pointer coordinates, or state it sets in response to them, such as ResizeObserver, matchMedia or container size), from attributes outside the fingerprint, or that dispatches through one shared function (jQuery, a framework's root listener): no click check can rule these out. Such a page gets the same click on the same element, with the same listeners, and can still act differently. The spacing can make a step fail, but it never makes the step press a different control. The names of controls inside a clicked target are read apart from its own name, and a commit-like one makes the step commit-like. A nested control whose name has no letter or digit (an icon-only button, a "×") makes the step `unknown`. Either way, no replays are made past it by default. No screenshot is taken. The raw browser error is never stored or logged (it can quote page markup); the finding says why in a fixed category, and describes the step with its placeholders only. Every read the check makes of a page (the failed step's target, and the control's element) is cut to the time left in the step's replay budget and ends when the step closes. The check builds selectors itself, never with helpers the page could have defined, and its style sheet is kept in its own element, so a page element that uses the same id can't switch the spacing off.

### Checks across the steps of a flow

Two checks need more than one page, and a flow gives them the journey in its exact order. When engine-states runs, the runner reads each `scan` step's forms on the live page, before any engine: each form's fields (type, name, `autocomplete`, label, and whether the field is shown, editable and already holds a value; never the value itself), its submit buttons, links, checkboxes and selects, and the page's links, buttons, title and main heading. This only reads the page: nothing is typed, pressed or submitted, and the read takes no replay. When the run ends (completed, or stopped after some steps were scanned) it follows the steps in order:

- [`states/redundant-entry`](rules/states/redundant-entry.md) (3.3.7, `needs-review`): a step whose form asks, with empty fields, for what a form on any earlier `scan` step of the same run asked (the same `autocomplete` field, ignoring `shipping`, `billing` and sections, or the same label), with no "same as" choice, saved answer or suggestion list to reuse it. In a flow no form has to submit to the later step: the flow's order is the journey.
- [`states/error-prevention-missing`](rules/states/error-prevention-missing.md) (3.3.4, `needs-review`): a step whose form commits a payment or agreement (a commit-like submit name such as "Pay £184.00 now", with an amount, a payment field or an agreement field), where the step is no review step, the form has no confirmation checkbox, and the **next** `scan` step is no review step and shows no cancel, undo, change or amend control. It also asks about a step whose form deletes stored data ("Delete my account", "Remove saved card"), only when the flow's own steps pressed that control on the way to the next `scan` step, where the step doesn't ask to confirm and the next `scan` step is no confirmation step and offers no undo, restore or cancel control and no grace period ("You can restore your account within 30 days"). The last `scan` step is never judged: nothing after it was scanned.

Both name the step (`<flow id>/<state>`) in `page.state`, and the earlier or next step in `evidence.data`. A field the flow typed into before the `scan` step holds a value, so it counts as filled. Labels are page text, never typed values, so nothing these checks report can carry a placeholder's value. A scan of plain pages runs the same checks without a flow, joining pages only where a form submits to another scanned page (see the rule pages).

## Top-level fields

| Field            | Required | What it is                                                                                                                                 |
| ---------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `format`         | yes      | Always `"clear-a11y-flow"`.                                                                                                                |
| `version`        | yes      | `1`. A file with a newer version is refused with a message naming both versions.                                                           |
| `id`             | yes      | Letters, digits and dashes, up to 40 characters, unique within a run. Findings at a `scan` step get the page state `<id>/<state>`.         |
| `name`           | yes      | Plain words, shown in reports. Up to 200 characters.                                                                                       |
| `start`          | yes      | The absolute `http://` or `https://` URL the flow opens first.                                                                             |
| `steps`          | yes      | 1 to 200 steps, with 1 to 50 `scan` steps.                                                                                                 |
| `viewports`      | no       | Names from the config's `viewports`. The flow runs only at those.                                                                          |
| `restore`        | no       | `"replay"` (the default) lets engines that reset the page replay the flow up to a `scan` step. `"none"` is for journeys with side effects. |
| `startSignedOut` | no       | `true` starts without the session in `auth.storageState`, for example to scan the sign-in page itself.                                     |

## Steps

| Step      | Fields                                      | What it does                                                                      |
| --------- | ------------------------------------------- | --------------------------------------------------------------------------------- |
| `go`      | `url`                                       | Loads the URL, resolved against `start` when it is relative.                      |
| `click`   | `target`                                    | Clicks the target.                                                                |
| `type`    | `target`, `value`                           | Clears the field and types the value (literal text or one placeholder).           |
| `select`  | `target`, `option`                          | Chooses an option of a `<select>` by its visible text or its value.               |
| `check`   | `target`, optional `checked` (default true) | Checks or unchecks a checkbox or radio button.                                    |
| `press`   | `key`, optional `target`                    | Presses one key: `Enter`, `Escape`, `Tab`, `Space`, an arrow key, or a character. |
| `waitFor` | exactly one of `target`, `text`, `url`      | Waits until the target or text is visible, or the address contains `url`.         |
| `scan`    | `state`                                     | Scans the page as it is now. `state` is letters, digits and dashes, unique.       |

Every step may also have `timeoutMs` (default 10,000, at most 60,000) and `note` (a comment for people).

## Targets

A target names one element. Prefer the first two: a flow that finds its controls by name is also checking that those controls have names.

- `{ "role": "button", "name": "Sign in" }`: ARIA role and accessible name.
- `{ "label": "Email" }`: a form field by its label.
- `{ "text": "Your account" }`: an element by its visible text.
- `{ "css": "#email" }`: a CSS selector, for elements with no usable name. It is always used as CSS: Playwright selector chains (`>>`) and engines such as `xpath=`, `text=` or `internal:` are refused, and so are Playwright's own pseudo-classes (`:has-text()`, `:text()`, `:text-is()`, `:text-matches()`, `:visible`, `:nth-match()`, `:light()` and the layout ones such as `:right-of()`), which aren't CSS. CSS comments (`/*`) are refused too.

## Passwords never go in the file

A `type` value is either literal text (for test data that isn't secret, such as a search term) or exactly one placeholder:

- `${env:CLEAR_A11Y_FLOW_NAME}` reads an environment variable. Only names that start with `CLEAR_A11Y_FLOW_` are allowed, so a flow from someone else can't type `GITHUB_TOKEN` or a cloud key into a page they can read.
- `${secret:name}` reads `name` from the local secrets file, `.clear-a11y/secrets.json` by default (`flows.secretsFile` in the config). The file must be ignored by git and readable only by you (`chmod 600`).

A placeholder is the whole value. Write `$${` for literal text that contains `${`. Literal text typed into a password, one-time-code or payment field is refused: those need a placeholder.

**The secrets file** is read only when a flow uses `${secret:}`, and only the names the flows use are kept. It is refused when git tracks it or wouldn't ignore it (the runner asks `git ls-files` and `git check-ignore`), and on macOS and Linux when other users can read it. Add `.clear-a11y/` to your `.gitignore` and run `chmod 600 .clear-a11y/secrets.json`. Without git installed, only the permissions are checked, with a warning.

**Values never reach a report.** Every value resolved from a placeholder is replaced with `[redacted]` in findings (before the finding id is computed, so ids don't change when a password does), errors, the flow record, run events and the log. Matching ignores case and also covers the value's URL-encoded form (with `%20` or `+` for spaces), its HTML-escaped form (also in markup that escapes some characters and leaves others raw, since entities are decoded before matching), the value with its runs of spaces collapsed to one, and its CSS-escaped form, as `CSS.escape` writes it into a selector built from an `id` or class that holds the value (`#\31 234abcd\!`, `#account-jane\.doe\@example\.com`, `#my\ secret`: at the start of the name and inside it, also with the backslashes doubled as a selector quoted in a JSON or JavaScript string shows them). A text cut short with `…` or `...` whose end is the start of a value (4 characters or more) has that end replaced too. **Encoded copies** are replaced as well, for values of 4 characters or more ([#565](https://github.com/greenpioneersolutions/clear-a11y/issues/565)). **Base64** is found by decoding: every run of base64 characters (standard and URL-safe, padded or not, with CSS escapes such as `\+` or a leading `\30 ` and `%2B`, `%2F` and `%3D` in either case read as the characters they stand for) is decoded at each of its four alignments and searched for the value's UTF-8 and Latin-1 bytes. So a value of any length from 4 characters is found, wherever it sits in a longer base64 string. **Escapes** are found by decoding too: decimal and hex HTML entities (also escaped a second time, as `&amp;#104;`, and with leading zeros), JavaScript and JSON escapes (`\u0068`, `\u{0068}`, `\x68`), CSS hex escapes (`\68 `) and percent-encoding (`%68`), each also mixed with plain characters. **Hex** of the value's bytes is matched in either case, when it is at least 8 digits long. Only the characters that hold the value are replaced, and for base64 up to 3 more characters on each side, so the rest of a URL path or a selector stays readable. Values shorter than 4 characters are not replaced in text (they would mangle ordinary words), and the run warns about them by placeholder. Screenshots of a flow that types a value from a placeholder are masked ([Evidence on flow steps](#evidence-on-flow-steps)). A value the site itself shows inside an image or a canvas can't be found; use test accounts with test data.

**Keys and other objects.** Redaction walks every part of a finding and of the scan result, not only string values. Object keys are redacted too, so a `data` object keyed by a selector, a name or a URL that holds a value can't carry it in the key. When two keys become the same after redaction, both are kept, as `[redacted]` and `[redacted]#2` in their original order, so no evidence is dropped. Map keys and values and Set values are walked the same way. An error's message, stack and cause are redacted. Other objects come out as the plain data `JSON.stringify` would write. Dates are copied. Binary data (screenshots, byte arrays) is left as it is: nothing decodes it as text, and screenshots are masked when they are taken ([#565](https://github.com/greenpioneersolutions/clear-a11y/issues/565)).

## Evidence on flow steps

Findings on flow steps carry the same evidence as on any page: selectors, accessibility-tree text, announcements and, when screenshots are on, screenshot crops. When a flow types a value from a placeholder, every screenshot taken at its `scan` steps, on the live page and on each replay, is **masked** before it is cropped or saved (ADR 0036, section 4). The masked areas are painted solid black:

- **Every field that could hold typed text:** each `<input>` except buttons (`button`, `submit`, `reset`, `image`), checkboxes, radios and hidden inputs, plus `<textarea>`, `<select>`, editable regions (`contenteditable`) and elements with the role `textbox` or `searchbox`. Fields are masked whether or not the flow typed into them, so a value the site copies into another field is covered too. A finding about a field still has its crop; the field itself is black in it.
- **The text of every element that shows a value,** such as "Signed in as reader@example.test" when the email came from a placeholder. The text is matched the same way as for redaction (ignoring case, URL- and HTML-encoded, a cut-off start before an ellipsis, runs of spaces read as one), and also with spaces and the separators ` - . ( ) /` removed on both sides, so a card number shown as `4242 4242 4242 4242` or a phone number written `(020) 7946-0000` is found too. A button's label (`<input type="submit" value="…">`) and an image's alt text (shown when it doesn't load) count as text. A value split across elements (`Signed in as <b>reader@</b>example.test`) is found in the smallest element that holds all of it. That element's box is masked, and so is every piece of its text that lies outside the box: text of an element shown with `display: contents` (which has no box), text that runs past a narrow `nowrap` box, and text in a child positioned somewhere else get boxes of their own, measured where the browser draws them.
- **Embedded documents** (`iframe`, `frame`, `object`, `embed`) and **hosts of closed shadow roots** are masked whole: their contents can't be read one by one. Closed shadow roots are found and measured over the Chrome DevTools Protocol (CDP). A closed root that draws anything outside its host's box (an autocomplete list, a tooltip, a fixed toast) or whose host has no box of its own (`display: contents`, or 0 × 0 with positioned children) refuses the screenshot.

The page's text is read and matched in the scanner, never in the page: the values aren't sent to the page to look for them. For each screenshot the elements to mask get a one-off attribute (`data-clear-a11y-mask`) and the extra boxes are drawn in one absolutely positioned layer. The shot is then taken on a frozen page with boxes the scanner draws itself (below), and all of it is removed right after.

**Only the layout the masks were measured in is captured.** A full-page capture makes Chromium lay the page out again, so fixed, sticky and viewport-sized content can move away from the masks. On these steps an element crop is taken from the viewport instead: the page is scrolled so the crop is in view, captured, and scrolled back. A crop taller or wider than the viewport, and a full-page capture with no crop, aren't taken.

**No mask, no screenshot.** The screenshot isn't taken when what to mask can't be found within 3 seconds, the page has more than 20,000 elements or 500,000 characters of text, checking the text would take more than 2 million characters of matching, a piece of text needs more than 500 extra boxes, a box doesn't land on the text it should cover (a transformed page), or a closed shadow root can't be masked whole (above). Right after each screenshot the page is read again: if any piece of text that then shows a value lies outside the masked boxes, or a closed shadow root's host isn't marked or now draws outside its box, the screenshot is dropped.

**The shot is taken on a frozen page, and the image is checked.** The page can read as masked while the picture isn't: its CSS could hide or recolour a mask overlay, move a field away from its box only while the box is there, or draw a copy of a value somewhere else with a paint effect (a filter, a reflection, a shadow, a backdrop filter) while every box stays black. So each masked screenshot is taken like this, over the Chrome DevTools Protocol, one capture per page at a time:

1. A running view transition is waited for, up to 4.5 seconds (the browser draws snapshots of the old page above it, values included). Transitions on the whole document and scoped ones on elements, also inside open shadow roots, are looked for. If one still runs after the wait, or starts during the capture, that screenshot is dropped; later screenshots are taken as usual. In headless Chromium a cross-document transition stays active for about 4 seconds after the navigation, whatever its duration, and in Chromium 149 the page can't be captured at all after one (unmasked screenshots time out too), so its masked screenshots are dropped when the capture times out. Then the page's animations and transitions are paused, including any that start during the capture (for example CSS reacting to the mask layer with `:has()`), and so are SVG animations. They carry on afterwards, even when the shot fails or times out.
2. From an isolated script context the page's scripts can't patch, every field and every marked element is measured, and a solid box of the mask colour is drawn over each, in one layer in the browser's top layer (above modal dialogs and popovers), with inline `!important` styles. Page CSS that styles the layer's `::backdrop` (which could draw the page again above it) refuses the screenshot.
3. The area is captured: this is the image that is stored.
4. The masked content is hidden for a moment and the same area is captured again; then the page's own styles are put back. Text fields and drop-down selects get transparent text, so their border, shadow and focus ring stay; every other masked element (a list item showing a value, a date field, an iframe, a list-box select) is made fully transparent, and the shadows, outlines (focus rings) and list markers that it and the elements inside it draw outside its box are measured. Every pixel of the stored image must then be inside a masked box (checked in step 6), painted over with the mask colour, or the same in both captures. A copy of a value drawn by a paint effect disappears with the value, so a pixel that differs anywhere else drops the screenshot, with the message that the area outside the masked boxes could not be verified. Painted over: the measured shadows, outlines and markers of the elements made transparent, and content that changes by itself (a video, an animated image, a canvas animation). That is found with two more captures with nothing hidden, taken only when the first two differ: every area of pixels that differs between plain captures is grown by 2 pixels and painted over as a rectangle, so a copy of a value under it is painted over too. If more than a quarter of the image would be painted over, the screenshot is dropped.
5. The boxes are measured before the first capture and after every capture. A box that moved by more than half a CSS pixel, went missing, shrank to nothing or appeared, or a change in which elements are masked, drops the screenshot.
6. The stored image is decoded, and every masked area must be solid mask colour in it, or the screenshot is dropped. The check allows for anti-aliasing at the edges (each area is shrunk by 1 device pixel per side), checks only the centre pixel of an area smaller than 3 × 3 device pixels after that, and checks every other pixel inside each area (overlapping areas once). An image that can't be decoded is dropped.

Only `clip` and `scale` are used on these steps (the page is frozen, so `animations` doesn't apply). PNG only: a JPEG, a `path`, a `quality`, extra `mask` locators, a `style` and `omitBackground` are refused. A fractional crop is grown to whole CSS pixels first. Each capture has 10 seconds.

**The limits.** A page script that moves content during the capture (between the measurements and the shots) is out of scope: the page already holds the values it would expose. The checks are aimed at what a page's CSS and its ordinary behaviour can do to the mask, not at a script built to defeat it. CSS that reacts to a field isn't hidden: `:valid`/`:invalid`, `:placeholder-shown` and `field-sizing: content` show a yes/no answer or a length, and attribute selectors can show the whole value when the page's own code copies it into the field's `value` attribute (below). The mask layer is a `div` with the attribute `data-clear-a11y-mask-layer` and `popover="manual"`, which page CSS can target; what that CSS does is caught by the freeze, the measurements and the two image checks, not prevented. Chromium only ([ADR 0035, Amendment 5](adr/0035-recorded-flow-format.md)).

These refusals are expected, not leaks:

- **Without CDP** (any browser but Chromium) closed shadow roots can't be found, so every screenshot on these steps is refused.
- **A page whose CSS hides, changes or moves the mask** (above) gets no screenshots on these steps. So does a shot where a masked area is covered or moved while it is taken: something the page draws above the mask layer, a script that moves a field, or, in a headed browser, a scrollbar over a field at the edge. So does a page with a paint effect that copies a masked area outside the boxes (above), any `::backdrop` rule that matches the mask layer, changing content over more than a quarter of the image, and a masked element made transparent whose own paint reaches outside its box in other ways than a shadow, outline or list marker (positioned children, glyphs overflowing a tight line height) or that sits inside an ancestor's `drop-shadow` filter. Areas that are painted over show as black rectangles in the stored image.
- **Very short values** (4 characters, or a value that is only digits once separators are removed, such as a 4-digit code) match many places on a page. Each match is masked, and a page that would need more than 500 extra boxes refuses its screenshots. The step's artifact sink stores only images taken with the mask, so a capture an engine took another way is dropped rather than saved:

- engine-keyboard measures the focus indicator from crops taken without a mask (a mask would change the measurement); those crops stay in memory and are never stored. For a focus finding (`focus-not-visible`, `focus-indicator-contrast`, `focus-not-visible-forced-colors`) it then takes a separate, masked crop of the same area while the same element still has focus at the same place, and stores that one (`evidence.data.screenshotMasked`). It shows the focused state only, without the before-and-after panels, and the mask may cover part of the focus ring where the ring touches a field or a shown value: the measurement came from the unmasked crops, so the finding's numbers are unaffected. Every number in the finding's evidence and message (changed-pixel counts, ring colours, contrast ratios) comes from the unmasked crops; only the image comes from the masked one. The crop for `focus-not-visible-forced-colors` is taken in forced-colors rendering, as it was measured; the mask stays black there, and the page's own elements keep their forced colours. At most 3 masked focus crops are attempted per step and viewport (live page, replays and opened states together), so the extra mask work stays small; a crop the mask refused, one dropped because focus moved, and a hidden control's whole-viewport crop each count as one. No crop is stored, and the finding keeps its focus path and measurements, when focus moved, the element's box moved or the page scrolled (checked before and after the masked crop), when the mask refuses the shot (the rules above), once the 3 are used, for focus inside an iframe (masked whole), and for arrow-key moves inside widgets such as tabs and listboxes. That check covers only focus, scrolling and the element's own box, not other changes inside the crop (a ring a script draws, content redrawn in place, fixed or sticky content), so a crop that matches the measured state is best effort ([ADR 0035, Amendment 4](adr/0035-recorded-flow-format.md), accepted 2026-12-31).
- engine-visual's capture of the area hover content covers is measured the same way and not stored; the capture of the content itself is masked and kept.
- Captures that are only measured and never saved (contrast pixels, canvas colours) aren't masked and don't need to be.

The step's log line counts the screenshots that were masked, not taken (including those dropped by the measurements or the image check), and not stored (by artifact name).

**What masking can't cover.**

- **Part of a value.** A site that shows only part of a value ("card ending 1234", "•••• 1234", "r…@example.test") isn't matched: only the whole value, or its start cut off before an ellipsis, is.
- **Short values.** Values shorter than 4 characters (a card security code, a PIN) are not matched in text, as for redaction; only their fields are masked.
- **Values that aren't page text.** A value drawn into an image, a canvas, a video or an SVG image, written by CSS (`content: attr(...)`), rendered by a plug-in, or changed beyond case, encoding and separators (spelled out, reordered, translated) isn't found.
- **A page script that moves content during the capture.** Out of scope (above): the page already holds the values.
- **What the page's own CSS can read from a field.** CSS reacting to `:valid`/`:invalid`, `:placeholder-shown` or `field-sizing: content` can show whether a value passes the field's rules, whether the field is empty, or how long it is. When the page's own code copies the typed value into the field's `value` attribute (some frameworks, React for one, do this for controlled inputs), attribute selectors such as `input[value$='t']` can show substrings of it, and with enough of them the whole value. This is out of scope, like other behaviour of the page's own code, and isn't detected.
- **A second copy inside a match.** A copy of a value that starts in an element's own text and ends inside a child that also shows the value can leave its first characters visible.

Masking is a safety net, not a guarantee: use test accounts with test data. Flows that type only literal text (not secret) keep unmasked screenshots, as on any page.

## Converting a Chrome DevTools Recorder recording

You don't have to write a flow by hand. Record the journey in Chrome, then convert the recording into a flow file and read it before you use it. The conversion is offline and nothing in the recording runs: Clear A11Y never replays a Recorder file directly.

1. **Record.** In Chrome, open DevTools, then the **Recorder** panel (More tools > Recorder). Start a new recording, go through the journey (sign in, add to basket, check out) and stop. Use a test account with made-up data.
2. **Export.** In the Recorder panel, choose **Export > JSON** and save the file, for example `checkout.json`.
3. **Convert.**

   ```sh
   clear-a11y flow import checkout.json -o flows/checkout.flow.json
   ```

   `clear-a11y flow convert` does the same. Without `-o` the flow is written beside the recording as `checkout.flow.json`. An existing file is never overwritten unless you pass `--force`. `--id <id>` sets the flow id (by default it comes from the recording's title).

4. **Review.** The command prints a warning for every step it changed, dropped or couldn't convert. Read the flow, check each target, rename the scan steps, and set the placeholders it lists. Then run it with `clear-a11y scan <url> --flow flows/checkout.flow.json`.

**Typed text is never copied.** A recording stores everything you typed, passwords included, and a flow file gets committed. So every field's text becomes a `${secret:name}` placeholder named after the field (`${secret:password}`, `${secret:email}`), and the command lists them. Put the values in `.clear-a11y/secrets.json`, or change a placeholder to `${env:CLEAR_A11Y_FLOW_<NAME>}` for CI ([Passwords never go in the file](#passwords-never-go-in-the-file)). The command also names the fields that look secret (their selectors mention a password, passcode, PIN, one-time code, payment card with `cc-` autocomplete, CVV, IBAN, SSN, token or secret): use a test account for those, never a real one. Literal test data that isn't secret, such as a search term, can be typed back into the flow by hand once you have read it. Typed text is also kept out of every selector, address, name and hint in the flow, including text typed one key at a time and a code split over several boxes (their joined value), in its URL-encoded, HTML-escaped and CSS-escaped forms too: a selector or address that contains it isn't used, and if it still turned up in anything taken from the recording the command would refuse to write the file.

**Addresses.** The part after `#` is always dropped (it can carry a token, as in `#access_token=`). A page load whose address has a query parameter that looks like a credential (`token`, `code`, `key`, `auth`, `session`, `sig`, `password`, `otp`, `nonce`, `state`, `jwt`, `ticket`, `magic` and the like, as in a magic sign-in link) becomes a TODO step, with a warning naming the parameter but never its value. Other parameters are kept. If the first page load can't be used, and no later one can start the flow, the command says why and writes nothing.

**How steps map.**

| Recorder step                                                         | Flow step                                                                                                                                                                                                                                        |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `navigate`                                                            | The first one is the flow's `start`; later ones are `go` steps (relative to `start` on the same origin).                                                                                                                                         |
| `click`                                                               | `click`. A `doubleClick` becomes one click and a long press a plain click, with a warning. A right or middle click is a TODO.                                                                                                                    |
| `change`                                                              | `type`, with a placeholder. A field Recorder names as a `combobox` or `listbox` gets a warning: if it is a `<select>`, change the step to `select`.                                                                                              |
| `keyDown`                                                             | `press`, for the keys a flow supports (`Enter`, `Tab`, `Escape`, the arrow keys and so on). Character keys pressed one by one are not copied (they could spell a password) and become one TODO. Key combinations are a TODO. `keyUp` is ignored. |
| `waitForElement`                                                      | `waitFor` the target. Count, attribute and property conditions are dropped with a warning; a wait for an element to go away is dropped.                                                                                                          |
| `setViewport`, `scroll`, `hover`, `close`, `emulateNetworkConditions` | Dropped, with a warning. The flow runs at your configured viewports and scrolls to what it acts on; it can't hover.                                                                                                                              |
| `waitForExpression`                                                   | Dropped, with a warning. Its JavaScript is not copied: flows never run code.                                                                                                                                                                     |
| `customStep`, steps in another tab or a frame, unknown steps          | A TODO step.                                                                                                                                                                                                                                     |

**Selectors.** From each step's alternative selectors the converter picks, in this order: an `aria/` selector with a role, as a role and name target; an `aria/` selector without a role, as a label (for typing) or a text target; a `text/` selector, as a text target; an XPath of the form `//*[@id="x"]`, as the CSS `#x`; then a plain CSS selector that the flow format accepts. `pierce/` selectors, other XPath and selector chains into shadow roots are never used, because a flow can't reach into a shadow root.

**Scan steps.** The converter adds a `scan` step at the start, after each navigation (a `navigate`, or a click or key press that Recorder saw navigate, preceded by a `waitFor` on the new address) and at the end, labelled from the page's address (`sign-in`, `basket`). Rename them, remove the ones you don't need, and add more where the page changes without a navigation, such as an open dialog or a form error.

**TODO steps.** A step the flow format can't express is written as `{ "do": "TODO", "recordedStep": 7, "recordedType": "click", "note": "..." }`, with the step's selectors as a hint when they hold no typed text. A flow with a TODO step fails validation, so it can't run until you replace or remove each one, and the command exits with code 1. A recording that can't be converted at all (not JSON, not a Recorder export, larger than 1 MiB or 1,000 steps, no page load to start from, or a flow over 200 steps) is refused with exit code 2 and no file is written.

In code, `recorderToFlow(recordingJson, { id })` from `@clear-a11y/core` returns `{ flow, warnings, todos, placeholders, valid, issues }`.

## Limits

Flow files are untrusted input, like page content. Before anything runs, the whole file is checked:

- at most 256 KiB, 200 steps and 50 `scan` steps;
- names, labels, text and notes up to 200 characters; ids and state labels up to 40;
- unknown fields and unknown step kinds are refused, not ignored;
- `start` and `go` URLs must be `http:` or `https:` (no `javascript:`, `data:`, `file:` and so on) and can't contain a user name or password;
- there is no step that runs JavaScript, uploads or downloads a file, or changes browser settings.

The pages a flow visits are untrusted too. The scanner's in-page helpers, which build most selectors and markup snippets in findings, are installed before the page's own scripts run and locked, so a page can't put its own copy in their place, and patching the browser's built-ins afterwards doesn't change what they compute ([#529](https://github.com/greenpioneersolutions/clear-a11y/issues/529)). That doesn't make a hostile page harmless. Other in-page code (the engines' own reads, axe-core) uses the page's built-ins, every result passes back through the page's world, and what the page shows is its own choice. A hostile page that has seen a typed value can write an encoded copy of it into its markup (an `id`, a label, an attribute) or into what those reads return, and that text can reach a finding. Redaction matches the value in the forms listed under [Passwords never go in the file](#passwords-never-go-in-the-file), including the common encodings (base64, hex, percent, HTML entities and string escapes), on the way out of the scan, over every string of the result. It doesn't find every transform. Not matched today: base64 of base64 (or any encoding applied twice), base64 of UTF-16 text, base64 broken over lines (MIME), HTML entities without their `;`, hex with separators (`48:75`, `0x48,0x75`), and the value reversed, encrypted, compressed or split over several attributes. A snippet cut at a length cap is redacted only when at least 4 bytes of the value (8 hex digits) remain before the ellipsis. Object keys are redacted too, as described under "Keys and other objects" above. A value made of one repeated byte (such as `ÿÿÿÿ`) can also match a run of `/` or `A`, which then gets replaced. Flows are for your own sites and test accounts with test data.

## Config

```json
{
  "flows": {
    "files": ["flows/checkout.flow.json"],
    "allowOrigins": ["https://login.example.com"],
    "secretsFile": ".clear-a11y/secrets.json"
  }
}
```

Only flows you list run; nothing searches a folder for flow files. A flow may visit the origins of the run's targets and the origins in `flows.allowOrigins` (plain `http://` or `https://` origins, no paths or wildcards). A flow file can't add origins.

Paths in `flows.files` and `flows.secretsFile` are relative to the folder the scan runs in.

## Validating a flow in code

```ts
import { formatFlowIssues, parseFlow } from '@clear-a11y/core';

const result = parseFlow(await readFile('flows/checkout.flow.json', 'utf-8'));
if (!result.ok) console.error(formatFlowIssues(result.issues)); // "steps[3].target.css: ..."
```

## Replaying a flow in code

`scan` from `@clear-a11y/runner` runs the flows named in `config.flows.files`, and takes inline flows too:

```ts
import { scan } from '@clear-a11y/runner';

const result = await scan({
  targets: ['https://shop.example.test/'],
  flows: [flowObject], // or set config.flows.files
});
console.log(result.flows);
```

`replayFlow(page, flow, { values, allowedOrigins, onScan })` in `@clear-a11y/crawler` runs the steps on a Playwright page and calls back at each `scan` step; the runner builds `values` with `resolveFlowValues` from `@clear-a11y/core`.

## Not yet

- Route-change title checks, the menu pass at 320 px, the cross-page comparisons other than the form checks above (titles, navigation, help, 2.4.5) and nested states at flow steps.
- AI judges and personas at flow steps: they need the page redacted before a request is sent.
- Running flows from the MCP server, the server API and the desktop app.
