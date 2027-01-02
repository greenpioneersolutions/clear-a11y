---
id: widgets/consent-banner-keyboard
title: Keyboard users reach a cookie or consent banner before the page it covers
engine: engine-widgets
wcag: [2.1.1, 2.4.3]
tier: likely
---

# Keyboard users reach a cookie or consent banner before the page it covers

**Rule:** `widgets/consent-banner-keyboard` · **WCAG:** 2.1.1, 2.4.3 · **Tier:** `likely` · **Engine:** `engine-widgets`

## What it catches

Cookie and consent banners are often added by a script at the very end of the page. With a mouse that doesn't matter: the banner sits at the bottom of the screen and people click Accept. With a keyboard, focus starts at the top of the page, and Tab goes through every link and button in page order before it gets to the banner. When the banner covers the page with a backdrop, those links are hidden behind it, so people tab through controls they can't see.

The engine finds the first banner shown at load: an element that is `position: fixed` or `sticky` (or a `dialog`, `alertdialog` or `region`), whose text names cookies, consent, GDPR, tracking or privacy choices, with at least one choice control (Accept, Reject, Allow, Decline, Settings, Manage preferences, Got it...). It counts the banner as **blocking** when it or a fixed layer next to it covers at least 90% of the viewport, or it says `aria-modal="true"`, or it is a modal `<dialog>`.

Then, on a fresh load, it presses Tab from the top of the page (up to 40 times) and counts the stops until focus is inside the banner. If Tab takes more than one stop, it loads the page again and tries up to 3 presses of Shift+Tab, since a banner at the end of the page comes first backwards. Nothing is clicked or activated.

It reports:

- **No key reaches the banner** (SC 2.1.1): neither Tab nor Shift+Tab gets focus into it, so only a mouse can answer it.
- **A blocking banner that Tab reaches late** (SC 2.4.3): the banner covers the page, but focus doesn't start in it and Tab goes through controls behind it first. Shift+Tab doesn't excuse this: people tab forward from the top.
- **A non-blocking banner far down the Tab order** (SC 2.4.3, for review): the page can still be used, but the banner takes more than 10 Tab stops to reach and Shift+Tab doesn't reach it quickly either.

A link or button that the banner covers completely while it has focus is reported by [`keyboard/focus-obscured`](../keyboard/focus-obscured.md) (SC 2.4.11), so you will often see both rules on a cookie wall.

**Limits.** The banner is recognized by its words and position, so a banner in another language, or one drawn in a cross-origin frame, isn't found. Banners that appear after a delay or after scrolling aren't tested. Only the first banner on a page is tested.

## Who it affects

- **Keyboard-only users** have to tab through the whole page, often with focus hidden behind the backdrop, before they can accept or reject cookies. On a long page this can take dozens of presses.
- **Screen reader users** hear the page content first and may never learn that a banner is waiting for an answer, or that the page behind it doesn't respond.
- **Switch and voice control users** pay for every extra stop with time and effort.

## Tier

`likely`, or `needs-review` for a non-blocking banner far down the Tab order. It is never a `violation`: the banner is recognized by its text and position, and a very long page can hide the banner beyond the 40-press walk. The review question asks whether keyboard users can use the page without answering the banner first, and whether nothing they need is hidden behind it.

## How to fix

Put the banner where keyboard users meet it first:

- Place it at the start of the `<body>` in the DOM, even if CSS shows it at the bottom of the screen.
- If it blocks the page until people choose, make it a modal dialog: a native `<dialog>` opened with `showModal()`, or `role="dialog"` with `aria-modal="true"`, a name, focus moved into it, and the rest of the page made `inert`.
- Use native buttons for Accept, Reject and Settings.

```html
<body>
  <!-- First in the page: Tab reaches it at once. -->
  <section class="consent" aria-labelledby="consent-title">
    <h2 id="consent-title">Your cookie choices</h2>
    <p>We use cookies to remember your settings.</p>
    <button type="button">Accept all</button>
    <button type="button">Reject all</button>
    <a href="/cookies/">Cookie settings</a>
  </section>
  <header>…</header>
  <main>…</main>
</body>
```

For a cookie wall that blocks the page:

```js
const wall = document.querySelector('#consent'); // a <dialog>
wall.showModal(); // moves focus into it and makes the page behind it inert
```

If the banner is fixed to the bottom of the screen, also give the page `scroll-padding-bottom` (or bottom padding) the height of the banner, so links focused later aren't hidden under it.

## Examples

- Barrier: [`fixtures/site/widgets/consent-banner-keyboard.html`](../../../fixtures/site/widgets/consent-banner-keyboard.html) (a cookie wall with a backdrop and `aria-modal="true"`, added at the end of the page without moving focus, so Tab goes through six links hidden behind it first)
- Correct pattern: [`fixtures/site/widgets/consent-banner-keyboard-ok.html`](../../../fixtures/site/widgets/consent-banner-keyboard-ok.html) (a banner fixed to the bottom of the screen but first in the page, with `scroll-padding-bottom` so focused links stay visible, and no longer fixed on short screens)
