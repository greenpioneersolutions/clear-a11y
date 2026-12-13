---
id: keyboard/skip-link-missing
title: No way to bypass repeated blocks
engine: engine-keyboard
wcag: [2.4.1]
tier: needs-review
---

# No way to bypass repeated blocks

**Rule:** `keyboard/skip-link-missing` · **WCAG:** 2.4.1 · **Tier:** `needs-review` · **Engine:** `engine-keyboard`

## What it catches

A block of navigation links comes before the content (five or more Tab stops), and nothing lets users jump past it: no skip link, no `main` landmark and no heading after the block.

It also catches a skip link that works but lands _before_ a block of navigation, for example one that points at a wrapper which starts with the site menu, or one that skips the site header of an embedded app but lands on the app's own menu.

## Who it affects

Keyboard-only and switch users press Tab through the same links on every page. Screen reader users have no landmark or heading to jump to.

## WCAG and tier

[2.4.1 Bypass Blocks](https://www.w3.org/WAI/WCAG22/Understanding/bypass-blocks.html) can be met with a skip link, landmarks ([ARIA11](https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA11)) or headings ([H69](https://www.w3.org/WAI/WCAG22/Techniques/html/H69)). Because landmarks and headings count, and because what is "repeated" depends on the rest of the site, this is never a violation. A human answers "Can keyboard users skip this repeated navigation block some other way?".

## How to fix

```html
<a class="skip" href="#main">Skip to main content</a>
<header>
  <nav aria-label="Main">...</nav>
</header>
<main id="main" tabindex="-1">
  <h1>Page title</h1>
  ...
</main>
```

## How it's detected

Only in the default state.

1. **Follow the skip links.** If one of the first three Tab stops is a skip link (an in-page link whose name talks about skipping, jumping or going to the content), the engine activates it and presses Tab. A button named like one ("Skip to main content", "Jump past the menu") is pressed too, as long as it can't submit a form or leave the page; its target is the element it focused or the fragment it navigated to. When focus lands inside or after the target, the engine carries on from there, and does the same with any skip control among the first three stops at that point (up to three in a row). With several working skip controls, it carries on from the one that gets furthest.
   - A skip link among the page's first three stops whose target is missing, or that doesn't move focus, is reported by [`keyboard/skip-link-broken`](skip-link-broken.md) instead.
   - A skip control the engine can't operate (nothing focusable after its target), one that lands on or before itself, and one that goes somewhere other than the content ("Skip to footer", "Skip to search") count as "there is a skip link": no finding, and no verified pass either.
2. **Measure the block.** From where the last skip link landed (or the top of the page), it counts the run of Tab stops that form one navigation block: stops inside `nav`, `header`, `[role=navigation]` or `[role=banner]`, and links or selects packed together with no more than 100 characters of visible text (about one short sentence, such as a tagline or the date in a site header) between them. The second part catches menus laid out with tables or `div`s, which have no navigation markup to go by. If the focus walk ended inside the block because focus was lost (a link that blurs itself when it gets focus), the count carries on through the rest of the Tab order in document order.
3. **Ask.** With five or more stops in the block, no further skip link, no `main`/`[role=main]` and no heading after the start of the block, it asks for review. A heading above the block (a site title over the menu) doesn't count, because jumping to it doesn't get past the menu. The finding targets the navigation container around the first stop, or else the element that holds the whole block.

### Verified passes

When the engine followed at least one working skip control to the content, found no block of five or more navigation stops where it landed, and met no skip control it couldn't verify along the way, it records a verified pass for SC 2.4.1 on the page (`html`), as described in [ADR 0003](../../adr/0003-engine-pass-records.md). The runner uses it to settle axe's page-level `static/bypass` question on the same page view. Landmarks and headings alone don't produce a pass, since the keyboard engine doesn't operate them.

## Limitations

- It cannot tell whether the block repeats across pages; it only sees one page. That is why it asks instead of reporting a violation.
- A run of links packed into the content (a long list of related articles with no heading) can look like navigation.
- Headings count as a way past the block even though keyboard users without a screen reader can't use them; WCAG accepts headings ([H69](https://www.w3.org/WAI/WCAG22/Techniques/html/H69)).

## Examples

- Barrier: [`fixtures/site/keyboard/skip-link-missing.html`](../../../fixtures/site/keyboard/skip-link-missing.html)
- Correct pattern: [`fixtures/site/keyboard/skip-link-missing-ok.html`](../../../fixtures/site/keyboard/skip-link-missing-ok.html)
- Barrier, menu in a layout table with the only heading above it: [`fixtures/site/keyboard/skip-link-missing-layout-nav.html`](../../../fixtures/site/keyboard/skip-link-missing-layout-nav.html)
- Correct pattern, the same menu with a heading after it: [`fixtures/site/keyboard/skip-link-missing-layout-nav-ok.html`](../../../fixtures/site/keyboard/skip-link-missing-layout-nav-ok.html)
- Barrier, skip link that lands before the menu: [`fixtures/site/keyboard/skip-link-lands-before-nav.html`](../../../fixtures/site/keyboard/skip-link-lands-before-nav.html)
- Correct pattern, skip links that lead past every menu: [`fixtures/site/keyboard/skip-link-lands-before-nav-ok.html`](../../../fixtures/site/keyboard/skip-link-lands-before-nav-ok.html)
