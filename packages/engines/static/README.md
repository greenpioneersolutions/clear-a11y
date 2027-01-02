# @clear-a11y/engine-static

axe-core rules layer: fast, deterministic checks mapped to Clear A11Y findings.

Part of [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y). Engines are run by `@clear-a11y/runner`; you rarely use them directly.

## Install

```sh
pnpm add @clear-a11y/engine-static
```

## Usage

```ts
import { createStaticEngine } from '@clear-a11y/engine-static';

const engine = createStaticEngine();
const findings = await engine.run(pageContext); // PageContext from @clear-a11y/browser
```

## Rules

See [`src/rules/`](src/rules/) and the rule pages in [`docs/rules/static/`](../../../docs/rules/static/).

axe-core runs in the page and in every same-origin frame, nested frames included: the engine adds axe-core and the shared selector helpers to each frame whose origin is the page's (at most 50 per page view), and axe's own frame support (`iframes: true`) collects their results. A finding inside a frame names each frame on the way, then the element, joined with `>>>` (`#gallery-frame >>> #side-view`), using the shared selector in each document, the same form engine-visual uses for frame content. Cross-origin frames and sandboxed frames with an opaque origin are left out: their content is third-party or can't be read, and axe's ping to them times out as before. Two axe results are left out for frames: `bypass` on a frame's own document (a way past repeated blocks belongs to the page; the top document's `bypass` result stays), and axe's `frame-focusable-content` rule, which is turned off because it reports frames nobody can see or reach; `keyboard/iframe-excluded-from-tab-order` checks that failure. The Chrome extension's `scanDocument` runs axe in the top document only.

axe-core reads the text in the HTML. For `label-content-name-mismatch` the engine also reads the text the page draws (`labelPieces` from `@clear-a11y/browser`): a result is dropped when the control's only text is an icon-font word or a single letter used as a symbol, a `violation` becomes `needs-review` when part of the text is an icon-font word, and a result is dropped when the label is in a script written without spaces (Thai, Japanese, Chinese) and `nameHasLabel` finds its words in the authored name ([rule page](../../../docs/rules/static/label-content-name-mismatch.md)). The Chrome extension's Solo mode (`scanDocument`) does the same.

For frames that share a name (ACT rule 4b1c6c), the engine reads every frame's accessible name (`aria-labelledby`, `aria-label`, `title`) and opens the frames it can read (same origin, loaded; `src/lib/frames.ts`). Frames that load the same address, or pages with the same document title or text, may share a name: axe's `frame-title-unique` question on them is dropped. Frames that load different pages are reported once as `static/frame-same-name-different-content` (`likely`; `needs-review` for a name that reads as an advertising slot, and nothing when every frame's page says it is an advert too), with axe's questions on them folded in (`evidence.data.alsoReportedBy`). Frames it can't read keep axe's question ([rule page](../../../docs/rules/static/frame-same-name-different-content.md)). Each frame it can read whose name shares no word with the page in it (document title, first heading or the start of its text) is asked about as `static/frame-name-mismatch` (`needs-review`, at most five per page); frames that share their name with another frame are left to the rule above ([rule page](../../../docs/rules/static/frame-name-mismatch.md)). `scanDocument` does the same.

For colors set in HTML (W3C failure F24), the engine reads `<font color>`, `<basefont color>`, `<body text>`, and `bgcolor` and `background` on the body, tables, rows and cells (`src/lib/color-attributes.ts`). When an element with visible text gets only half of a pair from them (a text color and no background, a background color and no text color of its own, or a background image with no background color), it asks one `static/color-without-background` question for the page (`needs-review`, 1.4.3 and 1.4.8), listing up to five elements in `evidence.data.elements`. Colors set only in CSS are not read: `body { color }` on the browser's white canvas is the usual pattern, not a failure to ask about ([rule page](../../../docs/rules/static/color-without-background.md)). `scanDocument` does the same.

Open popups raise two axe questions that the engine settles itself (`src/lib/popup-questions.ts`). In a state the state explorer opened, a `color-contrast` question about page text that the state's own popup is drawn over is dropped: what an expanded control names in `aria-controls`, laid over the page, or an open `<dialog>` or popover, when nothing else covers the text. That text is measured in the default state ([rule page](../../../docs/rules/static/color-contrast.md)). A shown `role="tooltip"` laid over the page, or the tooltip the trigger names in `aria-describedby`, counts as a popup. The "partially overlaps other elements" question about a popup's own text is answered from computed styles when the popup is on top along every line of the text, paints its own solid background, and the text meets 1.4.3 on it (`ownTextSettled`). An `aria-valid-attr-value` question about `aria-controls` on an element with `aria-haspopup` is dropped when every id names an element on the page and one has the role `aria-haspopup` promises ([rule page](../../../docs/rules/static/aria-valid-attr-value.md)). Both read axe's reason for the question, kept as `evidence.data.axeReason` on every `needs-review` finding. `scanDocument` does the same. Contrast questions about SVG text, which axe can't see behind, are answered from computed styles when a solid colour is drawn behind the text and nothing else lies across it (`src/lib/svg-text.ts`): text that meets 1.4.3 is dropped, and text under it keeps the question with the measurement in `evidence.data.svgText`. Contrast questions about list-box selects (`<select multiple>`, `size` above 1), whose own options lie over them, are answered from the options' computed colours the same way (`src/lib/listbox-select.ts`, measurement in `evidence.data.listboxSelect`).

Questions that patterns passing the W3C ACT rules still get are settled from the page (#187); axe's `violation` results are left alone, and when the page can't be read the questions stay:

- `aria-hidden-focus`: each focusable element in the hidden container is given focus for 50 ms; when every one sends focus on to an element outside every `aria-hidden` subtree (focus-trap sentinels, ACT 6cfa84), the question is dropped (`src/lib/focus-sentinels.ts`).
- `th-has-data-cells`: a table with header cells and no data cell at all is dropped (`src/lib/header-only-tables.ts`, ACT a25f45).
- `no-autoplay-audio`: media with its own controls, or a visible, enabled control that names it in `aria-controls` or is named pause, stop, mute, unmute or volume, is dropped (`src/lib/autoplay-controls.ts`, ACT 80f0bf).
- `color-contrast`: text outside the window or a scrolling box is scrolled into view and measured from what the browser draws under each line; text with enough contrast is dropped, and text under the threshold keeps the question with `evidence.data.scrolledText` (`src/lib/scrolled-contrast.ts`).
- Frames that share a name reading as an advertising slot, whose pages all say they are adverts, count as the same purpose (ACT 4b1c6c), as above.

**Suggested colours.** Each `color-contrast` violation where axe reports both colours and the ratio it needs gets the nearest passing text colour with the same hue (OkLab lightness only, darker or lighter, whichever is the smaller change), or the nearest background colour when no text colour of that hue gets there. It goes in the finding's `fix` and in `evidence.data.suggestedColor` and `suggestedRatio`, the same keys engine-visual uses (`src/lib/contrast-suggestion.ts`, #188).

**Dark colour scheme.** With `colorSchemes: ["light", "dark"]` in the scan config (#504), the runner runs this engine a second time on the page loaded with `prefers-color-scheme: dark` emulated, in the state `color-scheme:dark`, and keeps only findings of colour criteria (`color-contrast`, `link-in-text-block` and the like): axe-core measures text on solid backgrounds, which engine-visual leaves to it. See the runner README.

Focus and scroll positions are put back after the first and fourth. `scanDocument` settles the `th-has-data-cells` and `no-autoplay-audio` questions too, but not the other two: they move focus and scroll, which the user's own tab must not see.

## Development

```sh
pnpm nx test @clear-a11y/engine-static              # unit tests (no browser)
pnpm nx test-integration @clear-a11y/engine-static  # Playwright against fixtures/
```

Add a rule with `pnpm nx g @clear-a11y/workspace-plugin:rule --engine=static --name=<rule-name> --wcag=<sc>`.

## Documentation

- Docs site: https://greenpioneersolutions.github.io/clear-a11y/ (rules reference)
- Source: https://github.com/greenpioneersolutions/clear-a11y/tree/main/packages/engines/static
