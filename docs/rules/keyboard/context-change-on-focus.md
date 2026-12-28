---
id: keyboard/context-change-on-focus
title: Focus causes a change of context
engine: engine-keyboard
wcag: [3.2.1]
tier: likely
---

# Focus causes a change of context

**Rule:** `keyboard/context-change-on-focus` · **WCAG:** 3.2.1 · **Tier:** `violation` (navigation, new window) / `likely` (route change and the rest) / `needs-review` (most of the page replaced, or a route change that changed nothing visible) · **Engine:** `engine-keyboard`

## What it catches

Something big happens just because keyboard focus moved onto an element, before the user activated anything:

- the page loads another page (`violation`);
- a new window opens (`violation`);
- a single-page app changes route: the address moves to another path or query through the history API (`likely`);
- a form is submitted (`likely`);
- a modal dialog opens (`likely`);
- a script moves focus to another element (`likely`), at once or on a timer up to 500 ms later;
- most of what is on the page is replaced (`needs-review`).

A script that removes focus altogether, so it falls back to the page, is failure F55 and is reported once, by [`keyboard/focus-removed`](focus-removed.md) (`violation`). A window the page opens by itself while it loads (failure F52) is [`keyboard/window-opened-on-load`](window-opened-on-load.md).

Showing a hint, expanding a menu or highlighting a field on focus is a change of _content_, not of context, and is fine. So is a tab that shows its panel when it receives focus (automatic activation in the ARIA Authoring Practices tabs pattern).

## Who it affects

Keyboard-only users, switch users and screen reader users. They explore a page by pressing Tab to find out what's on it. If tabbing onto a link loads its page, they can never get past that link: the new page starts at the top again. If focus opens a window or a dialog, or is moved away, they lose their place and may not know where they are.

## How it's measured

During the real Tab walk (the same one the other keyboard rules use), a recorder in the page logs what each Tab press caused, and the walk reads it one tick after the press. The log starts over on every Tab keydown, so the engine's own blur and refocus between presses are never blamed on a stop.

- **Navigation:** a route answers main-frame requests for another document with a local `204 No Content`, so the browser stays on the page, the walk continues and nothing reaches the server. A navigation counts only if the page also announced it (`beforeunload`) during that press. Changes of only the `#hash` are ignored.
- **New window:** `window.open()` is replaced by a recorder that returns `null`, so no window really opens. A window that opens another way (a `target="_blank"` link that a script clicks) is seen through Playwright's `popup` event and closed at once.
- **Route change:** `history.pushState()`, `history.replaceState()` and Back or Forward (`popstate`) that change the path or the query. A `replaceState()` that only changes the query is how pages keep filters and scroll positions in the address, so it counts only when the path changed. Changes of only the `#hash` are ignored.
- **Form submitted:** a `submit` event during the press.
- **Modal opened:** a `<dialog>` opened with `showModal()` or a visible `aria-modal="true"` element that wasn't there before the press.
- **Most of the page replaced:** on every Tab keydown, before focus moves, the recorder takes a snapshot of which elements are visible (up to 2,000) and their own text, and a mutation observer counts the elements the press adds, removes or restyles. When the press touched at least 20 elements, or changed the route, a second snapshot is taken when the press is read, and the two are compared with the visible-set diff that engine-states uses too (`visibleSetDiff` in `@clear-a11y/browser`). When the page showed at least 20 elements and at least 60% of them went away, the question is asked. What the focused element owns is left out: its own content, the elements it names in `aria-controls`, and every tab panel when it is a tab. A hint, a dropdown or a tooltip shown on focus only adds elements, so it never counts. The finding's `evidence.data.view` holds the counts (`visibleBefore`, `removed`, `added`) and up to three texts that went away (`textsGone`) and appeared (`textsNew`). Changes made only with CSS (`:focus-within`) aren't measured, and up to 40 presses per page view are compared.
- **Focus moved:** the element Tab landed on is not what has focus at the end of the press. The recorder listens for `focus` as well as `focusin`: when a `focus` handler moves focus on, Chromium never fires `focusin` for the element Tab reached. Focus moved into a descendant (composite widgets that delegate focus to their active item, including a web component's host handing focus to its shadow root), hidden 1-pixel sentinels (focus traps that wrap focus around a dialog) and a focus trap bringing focus back into a modal dialog that was already open are not reported.

A navigation or a new window that happens while the focus event is being handled is reported from the walk. Some changes need a second look:

- a navigation or new window made outside the focus event (on a timer, after a slow response), within a settle window of 300 ms after a press;
- a popup, which Playwright reports only once its first response arrives;
- focus that a script moves away from the element Tab reached later than the press, up to 500 ms after it, with no key or pointer press since (a focus handler that moves focus on a timer); the engine's own refocusing of the element and focus moved inside it are not counted;
- every element the walk reached whose own `focus` or `focusin` handler calls `.focus(` (read through the DevTools protocol after the walk, up to 200 handlers; sentinels of focus traps and elements the walk already reported are left out). A handler that moves focus on a timer only while the element still has focus never fires during the walk, because the engine blurs each stop to measure its focus indicator and Tab moves on; the confirmation keeps the element focused for the whole wait;
- every route change.

The walk doesn't wait for them, so it is no slower. They are kept with their time, and after the walk the engine confirms them. It puts back the address the walk started on and waits 1.2 s with nothing newly focused, to learn what the page does by itself. Then it focuses each candidate by script, without scrolling, and watches for 600 ms. Each candidate is a press that started within the settle window before the change, so more than one when presses came close together. Only a change that the element's focus causes, and that the page doesn't make anyway, is reported, with `evidence.data.confirmed: true`. Focus that ends on another element, outside the one focused and not brought back by an open modal's trap, is reported as focus moved, unless something also got focus during the wait with nothing newly focused. So a page that updates its address on a timer, or while it scrolls, isn't blamed on whatever had focus. Up to 6 elements are confirmed per page view. When more were candidates, the page view is listed in `incompletePages` with reason `cap` for this rule. After the walk the address is put back, so the engine's later checks reload the page they were given.

Navigation and new windows are certain changes of context, so they are `violation`. A route change is `likely`: a new address alone doesn't prove that the view changed. The confirmation can't see what the route change did on screen, because the walk already left the new view in place, so the engine uses what the same element's press changed during the walk. When nothing visible changed at all (no element came or went and no text changed), the route change becomes a `needs-review` question, because the view may still change once content loads. When it changed or replaced the view, it stays `likely`, with the measurement in `evidence.data.view`. The others are `likely` too: a submit handler may only validate, and moving focus is sometimes part of a pattern a person should confirm. Modals are read one tick after the press only, to stay quiet.

Most of the page replaced is `needs-review`, never more. The Understanding document counts "significantly re-arranging the page" as a change of context, but whether a swap is that or content that belongs with the element (a tab panel without `aria-controls`, a list that redraws as focus scrolls it) is a judgment, so a person answers the question. A list that only shows the rows near focus (a virtualized list) can raise it too.

**Repo scans: the handler's line.** When a repo scan boots the app or scans its Storybook, and the repo rule [`repo/context-change/on-focus`](../repo/context-change.md) found the focus handler of the same element in source, this finding's `source` is the line of the code that changes the context (for example the `window.open()` call), not just the element's. The repo finding is folded into this one (`evidence.data.alsoReportedBy`, `evidence.data.handler`), and the tier stays this rule's. See [Repo scanning](../../repo-scanning.md#changes-of-context-the-handler-line).

## How to fix

Change context only when the user activates a control or submits a form. Show help inline instead of opening a window or dialog on focus, and never move focus away from a `focus` handler.

```html
<!-- Before: tabbing onto the field opens a window -->
<input id="email" type="email" onfocus="window.open('privacy.html')" />

<!-- After: a hint appears on focus; the policy opens only when the link is activated -->
<input id="email" type="email" aria-describedby="email-hint" />
<p id="email-hint">We only use it for the newsletter.</p>
<a href="privacy.html" target="_blank">Privacy policy (opens in a new window)</a>
```

## WCAG

[SC 3.2.1 On Focus](https://www.w3.org/WAI/WCAG22/Understanding/on-focus.html) (A): "When any user interface component receives focus, it does not initiate a change of context." The Understanding document lists opening a new window, moving focus to a different component, going to a new page and significantly re-arranging the page as changes of context. Related failure: [F55](https://www.w3.org/WAI/WCAG22/Techniques/failures/F55) (removing focus when it is received), reported by [`keyboard/focus-removed`](focus-removed.md). [F52](https://www.w3.org/WAI/WCAG22/Techniques/failures/F52) is about opening a new window as soon as a page loads, not on focus. It is reported by [`keyboard/window-opened-on-load`](window-opened-on-load.md).

## Examples

- Barrier: [`fixtures/site/keyboard/context-change-on-focus.html`](../../../fixtures/site/keyboard/context-change-on-focus.html) (the Email field opens a window on focus)
- Barrier: [`fixtures/site/keyboard/context-change-on-focus-navigation.html`](../../../fixtures/site/keyboard/context-change-on-focus-navigation.html) (section links load their page on focus)
- Barrier: [`fixtures/site/keyboard/context-change-on-focus-moved.html`](../../../fixtures/site/keyboard/context-change-on-focus-moved.html) (the Country field's focus handler moves focus to Postcode)
- Barrier: [`fixtures/site/keyboard/context-change-on-focus-route.html`](../../../fixtures/site/keyboard/context-change-on-focus-route.html) (a single-page app changes route when the Reports link receives focus)
- Barrier: [`fixtures/site/keyboard/context-change-on-focus-rearranged.html`](../../../fixtures/site/keyboard/context-change-on-focus-rearranged.html) (the Reviews link's focus handler replaces the product details with the reviews, `needs-review`)
- Barrier: [`fixtures/site/keyboard/context-change-on-focus-delayed.html`](../../../fixtures/site/keyboard/context-change-on-focus-delayed.html) (150 ms after the Size list receives focus, its handler moves focus to Quantity)
- Barrier: [`fixtures/site/keyboard/context-change-on-focus-delayed-guarded.html`](../../../fixtures/site/keyboard/context-change-on-focus-delayed-guarded.html) (150 ms after the Colour list receives focus, its handler moves focus to Engraving, but only if the list still has focus)
- Barrier: [`fixtures/site/keyboard/context-change-on-focus-late.html`](../../../fixtures/site/keyboard/context-change-on-focus-late.html) (one link opens a window on a 200 ms timer, another clicks a hidden `target="_blank"` link)
- Correct pattern: [`fixtures/site/keyboard/context-change-on-focus-ok.html`](../../../fixtures/site/keyboard/context-change-on-focus-ok.html)
- Correct pattern: [`fixtures/site/keyboard/context-change-on-focus-moved-ok.html`](../../../fixtures/site/keyboard/context-change-on-focus-moved-ok.html) (an address picker hands focus to its own search field)
- Correct pattern: [`fixtures/site/keyboard/context-change-on-focus-route-ok.html`](../../../fixtures/site/keyboard/context-change-on-focus-route-ok.html) (routes change only when a link is activated; the search field keeps its state in the query with `replaceState`)
- Correct pattern: [`fixtures/site/keyboard/context-change-on-focus-rearranged-ok.html`](../../../fixtures/site/keyboard/context-change-on-focus-rearranged-ok.html) (tabs that draw their panel again on focus, a fly-out menu that opens on focus, and a hint shown on focus)
- Correct pattern: [`fixtures/site/keyboard/context-change-on-focus-delayed-ok.html`](../../../fixtures/site/keyboard/context-change-on-focus-delayed-ok.html) (a hint appears, or a field selects its own text, a moment after focus; focus stays)
- Correct pattern: [`fixtures/site/keyboard/context-change-on-focus-hint-ok.html`](../../../fixtures/site/keyboard/context-change-on-focus-hint-ok.html) (an email field shows a hint under it, in the page flow, while it has focus: a change of content, not of context)
