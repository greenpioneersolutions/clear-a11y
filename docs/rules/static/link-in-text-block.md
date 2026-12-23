---
axe: link-in-text-block
title: Link in text told apart by color alone
wcag: [1.4.1]
---

# Link in text told apart by color alone

**Rule:** `static/link-in-text-block` · **WCAG:** 1.4.1 · **Tier:** `violation`, or `needs-review` when axe is unsure · **Engine:** `engine-static` (axe-core rule `link-in-text-block`)

## What it catches

A link inside a sentence or paragraph that looks like the text around it except for its color. axe compares the link with the block of text it sits in, and reports it when both of these are true:

- **Nothing but color sets it apart.** It has no underline, no border or outline, no background image, and the same font, weight, style and size as the text around it.
- **The color difference is small.** The link's text color is less than 3:1 against the color of the text around it, and its background is less than 3:1 against the block's background.

The usual cause is a style sheet that removes the underline from every link (`a { text-decoration: none; }`) and relies on a brand color, often a blue that is too close to dark body text.

axe only checks links that are part of a block of text, not links in navigation, lists of links or buttons. axe isn't sure, and the finding is `needs-review`, when it can't work out the background (an image, a gradient or another element behind the text) or when the link has `::before` or `::after` content that may set it apart.

Clear A11Y's [`visual/link-color-only`](../visual/link-color-only.md) checks the same requirement from the rendered page, and also asks about cases axe lets through: a link styled exactly like the text around it, a link on its own line in a block of text lines, and a link whose color is at least 3:1 from the text but that shows no other cue on hover or focus. When both rules report the same link, the report shows one finding with both rules' evidence, and its fix guide is the `visual/link-color-only` page ([ADR 0005](../../adr/0005-overlapping-rules.md)).

## Who it affects

People who can't tell some colors apart, people with low vision, and anyone reading on a dim screen or in bright light. When the link's color is the only difference and they can't see it, the link looks like ordinary text and they never find it.

## How to fix

Keep the underline on links in text. It's the cue people know best. If your design removes it, add another cue that doesn't depend on color, such as a bottom border or bold text.

```html
<!-- Before: the underline is removed, and the blue is only 2.6:1 against the body text -->
<style>
  .article a {
    color: #1f5f9e;
    text-decoration: none;
  }
</style>

<!-- After: links in text keep their underline -->
<style>
  .article a {
    color: #1f5f9e;
    text-decoration: underline;
  }
</style>
```

Also:

- **A color difference of at least 3:1 is not enough by itself.** W3C technique G183 also asks for a cue that isn't color, such as an underline, when the link is hovered and focused. `visual/link-color-only` checks that part.
- **Don't remove the underline only for some states.** A link that shows its underline on hover alone is still found by color at rest.
- **Links in navigation, menus and cards** are recognised by their position and layout, so this rule doesn't apply to them; they still need visible focus.

**React and Vue:** the same as HTML and CSS. In a component library, check the link component's default styles, since many remove the underline.

## Correct pattern

Links in a paragraph that keep their underline, with a thicker underline on hover and focus.

```html
<p class="article">
  The reading room is closed on public holidays. Members can still
  <a href="#renew">renew books online</a> at any time, or
  <a href="#branches">find another branch</a> that is open.
</p>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/library --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/link-in-text-block` no longer fires on that link. Run a full scan too, so `visual/link-color-only` checks the hover and focus cues.

## Examples

- Barrier: [`fixtures/site/static/link-no-underline.html`](../../../fixtures/site/static/link-no-underline.html) (a link in a paragraph with no underline, 2.6:1 against the body text)
- Correct pattern: [`fixtures/site/static/link-in-text-block-ok.html`](../../../fixtures/site/static/link-in-text-block-ok.html) (the code above)

## Further reading

- [axe-core rule `link-in-text-block` on Deque University](https://dequeuniversity.com/rules/axe/4.14/link-in-text-block)
- [Understanding SC 1.4.1 Use of Color](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html) (W3C)
- [W3C failure F73: links that only color sets apart](https://www.w3.org/WAI/WCAG22/Techniques/failures/F73)
- [W3C technique G183: a 3:1 color difference plus another cue on focus and hover](https://www.w3.org/WAI/WCAG22/Techniques/general/G183)
