## 2027-01-01: the page helpers go in before the page's scripts, locked, instead of in an isolated world

- **Decision:** #529. `window.__clearA11y`, the in-page helpers every engine uses for selectors and snippets, is no longer trusted just because it is there.
  - **Installed first, on pages the scanner opens.** `launchBrowser`'s contexts and the live session's new tabs get the helpers from an init script (`guardHelpers`). It runs before any of the page's own scripts in every document and frame. It defines `window.__clearA11y` non-writable and non-configurable and freezes the object, so the page can't define it first, replace it, or swap one of its functions. `guardHelpers` on a single page does nothing once that page has loaded a document. Its current document has no guarded copy, and a guarded frame it opened later would give a copy in that document an answer to borrow.
  - **Computed with the browser's own built-ins.** The helpers whose output becomes a selector or evidence text (`selector`, `deepSelector`, `query`, `snippet`, and a new `escape`) call built-ins taken when the helpers are installed: `CSS.escape`, the DOM getters, `querySelector(All)` and string methods, through `Reflect.apply`. They read `document` on every call. From the init script those built-ins are the browser's own, so patching them later doesn't change what these helpers compute. `snippet` collapses white space by hand instead of with a regular expression, for the same reason.
  - **Why `document` is read on every call.** A window can outlive its first document: an iframe or popup whose initial `about:blank` is replaced by a same-origin page keeps its window and the helpers locked in it. The engines' in-page `CSS.escape` calls now go through `escape`: engine-static's frame selectors, engine-visual, engine-states' inputs, and engine-at's placement and structure checks.
  - **Output.** It is the same as before, with one exception. A form whose controls shadow `id`, `tagName` or `children` (a field named "id") now gets its real id instead of a path.
  - **Ownership proof.** Each process draws a random secret. It reaches pages only inside the init script, never through `evaluate`. The locked helpers answer `prove(challenge)` with a SHA-256 of the secret and the challenge, computed on typed arrays and constants built at install time. `ensureHelpers`, the new `ensureFrameHelpers` and `selectorFor` send a fresh challenge and check the answer in Node:
    - a locked copy that answers correctly is kept;
    - a replaceable copy is replaced;
    - anything else makes them throw.
      They are the only supported way to install. engine-static, engine-visual and engine-at used to call `page.evaluate(installHelpers)` or `addInitScript(installHelpers)` themselves; they now call these functions (call sites only).
  - **Pages the scanner didn't open** (`scanLivePage`, the Playwright fixture, the extension bridge) get replace-or-refuse only. The page's scripts ran first there, so it is best effort: a page that patched `Object.defineProperty` or `CSS.escape` beforehand can defeat it.
- **Why:**
  - **The attack.** A page could define `window.__clearA11y` with a `labelPieces` key before the scanner ran, and every engine then used its selectors and snippets. On a recorded flow, such a page could return a base64 copy of a typed value as a "selector", and redaction (exact forms only) let it through.
  - **Why an init script, not an isolated world.** An init script that runs first gives the helpers what an isolated world would give them: the page can't reach or patch what they use. It does that in every browser Playwright drives, and for all of the engines' in-page code that reads `window.__clearA11y` (about 470 places), without moving that code.
  - **Why a proof, not a per-page flag.** Marking pages as guarded trusted a lock the page had set itself whenever a page was guarded after it loaded. The challenge checks each document instead.
- **Alternatives:**
  - **Run the helpers in an isolated world** (`Page.createIsolatedWorld`, as the frozen capture does). The engines' in-page code reads the helpers synchronously in the page's world, so each caller would have to move into that world too, with element handles passed over CDP, and it would work in Chromium only. Left for a later change that moves the engines' own in-page code and the return hop.
  - **Install under a random name.** Every caller would need the name passed in, and a page that read the name once could take it in the next document.
  - **Mark a page guarded after its next navigation.** Same-document navigations and `document.open()` make "next navigation" hard to tell apart from the page's own tricks.
  - **Keep checking for `labelPieces`.** Any page can add that key.
- **What it doesn't stop:**
  - The engines' own in-page code and axe-core use the page's built-ins. For example, a patched `outerHTML` or `getAttribute` changes axe-core's `target` and `html`.
  - Every result returns to Node through the page's world: Playwright serializes it with the page's `Object.keys` and `Array.isArray`.
  - Text read from the page (ids, names, markup) is the page's to choose, so a hostile page can write an encoded typed value into its own DOM.
  - Redaction of encoded forms (base64, hex) is not done. `docs/flows.md` describes these limits under Limits.
