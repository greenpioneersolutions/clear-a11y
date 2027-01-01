---
id: at/frame-language-missing
title: Framed document has no language
engine: engine-at
wcag: [3.1.1]
tier: needs-review
---

# Framed document has no language

**Rule:** `at/frame-language-missing` · **WCAG:** 3.1.1 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

A frame (`<iframe>` or `<frame>`) on the page whose document shows text but sets no language: its `<html>` has no `lang` attribute, or an empty one.

A frame holds a separate document, and a document doesn't take the language of the page around it. So `<html lang="en">` on the page says nothing about the text inside its frames. A `lang` on the `<iframe>` element doesn't help either: it sets the language of the frame's `title`, not of the document inside it.

[`static/html-has-lang`](../static/html-has-lang.md) only checks the top-level page. This rule checks the documents inside its frames. It reports a frame when all of these hold:

- the page can read the frame's document: it comes from the same origin (a `srcdoc` frame, or an address on the same site). Cross-origin frames and sandboxed frames can't be read and are left out;
- the document's root is an HTML `<html>` element (not an SVG or XML document);
- neither its `<html>` nor its `<body>` has a `lang` with a value, and its `<html>` has no `xml:lang`. A `lang` that is set but isn't a valid code isn't reported here;
- the frame is drawn (not hidden and not zero size) and isn't inside `aria-hidden="true"` or `inert`;
- its visible text has at least 10 letters, after web addresses and digits are removed. Empty frames, such as ad slots and tracking frames, have nothing to read in the wrong voice.

Only frames in the page itself are read, not frames inside frames, and at most 20 per page.

When the offline language detector that [`at/page-language-mismatch`](page-language-mismatch.md) uses reliably reads the frame's text as a language, the finding names it and suggests that `lang`. Otherwise it suggests the page's own `lang`.

## Who it affects

Screen readers choose their voice and pronunciation rules from the language of the text. Text in a document with no language is read in the screen reader's default language, whatever it is written in. Someone whose screen reader is set to French hears an English opening-hours frame pronounced as if it were French, which can be impossible to follow. Braille translation, hyphenation and browser translation depend on the language too.

## Tier

`needs-review`. That the frame's document has no `lang` is a fact the rule reads from the page. Whether 3.1.1 requires one is less clear:

- WCAG defines a web page as a non-embedded resource plus the resources rendered with it, so a frame is part of the page around it, not a page of its own ([Understanding 3.1.1 Language of Page](https://www.w3.org/WAI/WCAG22/Understanding/language-of-page.html)).
- The W3C ACT rule [b5c3f8, "HTML page has lang attribute"](https://www.w3.org/WAI/standards-guidelines/act/rules/b5c3f8/) leaves documents inside `iframe` and `object` elements out, because they are nested browsing contexts. It adds that, because frames are meant to be isolated, "the declared language of their parent browsing context will likely not be inherited", so a missing `lang` in them can also cause accessibility issues.

So the frame's text has no language a screen reader can read from the markup, but whether that fails the page is for a person to decide. The rule never reports a `violation`. It asks:

> A frame doesn't take the language of the page around it. Should this frame's document set its own language, lang="en" on its &lt;html&gt;, so screen readers read "Opening hours Open every weekday…" with the right pronunciation?

## Evidence

The finding points at the `<iframe>` element in the page (`evidence.html` is its markup). `evidence.data` holds:

- `frameUrl`: the address of the framed document (`about:srcdoc` for a `srcdoc` frame);
- `frameRoot`: the framed document's `<html>` start tag;
- `pageLang`: the page's own `lang`, when it has one;
- `detected` and `detector`: the language the detector reads the frame's text as, when it is sure;
- `text`: the start of the frame's visible text.

## How to fix

Set `lang` on the `<html>` element of the document inside the frame, to the language of its text. For a `srcdoc` frame, it goes in the `srcdoc` markup:

```html
<!-- Before -->
<html lang="en">
  <body>
    <iframe
      title="Library opening hours"
      srcdoc="<html><body><p>Open every weekday from nine until six.</p></body></html>"
    ></iframe>
  </body>
</html>

<!-- After -->
<html lang="en">
  <body>
    <iframe
      title="Library opening hours"
      srcdoc="<html lang='en'><body><p>Open every weekday from nine until six.</p></body></html>"
    ></iframe>
  </body>
</html>
```

For a frame that loads an address (`src="/widgets/hours.html"`), add `lang` to the `<html>` of that document, or to the layout or template it is built from. Each document sets its own language, so a frame in Spanish on an English page gets `lang="es"`.

A widget you embed from another site (a map, a video player, a chat window) is usually cross-origin, so this rule can't read it. If you build the widget, give its document a `lang`. If you don't, ask its provider to.

## Examples

- Barrier: [`fixtures/site/at/frame-language-missing.html`](../../../fixtures/site/at/frame-language-missing.html): an English page with two same-origin frames whose documents have no `lang`. The second has `lang="en"` on the `<iframe>` element, which doesn't reach the document inside it.
- Correct pattern: [`fixtures/site/at/frame-language-missing-ok.html`](../../../fixtures/site/at/frame-language-missing-ok.html): each framed document sets its own `lang`, English for one frame and Spanish for the other.
