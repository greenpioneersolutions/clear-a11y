---
engine: repo-eslint
---

# Repo rules (static source lint)

The repo static layer lints a source repository's components with [eslint-plugin-jsx-a11y](https://github.com/jsx-eslint/eslint-plugin-jsx-a11y) (React family), [eslint-plugin-vuejs-accessibility](https://github.com/vue-a11y/eslint-plugin-vuejs-accessibility) (Vue), the Svelte compiler's accessibility warnings (Svelte and SvelteKit, when `svelte` is installed next to Clear A11Y), our own React Native rules (repos that depend on `react-native`), our own input-purpose, page-language, context-change, images-of-text and auth-paste rules and, when you opt in, the Angular template accessibility rules. It runs under a fixed configuration and never runs code or config from the repo.

Rule ids are `repo/<plugin>/<rule>`, for example `repo/jsx-a11y/alt-text`, `repo/vuejs-accessibility/form-control-has-label`, `repo/svelte/a11y_missing_attribute`, `repo/react-native/pressable-label`, `repo/input-purpose/autocomplete-missing` or `repo/angular-template/alt-text`. The engine is `repo-eslint`. Every finding has `source.file`, `source.line` and `source.column`.

| Lint result                                                                                                                  | Clear A11Y tier                        | Confidence |
| ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | ---------- |
| Unambiguous in source (literal DOM element, no spread props; see the table)                                                  | `violation`                            | 0.95       |
| Default                                                                                                                      | `likely`                               | 0.7        |
| Context-dependent (`no-autofocus`, `img-redundant-alt`, `anchor-ambiguous-text`, Svelte's `a11y_autoplay` and `a11y_hidden`) | `needs-review`, with a yes/no question | 0.5        |

The complete rule → WCAG mapping, the tier policy and the rules we deliberately don't run are in [Repo scanning](../../repo-scanning.md#rule-mapping). The machine-readable source of truth is `packages/repo/src/static/rule-map.ts`.

## Svelte

When a repo depends on `svelte` (or `@sveltejs/kit`) and `svelte` 4 or 5 is installed next to Clear A11Y (it is an optional peer dependency), `.svelte` files are linted with the Svelte compiler's own accessibility warnings, as `repo/svelte/<code>` with Svelte 5's code names (Svelte 4's are normalized to them). The compiler comes from Clear A11Y's own install, never from the scanned repo; `svelte.config.js` and `<!-- svelte-ignore -->` comments are ignored. Without `svelte` installed, the report notes that Svelte components were not linted. Mapping, tiers and limits: [Repo scanning: Svelte](../../repo-scanning.md#svelte).

## React Native

When a repo depends on `react-native`, three more rules check the accessibility props of React Native components. They run on top of jsx-a11y, on the same `.js`, `.jsx` and `.tsx` files:

- [`repo/react-native/pressable-role`](react-native/pressable-role.md) (4.1.2, `likely`): a `Pressable` or `Touchable*` with `onPress` and no `accessibilityRole` (or `role`).
- [`repo/react-native/pressable-label`](react-native/pressable-label.md) (4.1.2, `likely`): a `Pressable` or `Touchable*` with `onPress`, only an icon or image inside, and no `accessibilityLabel`.
- [`repo/react-native/image-label`](react-native/image-label.md) (1.1.1, `needs-review`): an `Image` or `ImageBackground` marked `accessible` with no `accessibilityLabel` (or `alt`), with the question whether the image conveys information.

They are never `violation`: a label or role can still arrive through props. To check the running app, scan it on a device: see [Native apps](../../native.md) and the [native rules](../native/index.md).

## Unclear link text (2.4.4)

jsx-a11y's `anchor-ambiguous-text`, which isn't in the plugin's recommended set, runs with the generic phrases of the runtime rule [`at/link-text-generic`](../at/link-text-generic.md). See [Unclear link text in source](link-text.md).

- `repo/jsx-a11y/anchor-ambiguous-text` (2.4.4, `needs-review`): a literal `<a>` whose whole text is a phrase such as "Read more" or "Click here", with no words around it in its paragraph, list item or table cell. Links whose text or description partly comes from code, `aria-labelledby` or `aria-describedby` are left alone. The question: does the rendered page give the link its context?

## Route titles (2.4.2)

One repo-wide check of our own reads the routes of Next.js (App and Pages Router), React Router, Angular and Vue Router apps, and the app's HTML templates. Before it reports a route, it follows the route's component and its imports, parent routes and layouts, the router file and the files around it, and app-wide title code. See [Route titles in source](page-title.md).

- `repo/page-title/route-title-missing` (2.4.2, `needs-review`): a route that nothing in source gives a title, or a Vue Router `meta.title` that nothing copies into `document.title`. The finding's fix is written for the route's framework.
- `repo/page-title/default-title` (2.4.2, `likely`): an HTML template that keeps its starter's or editor's default title (`Vite App`, `Vite + React + TS`, `React App`, `Document`) when no code in the app sets another title.

## Input purpose (1.3.5)

Three rules of our own read form fields (and library field components such as `<TextField>`) in JSX, Vue and Angular templates, inline ones included, and decide with the same functions as the runtime check [`at/autocomplete-missing`](../at/autocomplete-missing.md): what the field asks for (from its label, fieldset, type and name) and whether its `autocomplete` token says so. See [Input purpose in source](input-purpose.md).

- `repo/input-purpose/autocomplete-missing` (1.3.5, `likely`): a personal-data field with no autocomplete token. The finding's fix names the exact attribute, for example `autoComplete="email"`.
- `repo/input-purpose/autocomplete-off` (1.3.5, `needs-review`): the same field with `autocomplete="off"`.
- `repo/input-purpose/autocomplete-wrong-purpose` (1.3.5, `likely`): a valid token that names another purpose than the label (F107).

## Page language (3.1.1)

Four rules of our own check the `lang` of the page's root element where it is set in source: HTML documents read as text (`index.html`, `public/index.html` and whole documents in the source folders, in every repo), Next.js's `<Html>` from `next/document`, JSX `<html>`, and Nuxt's `htmlAttrs` (in `nuxt.config` and `useHead`). See [Page language in source](page-language.md).

- `repo/page-language/html-lang-missing` (3.1.1, `likely`): an HTML document's `<html>`, or `<Html>`, with no `lang` (jsx-a11y's `html-has-lang` covers JSX `<html>`), and a Nuxt app that sets `lang` nowhere.
- `repo/page-language/html-lang-empty` (3.1.1, `likely`, `violation` on a literal `<html>`): `lang=""`.
- `repo/page-language/html-lang-invalid` (3.1.1, `likely`, `violation` on a literal `<html>`): a value that isn't a valid language tag, such as `en_US` or `english`. The finding's fix names the tag to use when it can tell (`lang="en-US"`).
- `repo/page-language/html-lang-hard-coded` (3.1.1, `needs-review`): an app set up for two or more languages (its i18n config or its message files) whose `lang` is written in as one of them, with no code that sets it from the active locale.

## Changes of context (3.2.1, 3.2.2)

Two rules of our own read the change and focus handlers of JSX and Vue templates, and follow them into the file's own functions, up to three calls deep. See [Changes of context in source](context-change.md).

- `repo/context-change/on-input` (3.2.2, `needs-review`): a `<select>`, checkbox or radio button whose change handler loads another page, opens a window or submits the form. The question: does text before the control say that changing it does this?
- `repo/context-change/on-focus` (3.2.1, `likely`): any element whose focus handler does one of those things.

## Images of text (1.4.5)

One rule of our own reads `<img>`, `<input type="image">` and next/image's `<Image>` in JSX, Vue and Angular templates, finds the image file their source names, and uses the markup signals of the runtime rule [`at/image-of-text`](../at/image-of-text.md) that source can show. See [Images of text in source](images-of-text.md).

- `repo/images-of-text/image-of-text` (1.4.5, `needs-review`): an SVG file in the repo that draws words, the only content of a link, button or heading with a file name that says text, alt text that is a printed sentence on a heading or button image, or a file name that says text (`btn-subscribe.png`, `heading-offers.png`). Logos, photos, icons and charts are left out.

## Paste blocked on sign-in fields (3.3.8)

One rule of our own reads the paste handlers of password and one-time code fields in JSX and Vue templates, and follows them into the file's own functions, up to three calls deep. It is the source counterpart of the runtime rule [`at/auth-paste-blocked`](../at/auth-paste-blocked.md). See [Paste blocked on password and code fields in source](auth-paste.md).

- `repo/auth-paste/paste-blocked` (3.3.8, `likely`): a password or one-time code field whose `onPaste` handler calls `preventDefault()`, or whose Vue `@paste` has `.prevent`, without reading the pasted text (failure F109). A handler that reads `clipboardData` to fill split code boxes is left alone, and so are handlers from props or other modules.

## Why lint isn't enough on its own

Lint sees the markup you write, not what renders: props passed in by callers, CSS, focus movement, announcements and reflow are invisible to it. Scan the running app's URL for those, and treat repo findings as early warnings with exact file and line.

## Fixtures

- Barriers and correct patterns: `fixtures/repos/react-sample/`, `fixtures/repos/vue-sample/`, `fixtures/repos/react-native-sample/`, `fixtures/repos/route-titles-sample/`, `fixtures/repos/i18n-sample/`, `fixtures/repos/context-images-sample/`, `fixtures/repos/forms-sample/` (`*Ok.*` files and the other files in `correctFiles` must produce nothing)
- Expected findings: `fixtures/repos/<name>/expected.json`
