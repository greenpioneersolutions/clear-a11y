---
axe: scrollable-region-focusable
title: Scrolling area that the keyboard can't reach
wcag: [2.1.1, 2.1.3]
---

# Scrolling area that the keyboard can't reach

**Rule:** `static/scrollable-region-focusable` · **WCAG:** 2.1.1, 2.1.3 · **Tier:** `violation`, or `needs-review` when axe is unsure or the browser itself lets Tab reach the box · **Engine:** `engine-static` (axe-core rule `scrollable-region-focusable`)

## What it catches

An element that scrolls on its own (its CSS `overflow` is `auto` or `scroll`, and some of its content is outside its box) when neither it nor anything inside it can be reached with the Tab key. Keyboard users scroll with the arrow keys, Page Down or the space bar, and those keys scroll whatever has focus. If focus can't get into the box, the hidden part of its content is out of reach.

The usual causes:

- a terms and conditions box with a fixed height;
- a code sample in a `<pre>` that scrolls sideways;
- a wide table inside a wrapper with `overflow-x: auto`;
- a chat log, activity feed or carousel that holds only text and images.

A box that contains a link, a button or a form field passes, because tabbing to that control scrolls the box. `<select>` and `<textarea>` are skipped, since they scroll natively. axe asks a person to check (`needs-review`) when the only focusable content inside has `tabindex="-1"`, which script can focus but the Tab key can't reach.

Some browsers now let the Tab key reach a scrolling box on their own (Firefox, and recent versions of Chrome), but Safari doesn't, and a box focused that way has no name for screen readers to announce. Fix it in the markup.

2.1.3 Keyboard (No Exception) is a AAA criterion. Clear A11Y reports against both, as the axe rule does; 2.1.1 Keyboard is the one AA conformance needs.

## Who it affects

People who use only a keyboard, because of a motor disability, a tremor or a broken arm, and people who use switch devices that act like a keyboard. They see the top of the box and can't read the rest. If the box holds terms they must accept, they have to accept terms they couldn't read.

## How to fix

Make the scrolling box itself focusable with `tabindex="0"`, give it `role="region"` and a name (from a heading with `aria-labelledby`, or an `aria-label`) so screen readers say what just got focus, and show a visible focus outline on it.

```html
<!-- Before -->
<div class="terms">...</div>

<!-- After -->
<h2 id="terms-title">Terms of use</h2>
<div class="terms" tabindex="0" role="region" aria-labelledby="terms-title">...</div>
```

Often the better fix is no scrolling box at all: let the text flow on the page, or link to the terms on their own page. A box that scrolls inside a page that scrolls is awkward for everyone, and on a small screen it can be hard to scroll the page past it.

**React:** write `tabIndex={0}`. **Vue:** nothing differs.

## Correct pattern

A terms box that scrolls, can be focused, is named by its heading and shows a focus outline.

```css
.terms {
  box-sizing: border-box;
  max-width: 280px;
  height: 120px;
  overflow: auto;
  padding: 0 8px;
  border: 1px solid #767676;
  background: #ffffff;
}
.terms:focus-visible {
  outline: 3px solid #1a5fb4;
  outline-offset: 2px;
}
```

```html
<h2 id="terms-title">Terms of use</h2>
<div class="terms" tabindex="0" role="region" aria-labelledby="terms-title">
  <ol>
    <li>You must be 16 or older to open an account.</li>
    <li>Keep your password to yourself. You are responsible for what happens in your account.</li>
    <li>We may close accounts that are used to send spam or to harm other people.</li>
    <li>You can close your account at any time from the settings page.</li>
    <li>We will tell you by email at least 30 days before these terms change.</li>
  </ol>
</div>
```

## How Clear A11Y settles it

Recent Chromium and Firefox put a scrolling box with nothing focusable inside into the Tab order themselves, so in the browser Clear A11Y scans with the box may work from the keyboard although its markup gives it no way in. When the keyboard engine runs too, its Tab walk notices this: for each stop that is a scrolling box without `tabindex`, it presses Down Arrow (Right Arrow for a box that only scrolls sideways) and checks that the box scrolled. When it did, the runner turns axe's `violation` on that box into `needs-review`, adds what was measured (`evidence.data.keyboard`: the Tab stop, the key and how far it scrolled) and asks: "Can keyboard users in every browser you support read all of its content?" Safari still can't reach the box, and a box focused this way has no name for screen readers, so the markup fix above is still the answer when you support Safari.

The finding stays a `violation` when the keyboard engine didn't run, when the walk never stopped on the box, or when the arrow key didn't scroll it (a page that keeps the arrow keys for itself). The keyboard engine's measurement never drops the finding on its own.

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/sign-up --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/scrollable-region-focusable` no longer fires on that box. Then try it yourself: press Tab until the box shows its focus outline, and scroll it with the arrow keys.

## Examples

- Barrier: [`fixtures/site/static/scroll-region-not-focusable.html`](../../../fixtures/site/static/scroll-region-not-focusable.html) (a terms box that holds only text)
- Correct pattern: [`fixtures/site/static/scrollable-region-focusable-ok.html`](../../../fixtures/site/static/scrollable-region-focusable-ok.html) (the code above)

## Further reading

- [axe-core rule `scrollable-region-focusable` on Deque University](https://dequeuniversity.com/rules/axe/4.14/scrollable-region-focusable)
- [Understanding SC 2.1.1 Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html) (W3C)
- [Understanding SC 2.1.3 Keyboard (No Exception)](https://www.w3.org/WAI/WCAG22/Understanding/keyboard-no-exception.html) (W3C)
- Related Clear A11Y rule: [`keyboard/focus-not-visible`](../keyboard/focus-not-visible.md) (a focused element with no visible focus indicator)
