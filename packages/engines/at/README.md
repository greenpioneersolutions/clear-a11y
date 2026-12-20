# @clear-a11y/engine-at

Accessibility tree engine: names, roles, states, labels, live regions and error announcements as assistive technology sees them, plus a virtual screen reader that reads each page in order.

Part of [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y). Engines are run by `@clear-a11y/runner`; you rarely use them directly.

## Install

```sh
pnpm add @clear-a11y/engine-at
```

## Usage

```ts
import { createAtEngine } from '@clear-a11y/engine-at';

const engine = createAtEngine();
const findings = await engine.run(pageContext); // PageContext from @clear-a11y/browser
```

## How it works

1. **Tree checks** (every state). Reads the browser accessibility tree over CDP (`Accessibility.getFullAXTree`) and maps it to a compact model: role, name, where the name came from, description, states and DOM backend id. Evidence `axTree` is a short snippet such as `textbox "Email address" (focusable, name from placeholder)`. Content checks in the same phase flag text alternatives and link texts that code can judge on its own (alt text that is a file name, alt text written as instructions to an AI, a chart or map with only a short alt and no long description, generic duplicate link text, the same link name for different URLs, links named only with symbols or left with no context); open-ended judgments are left to the opt-in AI judges in `@clear-a11y/ai`.
2. **Button probe** (default state). The page is reloaded with an announcement recorder installed before its own scripts (`page.addInitScript`). The recorder is a `MutationObserver` that knows which elements are live regions. The engine presses up to `probeButtons` plain buttons, then compares what appeared or disappeared on screen with what a screen reader would have been told, and where focus went. Each visible message is matched with what was heard (`messageAnnounced` in `src/lib/announcements.ts`): an unrelated announcement doesn't count for it, nor does a live region that is hidden (`display: none`) when it changes, and a non-atomic region is heard only for the part that changed. After the DOM settles, the probe keeps listening for up to `lateMessageMs` while a timer the press started is due, so a message shown after a slow save is caught; the transient-message watcher also reports messages that came and went before the probe ended, with when they appeared and went (`evidence.data.shownAtMs`, `hiddenAtMs`).
3. **Form probe** (default state). Each form is submitted empty. In `form-invalid`/`form-empty` states from the state explorer, the state's `replay` is recorded instead.
4. **Media and form-purpose checks** (every state). `<video>`/`<audio>` elements are read for captions, transcripts, audio descriptions, live sources and autoplay; personal-data fields (text, email, phone, URL, date, password, number and month inputs, selects and textareas) for missing autocomplete tokens and for tokens that name the wrong purpose. The purpose comes from the fieldset question for split fields, title options, the label in the field's language (English, German, French or Spanish word lists in `src/lib/input-purpose-words.ts`), the type, and `name`/`id` when there is no label. `autocomplete="off"` is asked as a `needs-review` question. Form checks (`src/lib/form-checks.ts`) read radio and checkbox groups with no question or group name, required markers (an asterisk or "required") the code doesn't expose, and required fields nothing visible marks, or asterisks nothing explains. In the tree checks, a field with no name and no visible text where its label sits is reported for 3.3.2, unless it is a single field next to a button that names its purpose (G167, which also clears `at/placeholder-only-label`). Label checks (`src/lib/label-checks.ts`, 2.4.6) read the wording of field labels: the same label on two fields of one form with no group name, heading shown on screen or table row to tell them apart; a label that is only a symbol or a number; and a short label that names nothing of what the field's code says it is for (an autocomplete token, or a `name`/`id` such as `fname` or `dob`), reusing the purpose detection above.
5. **Structure checks** (every state). Reads computed styles for structure that exists only in the styling (1.3.1): short bold or large text used as a heading, lines with typed bullets or numbers, a table header row or row-name column made of `<td>` cells, a field hint the field doesn't reference, and words inserted with CSS `content`. Then it reads every table's grid of cells (`src/lib/table-checks.ts`, placed by `src/lib/table-grid.ts` the way the HTML table model places them): header cells with no text over data cells, a table inside a header cell, ARIA column headers with no cells under them, and layout tables that carry `<th>`, `<caption>` or `summary`. Sequence checks (`src/lib/sequence-checks.ts`, 1.3.2) read words typed with spaces between their letters (F32), tables and columns lined up with spaces in `<pre>` text or with no-break spaces (F33, F34), layout tables whose row-by-row reading cuts a sentence or puts numbered steps out of sequence (F49), and columns built from floats one row at a time, so a screen reader reads a headline, then the next column's headline, then the first story (F1, `src/lib/float-columns.ts`, reported as `at/reading-order`). Pure functions in the rule files and `src/lib/` decide; the findings are `needs-review` or `likely`, never `violation`.
6. **Language checks** (every state). Reads the page's text in reading order, plus image names, grouped by the element its `lang` comes from, and asks an offline language detector whether each group, each passage in it and each quoted phrase is in the language its `lang` says: the page's language (3.1.1) and the language of parts (3.1.2). The detector is [eld](https://github.com/nitotm/efficient-language-detector-js) (Apache-2.0, character n-grams for 60 languages); its `small` database is loaded on first use and kept for the life of the process (about 50 MB of memory). It sits behind the `LanguageDetector` interface in `src/lib/language-detector.ts`, which also reads long text in windows (eld reads only about 350 bytes at a time), so it can be swapped. For the page's language, two more signals come first and last (#209): a script check (`src/lib/language-script.ts`) compares the script `lang` is written in, from the tag's CLDR likely subtags (`Intl.Locale`), with the script of the text's letters, so `lang="en"` on Cyrillic, Arabic, Han, Ethiopic or Thai text is found even when the text is short or in a language eld doesn't know; and when the text can't settle it, the page's other language claims (`src/lib/language-claims.ts`: `<meta http-equiv="content-language">`, its own `hreflang` link, `og:locale` and a `/fr/` path segment) can raise a `needs-review` question. A page the page-language check can't judge (`lang` names a language eld doesn't know, or fewer than 10 letters take the page's language, and no other signal found a problem) is reported as not checked for `at/page-language-mismatch` (`ctx.reportIncomplete('incomplete', { ruleId })`, ADR 0026) instead of passing in silence. In the default state, one language switcher (a visible button or same-document link named "Français", "Deutsch", "French" and so on, `src/lib/language-switcher.ts`) is pressed from a fresh load with the other probes, and the page's language is judged again: a switcher that rewrites the text and leaves `lang` alone is reported on the switcher. Nothing is sent over the network. Findings are `likely` or `needs-review`, never `violation`.
7. **Virtual screen reader** (every state). [Guidepup's Virtual Screen Reader](https://github.com/guidepup/virtual-screen-reader) (MIT) is loaded into the page from its installed browser bundle over the DevTools protocol (so a strict Content-Security-Policy doesn't block it). It reads the page item by item, then navigates by heading and by landmark, and records the phrase it would speak at each stop. Pure functions in `src/lib/spoken.ts` check that reading for content shown in another order than it is read (moved by flex or grid, or compared by geometry when floats, absolute or offset positioning or translations move it; numbered steps read out of sequence are `likely`), holes in the heading outline (with repeated headings in one section and template or numbered wording such as "Section 1", asked as one question per page with the start of each section), landmarks that sound the same, and repeated or long announcements. It never focuses or clicks, and its findings are never `violation` (`capVirtualTier`): it is a model of a screen reader. Each finding has the spoken phrase in `evidence.announcement` and `evidence.data.source: "virtual-screen-reader"`.
8. **Interaction probes** (default state). A listener spy, installed before the page's scripts, records which event types have listeners on which elements. On a fresh load the engine reads motion listeners and drag/swipe targets, dispatches a cancelable `paste` on password and code fields, presses (without releasing) elements that only listen for pointer down, and, when the page has a document-level key listener, presses single-character keys with nothing focused. Keys that do something are pressed again after flipping each visible checkbox or switch named for shortcuts (and those behind a "Keyboard shortcuts" button), so a working off or remap setting is not reported.
9. **Field probe** (default state, 4.1.3). The engine types `abc` into search and filter fields, fields with a `maxlength` (character counts) and number fields, chooses another option in selects, and ticks checkboxes and radios, each from a fresh load (up to `probeFields`). Only fields with a matching listener are tried, never one named delete, remove, pay, buy, log out and the like (`isSafeToProbe` in `src/lib/safe-controls.ts`), and only text that reads like a status message (a number or a word such as "results", "found" or "updated") counts. It runs after the other probes, inside the same `budgetMs`.
10. **Transient message probe** (default state). On a fresh load, the engine focuses fields that have a focus handler and presses plain buttons that have a click handler, and watches for text that appears and then hides itself before it could be read (2 s plus 0.5 s per word). It only waits while a timer started by the action is pending or an animation or transition is running, and it ignores text that goes when the action moves the view on (the next question or step).
11. **Page-title checks** (default state, once per page). Reads every HTML `<title>`, `document.title`, the first `<h1>` that isn't only a logo link, the first heading in `<main>` and the links to the home page, and judges them with pure functions (2.4.2): a title that is a starter template's default, an editor placeholder, a web address, a file name or an unfilled template value; a second `<title>` that fits the page better than the first, the one browsers use; and an inner page titled with only the site name. A missing or empty title is `engine-static`'s. Titles compared across pages and routes need more than one page view and belong to `runner`; whether a title describes its page in other words is left to the AI layer.
12. **Toggle and name checks** (default state, 4.1.2). The button probe also reads each button before and after its press, with the pointer moved away and focus taken off it: its look (colours, borders, icons, where its parts sit, `::before`/`::after` content), its visible text, its accessible name from the accessibility tree, and its state attributes. When the button itself changed, it is pressed a second time and read again (`src/lib/control-snapshot.ts`). A look that changes while `aria-pressed` stays is `at/toggle-state-not-updated`; a look that toggles on and off with no state at all is `at/toggle-state-missing`; a text or icon that toggles while the name stays is `at/name-not-updated` (F20). Custom checkboxes and switches (`role="checkbox"`/`"switch"` with `aria-checked`, outside composite widgets and dialogs) get the same two presses from their own probe, up to 8 per page, unless `probeButtons` is `0` (`src/lib/toggle-probes.ts`). Reads that change while nothing is pressed (an animation) never count.

The engine mutates the page, so the runner gives it a fresh page load per state. What its announcement recorder hears after presses, form submits and replays is also shared as observations, so the AI `aria-communication` judge can review what the messages say ([ADR 0018](../../docs/adr/0018-engine-observations.md)).

## Rules

| Rule                                      | WCAG                | Tier                      | Catches                                                                                      |
| ----------------------------------------- | ------------------- | ------------------------- | -------------------------------------------------------------------------------------------- |
| `at/expanded-state-missing`               | 4.1.2               | `violation`               | A button toggles a section but has no `aria-expanded`                                        |
| `at/state-missing`                        | 4.1.2               | `violation`               | No tab in a tablist is `aria-selected="true"`                                                |
| `at/role-missing`                         | 4.1.2               | `likely`                  | Focusable element with a click handler and no role                                           |
| `at/placeholder-only-label`               | 3.3.2, 1.3.1, 4.1.2 | `likely`                  | Text field named only by its placeholder; menu with no label or text beside it               |
| `at/field-no-label`                       | 3.3.2               | `likely`                  | Field, checkbox or radio with no name and no text where its label sits (not G167)            |
| `at/group-not-labelled`                   | 1.3.1, 3.3.2        | `likely` / `needs-review` | Radio or checkbox group with no fieldset/legend or group name                                |
| `at/required-not-exposed`                 | 1.3.1               | `likely` / `needs-review` | Label shows `*` or "required" but the field isn't `required`/`aria-required`                 |
| `at/required-cue-missing`                 | 3.3.2               | `needs-review`            | Required field not marked among unmarked optional ones, or an unexplained `*`                |
| `at/label-duplicate`                      | 2.4.6               | `needs-review`            | Fields in one form share a label, with no group, shown heading or row to tell them apart     |
| `at/label-no-text`                        | 2.4.6               | `likely`                  | Field label is only a symbol ("*", ":") or only a number                                     |
| `at/label-purpose-mismatch`               | 2.4.6               | `needs-review`            | Short label names nothing of what the code says ("Menu" on `fname`, "Info:" on `dob`)        |
| `at/label-in-name`                        | 2.5.3               | `likely`                  | Visible label (as drawn) not in the `aria-label` name, or split by hidden words              |
| `at/status-message-not-announced`         | 4.1.3               | `likely`                  | Message appears after a press, typing or a change, and nothing heard says it                 |
| `at/status-message-partial`               | 4.1.3               | `needs-review`            | Non-atomic live region: only the changed number or word inside a sentence is read            |
| `at/live-region-inserted-with-content`    | 4.1.3               | `likely`                  | Live region added already holding its message                                                |
| `at/message-disappears-too-quickly`       | 2.2.1               | `likely` / `needs-review` | Message shown on focus or a press hides itself before it can be read                         |
| `at/error-not-announced`                  | 4.1.3               | `likely`                  | Errors injected silently: no live region, no focus move                                      |
| `at/error-not-associated`                 | 3.3.1, 1.3.1        | `likely`                  | Error text not in the field's name or description                                            |
| `at/error-not-identified`                 | 3.3.1               | `violation`               | Field flagged invalid (color, `aria-invalid`) with no text                                   |
| `at/alt-text-suspicious`                  | 1.1.1               | `likely`                  | Alt text is a file name, a URL or a placeholder word                                         |
| `at/alt-text-instructions`                | 1.1.1               | `needs-review`            | Alt text, `aria-label` or SVG `<title>` reads like instructions to an AI                     |
| `at/complex-image-no-long-description`    | 1.1.1               | `needs-review`            | Chart, diagram or map whose short alt only names it, with no long description near           |
| `at/link-text-generic`                    | 2.4.4               | `likely`                  | Same generic link text to different places, no context                                       |
| `at/link-same-name-different-destination` | 2.4.4               | `needs-review`            | Same non-generic link name and context, different URLs                                       |
| `at/link-purpose-unclear`                 | 2.4.4               | `likely` / `needs-review` | Link named only with symbols, a lone generic link with no context, or hidden completing text |
| `at/media-captions-missing`               | 1.2.2, 1.2.4        | `needs-review`            | Playable video without a captions track                                                      |
| `at/media-alternative-missing`            | 1.2.1, 1.2.3, 1.2.5 | `needs-review`            | Audio without a transcript; video without an audio description or transcript                 |
| `at/audio-autoplay-no-control`            | 1.4.2               | `likely`                  | Sound autoplays with no controls and no pause/mute button                                    |
| `at/autocomplete-missing`                 | 1.3.5               | `likely`                  | Personal-data field without an autocomplete token                                            |
| `at/autocomplete-wrong-purpose`           | 1.3.5               | `likely`, `needs-review`  | Valid autocomplete token that names another purpose than the label (F107)                    |
| `at/auth-paste-blocked`                   | 3.3.8               | `likely`                  | Password/code field cancels paste, or login password has `autocomplete="off"`                |
| `at/character-key-shortcut`               | 2.1.4               | `needs-review`            | A single character key acts with nothing focused; no control turns it off                    |
| `at/pointer-down-action`                  | 2.5.2               | `likely`                  | Control acts on mousedown/pointerdown/touchstart, before release                             |
| `at/motion-actuation`                     | 2.5.4               | `needs-review`            | Page listens to device motion/orientation on load                                            |
| `at/drag-without-alternative`             | 2.5.7, 2.5.1        | `needs-review`            | Drag or swipe target with no button or field next to it                                      |
| `at/fake-heading`                         | 1.3.1               | `needs-review`            | Short bold or large text above body text, not marked up as a heading                         |
| `at/fake-list`                            | 1.3.1               | `likely`                  | Lines starting with typed bullets or 1., 2., not marked up as a list                         |
| `at/table-header-not-marked`              | 1.3.1               | `likely`                  | Table with no `<th>` whose first row is in `<thead>`, bold or shaded                         |
| `at/row-header-not-marked`                | 1.3.1               | `likely`                  | Table whose first column names each row, bold or shaded, but is `<td>` (F91)                 |
| `at/table-header-empty`                   | 1.3.1               | `likely`                  | Header cell with no text over data cells                                                     |
| `at/table-header-nested-table`            | 1.3.1               | `likely`                  | A table inside a header cell                                                                 |
| `at/column-header-no-cells`               | 1.3.1               | `likely`                  | ARIA column header with no cell under it in any row (ACT d0f69e)                             |
| `at/layout-table-header-markup`           | 1.3.1               | `needs-review`            | Layout table with `<th>`, `<caption>` or `summary` (F46)                                     |
| `at/hint-not-associated`                  | 1.3.1               | `needs-review`            | Hint text next to a field ("For example", "Must be") not in its `aria-describedby`           |
| `at/css-generated-content`                | 1.3.1               | `needs-review`            | `::before`/`::after` inserts words, not decoration or an icon font                           |
| `at/page-language-mismatch`               | 3.1.1               | `likely` / `needs-review` | Text in another language or script than `<html lang>`, or other claims disagree              |
| `at/part-language-mismatch`               | 3.1.2               | `likely` / `needs-review` | A passage or image name reads as another language than its `lang`, or has none               |
| `at/reading-order`                        | 1.3.2               | `needs-review` / `likely` | CSS (flex, grid, floats, positioning) shows items in another order than they are read (F1)   |
| `at/heading-outline`                      | 1.3.1, 2.4.6        | `likely` / `needs-review` | Empty heading; one outline question for skipped levels, repeats and "Section 1" wording      |
| `at/landmark-navigation`                  | 1.3.1               | `needs-review`            | Two landmarks a screen reader announces the same way                                         |
| `at/announcement-redundant`               | 1.1.1, 2.4.4        | `needs-review`            | The same words said twice (icon alt plus text), or a very long link name                     |
| `at/announcement-order`                   | 1.3.2               | `likely`                  | The pieces of a control's name are read in another order than shown                          |
| `at/spaced-letters`                       | 1.3.2               | `likely`                  | A word typed with a space between each of its letters, to spread it out (F32)                |
| `at/whitespace-layout`                    | 1.3.1, 1.3.2        | `needs-review`            | A table or columns of text lined up with spaces in `<pre>` or no-break spaces (F33, F34)     |
| `at/layout-table-reading-order`           | 1.3.2               | `needs-review`            | Layout table that breaks a sentence or numbered steps when read row by row (F49)             |
| `at/toggle-state-not-updated`             | 4.1.2               | `violation`               | Toggle button, custom checkbox or switch looks on, but `aria-pressed`/`aria-checked` stays   |
| `at/toggle-state-missing`                 | 4.1.2               | `likely`                  | Button's look toggles on and off when pressed, with no `aria-pressed` and the same name      |
| `at/name-not-updated`                     | 4.1.2               | `likely`                  | Pressing changes the visible text or icon and back, but the accessible name stays (F20)      |

Rule pages: [`docs/rules/at/`](../../../docs/rules/at/). Roles that axe-core's `aria-required-attr`, `button-name` and similar rules already report are left to `engine-static`.

Page title (2.4.2), read once per page:

| Rule                           | WCAG  | Tier           | Catches                                                                                                     |
| ------------------------------ | ----- | -------------- | ----------------------------------------------------------------------------------------------------------- |
| `at/page-title-default`        | 2.4.2 | `likely`       | Title is a framework default, a placeholder, a URL, a file name or an unfilled template value ("React App") |
| `at/page-title-multiple`       | 2.4.2 | `needs-review` | More than one `<title>`, and a later one fits the page better than the first (the one browsers use)         |
| `at/page-title-site-name-only` | 2.4.2 | `needs-review` | Inner page titled with only the site name, or only the site part of its heading                             |

Titles compared across pages and routes need the whole scan, so `@clear-a11y/runner` runs them when engine-at runs, and its findings name `runner` as their engine ([runner README](../../runner/README.md#page-titles-across-pages-and-routes)): `at/page-title-duplicate` (`needs-review`, different pages that share one title) and `at/page-title-route-unchanged` (`likely`, a single-page app route that keeps the old title). The runner also asks the questions above once per shared title, not once per page.

## Configuration

All options live under `at` in `clear-a11y` config:

| Option                | Default | Meaning                                                                                                                         |
| --------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `guidepup`            | `false` | Use a real screen reader through Guidepup (see below). Never in CI.                                                             |
| `guidepupMaxStops`    | `300`   | With `guidepup`: press the real reader's "next item" key at most this many times.                                               |
| `virtualScreenReader` | `true`  | Read each page with the virtual screen reader (the last five rules above).                                                      |
| `virtualMaxStops`     | `1500`  | Stop the virtual screen reader after this many items. Reaching it is reported.                                                  |
| `probeButtons`        | `20`    | Press up to this many buttons per page. `0` turns the probe off.                                                                |
| `probeForms`          | `3`     | Submit up to this many forms empty per page. `0` turns it off.                                                                  |
| `probeFields`         | `6`     | Type into, or change, up to this many fields per page to watch for status messages. `0` turns it off.                           |
| `lateMessageMs`       | `3000`  | After an action settles, keep listening this long at most while a timer it started is due, for late messages. `0` turns it off. |
| `lateBudgetMs`        | `6000`  | Total time per page view spent listening for late messages.                                                                     |
| `transientMessages`   | `6`     | Focus up to this many fields and press up to this many buttons to find messages that disappear too quickly. `0` turns it off.   |
| `transientBudgetMs`   | `8000`  | Time budget for that probe. Running out is reported for its rule.                                                               |
| `settleMs`            | `250`   | A probe ends when the DOM has been quiet this long (ms)...                                                                      |
| `maxSettleMs`         | `1500`  | ...or after this long at most.                                                                                                  |
| `budgetMs`            | `20000` | Stop starting new probes after this long, to stay inside the timeout.                                                           |

`virtualMaxStops` is a read cap: the virtual screen reader is meant to read the whole page. A reading ends when the reader says "end of document", or when its cursor lands on a stop it already read (the same element and phrase): the cursor stays put on a page with nothing to read, and wraps inside an open modal dialog, the way a screen reader keeps you in the dialog. When a reading reaches the limit before it ends, the rest of the page went unread, so the engine lists that page view in `incompletePages` with reason `cap`, once for each of the five virtual-screen-reader rules (`at/reading-order`, `at/heading-outline`, `at/landmark-navigation`, `at/announcement-redundant`, `at/announcement-order`; exported as `VIRTUAL_RULE_IDS` in `src/lib/virtual-checks.ts`). The other checks don't read the virtual reading, so their findings stay covered. Diffs and retests then don't call those rules' findings fixed on that page view, and in run analytics the run becomes `partial` and the page view leaves the page hashes. Raise `virtualMaxStops` to trade that back. When the virtual screen reader can't read the page at all (it throws, including on a page that replaced the `window` globals the reader or the page helpers need), the same five rules are listed with reason `incomplete` instead, at the same cost. `probeButtons` is a sampling cap: reaching it is not reported (ADR 0026, decision 51).

## Real screen reader (Guidepup, opt-in)

Findings always come from the deterministic checks and the virtual screen reader. A real screen reader (VoiceOver on macOS, NVDA on Windows) is an optional extra that can only **raise confidence** on findings that already exist. It never creates, removes or re-tiers a finding, and it is never needed for CI.

With `at: { guidepup: true }`, after its other checks the engine moves the real reader into the page (VoiceOver: the browser is brought forward and "web content" is picked in the Item Chooser, then interacted with; NVDA: the browser window gets focus and NVDA moves to the top in browse mode; `src/lib/web-content.ts`, adapted from @guidepup/playwright). Then it presses the reader's "next item" key up to `guidepupMaxStops` times, stopping early when the reader keeps repeating itself or goes silent, and compares what it said with each virtual-screen-reader finding (`confirmFindings` in `src/lib/confirm.ts`). A finding is confirmed when the real reader said the same words in the same order: the reordered items of `at/reading-order`, the name of `at/announcement-order`, the repeated words of `at/announcement-redundant`. A confirmed finding gets a higher confidence and `evidence.data.confirmedBy: "voiceover"` (or `"nvda"`). Heading and landmark findings need the reader's navigation keys and are left as they are.

The OS screen reader reads the frontmost window, so it needs a **headed** browser in a desktop session. `clear-a11y scan` and the other entry points always start Chromium headless, so setting `at.guidepup` there has nothing to read yet. Today the real reader runs through the test target below, or from your own code that starts the browser with `launchBrowser({ headless: false })`. To run it locally from a clone:

1. Set up the machine once: `npx @guidepup/setup setup` (VoiceOver may need [manual steps](https://www.guidepup.dev/docs/guides/manual-voiceover-setup)).
2. Install Guidepup at the workspace root (it is not a dependency of this package): `pnpm add -w -D @guidepup/guidepup`, then `npx @guidepup/setup install voiceover` (or `nvda`). Don't commit that change to `package.json`.
3. Run `CLEAR_A11Y_GUIDEPUP=1 pnpm nx run @clear-a11y/engine-at:test-screen-reader`, or set `at: { guidepup: true }` in code that launches a headed browser.

The engine loads Guidepup with a dynamic import only when this is on and the platform is supported. The adapter (`ScreenReaderAdapter`, `readAloud`) lives in `src/lib/guidepup.ts`.

In this repository, the **Real screen reader** workflow (`.github/workflows/screen-reader.yml`, manual trigger only) does the setup on a macOS or Windows runner and runs `nx run @clear-a11y/engine-at:test-screen-reader`: it reads the virtual-screen-reader fixture pages aloud, checks that the reader spoke each page's main heading (so it read the page, not the browser's toolbar), checks that the findings are the same with and without the real reader, and uploads what the reader said.

Status on GitHub's hosted runners (December 2026):

- **VoiceOver (macOS): works.** It reads all three fixture pages from their main heading and confirms 3 of the 4 virtual-screen-reader findings, for example `at/reading-order` (0.6 to 0.8) and `at/announcement-order` (0.7 to 0.85).
- **NVDA (Windows): experimental.** It reads some pages and confirms findings there, but on the runner the OS keyboard focus can stay in Chrome's toolbar after a page loads, so NVDA reads the browser instead of the page and the run fails. The debug log in the uploaded `confirmations.json` (`steps`) shows what NVDA heard while it was being moved.

## Development

```sh
pnpm nx test @clear-a11y/engine-at              # unit tests (no browser)
pnpm nx test-integration @clear-a11y/engine-at  # Playwright against fixtures/
```

Add a rule with `pnpm nx g @clear-a11y/workspace-plugin:rule --engine=at --name=<rule-name> --wcag=<sc>`.

## Documentation

- Docs site: https://greenpioneersolutions.github.io/clear-a11y/ (rules reference)
- Source: https://github.com/greenpioneersolutions/clear-a11y/tree/main/packages/engines/at
