# @clear-a11y/engine-states

State explorer for [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y). It opens the parts of a page a human auditor would open (menus, dialogs, accordions, disclosures, tabs, tooltips, popovers, form error states) and describes each one so it can be replayed. The runner then hands every state to the other engines, so barriers that only exist after an interaction (an unlabelled field inside a dialog, a nameless link inside a collapsed menu, a low-contrast tooltip) are tested too.

Engines are run by `@clear-a11y/runner`; you rarely use this package directly.

## Install

```sh
pnpm add @clear-a11y/engine-states
```

## Usage

```ts
import { createStatesEngine, discoverStates } from '@clear-a11y/engine-states';

// Discovery (the runner does this for every page and viewport):
const states = await discoverStates(pageContext); // PageContext from @clear-a11y/browser
for (const state of states) {
  // On a freshly loaded page of the same URL:
  await state.open(page);
  if (await state.verify(page)) {
    /* analyze the page in this state */
  }
}

// The engine's own findings (default state only):
const findings = await createStatesEngine().run(pageContext);
```

## The state descriptor

```ts
interface StateDescriptor {
  id: string; // "dialog:open#settings-dialog", "menu:open#site-menu", "form-invalid#signup"
  kind: StateKind; // menu | dialog | accordion | tab | tooltip | disclosure | popover | form-empty | form-invalid | language
  trigger: string; // selector of the control that opens it (the submit button for forms)
  label: string; // human description for reports
  action: StateAction; // click | hover | focus | select (an option index) on a selector, a sequence of those, or submit a form with typed values
  content: string[]; // selectors of what the state reveals
  language?: { target: string; name: string; control: 'menu' | 'select' }; // kind "language" only
  open(page: Page): Promise<void>; // replays the action on a freshly loaded page
  verify(page: Page): Promise<boolean>; // the state really is open
}
```

Ids are `<kind>:open#<target>` for widgets, `form-empty#<form>` / `form-invalid#<form>` for forms and `language#<code>` for a language switch. The target is the id of the revealed content when it has one (else the trigger's id or name), sanitized to letters, digits, `-` and `_`.

The runner passes each state to engines as `ctx.state = id` and `ctx.stateMeta = { kind, triggerSelector: trigger, contentSelectors: content, language, replay: open }`, so the keyboard and accessibility-tree engines can re-open a state (focus return, announcements) and find what it revealed (the keyboard F85 check) without importing this package.

## How discovery works

1. Candidates, in priority order: controls with `aria-expanded`, `aria-haspopup`, `aria-controls`, `popovertarget` or a `data-*toggle*` attribute; `<summary>` of a closed `<details>`; unselected `[role=tab]`; other buttons; elements with `title` or `aria-describedby` (tooltip candidates). Links to another document and submit buttons are never candidates (forms are explored separately).
2. For each candidate, the engine snapshots the visible elements, activates the candidate (click; for tooltip candidates hover, then focus, then click), snapshots again and diffs the two (`visibleSetDiff`). The roots of newly visible subtrees are classified (`classifyState`): a dialog inside → `dialog`; `role=menu` or a list of links → `menu`; `role=tabpanel` → `tab`; hover or focus reveals → `tooltip`; a button inside a heading → `accordion`; otherwise `disclosure`. The page is reloaded before the next candidate whenever it changed.
3. Forms with a submit control: `form-empty` submits with text fields cleared; `form-invalid` types values a correct form must reject (`invalidValueFor`: `not-an-email`, a number outside `min`/`max`, text that breaks `pattern` or `minlength`) and submits. A state is recorded when new text appears, a field becomes `aria-invalid="true"`, or native validation blocks the submit (browser bubbles are not in the DOM; the label says "native validation").
4. States that reveal the same content are recorded once.
5. Language switchers (#209, SC 3.1.1), only when the caller passes `hooks.languageTarget` (`discoverStates(ctx, overrides, { languageTarget })`): a function that names the language a control switches the page to, or null. The runner passes engine-at's (`loadLanguageSwitchPicker`), and only when engine-at runs, so engines never import each other. Candidates are the buttons, menu items and same-document links inside each menu, popover, disclosure or dialog step 2 opened (read while it is open), then the options of visible single `<select>`s on the page as loaded. Up to three, one per language, are tried from a fresh load (open the menu, then choose; or choose the option). The first that keeps the page on this document and changes at least 20 letters of its text is recorded as one `language` state, replayed as a `sequence` (menu) or a `select` action. `verify` checks that the longest new text is on the page again. engine-at judges the page's language in that state.

## Hover menus

`discoverNestedStates(ctx, seeds, { maxDepth, maxPaths, budgetMs })` looks inside states the pointer already opened for controls that open more, for the keyboard parity check (#193): a menu inside a tab panel, for example. Only seeds whose content holds a control (read on the page as loaded) are opened. For each, on a fresh load, it replays the seed's clicks and hovers and tries up to 4 controls that appeared inside its content (`MAX_TRIES_PER_STATE`; a click, or a hover then a click for controls that name a popup; tooltips and close buttons skipped, destructive names and the route guard as in `discoverStates`). What a control reveals becomes a state whose `action` is the whole path as a `sequence`. States found this way are looked inside in turn, breadth first, up to `maxDepth` steps and `maxPaths` states; `cut` is true when `budgetMs` ran out first. No engine scans these states. It leaves `ctx.page` as a fresh load.

`discoverHoverMenus(ctx)` moves the real mouse onto up to 8 hover triggers and records the links each one shows (`{ menus, triggers, cut }`). Triggers come from `findHoverTriggers` in `@clear-a11y/browser`: stylesheet rules that show something on `:hover` while it is hidden now, and navigation list items whose own nested list of links is hidden. Only the pointer moves; nothing is clicked, focused or submitted. The runner hands the menus to engine-keyboard, which reports the links the keyboard can't reach ([`keyboard/hover-link-unreachable`](../../../docs/rules/keyboard/hover-link-unreachable.md)). Hovering gets 30% of `timeoutMs` unless `budgetMs` is given (the runner passes its own); when that runs out, `cut` is true. `hasHoverMenuTriggers(ctx)` answers whether a page has any such trigger, reading the page only, so callers can skip loading it again for pages without one.

## Safety model

Exploring must never change data on the site being scanned.

- A route guard (`page.route`) is installed for discovery, for the engine's own run and for every replayed state, and stays for the life of the page. It aborts every non-GET request, and answers any main-frame navigation away from the page (another origin, path or query) with a local `204 No Content`, so the browser stays on the page and the request never reaches the server. Form posts are therefore evaluated in the page only.
- Controls whose name matches the never-press list every engine shares (`NEVER_PRESS_PHRASES` and `isUnsafeToActivate` in `@clear-a11y/core`, #119: `delete`, `remove`, `discard`, `wipe`, `reset`, `clear history`, `close my account`, `cancel subscription`, `unsubscribe`, `log out`, `sign out`, `buy`, `pay`, `purchase`, `checkout`, `place order`, `transfer`, `donate`, ...) are never clicked (the names the page picks with the pattern are read again in Node with `isUnsafeToActivate`, which also catches names split by invisible characters or written in full-width letters; just before a press on a page loaded again, the element now at the selector is read again and skipped when its name changed or any part of it is destructive), and forms whose submit button has such a name are never submitted. Skipped controls are logged.
- On a page a recorded flow reached (`ctx.flowStep`, ADR 0035), controls with a commit-like name are skipped too (`isCommitLikeName`: whole words, ignoring case, from `COMMIT_PHRASES` such as `pay`, `place order`, `send payment`, `close account`), since a flow may be signed in. `hooks.skippedControls` receives every skipped control, and `surveyFlowControls(ctx)` lists them on a flow page without touching it, so the report shows each one.
- On a flow step the engine runs on replays the runner gives it (`runsOnFlowSteps`, ADR 0035 Amendment 2): the step is the page's own state, every reset is `reloadPageView` (a replay, with the route guard set again on the new page), findings carry the step's state (`checkout/basket`, or `checkout/basket>form-empty#signup` for a state it opened), and the drawn-signature check doesn't run. A check that needs a reset when no replay is left stops, and its rules are reported `cap`. State discovery explores on a replay too: it undoes each candidate without a reset when it can (Escape, pointer away, blur, then the visible set compared), takes another replay only when the runner's `mayReset` hook allows it, and keeps at most 3 states (`statesLimit`).
- Links to other documents are never followed.
- When it presses controls near images to see whether their alt text follows the picture (SC 1.1.1), the same destructive-name filter applies, and each press starts from a fresh load.
- When it types into text fields to see whether their labels stay (SC 3.3.2), it never presses Enter or a submit button, and it clears each field again before the next.
- When it changes form controls to test SC 3.2.2 (choose another option or one more in a multi-select list, toggle a checkbox, switch or radio button, type into a field, step a date field or a slider with the arrow keys; native controls and custom ones built with ARIA roles), it never presses a submit button, `window.open()` is answered with `null` (no window opens), and destructive-looking controls and options are skipped, including the option one Down Arrow would select on a closed `<select>`. Controls inside a dialog, panel or tab it opens to reach them get the same treatment: the control that opens the state passes the same destructive-name check as discovery. Any submit or navigation the page starts on its own is caught by the route guard above.

## Options (`config.states`)

| Option               | Default            | Meaning                                                                                                                                                                                      |
| -------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `maxStates`          | `10`               | Most states per page and viewport                                                                                                                                                            |
| `maxCandidates`      | `60`               | Most controls tried per page and viewport                                                                                                                                                    |
| `maxForms`           | `5`                | Most forms submitted per page                                                                                                                                                                |
| `maxInputs`          | `25`               | Most form controls changed per page and viewport (3.2.2), native and ARIA, on the page as loaded and in the states opened to reach hidden ones; the rest are reported as not checked (`cap`) |
| `inputBudgetMs`      | `20000`            | Time for changing form controls (3.2.2) per page and viewport, shared with those states; controls left are reported as not checked (`time-budget`)                                           |
| `candidateTimeoutMs` | `2000`             | Time allowed for one click, hover or submit                                                                                                                                                  |
| `settleMs`           | `150`              | Wait after an action before comparing                                                                                                                                                        |
| `budgetMs`           | 80% of `timeoutMs` | Total discovery time per page and viewport                                                                                                                                                   |
| `viewports`          | all scanned        | Viewport names where discovery runs                                                                                                                                                          |
| `maxElements`        | `5000`             | Visible elements compared per snapshot                                                                                                                                                       |

When a limit is reached, the remaining candidates are logged as not explored.

## Rules

| Rule                                                                                        | WCAG         | Tier                      |
| ------------------------------------------------------------------------------------------- | ------------ | ------------------------- |
| [`states/error-not-associated`](../../../docs/rules/states/error-not-associated.md)         | 3.3.1, 1.3.1 | `violation` / `likely`    |
| [`states/error-not-in-text`](../../../docs/rules/states/error-not-in-text.md)               | 3.3.1, 1.4.1 | `likely`                  |
| [`states/error-color-only`](../../../docs/rules/states/error-color-only.md)                 | 1.4.1, 3.3.1 | `likely`                  |
| [`states/error-names-no-field`](../../../docs/rules/states/error-names-no-field.md)         | 3.3.1        | `needs-review`            |
| [`states/error-message-hidden`](../../../docs/rules/states/error-message-hidden.md)         | 3.3.1        | `likely`                  |
| [`states/error-suggestion-missing`](../../../docs/rules/states/error-suggestion-missing.md) | 3.3.3        | `needs-review`            |
| [`states/valid-color-only`](../../../docs/rules/states/valid-color-only.md)                 | 1.4.1        | `needs-review`            |
| [`states/selected-color-only`](../../../docs/rules/states/selected-color-only.md)           | 1.4.1        | `likely` / `needs-review` |
| [`states/required-color-only`](../../../docs/rules/states/required-color-only.md)           | 1.4.1        | `likely`                  |
| [`states/color-coded-content`](../../../docs/rules/states/color-coded-content.md)           | 1.4.1, 1.3.3 | `needs-review`            |
| [`states/chart-color-only`](../../../docs/rules/states/chart-color-only.md)                 | 1.4.1        | `likely` / `needs-review` |
| [`states/expanded-state-mismatch`](../../../docs/rules/states/expanded-state-mismatch.md)   | 4.1.2        | `violation` / `likely`    |
| [`states/context-change-on-input`](../../../docs/rules/states/context-change-on-input.md)   | 3.2.2        | `likely` / `needs-review` |
| [`states/vanishing-label`](../../../docs/rules/states/vanishing-label.md)                   | 3.3.2        | `likely`                  |
| [`states/format-cue-missing`](../../../docs/rules/states/format-cue-missing.md)             | 3.3.2        | `likely` / `needs-review` |
| [`states/alt-not-updated`](../../../docs/rules/states/alt-not-updated.md)                   | 1.1.1        | `needs-review`            |
| [`states/focus-lost-after-change`](../../../docs/rules/states/focus-lost-after-change.md)   | 2.4.3        | `likely` / `needs-review` |

The engine reports these from the default state only; in replayed states it returns nothing (the states were explored from the default page).

Two 3.3.2 checks (#201) work from what the engine does to forms:

- `states/vanishing-label` types a value into each empty text field (up to 15 per page, one at a time, then clears it) and compares the visible text that says what the field is for, before and after. A label that hides instead of floating above the field, or a placeholder that was the only visible label of a field named elsewhere, is reported.
- `states/format-cue-missing` reads each field's visible label, hint and placeholder before the form submits, then the errors after. An error that states a rule (a length, a date format, a character rule, an example) that nothing showed before is `likely`. A `pattern`, a free-text date or a password `minlength` with no visible format is a `needs-review` question. The rule wording is read by `lib/format-cues.ts`, a small local cousin of engine-at's `isHintText` (engines never import each other; a shared copy in `core` waits on a decision).

`states/error-names-no-field` (3.3.1) reads the error message of a form with two or more questions, in two places: after the engine submits the form empty or with invalid values (the same form submits as the other error rules, with the same safety skips), and on the page as loaded, for a form the server sent back with an alert or error box in it or just before it. When the message reads as an error, names none of the fields by their label or legend words, links to none of them, and nothing else marks a field (no `aria-invalid`, no message next to a field or linked to it, no icon, no change of look, no error class), a person is asked whether the page says which field is wrong. Fields marked only by colour are left to `states/error-color-only` and `states/error-not-in-text`, and messages next to a field to `states/error-not-associated`, so a form is reported by one of them, not several.

On the page as loaded, the same rule also asks about a message that names a label two or more fields share with no legend word to tell them apart ("Please fill in Name" with a Name field under Shipping and another under Billing), and a message that points at a field but states no cause: no number and no word for a rule, format, limit or action ("Invalid value for age."). Forms with a single field count for these two checks. They don't read after-submit messages yet.

`states/error-suggestion-missing` (3.3.3, #459) reads the error message of fields whose code states what they accept (a `pattern`, `min`/`max`, `minlength`, `step`, an email, URL, number or date type, or a free-text date), after the engine submits the form with a value the field must reject, and on the page as loaded (a message the field's `aria-errormessage` points at, an error-marked message its `aria-describedby` points at, or an error box in its own area). When the message only says something is wrong ("Invalid date", "is not valid") and neither it nor the label or hint names a format, example, range, length or allowed characters, a person is asked whether the message tells people how to fix it. After the empty submit, a field left empty is asked about only when its message calls the value invalid without saying it is missing ("Invalid date of birth"; not "Enter your date of birth" or "Date of birth is required", `claimsEmptyValueInvalid`), and only when the invalid-value submit didn't already ask about it. Passwords and one-time codes are left alone. The wording is read by pure functions in `rules/error-suggestion-missing.ts`.

`states/error-message-hidden` (3.3.1) reads the page as loaded for a visible error message inside `aria-hidden="true"`, in a form or just before one: marked as an error box, reading as an error, with nothing pointing at it (`aria-describedby`, `aria-errormessage`, `aria-labelledby`, `aria-details`) and its text exposed nowhere else on the page. It is `likely`. A message hidden with `display: none` is not checked, on purpose: forms keep hidden message templates.

`states/alt-not-updated` (#191, failure F20) presses up to 6 buttons, tabs or toggles that sit near an image with alt text (a gallery's "Back view", a carousel's "Next"), each from a fresh load, and compares every image's source and alt text before and after. An image that shows a different picture with the same alt text is asked about. Pause and play controls, controls that open a popup, and toolbar buttons in a wrapper that holds a landmark or a dialog are not pressed.

`states/focus-lost-after-change` (#196) focuses up to 8 plain buttons on the page as loaded (one per name, from the same candidate list discovery uses, so the same destructive-name, submit and navigation skips apply under the route guard), each on a fresh load, presses Enter and checks where focus went. A press that took the button off the page (removed, rendered again as a new node, or hidden) and left focus on the body, or on a removed or hidden element, is `likely`; when the address changed too (a client-side route change) it is asked about. Toggles that open something, controls inside a dialog or a fixed-position box (a cookie banner, a toast) and presses that open a dialog are left to engine-keyboard's overlay checks.

The 1.4.1 findings that are `likely` or `needs-review` (`error-color-only`, `valid-color-only`, `selected-color-only`, `required-color-only`, `color-coded-content`, `chart-color-only`) carry grayscale evidence: a screenshot crop of the element in colour with the same crop in grayscale to its right, computed from the pixels (each becomes the grey with its relative luminance), and `evidence.data.screenshotGrayscale: true`. Up to 8 crops per page, none for findings dropped as duplicates. Where the finding compares two colours, `evidence.data.grayscale` has the greys they become and whether they stay 3:1 apart, the lightness difference Understanding 1.4.1 counts as a cue besides colour. See [grayscale evidence](../../../docs/rules/states/chart-color-only.md#grayscale-evidence).

`states/color-coded-content` reads colour words, action words and control nouns in English, French, German, Dutch, Spanish, Portuguese and Italian (`lib/color-words.ts`), picked by the nearest `lang` of the list or sentence. `states/chart-color-only` reads SVG charts and bar charts built from HTML elements from their markup, and charts drawn on a `<canvas>` from a screenshot of their pixels (`lib/canvas-colors.ts`); when a canvas would be reported, the page is loaded once more with a recorder of the dash patterns and line widths it strokes with (`lib/canvas-strokes.ts`), and a dashed series next to a solid one is not reported. Canvas findings are always `needs-review`. `states/required-color-only` reads "required" and "optional" in English, French, German, Spanish, Dutch, Italian, Portuguese and Polish (`lib/required-words.ts`), picked by the nearest `lang` of the label.

Whenever the engine goes back to a fresh copy of the page, it really reloads it: on a URL with a `#fragment`, going to the same URL again only scrolls, so it reloads instead (`reloadStep` in `lib/actions.ts`), and a dialog a probe opened doesn't stay open.

## Development

```sh
pnpm nx test @clear-a11y/engine-states              # unit tests (no browser)
pnpm nx test-integration @clear-a11y/engine-states  # Playwright against fixtures/
```

Add a rule with `pnpm nx g @clear-a11y/workspace-plugin:rule --engine=states --name=<rule-name> --wcag=<sc>`.

## Documentation

- Docs site: https://greenpioneersolutions.github.io/clear-a11y/ (rules reference)
- Source: https://github.com/greenpioneersolutions/clear-a11y/tree/main/packages/engines/states
