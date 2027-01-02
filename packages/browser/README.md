# @clear-a11y/browser

Browser layer for [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y): Playwright sessions, viewports, auth storage state, CDP access, the **engine contract** (`Engine`, `PageContext`, `StateMeta`), the shared `selectorFor` helper, evidence screenshots and a localhost-only static server.

```sh
pnpm add @clear-a11y/browser
```

```ts
import { launchBrowser, gotoAndSettle, createPageContext, VIEWPORTS } from '@clear-a11y/browser';
import { resolveConfig } from '@clear-a11y/core';

const session = await launchBrowser();
const { page, close } = await session.newPage(VIEWPORTS.desktop);
await gotoAndSettle(page, 'http://localhost:3000/');
const ctx = createPageContext({
  page,
  url: page.url(),
  viewport: VIEWPORTS.desktop,
  config: resolveConfig(),
});
// engine.run(ctx) -> Finding[]
await close();
await session.close();
```

Engines implement `{ name, mutatesPage?, run(ctx) }`. Set `mutatesPage: false` for read-only engines so the runner can share one page load between them. On a page a recorded flow reached (`ctx.flowStep`, [ADR 0035](../../docs/adr/0035-recorded-flow-format.md)), loading `ctx.url` again doesn't bring the page back: an engine that needs a clean page calls `reloadPageView(ctx)`, which reloads ordinary pages and on a flow step asks `ctx.restore` for a fresh replay of the step (it becomes `ctx.page`), or returns undefined when none is left, so the engine skips that work and reports it incomplete. Engines that change the page set `runsOnFlowSteps: true` once they never load `ctx.url` on a flow step; only those run there. Each gets a share of the step's replays (`flows.maxReplaysPerScan`, ADR 0035 Amendment 2); past it `ctx.restore` returns undefined. Time spent waiting for `ctx.restore` isn't the engine's own: `createPageContext` measures it (`timedRestore`), and `restoreWaitMs(ctx)`, `deadlineIn(ctx, budgetMs)`, `pastDeadline(ctx, deadline)` and `timeLeftMs(ctx, deadline)` leave it out of a budget. `isOwnPageState(ctx)` is true in a page's own state: `default`, or a flow step (`stateMeta.kind` `flow`). `guardReplayPage(page, allowed, onBlocked)` is the request guard the runner puts on the context of every replay of a flow step before an engine sees it (non-GET requests aborted except uncounted `ping` telemetry, navigations of any frame to another document answered with an empty 204, pages opened afterwards closed, `window.open` stubbed, WebSocket messages dropped after `prepareReplayContext` wrapped `send` before the journey; `replayGuardAction` is its pure rule), and `newPage(viewport, { blockServiceWorkers: true })` opens a context whose service workers are blocked. Engines can share **observations**: live region announcements with the control that triggered them (`kind: 'announcement'`, from engine-at), and the words OCR read in an image (`kind: 'image-text'`, from the opt-in engine-ocr, [ADR 0037](../../docs/adr/0037-offline-ocr-engine.md)). A producer calls `ctx.recordObservation?.(o)`, and an engine that sets `readsObservations: true` reads `ctx.observations?.()`. The runner runs readers last in each state ([ADR 0018](../../docs/adr/0018-engine-observations.md)). An engine that keeps something for the whole scan (engine-ocr's worker thread) implements `close()`, which the runner calls once when the scan ends.

`gotoAndSettle` loads a fresh document every time (it steps through `about:blank` when the page is already at that address). When the page's own navigation commits while it loads (a script that navigates after a control changed, a timer), it waits for that document to load (at most 5 seconds) and tries again, up to three times in all; any other error is thrown. `retryInterruptedNavigation(page, timeoutMs, navigate)` does the same for your own reset code.

`gotoAndSettle` records the main document's HTTP response (its URL, status and `Content-Language` header), and `createPageContext` passes it on as `ctx.documentResponse`. It is optional: pages scanned in place (live mode) and unit-test contexts have none. Later navigations of the same page replace it; for a page loaded another way, call `trackDocumentResponses(page)` before it loads, and read it with `documentResponseOf(page)`. engine-at uses the header as a weak page-language signal (3.1.1). `startStaticServer({ root, headerFiles: true })` sends extra headers from a `<file>.headers.json` sidecar (`{ "content-language": "fr" }`), which the fixture site uses for header-based barriers.

`ensureHelpers(page)` installs `window.__clearA11y` for code that runs in the page: `selector(el)` (the same selector `selectorFor` returns: `#id` when unique, otherwise a short CSS path), `deepSelector(el)` (unique across open shadow roots: the host's selector, then `>>>` and the path inside each shadow root), `query(selector)` (the element either one names, or null; it never throws), `deepActive()` (the focused element through open shadow roots), `inUserAgentShadow(el)` (true for the parts the browser draws inside a native control, such as a date input's fields and picker button, which engines reach over CDP but the page can't change), `isVisible`, `isFocusable`, `rect`, `snippet` and `labelPieces(el, { whenShown? })` (the element's text as it is drawn, piece by piece: text nodes and CSS `::before`/`::after` strings with their rendered box, font and clipping ancestors; pass `whenShown: true` for a control, so hiding applied to the whole control, as on a skip link until it takes focus, is left out) and `escape(value)` (`CSS.escape` as the browser has it: use it instead of `CSS.escape` in a selector that reaches a finding). `captureElement` accepts both kinds of selector; `captureElementPng` takes the same crop and returns its PNG bytes without saving them, for engines that add to the crop first.

**What the helpers protect against, and what they don't** (#529). On pages the scanner opens (`launchBrowser`'s contexts and the live session's new tabs), an init script installs the helpers before any of the page's own scripts run (`guardHelpers(contextOrPage)`). It defines `window.__clearA11y` non-writable and non-configurable and freezes the object, so the page can't define it first, replace it or swap one of its functions. `selector`, `deepSelector`, `query`, `snippet` and `escape` compute their result with the browser's own `CSS.escape`, DOM getters, `querySelector(All)` and string methods, taken at that moment, so patching those later doesn't change what they compute. `ensureHelpers`, `ensureFrameHelpers(frame)` and `selectorFor` first only ask `window.__clearA11y` to answer a fresh challenge, which runs none of the page's built-ins, and keep a locked copy only when it answers with the secret of the guard covering that page (one secret per guarded context or page, held only by its init script). Otherwise they install: a copy the page left replaceable is replaced, and one the page locked makes them throw. A page guarded on its own (the live session's tabs) doesn't cover its popups, so a popup has no answer to borrow from its opener. Always install through those functions, never with `page.evaluate(installHelpers)`. What this doesn't stop:

- the engines' own in-page code, and axe-core, use the page's built-ins, so a page that patches `outerHTML` or `getAttribute` changes what they read;
- every result comes back to Node through the page's world (Playwright serializes it with the page's `Object.keys` and `Array.isArray`), where a page can rewrite it;
- text read from the page (ids, names, markup) is the page's to choose;
- on a page the scanner didn't open (`scanLivePage`, the Playwright fixture, the extension bridge), the page's scripts ran first, so replace-or-refuse is best effort: a page that patched `Object.defineProperty` or `CSS.escape` before the install can defeat it.

### Screenshot masking on flow steps

When a recorded flow typed a value from a placeholder, the runner sets `ctx.screenshotMasking` on the step's page contexts (ADR 0036, section 4; [Evidence on flow steps](../../docs/flows.md#evidence-on-flow-steps)). Take every screenshot that may become evidence with `takeScreenshot(ctx, options, page?)`; `captureElement` and `captureElementPng` already do. Off flow steps it is `page.screenshot(options)`. On a step with masking it first finds and marks what to mask (`ScreenshotMasking.prepare`), then passes it to Playwright's `mask` option with `maskColor` `SCREENSHOT_MASK_COLOR` (solid black), so the mask is drawn before any crop:

- the fields in `maskFieldSelector()`: inputs except the `UNMASKED_INPUT_TYPES` (matched ignoring case, as HTML selectors match `type`), text areas, selects, editable regions, `textbox` and `searchbox` roles, and embedded documents, through open shadow roots;
- hosts of closed shadow roots, found over CDP (`markClosedShadowHosts`: `DOM.getDocument` with `pierce`) and marked whole. Each root is resolved over CDP and measured (range and element rects of its subtree): a host shown with `display: contents`, or a root that draws anything outside its host's box (a dropdown, a tooltip, children of a 0 × 0 host), refuses the shot, and `verify` measures again after it. Without CDP (other browsers) it throws, so the shot is refused. Pass `closedShadowHosts` to `createScreenshotMasking` to replace the lookup (tests);
- the elements whose text shows a value. The page's text is read without changing anything (`SCREENSHOT_MASK_LIMITS`: 20,000 elements, 500,000 characters; a button input's `value` and an image's `alt` count as text), matched in Node with the runner's `matchesText` (so values never go into the page), and narrowed by `textMaskTargets` (pure, stopping with `ScreenshotMaskError` past `SCREENSHOT_MASK_WORK_BUDGET` characters of matching) to the smallest elements that hold a whole value. Each gets a one-off `data-clear-a11y-mask` attribute, and every piece of its text its own box doesn't hold (client rects of a range over its contents and its open shadow roots: `display: contents`, `nowrap` overflow, positioned children) gets a box of the mask colour in one absolutely positioned layer, at most `SCREENSHOT_MASK_MAX_BOXES`. Each box is measured after it is drawn; one that didn't land on its text refuses the shot. The boxes carry `forced-color-adjust: none` inline, so they stay the mask colour when the page renders in forced colors; page elements that carry the mark keep their forced colours.

A full-page capture with a `clip` is taken from the viewport on a masked step (Chromium lays the page out again for full-page captures, which can move fixed and sticky content away from the masks): the window is scrolled so the clip is in view (`scrollToShow`, `viewportClip`, both pure), captured, and scrolled back. A full-page capture without a clip, or a clip larger than the viewport, throws `ScreenshotMaskError`.

The shot itself is `PreparedMask.capture({ clip, scale })` (ADR 0035, Amendment 5), not Playwright's `mask`, because a page's own CSS can hide, recolour or move a mask overlay while the page still reads as masked. `captureFrozen` (`frozen-capture.ts`, over CDP, Chromium only, one capture per page at a time) pauses the page's animation timeline (`Animation.setPlaybackRate` 0, so no transition runs, including one CSS starts in reaction to the layer) and SVG animations (`pauseAnimations`), finds and measures every masked element from an isolated world (`Page.createIsolatedWorld`; the field selector through open shadow roots, and every element with the mark, at most `SCREENSHOT_MASK_MAX_NODES` walked and `SCREENSHOT_MASK_MAX_CHECKED_BOXES` boxes), draws an opaque box of the mask colour over each in one manual popover in the top layer (`[data-clear-a11y-mask-layer]`, `MASK_LAYER_ATTRIBUTE`; inline `!important` styles, `forced-color-adjust: none`), refuses the shot when page CSS styles the popover's `::backdrop` or gives it pseudo-elements, reads the boxes again, captures the area (`Page.captureScreenshot`, PNG, whole CSS pixels, at device resolution like Playwright's screenshot unless `scale: 'css'`: the stored image), and reads them again. It then hides the masked content with inline `!important` styles and transitions off (transparent text for text inputs, text areas and drop-down selects, discs in forced colors; `opacity: 0` for every other masked element and top-layer elements inside one; each checked in the computed style), measures the paint of elements hidden whole, and of the elements inside them, outside their boxes (outer box shadows, outlines, a band for list markers), captures the same area again, reads the boxes, and puts the page's styles back; when the two captures differ outside the boxes and those areas it takes two more captures with nothing hidden. In a `finally` it puts the styles back, removes the layer, resumes the SVGs and puts the playback rate back if it changed it, each step bounded; the whole capture has `SCREENSHOT_MASK_CAPTURE_TIMEOUT_MS` (10 s). All reads must agree within half a CSS pixel, with no box going missing, shrinking to nothing or appearing, and the same elements (`compareMaskReads`). `checkMaskedDifference` then accounts for every pixel of the stored image: inside a masked box (checked above), painted over with the mask colour (the measured paint, and every area that changes between the captures with nothing hidden, grown by 2 pixels to its bounding rect, so a copy under video or an animated image is painted over with it), or identical between the two captures (exact compare). Anything else refuses the shot ("could not verify the area outside the masked boxes"), and so does painting over more than 25% of the image. The image returned and stored is the painted one (`encodePng`). Then every box of the before and after reads must be the mask colour in the decoded PNG (`checkMaskedImage` in `mask-pixels.ts`; the decoder in `png.ts` is in-house on `node:zlib`, checks every chunk's checksum and bounds the size, 20 million pixels, before allocating). The exact rule: each box is shrunk by 1 image pixel per side and a pixel is checked when its centre lies in what is left; with fewer than 3 columns or rows left, only the centre pixel of the box's visible part is checked; a visible part under 1 pixel wide or tall is skipped; in larger boxes every pixel is checked, overlapping boxes as their union (each image pixel at most once), at most 16 million pixels per image; a pixel passes within 2 units per channel of the colour and opaque. Any failure, a decode error, an image size that doesn't fit the area, an unreadable colour, a JPEG `type`, a `path`, a `quality`, extra `mask` locators, a `style` or `omitBackground` throws `ScreenshotMaskError`; `animations` and `caret` are ignored, and a fractional `clip` is grown to whole CSS pixels first (`enclosingClip`). Pass `frozenCapture` to `createScreenshotMasking` to replace the capture (tests). Before freezing, a running view transition (`document.activeViewTransition`, each element's `activeViewTransition`, and `:active-view-transition` and running `::view-transition-*` animations, through open shadow roots; a browser that can start transitions without the `activeViewTransition` property is refused) is waited for, up to `MASK_VIEW_TRANSITION_WAIT_MS`, and checked again right before and after the stored capture: its snapshots of the old page can't be masked, so one still running refuses the shot. A capture that passes its backstop is waited for while it cleans up (`SCREENSHOT_MASK_CLEANUP_MS`, option `cleanupTimeoutMs`); after that, and after any clean-up step fails (`MaskCleanupError`), no more screenshots are taken on that page. Out of scope: a page script that moves content during the capture (the page already holds the values), and CSS that reacts to a field (`:valid`, `:placeholder-shown`, `field-sizing: content`, and attribute selectors that can show the whole value when the page's code copies it into the `value` attribute). Then `PreparedMask.verify` reads the page again: every piece of text that then shows a value must lie inside a marked box, and every closed shadow root's host must be marked, or the image is dropped. When the mask can't be computed or checked (a page over the limits, an error, over `SCREENSHOT_MASK_TIMEOUT_MS`), `takeScreenshot` throws `ScreenshotMaskError` and returns nothing. The marks and boxes are always removed after the shot.

`createScreenshotMasking({ matchesText })` remembers each image it masked. `maskedArtifactSink(inner, masking)` stores only those and drops anything else (returning `''`, like `nullArtifactSink`), so a capture taken another way, such as a raw `page.screenshot` or a CDP capture, is never saved unmasked. An engine that saves an image made only from a masked capture (engine-states' grayscale copy beside a crop) calls `markMaskedCopy(ctx, source, copy)`. A capture that is only measured for its pixels (contrast, focus indicators) keeps using `page.screenshot`, since the mask would change the measurement; on a masked step it isn't stored.

### Visible labels (WCAG 2.5.3)

The pure functions in `label-text.ts` turn `labelPieces` into the label a sighted user reads, so engine-at, engine-voice and engine-static agree on it. They run without a browser and are also exported from the browser-safe `@clear-a11y/browser/page-helpers` entry.

- `renderedLabelText(pieces)`: the label, one line per block. Text clipped away (a 1px box with `overflow: hidden`, `clip-path: inset(50%)`, `clip: rect(0 0 0 0)`), drawn under 2px or moved off the page is left out (`isHiddenPiece`); a word in an icon font, or one drawn about one em wide like a ligature icon, is an icon (`isIconPiece`, `isIconFont`).
- `stripTrailingHint(label)`: the label without a hint in parentheses at its end ("Date (YYYY-MM-DD)" becomes "Date").
- `suggestName(visible, current)`: a name that starts with the visible text and keeps the current name's extra words when they can be told apart ("Search" and "Find products" give "Search products").
- `stripTrailingShortcut(label)`: the label without a keyboard shortcut at its end, as menu items show it ("Save Ctrl+S" becomes "Save", "Rename F2" becomes "Rename").
- `matchLabel(label, name, lang?)` and `nameHasLabel(name, label, lang?)`: whether the visible label is in the accessible name as whole words (`exact`, `prefix` or `contains`). Text in scripts written without spaces (Japanese, Chinese, Thai, Lao, Khmer, Burmese) is split into words with `Intl.Segmenter` in `lang`, so "検索" is found in "商品を検索"; other text is split on spaces (`labelWords`, `normalizeLabelText`, `hasUnspacedScript`).

```ts
import { ensureHelpers, renderedLabelText } from '@clear-a11y/browser';

await ensureHelpers(page);
const pieces = await page.evaluate(() =>
  window.__clearA11y!.labelPieces(document.querySelector('#buy')!),
);
renderedLabelText(pieces); // "Buy now" for <button id="buy">Buy <span class="visually-hidden">this tent</span> now</button>
```

`findHoverTriggers(page, { max, sources, events })` lists the elements that show hidden content on hover or focus: stylesheet rules that reveal something under `:hover` or a focus pseudo-class (when that something is hidden now), navigation list items with a hidden nested list of links, `aria-describedby` pointing at hidden content, and tooltip data attributes. It only reads the page; callers hover and diff. Engines share it so trigger discovery is written once ([decision](../../docs/decisions/2026-12-19-shared-hover-trigger-discovery.md)).

### What changed on the page

`visibleSetDiff(before, after)` compares two snapshots of the same document: each entry is an element's in-page key and its parent's key. It returns the keys that became visible (`added`), the keys that stopped being visible (`removed`), and the top of each revealed subtree (`roots`). `newTexts(before, after)` returns the text that appeared: new elements with text, and elements whose own text changed. Both are pure; each engine takes its snapshots in the page. engine-states uses them for revealed content, form errors and changes on input. They live here so any engine can compare the page before and after an action without importing another engine ([decision](../../docs/decisions/2026-12-21-visible-change-helper-in-browser.md)).

### Event listeners

`markListenedElements(page, { events, mark, args?, max, examineFactor? })` reads the page's event listeners once over the Chrome DevTools Protocol (`DOMDebugger.getEventListeners` on the document, the whole tree, shadow roots pierced) and calls `mark`, a function declaration given as source text, on each node that has a listener of one of `events`, as `this` and with `args`. `mark` records the node in the page (a `window` property of the caller's own) and returns `true` when it counted it. It stops after `max` counted nodes or `max * examineFactor` examined ones (default 4) and returns `{ marked, left, failed }`; it never throws, so a browser without CDP gives `failed: true` and the caller falls back to sources of its own. Listeners on `window` have no node and are never passed to `mark`. `listenerNodeIds(listeners, events)` is the pure filter behind it, and `CLICK_EVENTS` lists the event types that make an element act like a mouse control. engine-visual uses it for hover triggers (1.4.13) and click targets (2.5.8) ([decision](../../docs/decisions/2026-12-28-listener-discovery-in-browser.md)).

For engines that read listeners on a DevTools session they already hold (to read handler sources, or to share one read between several passes), `readDocumentListeners(cdp, { objectGroup?, requestDocument?, window? })` is the read on its own: `DOM.getDocument` (skip it with `requestDocument: false` when the session already asked), `Runtime.evaluate('document')` in `objectGroup`, then `DOMDebugger.getEventListeners` with `depth: -1` and `pierce: true`. It returns `{ documentObjectId, windowObjectId?, listeners }`, each listener with its `type`, `backendNodeId` and `handler`, or undefined when the document has no remote object. With `window: true` it also evaluates `window` and returns its id, so the caller can read the listeners on `window` (`readListeners(cdp, windowObjectId, { depth: 0, pierce: true })`). Unlike `markListenedElements` it throws DevTools errors, so each caller keeps its own fallback. `readListeners(cdp, objectId, { depth?, pierce? })` reads one remote object's listeners (with no options, only its own). The pure helpers group what they return: `listenerNodeIds(listeners, events)` (nodes, each once), `listenerTypesByNode(listeners, events)` (each node with the types it listens to) and `uniqueListenerTypes(listeners)`. engine-keyboard (click, key, delegated click and double-click, and focus handlers), engine-voice (click targets), engine-widgets (drag handles and drop zones) and engine-at (an element's own listener types) use them.

```ts
import { CLICK_EVENTS, markListenedElements } from '@clear-a11y/browser';

const { marked } = await markListenedElements(page, {
  events: CLICK_EVENTS,
  mark: `function () {
    if (!(this instanceof Element)) return false;
    (window.__myClickTargets ||= new Set()).add(this);
    return true;
  }`,
  max: 100,
});
```

### Bigger default text

`withTextSize(page, factor, fn, { settle?, accept? })` runs `fn` with the browser's default text sizes multiplied by `factor`, the way a person raises the text size in Chromium's settings (CDP `Page.setFontSizes`). Text in rem, em, % or keywords grows; text in px, pt or viewport units doesn't. `fn` receives the sizes from before the change (`standard`, `fixed` and Chromium's form-control size, `control`), and the sizes are always put back afterwards. It returns undefined without running `fn` when there's no CDP session (not Chromium), when the page shows no change, or when `accept()` returns false. `settle` waits after the change (default: two animation frames). `readDefaultFontSizes` is the in-page read, for `page.evaluate`. engine-visual's text resize check (1.4.4) and the runner's Tab walk at 200% text both use it.

```ts
import { withTextSize } from '@clear-a11y/browser';

const sizes = await withTextSize(page, 2, async () =>
  page.evaluate(() => getComputedStyle(document.body).fontSize),
);
// "32px" when the body's text follows the setting; undefined when CDP isn't there
```

### Browser zoom

`withZoom(page, factor, fn, { window?, settle?, waitMs? })` runs `fn` with the page laid out the way browser zoom lays it out: the CSS viewport is the window divided by `factor` (`page.setViewportSize`), and `devicePixelRatio` is multiplied by `factor` (CDP `Emulation.setDeviceMetricsOverride` with `deviceScaleFactor`). Real zoom changes both, so `resolution` media queries, `srcset` and scripts that read `devicePixelRatio` see the zoom too. `window` is the window to zoom (default: the page's viewport), so `withZoom(page, 2, fn, { window: { width: 1024, height: 640 } })` gives the page 512 × 320 CSS px at a doubled ratio. Like browser zoom, the page gets the new size and the new ratio in one change: Chromium tells `resize` and media query listeners about a size change, not about a ratio change alone, so the zoomed metrics are sent from the window's own size at the page's own ratio, and each step waits (up to `waitMs`, default 1 s) until the page shows it. `fn` receives the zoomed size, the ratio before and during the zoom, and `refresh()`, which puts the zoomed size and ratio back the same way after a full-page screenshot (Chromium swaps in Playwright's own metrics while it captures). The ratio and viewport are always put back afterwards. It returns undefined without running `fn` when the page has no fixed viewport, there's no CDP session (not Chromium) or the page doesn't show the new ratio. Layout only: CSS px measurements are comparable with the unzoomed page, but screenshots taken inside `fn` have `factor` times the pixels. `readDevicePixelRatio` and `readShownMetrics` (ratio and CSS viewport width) are the in-page reads, for `page.evaluate`. engine-visual's 200% zoom layouts (1.4.4) use it.

```ts
import { withZoom } from '@clear-a11y/browser';

const fontSize = await withZoom(page, 2, async () =>
  page.evaluate(() => getComputedStyle(document.body).fontSize),
);
// "16px" for a body in px or rem; "8px" when a script halves it as devicePixelRatio grows
```

## Egress guard (for servers)

When a scan runs on behalf of someone else, launch the browser behind the egress guard. Every request (each redirect hop, image, frame, script, fetch and WebSocket) then goes through a local proxy that allows only listed origins or public addresses and connects to the address it checked:

```ts
import { launchBrowser, parseAllowlist } from '@clear-a11y/browser';

const session = await launchBrowser({
  egress: {
    allowlist: parseAllowlist('https://staging.example.com'),
    onBlock: (b) => console.warn(`blocked ${b.target}: ${b.reason}`),
  },
});
```

`vetTarget`/`checkTarget` apply the same rules to a URL before you navigate, and `decideEgress` is the per-request decision. Local tools scanning what the user typed don't need the guard.

## Documentation

- Docs site: https://greenpioneersolutions.github.io/clear-a11y/ (engine contract, configuration)
- Source: https://github.com/greenpioneersolutions/clear-a11y/tree/main/packages/browser
