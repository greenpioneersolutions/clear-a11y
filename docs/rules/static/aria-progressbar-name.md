---
axe: aria-progressbar-name
title: Progress bar without a name
wcag: [1.1.1]
---

# Progress bar without a name

**Rule:** `static/aria-progressbar-name` · **WCAG:** 1.1.1 · **Tier:** `violation` (axe is sure for this rule) · **Engine:** `engine-static` (axe-core rule `aria-progressbar-name`)

## What it catches

An element given `role="progressbar"` that has no name. A progress bar shows how far a task has got: an upload, a download, an install, or the steps of a long form. It is a picture of progress, so it needs a name that says which task it belongs to. axe accepts a name from any of these:

- `aria-label`;
- `aria-labelledby`, pointing at text;
- a `title` attribute.

Text inside the progress bar doesn't count. A progress bar never takes its name from its content, and screen readers don't read what is inside it.

The usual causes are a bar drawn with `<div>` elements and CSS next to a file name or a line of text that isn't linked to it, and a loading bar from a component library rendered with no label.

axe only checks elements with `role="progressbar"` written on them. A native `<progress>` element with no `role` attribute isn't checked by this rule, so give it a `<label>` all the same. Elements hidden from screen readers aren't checked. axe only checks that a name is there; whether it says which task is running is for a person to judge. A measurement that isn't progress through a task, such as storage used or a battery level, is a meter: see [`aria-meter-name`](aria-meter-name.md). Whether screen reader users are told when the task finishes is a status message (4.1.3), checked by Clear A11Y's [`at/status-message-not-announced`](../at/status-message-not-announced.md).

## Who it affects

Screen reader users hear "progress bar, 40%" with nothing to say what is in progress. With two uploads on a page they can't tell which bar is which. Braille display users get the same bare value.

## How to fix

Link the progress bar to the text that says what it tracks with `aria-labelledby`, or give it an `aria-label` when there is no visible text. Keep `aria-valuenow` up to date as the task runs; leave it out only when the progress isn't known.

```html
<!-- Before: the file name beside the bar isn't linked to it -->
<p>Uploading holiday-photos.zip</p>
<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="40">
  <div class="progress-fill"></div>
</div>

<!-- After: the progress bar takes its name from the text -->
<p id="upload-label">Uploading holiday-photos.zip</p>
<div
  class="progress"
  role="progressbar"
  aria-labelledby="upload-label"
  aria-valuemin="0"
  aria-valuemax="100"
  aria-valuenow="40"
>
  <div class="progress-fill"></div>
</div>
```

Also:

- **Prefer a native `<progress>`** with a `<label>`: `<label for="upload">Uploading holiday-photos.zip</label> <progress id="upload" max="100" value="40">40%</progress>`. The browser exposes the role and the value for you.
- **Show the percentage as text too,** next to the bar, so people who can't judge a bar's length still get it.
- **Tell people when it's done,** with a short message in a status region (`role="status"`), not only by filling the bar.

**React:** JSX writes `aria-labelledby` and `aria-valuenow` the same way; update `aria-valuenow` from state as the task runs. A progress component that takes a `label` prop should render it as text and point `aria-labelledby` at it. **Vue:** the same as HTML, with `:aria-valuenow` bound to the progress.

## Correct pattern

An upload's progress bar named by the file name above it, with the percentage also shown as text.

```html
<div class="upload">
  <p id="upload-label">Uploading holiday-photos.zip</p>
  <div
    id="upload-progress"
    class="progress"
    role="progressbar"
    aria-labelledby="upload-label"
    aria-valuemin="0"
    aria-valuemax="100"
    aria-valuenow="40"
  >
    <div class="progress-fill"></div>
  </div>
  <p>40% uploaded</p>
</div>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/upload --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/aria-progressbar-name` no longer fires on that progress bar.

## Examples

- Barrier: [`fixtures/site/static/progressbar-no-name.html`](../../../fixtures/site/static/progressbar-no-name.html) (an upload's progress bar drawn with CSS, below a file name that isn't linked to it)
- Correct pattern: [`fixtures/site/static/aria-progressbar-name-ok.html`](../../../fixtures/site/static/aria-progressbar-name-ok.html) (the code above)

## Further reading

- [axe-core rule `aria-progressbar-name` on Deque University](https://dequeuniversity.com/rules/axe/4.14/aria-progressbar-name)
- [Understanding SC 1.1.1 Non-text Content](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html) (W3C)
- [WAI-ARIA 1.2: the `progressbar` role](https://www.w3.org/TR/wai-aria-1.2/#progressbar)
