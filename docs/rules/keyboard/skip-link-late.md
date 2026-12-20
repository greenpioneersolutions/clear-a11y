---
id: keyboard/skip-link-late
title: Skip link comes after the block it should skip
engine: engine-keyboard
wcag: [2.4.1]
tier: needs-review
---

# Skip link comes after the block it should skip

**Rule:** `keyboard/skip-link-late` · **WCAG:** 2.4.1 · **Tier:** `needs-review` · **Engine:** `engine-keyboard`

## What it catches

The page has a "Skip to main content" link, but it sits behind more than five other Tab stops of the header and menu (the logo, account links, a language picker), and nothing else gets people past the block: no `main` landmark after it and no heading after it.

## Who it affects

Keyboard-only and switch users press Tab through most of the links the skip link is meant to skip before they reach it, on every page. Many expect the skip link to be the first thing they reach and never find it.

## WCAG and tier

[2.4.1 Bypass Blocks](https://www.w3.org/WAI/WCAG22/Understanding/bypass-blocks.html) asks for a mechanism to bypass blocks repeated on several pages. A skip link is one ([G1](https://www.w3.org/WAI/WCAG22/Techniques/general/G1)), and G1 places it at the start of the page. WCAG doesn't say how many stops may come before it, so a person decides whether this one is early enough: "Is a skip link after N other Tab stops early enough for keyboard users to bypass this block?".

## How to fix

Make the skip link the first focusable element on the page. It can stay hidden until it has focus.

```html
<body>
  <a class="skip" href="#main">Skip to main content</a>
  <header>
    <a href="/">Shop</a>
    <ul class="account">
      ...
    </ul>
    <nav aria-label="Main">...</nav>
  </header>
  <main id="main" tabindex="-1">...</main>
</body>
```

```css
.skip {
  position: absolute;
  left: -9999px;
}
.skip:focus {
  left: 8px;
  top: 8px;
}
```

A `main` landmark that starts after the menu, or a heading at the start of the content, also gets screen reader users past it.

## How it's detected

Only in the default state, as part of the [`keyboard/skip-link-missing`](skip-link-missing.md) check, and in its place.

1. The engine follows skip controls among the first six Tab stops. Past the first three, only one whose name says it goes to the content ("Skip to main content", "Jump to content", "Aller au contenu", "Skip navigation") is tried, and only a working one counts.
2. When none works and the block in front of the content has five or more stops, with no `main` landmark after it and no heading after its start, the engine looks through the rest of the block (and the stop right after it) for a skip control named like that.
3. If it is there, more than five stops into the block, this rule asks about it instead of `skip-link-missing`: one question about the block, not two. The evidence holds the focus path up to the skip link and `stopsBefore`.

The late skip link itself is not activated, so whether it works is part of the question.

## Limitations

- It doesn't check that the late skip link works.
- It cannot tell whether the block repeats on other pages; it sees one page.
- Skip links are recognized by name: English, and the phrases for French, German, Spanish, Italian, Dutch, Portuguese and Japanese in `packages/engines/keyboard/src/rules/skip-phrases.ts`.

## Examples

- Barrier: [`fixtures/site/keyboard/skip-link-late.html`](../../../fixtures/site/keyboard/skip-link-late.html)
- Correct pattern: [`fixtures/site/keyboard/skip-link-late-ok.html`](../../../fixtures/site/keyboard/skip-link-late-ok.html)
