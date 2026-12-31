---
axe: aria-hidden-body
title: Whole page hidden from screen readers
wcag: [1.3.1, 4.1.2]
---

# Whole page hidden from screen readers

**Rule:** `static/aria-hidden-body` · **WCAG:** 1.3.1, 4.1.2 · **Tier:** `violation` (axe is sure for this rule) · **Engine:** `engine-static` (axe-core rule `aria-hidden-body`)

## What it catches

`aria-hidden="true"` on the `<body>` element. That attribute takes an element and everything inside it out of what screen readers see, so on `<body>` it hides the whole page.

The usual causes:

- a dialog script that hides "everything behind the dialog" by putting `aria-hidden` on `<body>`, which also hides the dialog, since it is inside the body;
- a script that sets it while a dialog or menu is open and doesn't remove it when it closes, or a page that starts with it set and waits for a script that fails;
- markup copied from a template that had it.

Only the top page is checked: the body of a page shown in a frame isn't. `aria-hidden="false"` is fine.

## Who it affects

Screen reader users get an empty page, or a page their screen reader reads anyway in its own way: screen readers don't all handle this the same. Keyboard users can still Tab to links and buttons, but a screen reader may announce nothing when they land on them. Voice control tools that find controls by their names may not find any.

## How to fix

Remove `aria-hidden` from `<body>`. To hide the page behind a modal dialog, use a native `<dialog>` opened with `showModal()`: the browser makes the rest of the page inert (unreachable and hidden from screen readers) until the dialog closes, with no attribute to forget.

```html
<!-- Before: the whole page, dialog included, is hidden -->
<body aria-hidden="true">
  <main>…</main>
  <div class="modal" role="dialog">…</div>
</body>

<!-- After: a native modal dialog hides the rest of the page for you -->
<body>
  <main>…</main>
  <dialog aria-labelledby="dialog-title">…</dialog>
</body>
```

If you can't use `<dialog>`, put `inert` (or `aria-hidden="true"`) on the page's wrapper next to the dialog, never on `<body>`, and remove it when the dialog closes.

**React and Vue:** a modal library that hides the app behind its dialog should hide the app's root element, not `document.body`. Check that it removes the attribute when the dialog closes, including when the component unmounts while open.

## Correct pattern

A share dialog opened with `showModal()`. The body keeps no `aria-hidden`, the browser hides the page behind the open dialog, and focus goes back to the Share button when it closes.

```html
<button id="open-share" type="button" aria-haspopup="dialog">Share this article</button>
<dialog id="share-dialog" aria-labelledby="share-title">
  <h2 id="share-title">Share</h2>
  <p><a id="share-email" href="#email">Share by email</a></p>
  <p><button id="close-share" type="button">Close</button></p>
</dialog>
<script>
  const dialog = document.getElementById('share-dialog');
  const opener = document.getElementById('open-share');
  opener.addEventListener('click', () => dialog.showModal());
  document.getElementById('close-share').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => opener.focus());
</script>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/order/confirmed --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/aria-hidden-body` no longer fires on `body`. Then run a full scan: while the body was hidden, checks that read what screen readers see had almost nothing to look at.

## Examples

- Barrier: [`fixtures/site/static/body-aria-hidden.html`](../../../fixtures/site/static/body-aria-hidden.html) (an order confirmation page whose body has `aria-hidden="true"`)
- Correct pattern: [`fixtures/site/static/aria-hidden-body-ok.html`](../../../fixtures/site/static/aria-hidden-body-ok.html) (the code above)

## Further reading

- [axe-core rule `aria-hidden-body` on Deque University](https://dequeuniversity.com/rules/axe/4.14/aria-hidden-body)
- [Understanding SC 1.3.1 Info and Relationships](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html) (W3C)
- [Understanding SC 4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) (W3C)
- [Dialog (Modal) Pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) in the ARIA Authoring Practices Guide (W3C)
- Related rules: [`aria-hidden-focus`](aria-hidden-focus.md) for hidden content that keyboard focus can still reach, and [`keyboard/focus-not-returned`](../keyboard/focus-not-returned.md) for focus lost when a dialog closes
