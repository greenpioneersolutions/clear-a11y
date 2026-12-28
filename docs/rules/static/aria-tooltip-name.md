---
axe: aria-tooltip-name
title: Tooltip without text
wcag: [4.1.2]
---

# Tooltip without text

**Rule:** `static/aria-tooltip-name` · **WCAG:** 4.1.2 · **Tier:** `violation` (axe is sure for this rule) · **Engine:** `engine-static` (axe-core rule `aria-tooltip-name`)

## What it catches

An element with `role="tooltip"` that has no name. A tooltip's name is normally its own text, so this finding means the tooltip has nothing in it that screen readers can read. axe accepts a name from any of these:

- text inside the tooltip that screen readers can read;
- `aria-label`;
- `aria-labelledby`, pointing at text;
- a `title` attribute.

The usual causes:

- the tooltip's text is wrapped in an element marked `aria-hidden="true"`, often to stop a screen reader reading the same words twice;
- the words are drawn with CSS (`::before` or `::after` content), or the tooltip shows only an image or icon with no text alternative;
- a tooltip library left an empty tooltip element in the page.

A tooltip usually appears only on hover or focus, and axe skips elements that are hidden. Clear A11Y's state explorer hovers and focuses the controls that point at a tooltip and runs axe again with the tooltip open, so a tooltip that is empty only while it shows is found too.

axe only checks that there is text. Whether the text helps is for a person to judge. Whether the tooltip can be dismissed, hovered and stays put is 1.4.13, checked by [`visual/hover-content-not-dismissible`](../visual/hover-content-not-dismissible.md), [`visual/hover-content-not-hoverable`](../visual/hover-content-not-hoverable.md) and [`visual/hover-content-not-persistent`](../visual/hover-content-not-persistent.md). A tooltip that only the mouse can open is [`keyboard/hover-only-content`](../keyboard/hover-only-content.md).

## Who it affects

A control usually points at its tooltip with `aria-describedby`, so screen readers read the tooltip's text after the control's name. With no text there, screen reader users get the control and miss the hint that sighted users see, such as what a field expects or what an icon button does. Braille display users miss it too.

## How to fix

Put the tooltip's words in the HTML, as text that screen readers can read. If you hid them to avoid hearing the same words twice, remove the duplicate from the control instead: the control has its own name, and the tooltip adds to it.

```html
<!-- Before: the tooltip's text is hidden from screen readers -->
<span id="help-tip" role="tooltip">
  <span aria-hidden="true">The three digits on the back of your card.</span>
</span>

<!-- After: the text is the tooltip's own content -->
<span id="help-tip" role="tooltip">The three digits on the back of your card.</span>
```

Also:

- **Don't draw the words with CSS** `content`. Put them in the HTML.
- **Keep the tooltip short and plain text.** A tooltip is read as one description: links and buttons inside it can't be reached. Use a dialog or a disclosure for anything richer.
- **Point the control at the tooltip** with `aria-describedby="help-tip"`, so screen readers read it.

**React:** JSX writes `role` and `aria-describedby` the same way. Tooltip components that take the text as a prop should render it as text inside the `role="tooltip"` element. **Vue:** the same as HTML.

## Correct pattern

A help tooltip with its own text, opened on hover or focus, closed with Escape, and kept open while the pointer is over it.

```html
<div id="help-wrap" class="help">
  <button id="help-trigger" type="button" aria-describedby="help-tip">
    Where to find the security code
  </button>
  <div id="help-tip" role="tooltip" hidden>
    The three digits on the back of your card, next to the signature strip.
  </div>
</div>
<script>
  const wrap = document.getElementById('help-wrap');
  const tip = document.getElementById('help-tip');
  const show = () => {
    tip.hidden = false;
  };
  const hide = () => {
    tip.hidden = true;
  };
  wrap.addEventListener('mouseenter', show);
  wrap.addEventListener('mouseleave', hide);
  wrap.addEventListener('focusin', show);
  wrap.addEventListener('focusout', hide);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') hide();
  });
</script>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/checkout --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/aria-tooltip-name` no longer fires on that tooltip.

## Examples

- Barrier: [`fixtures/site/static/tooltip-no-name.html`](../../../fixtures/site/static/tooltip-no-name.html) (a help tooltip whose text is hidden from screen readers with `aria-hidden`)
- Correct pattern: [`fixtures/site/static/aria-tooltip-name-ok.html`](../../../fixtures/site/static/aria-tooltip-name-ok.html) (the code above)

## Further reading

- [axe-core rule `aria-tooltip-name` on Deque University](https://dequeuniversity.com/rules/axe/4.14/aria-tooltip-name)
- [Understanding SC 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) (W3C)
- [ARIA Authoring Practices: Tooltip pattern](https://www.w3.org/WAI/ARIA/apg/patterns/tooltip/)
