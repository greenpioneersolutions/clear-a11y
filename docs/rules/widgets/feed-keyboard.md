---
id: widgets/feed-keyboard
title: Keyboard users can get past a feed that loads more as they go
engine: engine-widgets
wcag: [2.1.1]
tier: likely
---

# Keyboard users can get past a feed that loads more as they go

**Rule:** `widgets/feed-keyboard` · **WCAG:** 2.1.1 · **Tier:** `likely` · **Engine:** `engine-widgets`

## What it catches

A feed (`role="feed"`) is a list of articles that loads more as people scroll: a news stream, a social timeline, search results with infinite scroll. With a mouse, people can drag the scrollbar to the footer. With a keyboard, every Tab moves focus down the feed, the page scrolls, and more articles load before focus gets to the end. Keyboard users never reach what comes after the feed: the footer links, a contact form, the "Privacy" page.

The [ARIA Authoring Practices feed pattern](https://www.w3.org/WAI/ARIA/apg/patterns/feed/) gives a way out: Control+End moves focus to the first focusable element after the feed, and Control+Home to the one before it.

For each feed that has something focusable after it, the engine focuses the first stop in the feed and presses Tab up to 60 times, counting the feed's articles. It reports the feed when all of these are true:

- focus never got past the feed;
- the feed had more articles at the end of the walk than at the start;
- Control+End, pressed from inside the feed, doesn't move focus past it either.

Nothing is clicked or activated.

**Limits.** Only feeds marked with `role="feed"` are found. Infinite scroll built without it isn't tested. A feed that loads more only after a delay longer than a key press, or that stops loading after many more articles than the walk covers, may not be reported.

## Who it affects

- **Keyboard-only users** can't reach the footer or anything else after the feed, however long they keep pressing Tab.
- **Screen reader users** moving by Tab or by links meet the same endless list.
- **Switch users** pay for each step with time and effort, so an endless feed costs them the most.

## Tier

`likely`: the walk has a cap, so the engine can't be sure the feed never stops loading. If it stops after a few hundred articles, the footer can be reached in theory, but not in practice.

## How to fix

Give keyboard users a way past the feed. Any of these works:

- Load more only when people ask, with a **Load more** button after the last article, and move focus to the first new article.
- Load automatically a few times, then switch to a Load more button.
- Support the APG keys: Control+End moves focus to the first focusable element after the feed, and Control+Home to the one before it. Say so near the feed, since few people know these keys.

```html
<div role="feed" aria-labelledby="feed-title" aria-busy="false">
  <article aria-labelledby="story-1" aria-posinset="1" aria-setsize="-1">…</article>
  …
</div>
<button type="button" id="load-more">Load more stories</button>
```

```js
loadMore.addEventListener('click', async () => {
  const added = await addStories(10); // sets aria-busy while it works
  added[0].querySelector('a').focus();
});
```

## Examples

- Barrier: [`fixtures/site/widgets/feed-keyboard.html`](../../../fixtures/site/widgets/feed-keyboard.html) (a news feed that loads five more stories whenever its end comes into view, with footer links after it and no Control+End)
- Correct pattern: [`fixtures/site/widgets/feed-keyboard-ok.html`](../../../fixtures/site/widgets/feed-keyboard-ok.html) (the same feed with a "Load more stories" button that moves focus to the first new story)
