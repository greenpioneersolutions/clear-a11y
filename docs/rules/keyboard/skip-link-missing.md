---
id: keyboard/skip-link-missing
title: No way to bypass repeated blocks
engine: engine-keyboard
wcag: [2.4.1]
tier: needs-review
---

# No way to bypass repeated blocks

**Rule:** `keyboard/skip-link-missing` · **WCAG:** 2.4.1 · **Tier:** `needs-review`, or `likely` when the block repeats on other scanned pages · **Engine:** `engine-keyboard` (the runner compares pages, and asks about headings that sit only in the menu)

## What it catches

A block of navigation links comes before the content (five or more Tab stops), and nothing lets users jump past it: no skip link, no `main` landmark after the block and no heading after the block.

A `main` landmark that wraps the header and menu doesn't count: jumping to it lands in front of the same links.

The runner adds a stricter check for screen reader users: when the only headings after the start of the block are inside the menu itself (a mega menu's "Shop by category"), jumping by heading lands in front of the same links, so it asks too (see [Screen reader navigation](#screen-reader-navigation)).

It also catches a skip link that works but lands _before_ a block of navigation, for example one that points at a wrapper which starts with the site menu, or one that skips the site header of an embedded app but lands on the app's own menu.

## Who it affects

Keyboard-only and switch users press Tab through the same links on every page. Screen reader users have no landmark or heading to jump to.

## WCAG and tier

[2.4.1 Bypass Blocks](https://www.w3.org/WAI/WCAG22/Understanding/bypass-blocks.html) can be met with a skip link, landmarks ([ARIA11](https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA11)), headings ([H69](https://www.w3.org/WAI/WCAG22/Techniques/html/H69)), a control that hides the block ([SCR28](https://www.w3.org/WAI/WCAG22/Techniques/client-side-script/SCR28)) or content placed before it. Because landmarks and headings count, and because what is "repeated" depends on the rest of the site, this is never a violation. On one page, a human answers "Can keyboard users skip this repeated navigation block some other way?".

When a scan covers several pages of one site, the runner settles what one page can't: whether the block repeats.

- **Repeated:** at least 80% of the block's link and control names (compared without case or extra spaces) are on another scanned page of the same site. The block is one people meet on every page, so the finding becomes `likely` (confidence 0.8), without the question. `evidence.data.repeatedOn` lists the pages.
- **Not repeated:** the block is on none of two or more other pages that share a site template (three or more link or control names in common with another of them), like a landing page's list of offers. 2.4.1 is about blocks repeated on several pages, so the question is dropped and listed under resolved findings, with the pages compared ([ADR 0003, Amendment 3](../../adr/0003-engine-pass-records.md)).
- **Otherwise** (a single page, only one other page, or a block with fewer than three distinct names, such as icon links) the question stays.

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

1. **Follow the skip links.** If one of the first three Tab stops is a skip link (an in-page link whose name talks about skipping, jumping or going to the content, in English or with a phrase from [`skip-phrases.ts`](../../../packages/engines/keyboard/src/rules/skip-phrases.ts) in French, German, Spanish, Italian, Dutch, Portuguese or Japanese, such as "Aller au contenu" or "Zum Inhalt springen"), the engine activates it and presses Tab. A button named like one ("Skip to main content", "Jump past the menu") is pressed too, as long as it can't submit a form or leave the page; its target is the element it focused or the fragment it navigated to. When focus lands inside or after the target, the engine carries on from there, and does the same with any skip control among the first three stops at that point (up to three in a row). With several working skip controls, it carries on from the one that gets furthest. From the top of the page it also tries the fourth to sixth stops, but only a control whose name says it goes to the content, and only a working one counts.
   - A skip link among the page's first three stops whose target is missing, or that doesn't move focus, is reported by [`keyboard/skip-link-broken`](skip-link-broken.md) instead.
   - A skip control the engine can't operate (nothing focusable after its target), one that lands on or before itself, and one that goes somewhere other than the content ("Skip to footer", "Skip to search") count as "there is a skip link": no finding, and no verified pass either. "Skip navigation" and "Navigation überspringen" skip past the menu, so they go to the content.
2. **Measure the block.** From where the last skip link landed (or the top of the page), it counts the run of Tab stops that form one navigation block: stops inside `nav`, `header`, `[role=navigation]` or `[role=banner]`, and links or selects packed together with no more than 100 characters of visible text (about one short sentence, such as a tagline or the date in a site header) between them. The second part catches menus laid out with tables or `div`s, which have no navigation markup to go by. If the focus walk ended inside the block because focus was lost (a link that blurs itself when it gets focus), the count carries on through the rest of the Tab order in document order.
3. **Content placed first.** When no skip control was followed, and more than 100 characters of content text come before the first Tab stop (outside navigation, banner, footer, complementary, dialog and alert markup and anything fixed or sticky on screen; inside `main` when the page has one), and that stop isn't a navigation link, the content comes before the block. Nobody has to get past the block to reach it, so there is no question, and the engine records a pass (below).
4. **Landmarks and headings.** A `main`/`[role=main]` counts only when it gets past the block: fewer than five of the block's stops in navigation markup (`nav`, `header`, `[role=navigation]`, `[role=banner]`) are inside it. A `main` that holds the site header and menu doesn't count, because jumping to it lands in front of the same links. One that starts after the menu, or ends before it, does. Links packed into the start of `main` without navigation markup (an index page's list of links) are its content, so they don't count against it. A heading counts when it comes after the start of the block; a heading above the block (a site title over the menu) doesn't, because jumping to it doesn't get past the menu.
5. **Ask.** With five or more stops in the block, no further skip link, no `main` after it and no heading after it, it asks for review. The finding targets the navigation container around the first stop, or else the element that holds the whole block. The message and `evidence.data.tabPresses` give the key-press cost: Tab presses from the top of the page to the first stop after the block, and, when skip links were followed, the presses through them (Tab to each, Enter, Tab).
   - If the page's skip link is in the block but more than five stops in, [`keyboard/skip-link-late`](skip-link-late.md) asks about that instead.
   - If a control among the first three stops looks like it hides the block (SCR28: its `aria-controls` names the menu, it is expanded and names a menu, or its name says it hides or toggles one, such as "Hide menu" or "Toggle table of contents"), and it can't submit a form or leave the page, the engine presses it after its other checks and lists the Tab stops. The block it may hide starts right after it, or past up to two other buttons or fields outside navigation markup that sit right beside it, with no more than 100 characters of text between each stop and the next (ACT rule 3e12e1 puts a "Toggle extra content" button between its "Toggle table of content" link and the menu). When every stop of the block (the ones in the element it controls, if it names one) left the Tab order, the toggle is the way past the block: no question, and a pass. A toggle that only flips `aria-expanded` or hides the links from sight leaves them in the Tab order, and the question stays. Cookies and storage are put back and the page is reloaded afterwards. The toggle is also tried when the page has no landmark and no heading at all, so the pass can settle axe's question.

### Verified passes

The engine records a verified pass for SC 2.4.1 on the page (`html`), as described in [ADR 0003](../../adr/0003-engine-pass-records.md), for each mechanism it operated and saw work. `evidence.data.mechanism` says which:

- `skip-link`: it followed at least one working skip control to the content, found no block of five or more navigation stops where it landed, and met no skip control it couldn't verify along the way. The data lists the skip links and the Tab presses with and without them.
- `content-first`: the content comes before the first Tab stop (step 3).
- `toggle`: pressing the control took the block out of the Tab order (step 5). A control named for the repeated content ("Toggle repeated content") counts as one that names the block.
- `heading-navigation` and `main-navigation`: recorded by the runner, not the engine, when "next heading" (up to twice) or "next main landmark" from the top reached the content ([Screen reader navigation](#screen-reader-navigation)).

The runner uses it to settle axe's page-level `static/bypass` question on the same page view. The keyboard engine doesn't operate landmarks and headings, so it records no pass for them; the runner does (below).

### Screen reader navigation

Runs in the runner when the keyboard and at engines are both on, in the default state at the first viewport ([ADR 0003, Amendment 6](../../adr/0003-engine-pass-records.md)). On a fresh load it walks the Tab order and reads the leading block the same way as steps 1 to 4. When the block has five or more stops, no skip control, no content before it and no `main` landmark after it, and a heading after its start is the only reason the engine didn't ask, it uses engine-at's virtual screen reader (Guidepup's Virtual Screen Reader) from the top of the page: "next heading" up to twice, and "next main landmark" once. Most screen reader users go to headings first.

- **A press lands in the content past the block** (a heading, or the `main` landmark, with text, past the menu (after the menu's last link, or outside the block's navigation container and after its start), and not in navigation, banner, footer or complementary markup): the runner records a pass for SC 2.4.1 on `html`, with `evidence.data.mechanism` `heading-navigation` or `main-navigation`, the number of presses and where it landed.
- **No press gets there, and every heading after the block's start is inside the menu** (in the block's navigation container, before the menu's last link; a page title after the menu in the same `header` is past it): the runner asks this rule's question on the container (`needs-review`, confidence 0.5, engine `runner`): "The only headings after the start of this navigation block are inside the menu, so jumping by heading lands in the menu. Can keyboard and screen reader users skip this repeated block some other way?" `evidence.data.menuHeadings` lists the menu's headings and `evidence.data.screenReader` where each command landed. The repeated-block comparison above raises or settles it like the engine's own question.
- **Anything else** (a heading past the menu that takes three or more presses, a block with no navigation container): nothing.

Headings hidden with `aria-hidden` or from everyone don't count as past the menu, since screen readers don't reach them. The virtual screen reader is a model, not a real screen reader, so this check never reports a `violation`.

## Limitations

- On a single page it cannot tell whether the block repeats; that is why it asks. Across pages, blocks are compared by the names of their links, not their targets, so a block whose link names change on every page (dates, counts) is not seen as repeated, and a sitemap page that lists every link of the site can make a one-off block look repeated.
- A run of links packed into the content (a long list of related articles with no heading) can look like navigation.
- Headings count as a way past the block even though keyboard users without a screen reader can't use them; WCAG accepts headings ([H69](https://www.w3.org/WAI/WCAG22/Techniques/html/H69)).
- Content placed first is judged by the amount of text before the first Tab stop. A long announcement that isn't in a header, a landmark or a fixed bar, followed by a menu with no navigation markup, can pass for content.
- The screen reader check presses "next heading" twice at most. A page with three headings in its header and menu before the content gets no pass and, because a heading comes after the menu, no question either.
- A toggle that comes after another control at the top of the page (a second "Toggle extra content" button between it and the menu) isn't tried yet, so that page still asks.
- A toggle with no `aria-controls` is checked against the whole run of stops after it; when the menu is followed closely by content links that stay, the question stays too.

## Examples

- Barrier: [`fixtures/site/keyboard/skip-link-missing.html`](../../../fixtures/site/keyboard/skip-link-missing.html)
- Correct pattern: [`fixtures/site/keyboard/skip-link-missing-ok.html`](../../../fixtures/site/keyboard/skip-link-missing-ok.html)
- Barrier, menu in a layout table with the only heading above it: [`fixtures/site/keyboard/skip-link-missing-layout-nav.html`](../../../fixtures/site/keyboard/skip-link-missing-layout-nav.html)
- Correct pattern, the same menu with a heading after it: [`fixtures/site/keyboard/skip-link-missing-layout-nav-ok.html`](../../../fixtures/site/keyboard/skip-link-missing-layout-nav-ok.html)
- Barrier, skip link that lands before the menu: [`fixtures/site/keyboard/skip-link-lands-before-nav.html`](../../../fixtures/site/keyboard/skip-link-lands-before-nav.html)
- Correct pattern, skip links that lead past every menu: [`fixtures/site/keyboard/skip-link-lands-before-nav-ok.html`](../../../fixtures/site/keyboard/skip-link-lands-before-nav-ok.html)
- Barrier, a `main` landmark that holds the menu: [`fixtures/site/keyboard/skip-link-missing-main-wraps-nav.html`](../../../fixtures/site/keyboard/skip-link-missing-main-wraps-nav.html)
- Correct pattern, a `main` landmark after the menu: [`fixtures/site/keyboard/skip-link-missing-main-after-nav-ok.html`](../../../fixtures/site/keyboard/skip-link-missing-main-after-nav-ok.html)
- Barrier, a "Hide menu" button that leaves the links in the Tab order: [`fixtures/site/keyboard/skip-link-missing-toggle.html`](../../../fixtures/site/keyboard/skip-link-missing-toggle.html)
- Correct pattern, a button that hides the menu: [`fixtures/site/keyboard/skip-link-missing-toggle-ok.html`](../../../fixtures/site/keyboard/skip-link-missing-toggle-ok.html)
- Correct pattern, a button that hides the menu with another button between them: [`fixtures/site/keyboard/skip-link-missing-toggle-between-ok.html`](../../../fixtures/site/keyboard/skip-link-missing-toggle-between-ok.html)
- Correct pattern, content placed before the menu: [`fixtures/site/keyboard/skip-link-missing-content-first-ok.html`](../../../fixtures/site/keyboard/skip-link-missing-content-first-ok.html)
- Correct pattern, a menu button on small screens: [`fixtures/site/keyboard/skip-link-missing-hamburger-ok.html`](../../../fixtures/site/keyboard/skip-link-missing-hamburger-ok.html)
- Barrier, the only heading after the start of the block is inside the menu: [`fixtures/site/keyboard/skip-heading-in-menu.html`](../../../fixtures/site/keyboard/skip-heading-in-menu.html)
- Correct pattern, the same menu heading and a heading at the start of the content: [`fixtures/site/keyboard/skip-heading-in-menu-ok.html`](../../../fixtures/site/keyboard/skip-heading-in-menu-ok.html)
- Barrier, the same header and menu on three pages with no way past it (`likely` when scanned together): [`fixtures/site/keyboard/skip-link-missing-repeated/`](../../../fixtures/site/keyboard/skip-link-missing-repeated/index.html)
- Correct pattern, a landing page whose list of offers is on no other page of the site: [`fixtures/site/keyboard/skip-link-missing-one-off-ok/`](../../../fixtures/site/keyboard/skip-link-missing-one-off-ok/index.html)
