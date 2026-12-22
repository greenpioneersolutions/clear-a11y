---
title: Unclear link text in source (2.4.4)
engine: repo-eslint
wcag: [2.4.4]
---

# Unclear link text in source (2.4.4)

**Rule:** `repo/jsx-a11y/anchor-ambiguous-text` (`needs-review`) · **WCAG:** 2.4.4 · **Engine:** `repo-eslint` (repo scans of React and Preact components)

## What it catches

A literal `<a>` in JSX whose whole text is a phrase that says nothing about where the link goes, such as "Read more", "Click here", "Learn more", "More", "Details" or "Here", with nothing around it in source that says where it goes. The finding carries the file and line, and quotes the link text.

It runs jsx-a11y's [`anchor-ambiguous-text`](https://github.com/jsx-eslint/eslint-plugin-jsx-a11y/blob/main/docs/rules/anchor-ambiguous-text.md), which isn't in the plugin's recommended set, with the shared phrase list of the runtime rule [`at/link-text-generic`](../at/link-text-generic.md) next to the plugin's own five phrases. So a phrase counts as generic in source and on the running page alike. Source shows no `lang`, so every language on the list is used at once: English, Spanish ("Leer más"), French ("En savoir plus") and German ("Weiterlesen"), each also without accents ("Leer mas") and with a typographic apostrophe ("Plus d’infos"). The plugin compares the whole link text, case and the punctuation `, . ? ! ; :` aside, so "Read more about returns" is never a hit.

Source can't show everything the name or the context of a link is made of, so these links are left alone:

- part of the text comes from code: `Read more {post.title}`, a visually hidden `<span>` holding `{post.title}`, an image whose `alt` is computed;
- the name or description comes from somewhere else: `aria-labelledby`, `aria-describedby`, `aria-description`, a computed `aria-label`, or spread props (`{...props}`) that may add one;
- the paragraph, list item or table cell the link sits in has words of its own around it (three or more, or text from code such as `{item.name}`). That is the link's context in Understanding 2.4.4, and source shows it;
- components such as `<Link>`: source doesn't show what they render. Scan the running app for those.

Vue and Angular templates aren't checked: their accessibility plugins have no such rule.

## Why it's a question

2.4.4 asks that a link's purpose can be worked out from its text together with its context: the sentence, paragraph, list item or table cell it sits in, or the heading before it (technique H80). A card that shows a heading and then "Read more" can be fine. A component can place the link in a sentence that another file renders. Source can't show either, so the finding is `needs-review`, never `violation`. The question asks whether the rendered page gives the context.

On a running page, [`at/link-text-generic`](../at/link-text-generic.md) and [`at/link-purpose-unclear`](../at/link-purpose-unclear.md) read the real accessibility tree and context. The repo rule adds the file and line before the page is built.

## Who it affects

Screen reader users often list all the links on a page, or tab from link to link, to find where to go. Each link is read without the text around it, so five "Read more" links sound the same, and people have to go back and read around each one. People who use voice control say a link's text to follow it, which is harder when many links share it.

## How to fix

Make the link text say where it goes:

```tsx
<a href={`/blog/${post.slug}`}>Read the full post: {post.title}</a>
```

To keep a short visible text, complete the name with text that is hidden only visually (not `display: none`, which hides it from everyone):

```tsx
<a href={`/blog/${post.slug}`}>
  Read more<span className="visually-hidden"> about {post.title}</span>
</a>
```

Or put the link in a sentence that says where it goes: `<p>To get new posts by email, <a href="/subscribe">subscribe here</a>.</p>`. Each finding's `fix` quotes the link text, and `evidence.data.linkText` holds it.

## Examples

- Barrier: [`fixtures/repos/react-sample/src/components/PostList.tsx`](../../../fixtures/repos/react-sample/src/components/PostList.tsx) (a "Read more" link on every post card)
- Correct pattern: [`PostListOk.tsx`](../../../fixtures/repos/react-sample/src/components/PostListOk.tsx) (a visually hidden title completes the name, and a sentence gives a link its purpose)

References: [Understanding 2.4.4 Link Purpose (In Context)](https://www.w3.org/WAI/WCAG22/Understanding/link-purpose-in-context.html), [H80](https://www.w3.org/WAI/WCAG22/Techniques/html/H80), [C7](https://www.w3.org/WAI/WCAG22/Techniques/css/C7). How the repo layer works and its limits: [Repo scanning](../../repo-scanning.md).
