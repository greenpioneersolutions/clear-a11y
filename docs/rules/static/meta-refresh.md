---
axe: meta-refresh
title: Page that reloads or redirects on a timer
wcag: [2.2.1]
---

# Page that reloads or redirects on a timer

**Rule:** `static/meta-refresh` · **WCAG:** 2.2.1 · **Tier:** `violation` (axe is always certain about this rule) · **Engine:** `engine-static` (axe-core rule `meta-refresh`)

## What it catches

A `<meta http-equiv="refresh">` tag that reloads the page, or sends the visitor to another address, after a delay. The delay is the number at the start of `content`, in seconds: `content="300"` reloads the page every five minutes, and `content="10; url=/new-page"` moves the visitor after ten seconds. The visitor can't stop, pause or lengthen that timer, which is what WCAG 2.2.1 asks for.

axe reports any delay above 0 and up to 20 hours (72,000 seconds). It doesn't report:

- an instant redirect (`content="0; url=/new-page"`), which is no time limit at all;
- a delay longer than 20 hours, which WCAG exempts.

Typical places this shows up: live scores and news pages that reload themselves, "This page has moved, you'll be taken there in 5 seconds" pages, and sign-in or checkout pages that reload when a session is about to end.

axe only reads the `<meta>` tag. It doesn't see a `Refresh` HTTP header, a script that reloads the page or changes `location` on a timer, or a session that times out. Those need a person to check.

## Who it affects

Screen reader users are taken back to the top of the page on every reload and lose their place, often in the middle of a sentence. People who read slowly, or who need more time because of a cognitive or motor disability, are moved on before they have finished. Anything typed into a form is lost when the page reloads.

## How to fix

Remove the timed refresh.

- **For a page that has moved**, redirect on the server with an HTTP 301 or 308 response. If you can't change the server, use an instant redirect (`content="0; url=..."`) and put a normal link to the new address on the page.
- **For content that changes**, update only the part that changed with script, and let visitors pause or turn off automatic updates. Or offer a button or link to refresh, and show when the content was last updated.

```html
<!-- Before: the page reloads every five minutes -->
<meta http-equiv="refresh" content="300" />

<!-- After: no timer. The page says how fresh it is and offers a link to refresh. -->
<p>Updated at 15:42. <a href="/scores">Check for new scores</a></p>
```

**React and Vue:** single-page apps rarely use this tag, but a head manager (a library that sets `<head>` tags, such as react-helmet or Vue's `useHead`) can add one. For redirects, use your server's or framework's redirect instead (for example `redirects` in the Next.js config, or a route `redirect` in Vue Router).

## Correct pattern

A live scores page with no timed refresh: it says when the scores were last updated, and the visitor chooses when to check for new ones.

```html
<h2>Saturday's results</h2>
<p>Updated at 15:42. <a href="/scores">Check for new scores</a></p>
<table>
  <tr>
    <th scope="col">Home</th>
    <th scope="col">Score</th>
    <th scope="col">Away</th>
  </tr>
  <tr>
    <td>Riverside</td>
    <td>2 to 1</td>
    <td>Hillford</td>
  </tr>
  <tr>
    <td>Northgate</td>
    <td>0 to 0</td>
    <td>Easton</td>
  </tr>
</table>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/scores --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/meta-refresh` no longer fires on the page. Then leave the page open for a while, or read the page's scripts, to make sure nothing else reloads it on a timer.

## Examples

- Barrier: [`fixtures/site/wcag/2-2-1-timing-adjustable.html`](../../../fixtures/site/wcag/2-2-1-timing-adjustable.html) (a live scores page that reloads itself every five minutes)
- Correct pattern: [`fixtures/site/static/meta-refresh-ok.html`](../../../fixtures/site/static/meta-refresh-ok.html) (the code above)

## Further reading

- [axe-core rule `meta-refresh` on Deque University](https://dequeuniversity.com/rules/axe/4.14/meta-refresh)
- [Understanding SC 2.2.1 Timing Adjustable](https://www.w3.org/WAI/WCAG22/Understanding/timing-adjustable.html) (W3C)
