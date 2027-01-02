# @clear-a11y/engine-widgets

Widget engine: drives custom widgets with the keyboard and checks them against the ARIA Authoring Practices keyboard contracts.

Part of [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y). Engines are run by `@clear-a11y/runner`; you rarely use them directly.

## Install

```sh
pnpm add @clear-a11y/engine-widgets
```

## Usage

```ts
import { createWidgetsEngine } from '@clear-a11y/engine-widgets';

const engine = createWidgetsEngine();
const findings = await engine.run(pageContext); // PageContext from @clear-a11y/browser
```

## How it works

1. **Detect** widgets by role and markup: `role="tablist"`, menu buttons (`aria-haspopup="menu"`, including menubar items that open a submenu), `role="menubar"`, `role="combobox"`, standalone `role="listbox"`, `role="grid"`, disclosure buttons (`aria-expanded` outside a composite widget), hidden dialogs with their triggers, custom sliders (`role="slider"`, not `<input type="range">`), radio groups with `role="radio"` options, `role="tree"` and `role="feed"` (a feed is walked with Tab only when something focusable follows it). Fly-out submenus of a site navigation (a button or link with `aria-expanded` or `aria-haspopup` inside `nav`, whose hidden submenu holds links and isn't `role="menu"`) are tested as navigation menus instead of disclosures. Then custom controls: focusable non-native elements with `role="button"`, `"link"`, `"checkbox"`, `"switch"`, `"tab"` or `"menuitem"`, links given `role="button"`, and focusable elements with a pointer cursor and no role. Then components with no ARIA at all, recognized by structure: links to sibling panels (tabs), look-alike headings followed by hidden content (accordions) and a control followed by a hidden list of links (drop-down menus). Last, things moved by dragging: `draggable="true"` items, drag handles (their own `mousedown` or `pointerdown` listener with a grab cursor, or down and move listeners, read over the DevTools protocol), `aria-roledescription` naming dragging or sorting, drag library markup, and drop zones (their own `drop` listener), grouped by list and by board. Then carousels: `aria-roledescription="carousel"`, or carousel library markup (Bootstrap, Swiper, Slick, Splide, Glide, Flickity, Owl, Keen, Embla) with at least two slides, a next control or slide pickers. Last of all, a cookie or consent banner shown at load: a fixed or sticky element (or a dialog or region) whose text names cookies, consent or tracking and that has an Accept, Reject or Settings control; only the first one is tested, by counting the Tab stops (and, for a banner at the end of the page, Shift+Tab stops) from the top of a fresh page until focus is in it. Last, lightbox triggers by their markup: links to an image file that wrap an `<img>`, and lightbox script attributes and classes (`data-lightbox`, `data-fancybox`, `glightbox`...), one per gallery.
2. **Drive** each widget with a keyboard script (Arrow keys, Home, End, Enter, Space, Escape) and read back focus, `aria-selected`, `aria-expanded`, `aria-checked`, `aria-valuenow`, `aria-valuetext`, `aria-activedescendant` and visibility. Checkable menu items (`menuitemcheckbox`, `menuitemradio`) are pressed with Space or Enter under the press guard described below. Every script starts from a fresh load of the page, so one widget's leftovers (an open popup, moved focus) never affect the next.
3. **Check relationships**: once at load, before any script runs, and again in the combobox script with the popup open and an option active, `evaluateWidgetRelationships` checks what each widget relationship points at: `aria-haspopup` against the role of the popup it controls, a combobox's popup role, `aria-activedescendant` against the widget it belongs to, and a tab's `aria-controls` against `tabpanel`. The same check runs on a component snippet without a browser (`checkWidgetSnippet`, used by the `check_widget` MCP tool). `RELATIONSHIP_REQUIREMENTS` lists, per widget kind, what each relationship attribute must point at, built from the same role tables, with an example and a counterexample that the tests run through the check; `KEYBOARD_CONTRACTS` carries it as `relationships`, which `aria_pattern` shows.
4. **Drag**: for each drag group with no move control nearby (Move up/down buttons, a "Move to" menu, a select or number field; a file field for drop zones), focus the handle and press Space, an arrow key and Space (then Enter, an arrow key and Enter), each on a fresh page, and watch whether the item changes place.
5. **Judge** the recorded steps with small pure evaluators (`evaluateTabsKeyboard(obs)`, `evaluateMenuButton(obs)`, ...) that are unit tested without a browser.

The engine runs once per page and viewport, in the `default` state: its scripts reload the page anyway, so running them in every discovered state would only duplicate findings.

On a page a recorded flow reached (`ctx.flowStep`, [ADR 0035](../../../docs/adr/0035-recorded-flow-format.md), Amendment 2) it runs on replays of the step the runner gives it (`runsOnFlowSteps`): the step is the page's own state, and every fresh load is a replay (`ctx.restore`), never a load of the step's address. No key that activates (Enter, Space) is pressed, and nothing is clicked, on a control whose name is commit-like or can't be read. When a script needs a fresh page and no replay is left, or would press such a control, the driver stops that script for good, its problems are dropped and its contract rules are reported `cap` or `incomplete`. The press guard moves to each replayed page, and cookies and storage aren't saved or put back there (each replay is a fresh browser context).

Custom controls and unmarked components are clicked as well as pressed, and checkable menu items are pressed, so their scripts run under a press guard, the same safety rules as engine-keyboard's overlay probe: requests other than GET and HEAD are aborted, navigations to another page are answered with an empty `204`, `window.open` does nothing, cookies and storage are put back before every fresh load, and controls with destructive names (delete, pay, sign out...: the never-press list every engine shares, `isUnsafeToActivate` in `@clear-a11y/core`) are never tested.

## Rules

| Rule                                                                                          | WCAG         | Tier                              | Catches                                                                                                                                                                                                |
| --------------------------------------------------------------------------------------------- | ------------ | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`widgets/tabs-keyboard`](../../../docs/rules/widgets/tabs-keyboard.md)                       | 2.1.1        | violation / needs-review          | Tabs neither in the Tab sequence nor reachable with arrow keys; Tab-only tabs for review                                                                                                               |
| [`widgets/tabs-selected-state`](../../../docs/rules/widgets/tabs-selected-state.md)           | 4.1.2        | violation                         | `aria-selected` not following the shown panel                                                                                                                                                          |
| [`widgets/menu-keyboard`](../../../docs/rules/widgets/menu-keyboard.md)                       | 2.1.1, 4.1.2 | violation / needs-review          | Menus (and menubar submenus) that open only with the mouse, unreachable items, stale `aria-expanded`, check marks `aria-checked` doesn't follow; missing keys or Escape for review                     |
| [`widgets/combobox-keyboard`](../../../docs/rules/widgets/combobox-keyboard.md)               | 2.1.1, 4.1.2 | violation / needs-review          | Popups that open only with the mouse, unreachable options, stale `aria-expanded`, visual-only active option                                                                                            |
| [`widgets/listbox-keyboard`](../../../docs/rules/widgets/listbox-keyboard.md)                 | 2.1.1, 4.1.2 | violation / needs-review          | Unfocusable listboxes, arrows that do nothing, visual-only active option                                                                                                                               |
| [`widgets/dialog-initial-focus`](../../../docs/rules/widgets/dialog-initial-focus.md)         | 2.4.3, 4.1.2 | likely / violation                | Focus left behind an opened dialog (likely); dialog without a name (violation)                                                                                                                         |
| [`widgets/dialog-controls-keyboard`](../../../docs/rules/widgets/dialog-controls-keyboard.md) | 2.1.1        | violation / needs-review          | Buttons and links in an open dialog or lightbox that Tab and Shift+Tab never reach, with no other key doing their job; a skipped close button while Escape closes for review                           |
| [`widgets/disclosure-keyboard`](../../../docs/rules/widgets/disclosure-keyboard.md)           | 2.1.1, 4.1.2 | violation / needs-review          | Click-only toggles, `aria-expanded` that disagrees with what is shown                                                                                                                                  |
| [`widgets/grid-keyboard`](../../../docs/rules/widgets/grid-keyboard.md)                       | 2.1.1        | violation / needs-review          | Grid controls unreachable because arrow keys do nothing                                                                                                                                                |
| [`widgets/slider-keyboard`](../../../docs/rules/widgets/slider-keyboard.md)                   | 2.1.1, 4.1.2 | violation / needs-review          | Sliders no key moves, thumbs that move while `aria-valuenow` stays, `aria-valuetext` that keeps its words from end to end; Home/End that miss the ends for review                                      |
| [`widgets/radio-group-keyboard`](../../../docs/rules/widgets/radio-group-keyboard.md)         | 2.1.1, 4.1.2 | violation / needs-review          | Radios the arrow keys can't reach, a checked look `aria-checked` doesn't follow; Tab-only groups for review                                                                                            |
| [`widgets/tree-keyboard`](../../../docs/rules/widgets/tree-keyboard.md)                       | 2.1.1, 4.1.2 | violation / likely / needs-review | Items Down Arrow can't reach, branches that open only with a click, stale `aria-expanded`, items with no name; a selected look `aria-selected` doesn't follow (likely); Enter-only branches for review |
| [`widgets/feed-keyboard`](../../../docs/rules/widgets/feed-keyboard.md)                       | 2.1.1        | likely                            | Feeds that keep loading articles as focus moves, so Tab never gets past them and Control+End doesn't either                                                                                            |
| [`widgets/custom-control-keyboard`](../../../docs/rules/widgets/custom-control-keyboard.md)   | 2.1.1, 4.1.2 | violation / needs-review          | Custom controls a click works but no key does; for review, a button without Space or Enter, a link without Enter, a checkbox or switch without Space                                                   |
| [`widgets/widget-relationships`](../../../docs/rules/widgets/widget-relationships.md)         | 4.1.2        | violation / likely                | `aria-haspopup` contradicting its popup, combobox popups with no popup role, `aria-activedescendant` outside the widget; tabs not on a tabpanel (likely)                                               |
| [`widgets/unmarked-widget-keyboard`](../../../docs/rules/widgets/unmarked-widget-keyboard.md) | 2.1.1        | likely / needs-review             | Tabs, accordions and menus built without ARIA whose content a click shows but Enter and Space don't (likely), or whose controls can't take focus (review)                                              |
| [`widgets/drag-keyboard`](../../../docs/rules/widgets/drag-keyboard.md)                       | 2.1.1, 2.5.7 | likely / needs-review             | Sortable lists, boards, drag-handle sliders and drop zones with no keyboard way: nothing to focus, or documented keys that move nothing; drop zones for review                                         |
| [`widgets/nav-menu-keyboard`](../../../docs/rules/widgets/nav-menu-keyboard.md)               | 2.1.1, 2.4.3 | violation / likely                | Navigation submenus a key opens but whose links no key reaches (violation); Escape that drops focus on the page or a hidden link (likely)                                                              |
| [`widgets/carousel-keyboard`](../../../docs/rules/widgets/carousel-keyboard.md)               | 2.1.1, 4.1.2 | violation                         | Carousels whose slides a click changes but no key does; slide pickers whose aria-current, aria-selected or aria-pressed marks another slide than the one shown                                         |
| [`widgets/consent-banner-keyboard`](../../../docs/rules/widgets/consent-banner-keyboard.md)   | 2.1.1, 2.4.3 | likely / needs-review             | Cookie and consent banners no key reaches, cookie walls keyboard users reach only after the page behind them (likely); banners far down the Tab order for review                                       |

### Tier policy: APG is guidance, WCAG is the bar

The ARIA Authoring Practices Guide (APG) describes conventions, not requirements. This engine reports a `violation` only when:

- keyboard operation is actually **blocked** (WCAG 2.1.1): something works with the mouse but cannot be reached or operated with the keyboard at all; or
- the **reported state is wrong** (WCAG 4.1.2): `aria-selected`, `aria-expanded`, `aria-checked`, `aria-valuenow`, `aria-valuetext`, the active option or a carousel picker's `aria-current` contradict what is on screen, or a dialog or tree item has no name; or
- a **relationship is provably wrong** (WCAG 4.1.2) where WAI-ARIA 1.2 says authors MUST: `aria-haspopup` contradicts the popup's role, a combobox popup has no popup role, or `aria-activedescendant` points outside the widget. Relationships ARIA only recommends (a tab's `aria-controls` reaching a `tabpanel`) are `likely`.

Widgets that work but deviate from the APG (Tab-only tabs, a menu that ignores Down Arrow, Escape that does nothing, a custom button that ignores Space) are `needs-review` with a yes/no question. Focus left behind a dialog is `likely`, and so is a tree's selected look that moves while `aria-selected` stays (a class that only marks focus can't be ruled out in every case). A navigation submenu whose links no key reaches is a `violation` only when the walk proves it (the links are out of the Tab sequence and Down Arrow doesn't reach them, or the submenu closes first); links still in the Tab sequence that the walk didn't reach are `likely`. Drag groups are never a `violation` either: nothing to focus with no control nearby, or a declared drag handle whose documented keys move nothing, is `likely`; the rest is `needs-review`. A feed that Tab never gets past while it loads more is `likely`: the walk stops after 60 presses, so a feed that stops loading further on can't be ruled out. Cookie and consent banners are recognized by their words and position, so they are never a `violation`: one no key reaches, or one that blocks the page while Tab first goes through the page behind it, is `likely`; a banner that doesn't block the page but sits more than 10 stops down the Tab order is `needs-review`. A focused element the banner covers completely is `keyboard/focus-obscured`'s. Components recognized by structure, not by ARIA, are never a `violation`: a measured failure there is `likely`, and controls that can't take focus are `needs-review`. Dialog Escape handling and focus return belong to `engine-keyboard` and are not repeated here; Escape and the arrow keys are only pressed to learn whether a control Tab skips has a keyboard alternative. In a dialog or lightbox, a shown control that Tab and Shift+Tab never reach is a `violation` only when no other key does its job; a skipped close control while Escape closes is `needs-review`.

## Configuration

Options live under `widgets` in the Clear A11Y config and are validated with Zod:

| Option            | Default | Meaning                                                                                                                                                                                                                                                                                      |
| ----------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contracts`       | all     | Which contracts run: `tabs`, `menu-button`, `menubar`, `combobox`, `listbox`, `dialog`, `disclosure`, `grid`, `slider`, `radiogroup`, `tree`, `feed`, `custom-control`, `unmarked-tabs`, `unmarked-accordion`, `unmarked-menu`, `drag`, `consent-banner`, `carousel`, `nav-menu`, `lightbox` |
| `maxPerKind`      | `5`     | At most this many widgets of each kind are driven per page                                                                                                                                                                                                                                   |
| `maxDialogProbes` | `8`     | For hidden dialogs with no linked trigger, try this many visible non-submit buttons to find the opener (`0` turns probing off)                                                                                                                                                               |
| `budgetMs`        | `20000` | Stop starting new widget scripts after this long, so large pages stay inside the scan timeout                                                                                                                                                                                                |

```json
{ "widgets": { "contracts": ["tabs", "disclosure"], "maxPerKind": 3 } }
```

## Development

```sh
pnpm nx test @clear-a11y/engine-widgets              # unit tests (no browser)
pnpm nx test-integration @clear-a11y/engine-widgets  # Playwright against fixtures/
```

Add a rule with `pnpm nx g @clear-a11y/workspace-plugin:rule --engine=widgets --name=<rule-name> --wcag=<sc>`.

## Documentation

- Docs site: https://greenpioneersolutions.github.io/clear-a11y/ (rules reference)
- Source: https://github.com/greenpioneersolutions/clear-a11y/tree/main/packages/engines/widgets
