# Repo scanning

`clear-a11y scan <path-to-repo>` scans a source repository instead of a running site. A repo scan has two layers, combined into one report:

- the **static layer** (package `@clear-a11y/repo`) lints the source: fast, exact file and line, but blind to anything that only exists at runtime;
- the **runtime layer** (orchestrated by `@clear-a11y/runner`) renders the repo's UI in a browser and runs the full engine set on it: every **Storybook story** when the repo has a built Storybook, or, only when you opt in with `--boot`, the app's **dev server**, crawled like a site.

This page covers both: what each finds, how tiers are chosen, how runtime findings are mapped back to source, and the security model.

```sh
clear-a11y scan ./my-app --format json,sarif,html --out reports
clear-a11y scan ./my-app --fail-on violation        # CI gate
clear-a11y scan ./my-app --storybook-url http://localhost:6006/   # stories from a running Storybook
clear-a11y scan ./my-app --boot                     # no Storybook: start the dev server (runs repo code)
```

The result is a normal report (`report.json`, `report.sarif`, `report.html`). Every static finding has a `source` (`file`, `line`, `column`, and the enclosing `component` when it is cheap to find), so SARIF results show up on the right line in GitHub code scanning. Static findings use `page.url = "repo:<relative path>"`, `state: "source"` and `viewport: "none"`. The first scan target is `repo:<absolute path>`; when the runtime layer ran, its origin is the second target (`repo:storybook-static/`, the Storybook URL, or the dev server URL). Findings are deduplicated by id across both layers.

## Static layer: what happens

1. **Detect** (`detectRepo`). Reads `package.json` at the root, in every direct child folder and one level inside `packages/`, `apps/` and `libs/`. It finds the package manager (`packageManager` field or lockfile), frameworks (React, Preact, Next.js, Create React App, React Native, Vue, Nuxt, Angular, Svelte/SvelteKit, Vite), Storybook (`.storybook/`, `@storybook/*` or `storybook` dependencies, a prebuilt `storybook-static/`), TypeScript, and source folders (`src`, `app`, `pages`, `components`, `lib` per package).
2. **List files.** Walks the source folders for `.jsx`, `.tsx`, `.js` (React family, React Native or no framework), `.vue` (Vue), `.html` (Angular templates) and `.svelte` (Svelte, when the Svelte compiler is installed; see [Svelte](#svelte)). It skips `node_modules`, build output (`dist`, `build`, `out`, `.next`, `.nuxt`, `.output`, `.svelte-kit`, `.angular`, `storybook-static`), coverage, dot-folders, symbolic links, tests (`*.test.*`, `*.spec.*`, `__tests__`), stories (`*.stories.*`, scanned at runtime instead), `*.d.ts` and files larger than 512 KB.
3. **Lint** each file in memory with our own fixed rule set (below). Whole HTML documents (each package's `index.html`, `public/index.html` and `src/index.html`, and `.html` files in the source folders that have an `<html>` tag or a doctype) are also read as text for the [page language](#page-language-wcag-311), in every repo.
4. **Normalize** every lint hit into a canonical Finding: `ruleId` `repo/<plugin>/<rule>` (for example `repo/jsx-a11y/alt-text`), engine `repo-eslint`, WCAG criteria and tier from the mapping table, a plain-language `message` and `fix`, and the target described as a short element, for example `<img className="hero" src={…}>`. The raw lint text stays in `evidence.data.lintMessage`.

Parse errors become scan `errors`, not findings. Frameworks we detect but cannot lint (Angular without the opt-in below, Svelte when `svelte` isn't installed) are reported as `errors` too, so a gap in coverage is never silent.

Next to the lint, one repo-wide pass checks [route titles](#route-titles-wcag-242): it reads `.ts`, `.tsx`, `.js`, `.jsx`, `.vue` and `.svelte` files in the same folders (plus Nuxt's `layouts/`, `composables/`, `utils/`, `plugins/` and `middleware/`), within the same limits, because whether a route has a title depends on other files (its layouts, its components, the router's hooks).

### Options (`repo` section of the config file)

| Option             | Default  | What it does                                                                                    |
| ------------------ | -------- | ----------------------------------------------------------------------------------------------- |
| `include`          | detected | Repo-relative folders to scan instead of the detected ones. Must stay inside the repo.          |
| `exclude`          | `[]`     | Extra globs to skip, e.g. `["src/legacy/**"]`.                                                  |
| `maxFiles`         | `5000`   | Stop after this many files (a notice says so).                                                  |
| `maxFileBytes`     | `524288` | Skip larger files (usually generated or vendored).                                              |
| `trustRepoPlugins` | `false`  | Load lint plugins from the repo's own `node_modules` (Angular). Same as `--trust-repo-plugins`. |

## What static lint can and cannot find

Lint reads source code. It is fast, exact about file and line, and catches barriers that are visible in the markup you write: a missing `alt`, a `<div onClick>`, a label that points at nothing, a positive `tabIndex`, `<html>` without `lang`.

It cannot see anything that only exists at runtime:

- **Props and data.** `<img {...props} />` may receive `alt` from its caller; `<Button>` may render a perfectly fine `<button>`. Lint only sees the call site.
- **Rendered result.** Contrast, focus visibility, reflow at 320 px, text spacing, target size, and whether content is hidden by CSS.
- **Behavior.** Where focus goes when a dialog opens or closes, keyboard traps, focus order versus visual order, live-region announcements, what a menu does on Escape.
- **Meaning.** Whether alt text is accurate, whether a heading describes its section, whether link text makes sense out of context.

Those need the runtime layer (below: Storybook stories or the dev server), a scan of the running app's URL, or a human. Static lint usually finds a minority of what a full audit logs; it is the cheapest early warning, not a verdict.

## Tier policy

Static lint can't see runtime context, so the default tier is **`likely`**. A rule becomes **`violation`** only when the source is unambiguous: the element is a literal DOM element (lowercase tag, not a component) with **no spread props** (`{...props}` in JSX, `v-bind="obj"` in Vue) that could supply the missing attribute.

| Rule (jsx-a11y / vuejs-accessibility)                              | Violation when                                                                                                                                      |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `alt-text`                                                         | A literal `<img>`, `<area>` or `<input>` with no spread props and **no alt at all** (not the "prefer `alt=""` over `role="presentation"`" advice).  |
| `html-has-lang`                                                    | A literal `<html>` with no spread props and no `lang`.                                                                                              |
| `page-language/html-lang-empty`, `page-language/html-lang-invalid` | A literal `<html>` (JSX, or an HTML document) with no spread props or template code in the tag, and `lang=""` or a value that isn't a language tag. |
| `aria-role`                                                        | A DOM element whose `role` is a string literal that is not a valid ARIA role.                                                                       |
| `aria-props`                                                       | A DOM element with an `aria-*` attribute that does not exist (a misspelling cannot be fixed by props).                                              |

Rules that depend on context are **`needs-review`** with a yes/no question: `no-autofocus` (autofocus is right on a search page or in a just-opened dialog), `img-redundant-alt` (the words "image" or "photo" are noise, not always a failure) and `anchor-ambiguous-text` (a heading or sentence on the rendered page can give "Read more" its context). Everything else is `likely`.

## Rule mapping

The map lives in `packages/repo/src/static/rule-map.ts`. Only mapped rules are enabled, and a unit test fails if an enabled rule has no mapping or maps to an unknown or obsolete SC, or if a recommended plugin rule is neither mapped nor listed as deliberately skipped.

### eslint-plugin-jsx-a11y (recommended set) and eslint-plugin-vuejs-accessibility (recommended set)

| Rule                                             | Plugins   | WCAG         | Tier               | Why this SC                                                                                                                         |
| ------------------------------------------------ | --------- | ------------ | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `alt-text`                                       | jsx, vue  | 1.1.1        | likely / violation | Images need a text alternative.                                                                                                     |
| `anchor-has-content`                             | jsx, vue  | 2.4.4, 4.1.2 | likely             | A link with no content has no name or purpose.                                                                                      |
| `anchor-is-valid`                                | jsx       | 2.1.1, 2.4.4 | likely             | `<a>` without `href` is not focusable; `href="#"` links go nowhere.                                                                 |
| `aria-activedescendant-has-tabindex`             | jsx       | 2.1.1        | likely             | The widget can't receive keyboard focus.                                                                                            |
| `aria-props`                                     | jsx, vue  | 4.1.2        | likely / violation | Nonexistent ARIA attributes are ignored.                                                                                            |
| `aria-proptypes`                                 | jsx       | 4.1.2        | likely             | Invalid ARIA values expose the wrong state.                                                                                         |
| `aria-role`                                      | jsx, vue  | 4.1.2        | likely / violation | Invalid roles hide what the element is.                                                                                             |
| `aria-unsupported-elements`                      | jsx, vue  | 4.1.2        | likely             | ARIA on `<meta>`, `<script>` etc. has no effect.                                                                                    |
| `autocomplete-valid`                             | jsx       | 1.3.5        | likely             | Input purpose must be programmatically determinable.                                                                                |
| `click-events-have-key-events`                   | jsx, vue  | 2.1.1        | likely             | Click-only handlers exclude keyboard users.                                                                                         |
| `form-control-has-label`                         | vue       | 1.3.1, 4.1.2 | likely             | Controls need a programmatic label.                                                                                                 |
| `heading-has-content`                            | jsx, vue  | 1.3.1, 2.4.6 | likely             | Empty headings break heading navigation.                                                                                            |
| `html-has-lang`                                  | jsx       | 3.1.1        | likely / violation | The page language must be set.                                                                                                      |
| `iframe-has-title`                               | jsx, vue  | 4.1.2        | likely             | Frames need a name. Likely only: an `aria-label` would also name it.                                                                |
| `img-redundant-alt`                              | jsx       | 1.1.1        | needs-review       | "Image of" is noise, but the alt may still describe the image.                                                                      |
| `interactive-supports-focus`                     | jsx, vue  | 2.1.1        | likely             | Interactive roles must be focusable.                                                                                                |
| `label-has-associated-control` / `label-has-for` | jsx / vue | 1.3.1, 4.1.2 | likely             | A label must be tied to its control. For Vue we accept nesting **or** `for`/`id` (Technique H44); the plugin default requires both. |
| `media-has-caption`                              | jsx, vue  | 1.2.2        | likely             | Prerecorded media needs captions (they may be provided another way).                                                                |
| `mouse-events-have-key-events`                   | jsx, vue  | 2.1.1        | likely             | Hover-only behavior excludes keyboard users.                                                                                        |
| `no-autofocus`                                   | jsx, vue  | 2.4.3        | needs-review       | Autofocus can skip content, but is right in some views.                                                                             |
| `no-distracting-elements`                        | jsx, vue  | 2.2.2        | likely             | `<marquee>`/`<blink>` move with no pause control.                                                                                   |
| `no-interactive-element-to-noninteractive-role`  | jsx       | 4.1.2        | likely             | Interactive elements announced as static content.                                                                                   |
| `no-noninteractive-element-interactions`         | jsx       | 2.1.1, 4.1.2 | likely             | Handlers on `<li>`, `<p>`... are not exposed or keyboard operable.                                                                  |
| `no-noninteractive-element-to-interactive-role`  | jsx       | 4.1.2        | likely             | The role promises behavior the element lacks.                                                                                       |
| `no-static-element-interactions`                 | jsx, vue  | 2.1.1, 4.1.2 | likely             | `<div onClick>` has no role and no keyboard support.                                                                                |
| `role-has-required-aria-props`                   | jsx, vue  | 4.1.2        | likely             | State attributes required by the role are missing (props may add them).                                                             |
| `role-supports-aria-props`                       | jsx       | 4.1.2        | likely             | Attributes the role does not support are ignored.                                                                                   |
| `scope`                                          | jsx       | 1.3.1        | likely             | `scope` only works on `<th>`.                                                                                                       |
| `tabindex-no-positive`                           | jsx, vue  | 2.4.3        | likely             | Positive tabindex reorders focus (failure F44 when the order stops making sense).                                                   |

Enabled although not in the recommended set:

| Rule                                               | Plugins | WCAG  | Tier         | Why this SC                                                                                                                                                                                                                                         |
| -------------------------------------------------- | ------- | ----- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`anchor-ambiguous-text`](rules/repo/link-text.md) | jsx     | 2.4.4 | needs-review | Link text such as "Read more" doesn't say where the link goes. Runs with the phrase list of [`at/link-text-generic`](rules/at/link-text-generic.md) and skips links whose name or context source can't show (see [Link text](#link-text-wcag-244)). |

Deliberately **not** enabled (recommended, but no defensible WCAG failure):

| Rule                         | Reason                                                                                                  |
| ---------------------------- | ------------------------------------------------------------------------------------------------------- |
| `no-access-key`              | accesskey conflicts are a usability concern; no SC fails because of `accesskey` alone.                  |
| `no-noninteractive-tabindex` | `tabIndex={0}` on non-interactive content is often required (scrollable regions need it to meet 2.1.1). |
| `no-redundant-roles`         | `<button role="button">` is harmless.                                                                   |

### Angular (`@angular-eslint/eslint-plugin-template`)

Mapped the same way (`repo/angular-template/<rule>`): `alt-text` 1.1.1, `elements-content` 4.1.2/2.4.4, `label-has-associated-control` 1.3.1/4.1.2, `table-scope` 1.3.1, `valid-aria` 4.1.2, `click-events-have-key-events` 2.1.1, `mouse-events-have-key-events` 2.1.1, `no-autofocus` 2.4.3 (needs-review), `no-distracting-elements` 2.2.2, `interactive-supports-focus` 2.1.1, `role-has-required-aria` 4.1.2, `no-positive-tabindex` 2.4.3.

The Angular plugin is **not** bundled with Clear A11Y. It is loaded from the scanned repo's own `node_modules`, which executes code from that repo, so it only happens when you opt in with `--trust-repo-plugins` (or `repo.trustRepoPlugins: true`). Without the opt-in, or when the plugin isn't installed, the report says that Angular templates were not linted. Inline templates inside `.ts` components are not linted. The [context-change rules](#changes-of-context-wcag-321-322) and the [input-purpose rules](#input-purpose-wcag-135) are the exception: they read inline templates without the plugin (the context-change rules read `templateUrl` templates too).

## Svelte

`.svelte` files are linted with the Svelte compiler's own accessibility warnings, which Svelte ported from eslint-plugin-jsx-a11y. `svelte` (MIT) is an **optional peer dependency** of `@clear-a11y/repo`: Clear A11Y doesn't bundle or redistribute it. Install it next to Clear A11Y (`npm install --save-dev svelte`, any 4.x or 5.x) and Svelte components are linted; without it they are skipped with the notice `Svelte components were not linted: the Svelte compiler is not installed…` in the report's `errors`, and run analytics treats the lint layer as partial. The scan doesn't fail. The GitHub Action's bundle doesn't include Svelte, so it reports the same notice.

```sh
npm install --save-dev clear-a11y svelte              # in the project: both resolve from its node_modules
npx -p clear-a11y -p svelte clear-a11y scan .          # one-off, without installing
```

How it stays safe and exact:

- The compiler is imported from `@clear-a11y/repo`'s own resolution (where `svelte` is installed next to it), **never from the scanned repo**, and it only parses and analyses the text (`compile(code, { generate: false })`). Nothing in the file runs, and the repo's `svelte.config.js` (preprocessors, `warningFilter`, `onwarn`) is never read.
- `<!-- svelte-ignore a11y_… -->` comments are made inert before compiling, the way the ESLint layers ignore `eslint-disable`: a repo can't hide barriers from an audit.
- `<style>` blocks are blanked (SCSS, Less and PostCSS don't stop the compile). `<script lang="ts">` is read as written by Svelte 5; for Svelte 4, which reads only JavaScript, the types are blanked out first (parsed with typescript-eslint, nothing run). If the compiler still can't read a script (TypeScript enums, another language), it is blanked and the markup is checked on its own. Every change keeps each character where it was, so lines and columns point at the file as written. A file the compiler can't read at all is a scan error, not a finding.
- Svelte 4 codes (`a11y-missing-attribute`) and messages (`A11y: …`) are normalized to Svelte 5's (`a11y_missing_attribute`), so findings have one rule id per check in both versions: `repo/svelte/<Svelte 5 code>`. Svelte 4's `a11y-structure` becomes `a11y_figcaption_index` or `a11y_figcaption_parent` by its message.
- Each warning is located in the compiler's AST, so findings get the element (`<img src={…}>`), its source snippet and the component (the file name). Spread props (`{...rest}`) and actions (`use:tooltip`, which can set attributes when the element mounts) count as attributes source can't see, so they keep a finding at `likely`.

Mapping (the reasoning follows the jsx-a11y rule each check was ported from; see the table above):

| Svelte warning                                                                                                                                                                                                                                                                                                                                                                                                | WCAG                                                                                                                          | Tier               | Notes                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `a11y_missing_attribute`                                                                                                                                                                                                                                                                                                                                                                                      | 1.1.1 (`img`, `area`, `input type="image"`, `object`), 3.1.1 (`html`), 4.1.2 (`iframe`), 2.1.1 and 2.4.4 (`a` without `href`) | likely / violation | Each finding gets the criteria of its element. `violation` for a plain `<img>`, `<area>`, `<input>` or `<html>` with no spread props or actions: Svelte only warns when the attribute is absent.                                                                              |
| `a11y_missing_content`                                                                                                                                                                                                                                                                                                                                                                                        | 1.3.1, 2.4.6 (headings); 2.4.4, 4.1.2 (`a`, Svelte 4)                                                                         | likely             | As `heading-has-content` and `anchor-has-content`.                                                                                                                                                                                                                            |
| `a11y_consider_explicit_label` (Svelte 5)                                                                                                                                                                                                                                                                                                                                                                     | 4.1.2 (`button`); 2.4.4, 4.1.2 (`a`)                                                                                          | likely             | A button or link with no text, `aria-label`, `aria-labelledby` or `title`.                                                                                                                                                                                                    |
| `a11y_img_redundant_alt`                                                                                                                                                                                                                                                                                                                                                                                      | 1.1.1                                                                                                                         | needs-review       | As `img-redundant-alt`.                                                                                                                                                                                                                                                       |
| `a11y_autofocus`                                                                                                                                                                                                                                                                                                                                                                                              | 2.4.3                                                                                                                         | needs-review       | As `no-autofocus`.                                                                                                                                                                                                                                                            |
| `a11y_autoplay` (Svelte 5)                                                                                                                                                                                                                                                                                                                                                                                    | 1.4.2                                                                                                                         | needs-review       | `<video>` or `<audio>` with `autoplay` and no `muted`. 1.4.2 fails only for sound that plays more than 3 seconds with no way to pause, stop or turn it down, which source can't show ([Understanding 1.4.2](https://www.w3.org/WAI/WCAG22/Understanding/audio-control.html)). |
| `a11y_hidden`                                                                                                                                                                                                                                                                                                                                                                                                 | 1.3.1                                                                                                                         | needs-review       | A heading with `aria-hidden`. Whether the page loses structure depends on whether another heading serves screen reader users ([Understanding 1.3.1](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html)).                                                |
| `a11y_figcaption_index`, `a11y_figcaption_parent`                                                                                                                                                                                                                                                                                                                                                             | 1.3.1                                                                                                                         | likely             | A `<figcaption>` that isn't the first or last child of its `<figure>` isn't tied to it (HTML's content model), so the caption relationship is lost.                                                                                                                           |
| `a11y_click_events_have_key_events`, `a11y_mouse_events_have_key_events`, `a11y_interactive_supports_focus`, `a11y_aria_activedescendant_has_tabindex`                                                                                                                                                                                                                                                        | 2.1.1                                                                                                                         | likely             | As the jsx-a11y rules of the same names.                                                                                                                                                                                                                                      |
| `a11y_no_static_element_interactions`, `a11y_no_noninteractive_element_interactions`                                                                                                                                                                                                                                                                                                                          | 2.1.1, 4.1.2                                                                                                                  | likely             |                                                                                                                                                                                                                                                                               |
| `a11y_invalid_attribute`                                                                                                                                                                                                                                                                                                                                                                                      | 2.1.1, 2.4.4                                                                                                                  | likely             | `href=""`, `"#"` or `"javascript:…"`, as `anchor-is-valid`.                                                                                                                                                                                                                   |
| `a11y_label_has_associated_control`                                                                                                                                                                                                                                                                                                                                                                           | 1.3.1, 4.1.2                                                                                                                  | likely             |                                                                                                                                                                                                                                                                               |
| `a11y_media_has_caption`                                                                                                                                                                                                                                                                                                                                                                                      | 1.2.2                                                                                                                         | likely             |                                                                                                                                                                                                                                                                               |
| `a11y_distracting_elements`                                                                                                                                                                                                                                                                                                                                                                                   | 2.2.2                                                                                                                         | likely             |                                                                                                                                                                                                                                                                               |
| `a11y_positive_tabindex`                                                                                                                                                                                                                                                                                                                                                                                      | 2.4.3                                                                                                                         | likely             |                                                                                                                                                                                                                                                                               |
| `a11y_misplaced_scope`                                                                                                                                                                                                                                                                                                                                                                                        | 1.3.1                                                                                                                         | likely             |                                                                                                                                                                                                                                                                               |
| `a11y_autocomplete_valid`                                                                                                                                                                                                                                                                                                                                                                                     | 1.3.5                                                                                                                         | likely             |                                                                                                                                                                                                                                                                               |
| `a11y_unknown_role`, `a11y_no_abstract_role`                                                                                                                                                                                                                                                                                                                                                                  | 4.1.2                                                                                                                         | likely / violation | `violation` for a literal role on a DOM element, as `aria-role`.                                                                                                                                                                                                              |
| `a11y_unknown_aria_attribute`                                                                                                                                                                                                                                                                                                                                                                                 | 4.1.2                                                                                                                         | likely / violation | `violation` on a DOM element, as `aria-props`.                                                                                                                                                                                                                                |
| `a11y_incorrect_aria_attribute_type` (and its `_boolean`, `_id`, `_idlist`, `_integer`, `_token`, `_tokenlist`, `_tristate` forms), `a11y_aria_attributes`, `a11y_misplaced_role`, `a11y_role_has_required_aria_props`, `a11y_role_supports_aria_props`, `a11y_role_supports_aria_props_implicit`, `a11y_no_interactive_element_to_noninteractive_role`, `a11y_no_noninteractive_element_to_interactive_role` | 4.1.2                                                                                                                         | likely             |                                                                                                                                                                                                                                                                               |

Not run (same reasons as the jsx-a11y rules): `a11y_accesskey`, `a11y_no_noninteractive_tabindex`, `a11y_no_redundant_roles`. Warnings that aren't about accessibility (unused CSS, deprecated syntax) are dropped. The full list of codes is in `packages/repo/src/static/svelte/codes.ts`, and a unit test fails if a Svelte 4 or 5 accessibility code is neither mapped nor skipped. Svelte has no check for a form field with no label at all (only for a label with no field), so the runtime layer or a URL scan is what finds unlabelled inputs in Svelte apps. The benchmark scores the layer on `fixtures/repos/svelte-sample/` (a Svelte 5 component with TypeScript, SCSS and a `svelte-ignore` comment, and one in Svelte 4 syntax, each next to a correct pattern).

## Input purpose (WCAG 1.3.5)

jsx-a11y's `autocomplete-valid` only checks that a token is valid. Three rules of our own (`packages/repo/src/static/input-purpose/`) check what the token should be. They run on React, Preact and Vue files, on inline Angular templates (`template:` in a `.ts` component, read by a repo-wide pass with no Angular packages), and on Angular `.html` templates with `--trust-repo-plugins`, and decide with engine-at's own pure functions (`@clear-a11y/engine-at/input-purpose`), so a field gets the same answer in source as on the running page:

| Rule                                                        | WCAG  | Tier         | What it catches                                                                                                                   |
| ----------------------------------------------------------- | ----- | ------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| [`autocomplete-missing`](rules/repo/input-purpose.md)       | 1.3.5 | likely       | An `<input>`, `<select>` or `<textarea>` that asks for the user's own data with no autocomplete token (or `on`).                  |
| [`autocomplete-off`](rules/repo/input-purpose.md)           | 1.3.5 | needs-review | The same field with `autocomplete="off"`, on the field or its form. The question: does it collect the user's own data?            |
| [`autocomplete-wrong-purpose`](rules/repo/input-purpose.md) | 1.3.5 | likely       | A valid token that names another purpose than the field's label (F107), such as `autoComplete="email"` on a "Phone number" field. |

The purpose comes from a wrapping `<label>` or a `<label for>` in the same file, `aria-label`, `placeholder` or `title`, the `<fieldset>` legend, `<option>` texts, the type, and `name` and `id`. Library field components in JSX are read like an `<input>` when the last part of the name is exactly `TextField`, `TextInput`, `Input` or `Field` (MUI, Polaris, React Aria, Mantine, Primer, Carbon, Chakra, Ant Design, shadcn/ui, Formik and others) and the component has a `name`, `label` or `type` prop: its `label` prop is its label, and its `autoComplete` prop the token it passes on to the `<input>`. Those with `select`, `as`, `component`, `render`, children, or `inputProps`/`slotProps` (where the token can hide) are skipped, and so are field components in React Native and Expo files. Other components (`<EmailField>`), spread props, computed `type` or `autocomplete` values and labels written as expressions (`{t('email')}`) are skipped: source doesn't show what they render. Each finding's `fix` names the exact attribute (`Add autoComplete="email" to this field.`) and `evidence.data.expected` holds the token. The benchmark scores them on `fixtures/repos/react-sample/` (`SignupForm.tsx`, with `SignupFormOk.tsx` as the correct pattern) and `fixtures/repos/forms-sample/` (MUI, Chakra and Formik fields in `CheckoutForm.tsx`, and an inline Angular template in `signup.component.ts`, each next to a correct pattern).

## Link text (WCAG 2.4.4)

jsx-a11y's `anchor-ambiguous-text` reports a literal `<a>` whose whole text, compared without case and the punctuation `, . ? ! ; :`, is a phrase that says nothing about the destination. We give it the 18 phrases of the runtime rule [`at/link-text-generic`](rules/at/link-text-generic.md), through engine-at's pure entry point `@clear-a11y/engine-at/link-text`, next to the plugin's own five ("click here", "here", "link", "a link", "learn more"). Before a hit becomes a finding, `packages/repo/src/static/link-text/ambiguous.ts` drops the links whose name or context source can't show:

- text from code inside the link (`Read more {post.title}`, a visually hidden `{post.title}`, a computed `alt` on an image in it);
- `aria-labelledby`, `aria-describedby`, `aria-description`, a computed `aria-label`, or spread props;
- a paragraph, list item or table cell (`p`, `li`, `td`, `th`, `dd`, `dt`, `figcaption`, `caption`) with three or more words of its own around the link, or text from code (`{item.name}`): that is the link's context in Understanding 2.4.4.

What's left is a [`needs-review`](rules/repo/link-text.md) question, because a heading before the link (H80) or a sentence another component renders can still give it its context on the page. The finding's message names the link text, its `fix` quotes it, and `evidence.data.linkText` holds it. Components such as `<Link>` aren't checked, and Vue and Angular have no such lint rule: scan the running app, where [`at/link-text-generic`](rules/at/link-text-generic.md) and [`at/link-purpose-unclear`](rules/at/link-purpose-unclear.md) read the real context. The benchmark scores it on `fixtures/repos/react-sample/` (`PostList.tsx`, with `PostListOk.tsx` as the correct pattern).

## Page language (WCAG 3.1.1)

jsx-a11y's `html-has-lang` checks JSX `<html>` for a missing or empty `lang`. Four rules of our own (`packages/repo/src/static/page-language/`) cover the rest of the places a page's language is set in source:

| Rule                                                  | WCAG  | Tier               | What it catches                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------------------------------------- | ----- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`html-lang-missing`](rules/repo/page-language.md)    | 3.1.1 | likely             | An HTML document's `<html>` with no `lang` (or no `<html>` tag at all), and Next.js's `<Html>` (from `next/document`) with no `lang` and no `i18n` in `next.config`.                                                                                                                                                                                                                       |
| [`html-lang-empty`](rules/repo/page-language.md)      | 3.1.1 | likely / violation | `lang=""` on an HTML document's `<html>` or on `<Html>`.                                                                                                                                                                                                                                                                                                                                   |
| [`html-lang-invalid`](rules/repo/page-language.md)    | 3.1.1 | likely / violation | A literal `lang` that isn't a valid language tag, such as `en_US` or `english`, on any of them, JSX `<html>` included.                                                                                                                                                                                                                                                                     |
| [`html-lang-hard-coded`](rules/repo/page-language.md) | 3.1.1 | needs-review       | An app set up for two or more languages (Next.js `i18n`, next-intl, react-intl, i18next, vue-i18n, Nuxt i18n, ngx-translate, Transloco, Lingui, Paraglide, svelte-i18n, Astro `i18n`) whose `<html lang>`, `<Html lang>`, `htmlAttrs.lang`, `index.html`, SvelteKit `src/app.html` or Astro layout `lang` is written in as one language, with no code that sets it from the active locale. |

HTML documents are read as text, never run: Vite, Vue and Angular `index.html`, Create React App's `public/index.html`, SvelteKit's `src/app.html`, Astro layouts (an `.astro` file whose template has the `<html>` tag; the frontmatter is skipped), and static pages in the source folders. Fragments (an Angular component template) are skipped. A `lang` written with template code (`{{ locale }}`, `<%= lang %>`, `%LANG%`) or bound (`[lang]`, `:lang`) is left alone, and so is an Angular app built with `localize`, because `ng build --localize` writes each locale's `lang` into its `index.html`. Each finding's `fix` names the attribute to change, with a suggestion when the value has one (`Replace lang="en_US" on <html> with lang="en-US".`). Nuxt has no `index.html`: `app.head.htmlAttrs.lang` in `nuxt.config` and `htmlAttrs` in `useHead` calls are checked for empty and invalid values instead (`likely`, since a later `useHead` can replace them), and a Nuxt app that sets `lang` nowhere, with no module in its config that may set one, gets `html-lang-missing`. `html-lang-hard-coded` is a repo-wide pass like the route-title check, because the i18n config and the document shell are in different files; see [Page language in source](rules/repo/page-language.md) for what counts as translated and what keeps it quiet. The benchmark scores them on `fixtures/repos/vue-sample/` (`index.html`, `src/static/Privacy.html`), `fixtures/repos/react-sample/` (`src/LocaleShell.tsx`, `src/NextDocument.tsx`), each with an `Ok` correct pattern except the entry document, and `fixtures/repos/i18n-sample/` (translated Next.js, Vue, React and Nuxt apps next to correct patterns, and Nuxt apps with an invalid, empty or missing `lang`, a SvelteKit `app.html` and Astro layouts).

## Changes of context (WCAG 3.2.1, 3.2.2)

Two rules of our own (`packages/repo/src/static/context-change/`) read the change and focus handlers in React, Preact, Vue and Angular templates, and follow them into the file's own functions (a named function, a `useCallback`, a Vue method, a `<script setup>` function or an Angular component method), up to three calls deep, and into functions imported from the repo's own modules by a relative path (one module deep, plus one re-export through a barrel `index` file):

| Rule                                       | WCAG  | Tier         | What it catches                                                                                                                                                                                                                                  |
| ------------------------------------------ | ----- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`on-input`](rules/repo/context-change.md) | 3.2.2 | needs-review | A `<select>`, checkbox or radio button whose `onChange`/`onInput` (`@change`/`@input`, Angular `(change)`/`(input)`/`(ngModelChange)`) handler loads another page, opens a window or submits the form. The question: does text before it say so? |
| [`on-focus`](rules/repo/context-change.md) | 3.2.1 | likely       | Any element whose `onFocus`/`onFocusCapture` (`@focus`/`@focusin`, Angular `(focus)`/`(focusin)`) handler does one of those things.                                                                                                              |

A change of context is a router call (`router.push()`, `navigate()`, `this.$router.push()`, `navigateTo()`, `history.push()`), a `location` change (`location.assign()`, `location.href = …`), `window.open()`, or `form.submit()`/`requestSubmit()`. A router call that only changes the query or hash, `history.pushState()`, `.focus()` and handlers passed in from outside (`props.onChange`) are left alone. A change on input is a question because 3.2.2 allows it when people are told first (G13), and source can't tell a warning from other text; 3.2.1 has no such exception, so a change on focus is `likely`. Angular templates are read by a repo-wide pass, because a handler's code is in the component class, in another file: it finds each `@Component`'s `templateUrl` or inline `template`, scans the template's start tags by hand and follows the handler into the class's methods (`this.router.navigate()`, `window.open()`). It needs no Angular packages, so it runs without `--trust-repo-plugins`; Angular Material's `mat-select`, `mat-checkbox` and `mat-radio-group` count as controls. Each finding's `evidence.data` has `change` and `code`, and `handlerLine`, the line of that code (with `handlerFile` when it is in another file, such as an Angular component class or a module the handler is imported from; code written in an Angular template itself has no line of its own). The runtime counterparts are [`states/context-change-on-input`](rules/states/context-change-on-input.md) and [`keyboard/context-change-on-focus`](rules/keyboard/context-change-on-focus.md); when a repo scan with a runtime layer finds both on one element, they become one finding at the handler's line (see [Changes of context: the handler line](#changes-of-context-the-handler-line)). The benchmark scores them on `fixtures/repos/context-images-sample/`.

## Paste blocked on sign-in fields (WCAG 3.3.8)

One rule of our own (`packages/repo/src/static/auth-paste/`) reads the paste handlers of password and one-time code fields in React, Preact and Vue templates, and follows them into the file's own functions (a named function, a `useCallback`, a Vue method or a `<script setup>` function), up to three calls deep:

| Rule                                        | WCAG  | Tier   | What it catches                                                                                                                                                                                                                                |
| ------------------------------------------- | ----- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`paste-blocked`](rules/repo/auth-paste.md) | 3.3.8 | likely | A password or one-time code field (by `type="password"`, its `autocomplete` token, or the words of its name, id, placeholder or label) whose `onPaste`/`onPasteCapture` calls `preventDefault()`, or whose Vue `@paste` has `.prevent` (F109). |

A handler that reads the pasted text (`clipboardData`, `getData()`, `navigator.clipboard`) is left alone: split code boxes cancel the browser's paste to spread the code over the boxes, which is the correct pattern. So are handlers passed in from outside (`props.onPaste`) or imported, handlers that hand the event to such code, paste handlers on a wrapping element, a repo's own field components and payment card fields. Angular templates are not read (their handlers are in the component class). The rule is `likely`, never `violation`: another way to sign in on the page (a passkey, an email link) satisfies 3.3.8, and source can't see it. Each finding's `evidence.data` has `field` (`password` or `one-time-code`), `handler` (the code that cancels the paste) and `handlerLine`. The runtime counterpart is [`at/auth-paste-blocked`](rules/at/auth-paste-blocked.md). The benchmark scores it on `fixtures/repos/react-sample/` and `fixtures/repos/vue-sample/`.

## Images of text (WCAG 1.4.5)

One rule of our own (`packages/repo/src/static/images-of-text/`) reads `<img>`, `<input type="image">` and next/image's `<Image>` in React, Preact and Vue files, and in Angular templates with `--trust-repo-plugins`. It finds the image file the source names (a literal path, an imported image or `require()`), and decides with the markup signals of the runtime rule [`at/image-of-text`](rules/at/image-of-text.md) that source can show, using engine-at's own functions (`@clear-a11y/engine-at/images-of-text`):

| Rule                                            | WCAG  | Tier         | What it catches                                                                                                                                                                                                                                       |
| ----------------------------------------------- | ----- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`image-of-text`](rules/repo/images-of-text.md) | 1.4.5 | needs-review | An SVG file in the repo that draws words in `<text>`; the only content of a link, button or heading whose file name says text; alt text that is a printed sentence on a heading or button image; or a file name that says text (`btn-subscribe.png`). |

The repo's SVG files (up to 2,000, each up to 100 KB, outside `node_modules` and the other ignored folders) are read as text once per scan. Without a written `width` and `height` the image's shape is unknown, so file names that say icon or decoration, short alt text on icon-sized buttons, logos, photos, charts and the first image in a `<header>` are left out. Whether the look of the words is essential is a person's call, so the finding is always a question. Each finding's `evidence.data` has the `signal` and the `words` it read. The benchmark scores it on `fixtures/repos/context-images-sample/`.

## React Native

A repo is React Native when any of its `package.json` files lists `react-native` in `dependencies`, `devDependencies` or `peerDependencies` (Expo apps do). Its components are linted with jsx-a11y as for React, plus three rules of our own for React Native's accessibility props (`packages/repo/src/static/react-native/plugin.ts`). They read the JSX only, never run the app, and are mapped like the other lint rules (`repo/react-native/<rule>`, engine `repo-eslint`):

| Rule                                                            | WCAG  | Tier         | Reports                                                                                                                                                                                                                                                                                    |
| --------------------------------------------------------------- | ----- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`pressable-role`](rules/repo/react-native/pressable-role.md)   | 4.1.2 | likely       | A `Pressable`, `TouchableOpacity`, `TouchableHighlight`, `TouchableWithoutFeedback` or `TouchableNativeFeedback` with `onPress` and no `accessibilityRole` (or `role`), so it is not announced as a button.                                                                                |
| [`pressable-label`](rules/repo/react-native/pressable-label.md) | 4.1.2 | likely       | The same components with `onPress`, only icons or images inside (or nothing) and no `accessibilityLabel`, `aria-label`, `accessibilityLabelledBy` or `aria-labelledby`. Children it cannot see statically (props, render functions, custom components) are given the benefit of the doubt. |
| [`image-label`](rules/repo/react-native/image-label.md)         | 1.1.1 | needs-review | An `Image` or `ImageBackground` marked `accessible` with no label (`accessibilityLabel`, `alt`, `aria-label`...). The question: does this image convey information?                                                                                                                        |

None of them is ever a `violation`: a label or role can still come from spread props or a wrapper component. Elements with `accessible={false}` are skipped (they are hidden from screen readers on purpose). Lint cannot see what renders, so scan the app itself too: [Native apps](native.md) checks the real accessibility tree on an emulator or device, where the same barriers show up as `native/missing-role` and `native/missing-label`. The benchmark scores these rules on `fixtures/repos/react-native-sample/` (three seeded barriers in `CartBar.tsx`, the correct pattern in `CartBarOk.tsx`).

### `testID` source mapping for app scans

An app scan does not read source by default: its findings point at elements on the screen (`id=<testID>` when the element has a `testID`, else its position in the tree). Set `native.sourceRoot` (or `--source-root <dir>`) to your React Native source folder, and Clear A11Y adds `source` (file, line and, when it can tell, the component) to every app finding whose element has a `testID` it finds in that source:

```sh
clear-a11y scan app://com.example.shop --platform android --screen myapp://cart --source-root src
```

It reads `.js`, `.jsx`, `.ts` and `.tsx` files under that folder as text (never running them) and looks for literal `testID` and `nativeID` values: `testID="cart_button"`, `testID={'cart_button'}` or a template string without `${…}`. Computed values are skipped. A `testID` set in more than one place is left out, because the finding could belong to either. Dependencies, build output, dot-folders and test files are skipped, and at most 5000 files are read. The `source.file` path is relative to the folder you gave: point it at the repository root (`--source-root .`) when you want repo-relative paths, for example for SARIF results in GitHub code scanning.

## Route titles (WCAG 2.4.2)

A single-page app loads one document, so every route has to set its own title. Two rules of our own (`packages/repo/src/static/page-title/`) read the routes and templates in source:

| Rule                                                         | WCAG  | Tier         | What it catches                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------ | ----- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`page-title/route-title-missing`](rules/repo/page-title.md) | 2.4.2 | needs-review | A Next.js App Router page with no `metadata`, `generateMetadata` or `<title>` in it or a layout above it; a Pages Router page with no `<title>` when `_app` sets none; a React Router, Angular or Vue Router route whose component, parent routes and router code set no title; a Vue Router `meta.title` that nothing copies into `document.title`; a Nuxt page, SvelteKit `+page.svelte`, React Router framework-mode or Remix route module, or TanStack Router route that nothing around it titles. |
| [`page-title/default-title`](rules/repo/page-title.md)       | 2.4.2 | likely       | An HTML template that keeps its starter's or editor's default title (`Vite App`, `Vite + React + TS`, `React App`, `Document`, an Angular CLI project's own name), in a package where no code sets another title.                                                                                                                                                                                                                                                                                      |

It is a repo-wide pass, not a lint plugin: before it reports a route it follows the route's component and everything it imports (relative imports and the `@/` and `~/` aliases), the parent routes and Next.js layouts, the router file and the files that import it, and app-wide code such as an Angular `TitleStrategy` or a Vue Router `afterEach` hook. A title can still come from code it can't follow, so every finding is `needs-review`, with the question whether the route shows a title that names it. A route whose component comes from a package or a variable is skipped. Each finding's `fix` is written for its framework, and `evidence.data` has the `route`, the `framework` and the `reason`. The benchmark scores it on `fixtures/repos/route-titles-sample/`, a monorepo with one app per router (`next-shop`, `react-shop`, `vue-shop`, `vue-admin`, `angular-shop`, `nuxt-shop`, `svelte-shop`, `remix-shop` and `tanstack-shop`). The default-title check reads the same HTML templates as the page-language check and is scored on `fixtures/repos/i18n-sample/` (`apps/vue-spa/index.html`, `apps/react-intl-app/public/index.html`).

## Runtime layer

The runtime layer picks one source of pages (`chooseRuntime`), in this order:

1. `--storybook-url <url>` / `repo.storybookUrl`: a Storybook you already run on this machine (localhost only; remote URLs are rejected, scan those as sites).
2. A built Storybook: `--storybook-static <dir>` / `repo.storybookStatic`, else a detected `storybook-static/`.
3. The dev server, **only** with `--boot` / `repo.boot: true`.
4. Nothing: the report says how to enable runtime scanning (static lint still runs).

`--boot` is ignored, with a note, when Storybook is available: stories are the better unit to test and need no repo code on the host.

### Storybook

Clear A11Y never runs `storybook build` or `storybook dev` itself. It reads the **story index** (`index.json`, Storybook 7 and 8, `v: 4`/`v: 5`; the legacy `stories.json`, `v: 3`, is also understood):

- from `storybook-static/index.json`, served on `127.0.0.1` with a random port by Clear A11Y's own static file server, or
- from `<storybook-url>/index.json` of your running Storybook.

Every entry with `type: "story"` is a page; `docs` entries (MDX and autodocs pages) are skipped. Each story opens at `iframe.html?id=<story id>&viewMode=story`, Storybook's isolated preview, and the scanner waits until the story has rendered into `#storybook-root` (or Storybook shows its error display, which is reported as an error for that story) before the engines run. States (menus, dialogs, form errors) are explored per story exactly as on a site.

| Option (`repo` section) | Flag                 | Default                      | What it does                                                                      |
| ----------------------- | -------------------- | ---------------------------- | --------------------------------------------------------------------------------- |
| `storybookStatic`       | `--storybook-static` | detected `storybook-static/` | Repo-relative folder of a built Storybook.                                        |
| `storybookUrl`          | `--storybook-url`    | none                         | A running Storybook on localhost.                                                 |
| `maxStories`            | `--max-stories`      | `50`                         | Scan at most this many stories (a notice says how many were left out).            |
| `storyFilter`           |                      | `[]`                         | Globs on story id and title: `["Components/**", "!*--playground"]`. `!` excludes. |
| `runtimeTimeoutMs`      |                      | `600000`                     | Total time budget for runtime pages; stories after it are skipped with a notice.  |
| `runtime`               |                      | `true`                       | `false` skips the runtime layer entirely.                                         |

Story findings use the story's iframe URL as `page.url`. For a built Storybook the random port is replaced with the repo-relative folder, `repo:storybook-static/iframe.html?id=components-button--icon-only&viewMode=story`, so finding ids stay stable between runs; with `--storybook-url` the real URL is kept. `page.state` is the engine state (`default`, `dialog:open#…`), as on a site.

Every story finding gets a `source`: the runtime → source mapping below when it finds the component (for example `src/components/IconButton.tsx:14`), otherwise the story itself, `{ file: <story file from importPath>, line: <line of the story's export>, component: <story title> }` with `evidence.data.sourceMatch.strategy = "story-file"`. `importPath` is relative to the Storybook project; Clear A11Y resolves it against the built Storybook's parent folder and every `.storybook/` parent and keeps the first file that exists.

Story parameters such as `parameters.a11y` are not in `index.json`, so they are not honored; use `storyFilter`. Storybook `play` functions are not run (a candidate for later: they would make good states).

### Dev server (`--boot`, opt-in)

Without Storybook, `--boot` starts the app the way a developer would and scans it like a site:

1. **Plan** (`planDevServer`, reads package.json only). The root package, or in a monorepo the first package with a script (noted in the report). The script is `repo.bootScript`, else `dev`, `start`, `serve`. The framework (`detectFramework`: Next.js, Nuxt, SvelteKit, Angular, Astro, Vue CLI, Create React App, Vite, or unknown) decides how to pass a free port: `vite --port <p> --strictPort --host 127.0.0.1`, `next dev -p <p> -H 127.0.0.1`, `ng serve --port <p> --host 127.0.0.1`, and so on. Flags are appended only when the script runs the framework's dev command directly; wrapped scripts (`concurrently`, `&&` chains) and CRA get `PORT`/`HOST` environment variables only. `BROWSER=none` and `CI=1` keep it non-interactive.
2. **Never install.** If the package has dependencies and there is no `node_modules`, the scan stops the runtime layer with a clear message: install them yourself, then scan again. Clear A11Y runs only `<package manager> run <script>`, with the package manager detected from `packageManager` or the lockfile (npm otherwise).
3. **Start and wait** (`startDevServer`). The script runs as a child process in its own process group. Readiness is the first `localhost`/`127.0.0.1` URL the server prints (color codes stripped; it wins when the server picked another port), else the port we asked for, polled until anything answers HTTP. It gives up after `repo.bootTimeoutMs` (default 120 s) or as soon as the process exits, with the last lines of its output in the message.
4. **Crawl and scan.** Same-origin crawl from the server URL, up to `crawl.maxPages` (default 20; `--max-pages`), every page through the full engine set, findings mapped to source.
5. **Always stop.** The whole process tree is killed when the scan finishes, fails or times out (SIGTERM to the process group, SIGKILL after 3 s; `taskkill /T /F` on Windows), and also if Clear A11Y itself exits or gets SIGINT/SIGTERM. Integration tests check that no process of the group survives, on success, on a boot timeout and on a crashing server.

Dev server findings keep the real URL (`http://127.0.0.1:<port>/form`); the port changes between runs, so their ids do too.

## Runtime → source mapping

`mapFindingsToSource(findings, repoPath, options)` gives runtime findings a `source` where it can be found reliably. The runner reopens each story or page once, reads the hints below for every finding's element (also for elements of other states, which usually exist hidden in the default page), and then maps. It tries, in order:

1. **Source attributes** (confidence 1.0) on the element or its nearest ancestor. Recognized:

   ```html
   <img data-clear-a11y-src="src/components/Card.tsx:12:5" ... />
   <img
     data-source-file="src/components/Card.tsx"
     data-source-line="12"
     data-source-column="5"
     ...
   />
   <img data-inspector-relative-path="src/components/Card.tsx" data-inspector-line="12" ... />
   <!-- react-dev-inspector -->
   ```

   `data-clear-a11y-src="<repo-relative path>:<line>[:<column>]"` is the Clear A11Y convention. Add it in development builds only, for example with a small Babel, SWC or Vite plugin that adds `file:line` of each JSX opening element (we don't ship one; react-dev-inspector's attributes are recognized as-is). The path may be absolute; it is made repo-relative, and paths that leave the repo or don't exist are ignored.

2. **React debug info** (development builds): React ≤ 18 `fiber._debugSource` (confidence 0.95). React 19 removed it; its `_debugStack` is parsed but only scores 0.6 because the line is from the compiled module, so it is kept as a candidate, not a location.
3. **Literal search** across source files for the element's `id` and test id (`data-testid`, `data-test`, `data-cy`, `data-qa`) — 0.9 when found in exactly one place — and its class names (0.6) and visible text (0.5). Clues that point at the same spot (same file, within three lines) reinforce each other.

`source` is only set at confidence **≥ 0.8** (configurable with `minConfidence`). Below that, the top three candidates are kept in `evidence.data.sourceCandidates` for a human; we never guess. The strategy and confidence of a match are in `evidence.data.sourceMatch`.

The page-side readers `sourceAttributesProbe` and `reactDebugSourceProbe` are exported as self-contained functions to pass to Playwright's `locator.evaluate`; `mapFindingsToSource` takes their results through `options.hints`, so `@clear-a11y/repo` never needs a browser.

### CSS rules: the stylesheet line

Some runtime findings are about a CSS rule more than an element: a focus style that removes the outline ([`keyboard/focus-not-visible`](rules/keyboard/focus-not-visible.md), [`keyboard/focus-indicator-contrast`](rules/keyboard/focus-indicator-contrast.md)), the rule that sets a low-contrast text color ([`visual/contrast-over-background`](rules/visual/contrast-over-background.md) and the other contrast rules), or a declaration that breaks reflow, resize or text spacing. Their evidence names that rule's style sheet URL and line, read from Chromium's DevTools protocol: engine-keyboard's `evidence.data.focusStyleRules[].source` (`url`, `line`) and engine-visual's `evidence.data.colorRule.sheet` and `evidence.data.cause[].sheet` (`url`, `line`; the page's own URL and document line for a `<style>` in the page). In a repo scan that runs the app (Storybook or `repo.boot`), `mapFindingsToSource` maps that URL and line to a file in the repo (`packages/repo/src/source-map/css-rules.ts`), in this order:

1. **Served file** (confidence 0.95): the dev server serves a repo file as it is. `/src/app.css` is `src/app.css`, `/theme.css` is `public/theme.css`, and `/` is `index.html` for a `<style>` in the page. It counts only when the rule's line and the lines just above and below read the same in what the server sent and in the repo file, and the line has more than a brace on it.
2. **Source map** (confidence 0.9): the served style sheet ends with a `/*# sourceMappingURL=… */` comment. The map is read from the same server, or from the comment itself when it is a `data:` URL, and the rule's line is looked up in its `mappings`. Sources written as `webpack://<name>/./src/app.scss`, `file:///…`, Vite's `/@fs/…`, absolute paths inside the repo, server paths and paths relative to the map are understood. The map only has lines here, not columns, so a generated line whose mappings point into two files, or over more than 10 original lines (minified CSS), gives no location. Index maps (`sections`) aren't read.

CSS that a script adds to the page while it runs has no file of its own to read: Chromium reports it under the page's URL, so it usually gets no location. That is how Vite's dev server loads CSS imported from JavaScript. Style sheets loaded with `<link>` (a built Storybook, a static site, or webpack with `mini-css-extract-plugin`) and their source maps can be mapped.

A found rule is stored as `evidence.data.cssSource` (`file`, `line`, and `via`: `"served-file"` or `"source-map"`), whatever else the finding has. When the element itself can't be located (no attribute, no React debug info, no search match at 0.8 or more), that stylesheet line becomes the finding's `source`, with `evidence.data.sourceMatch.strategy` `"css-rule"`: for these findings it is where the fix goes. An element location found at 0.8 or more, or a `source` the finding already had, is never replaced; the stylesheet line is still in `cssSource`. `minConfidence` applies to the stylesheet line too.

Style sheets and maps are untrusted input. Only URLs on this machine (`localhost`, `127.0.0.0/8`, `[::1]`) and on the scanned page's own origin are fetched; redirects aren't followed; a style sheet is read up to 5 MB and a map up to 10 MB, with a 5 second limit per request and at most 40 requests per page; nothing is parsed with a backtracking regex. Every path must stay inside the repo and name a file that exists, and files under `node_modules` are left out because they are not where you'd make the fix. A rule that can't be proven this way gets no `cssSource`: we never guess. Pass `css: false` to `mapFindingsToSource` to turn this off, or `css: { fetch }` to give it your own `fetch`.

### Design tokens: the token behind a failing color

When a contrast finding's failing color comes from a design token, fixing one element misses every other element that uses the token. In a repo scan that runs the app, `mapFindingsToSource` names the token, so you fix it once (`packages/repo/src/source-map/design-tokens.ts`, #188, #562). It applies to [`static/color-contrast`](rules/static/color-contrast.md) and to engine-visual's contrast rules ([`visual/contrast-over-background`](rules/visual/contrast-over-background.md), [`visual/placeholder-contrast`](rules/visual/placeholder-contrast.md), [`visual/generated-text-contrast`](rules/visual/generated-text-contrast.md), [`visual/symbol-contrast`](rules/visual/symbol-contrast.md), [`visual/hover-focus-text-contrast`](rules/visual/hover-focus-text-contrast.md) and [`visual/non-text-contrast`](rules/visual/non-text-contrast.md)).

Token definitions are read from the repo's files (`node_modules`, build output and dot folders are skipped):

- **CSS custom properties** in `.css`, `.scss`, `.sass`, `.less` and `.pcss` files, in Tailwind v4's `@theme` block, and in the `<style>` blocks of `.vue`, `.svelte`, `.astro` and `.html` files: `--color-text-muted: #777;`.
- **Sass variables** in `.scss` and `.sass` files and Sass style blocks: `$text-muted: #777;`.
- **W3C Design Tokens files**: `tokens.json`, `*.tokens.json`, `*.tokens`, or any `.json` file under a `tokens` or `design-tokens` folder. Color tokens (`$type: "color"`, on the token or inherited from its group) are named by their path, such as `color.text.muted`. Values can be hex or CSS color strings, aliases (`{color.gray.500}`), or the newer color object (`hex`, or `srgb` `components`). The older Style Dictionary form with `value` instead of `$value` is read too.

Aliases are followed (`--color-caption: var(--gray-500)`, `$border: $text-muted`, `{color.gray.500}`), including a `var()` fallback. Colors are compared exactly: hex, `rgb()`, `hsl()`, `oklch()`, `oklab()` and `color(srgb …)` values are converted to 8 bits per channel plus alpha on both sides, and a token matches only when all four are the same. Keywords (`gray`), `color-mix()` and other color spaces aren't compared. The failing color is the one the finding measured: engine-visual's computed `evidence.data.color`, or the foreground color in axe's message (the background color when the suggested color is for the background).

The token is chosen in this order:

1. **The rule references the token.** When engine-visual read the CSS rule that sets the color and its value is `var(--name)` (`evidence.data.colorRule.value`), that token is named: its definitions that have the failing color, or all of them when none does (a theme defined somewhere else). When the repo doesn't define `--name` (it comes from a package), no token is named: another token with the same value would be the wrong one. A field boundary finding names only the declaration (`border-color: var(--name)`), so it gets the token without a color.
2. **The value matches.** Otherwise every token with the same color is listed: aliases first (the semantic names, such as `--color-caption: var(--gray-500)`), then by file and line. At most five are listed, and `total` says how many there are. A value match doesn't prove the element uses the token, and the fix says so.

The result is stored as `evidence.data.designTokens`: `color` (`#rrggbb`, absent when only the declaration is known), `part` (`text`, `background`, `border` or `placeholder`), `match` (`reference` or `value`), `tokens` (`name`, `file`, `line`, `value`, `format`: `css`, `scss` or `json`, and `via`, the aliases its value goes through) and `total`. A sentence is added to the finding's fix, with the suggested passing color when the finding has one for the same part:

> The text color #777777 comes from the design token `--color-text-muted` in src/styles/tokens.css:10; the suggested passing color is #767676. Change the token, not this one element, if it is meant for this use: every element that uses it gets the fix.

> The text color #777777 is the value of 7 design tokens (the first 5 are listed): `$border-soft` in src/styles/_legacy.scss:4 (an alias of `$text-faint`), … If this element's color comes from one of them, change that token, not this one element: every element that uses it gets the fix.

Tiers, finding ids, messages and matching don't change. No token is named when nothing matches: we never guess. Tailwind v3's JavaScript `tailwind.config.js` theme isn't read (that needs running or fully parsing the config); Tailwind v4 keeps its theme in CSS, which is read. Token files are untrusted input: a repo is read once per scan, at most 5,000 files of up to 512 KB and 20,000 definitions, and nothing is parsed with a backtracking regex. Pass `designTokens: false` to `mapFindingsToSource` to turn it off, or a loader from `createDesignTokenLoader(repoPath)` to share one read across calls (the runner does this for a whole repo scan). The sample repo `fixtures/repos/design-tokens-sample` has a token of each kind, starting with [`src/styles/tokens.css`](../fixtures/repos/design-tokens-sample/src/styles/tokens.css).

### Changes of context: the handler line

For a change of context, the element's line is not where the fix goes: the fix is in the handler that loads the page, opens the window or submits the form. When a runtime [`keyboard/context-change-on-focus`](rules/keyboard/context-change-on-focus.md) or [`states/context-change-on-input`](rules/states/context-change-on-input.md) finding and the repo rule [`repo/context-change/on-focus` or `on-input`](rules/repo/context-change.md) point at the same element, `linkHandlerSources` (in `@clear-a11y/repo`, run by `scanRepo` after the mapping above) makes them one finding:

- The runtime finding keeps its id, rule id, engine, tier, message and fix: it is the proof. Its `source` becomes the handler's file and line, for example the `router.push()` call inside the `go` function that `onChange={go}` names, or the Angular component method a `templateUrl` template calls. The element's own location moves to `evidence.data.elementSource`.
- `evidence.data.handler` holds the handler's `file`, `line`, `change` and `code`, the repo rule id and the element's location in source (`element`). `evidence.data.alsoReportedBy` lists the repo rule, and `evidence.data.sourceMatch.strategy` is `"handler"`.
- The repo finding is dropped, as [ADR 0005](adr/0005-overlapping-rules.md) does for overlapping rules, so you see one finding with proof and a source line, not a question plus a separate finding. No tier is raised. Its id is kept in `evidence.data.foldedIds`, so a retest or a run diff against an earlier report that still listed the repo finding (for example one made without the runtime layer) shows it as still open, held by the runtime finding, never as fixed.

"The same element" means, in this order: the runtime element maps to the line the repo rule reported the element at (from its `source` or one of its `sourceCandidates`); or it maps to a line up to 15 lines below (an attribute line of a multi-line opening tag) and the nearest repo element above has the same `id`, test id or a class; or exactly one repo finding of the pair has the element's `id` or test id. Two repo elements that fit equally well give no link. A handler in the template expression itself (`(change)="f.submit()"`) has no line of its own, so the element's line is used. Handlers are followed as the repo rules follow them: into the file's own functions (three calls deep) and into functions imported from the repo's own modules by a relative path, one module deep (plus one re-export through a barrel file), in which case the handler's `file` is that module. A handler imported from a package or through a path alias isn't followed, so the runtime finding keeps the element's line and the repo rule has nothing to report for it.

## Security model

Repo content is untrusted data. In the static layer, Clear A11Y **never runs code or configuration from the scanned repo**:

- Files are read as text and linted in memory with ESLint's `Linter` class and a configuration built in our code. No `eslint.config.*`, `.eslintrc*`, `package.json#eslintConfig`, `tsconfig.json` or `.eslintignore` from the repo is read. The sample repo in `fixtures/repos/react-sample` contains an `eslint.config.js` that throws if executed, and a test proves it never is.
- Inline lint comments (`/* eslint ... */`, `eslint-disable`) are ignored, so a repo cannot switch rules off or hide a barrier from an audit.
- All parsers and plugins come from Clear A11Y's own dependencies; the TypeScript parser runs without `project`, so no type information or repo tsconfig is needed.
- Scripts (`postinstall`, build, dev server) are never run, and `node_modules` is never read, with one opt-in exception: `--trust-repo-plugins` loads the Angular template plugin from the repo's `node_modules`.
- Symbolic links are not followed (they could point outside the repo), `include` paths must stay inside the repo, and file count and size are capped.

### Runtime layer: when repo code runs

| Mode                                  | Repo code that runs                                                                                                    | Where                                                          | Default          |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ---------------- |
| Static lint                           | none                                                                                                                   | -                                                              | on               |
| Built Storybook (`storybook-static/`) | the built Storybook's own JavaScript (the components, as bundled by your build)                                        | inside the headless browser's sandbox, served from `127.0.0.1` | on when present  |
| `--storybook-url`                     | none started by us; we only read your running Storybook                                                                | your Storybook process, browser sandbox                        | off              |
| `--boot`                              | the repo's dev script and everything it loads (bundler config, plugins, server code), **with your user's permissions** | a child process on this machine                                | **off (opt-in)** |

- A built Storybook is static files: we serve them from our own server (requests can't leave the folder) and the browser runs their JavaScript like any website you scan. Nothing from the repo runs in Node, and `.storybook/main.*` is never loaded (the fixture's `main.ts` throws if it is).
- `--boot` executes the repo on the host. Use it only for repos you trust, or inside a container or VM. That is why it is never automatic, why `--boot` is ignored when a Storybook is available, and why the CLI help says so. Clear A11Y never runs `install`, `postinstall`, `build` or any script other than the one dev script, and it binds the server to `127.0.0.1`.
- Storybook URLs must be localhost; we only fetch `index.json` and the story iframes from it.

Running untrusted repos in a sandbox (Docker or similar) is a possible follow-up, not part of this release.

## Change sets (pull requests)

The GitHub Action ([`docs/github-action.md`](github-action.md)) scans only what a pull request changed, with the same building blocks:

1. `changedFilesFromGit` lists the changed files (`git diff --name-only base...head`), and `targetsForChanges` (pure) turns them into routes, stories and source files. A story matches when its story file changed, when Storybook recorded the changed file as its component, or when it sits next to the changed component with the same base name.
2. Routes are scanned as site pages. Stories and changed source files go through one `scanRepo` call from `@clear-a11y/runner`: `repo.include` is the shallowest folders holding the changed files, `repo.storyFilter` the matched story ids and `repo.maxStories` what is left of the page budget. Story findings therefore get the same runtime → source mapping as a full repo scan.
3. `limitResultToFiles(result, changedFiles, { keepUrl })` keeps lint findings in the changed files and everything on the scanned story pages; repo-wide coverage notices are kept. `mergeScanResults` combines pages, stories and lint into one `ScanResult`.

## Watch mode (`clear-a11y watch`)

Watch mode is the change-set idea run continuously on a developer's machine. It watches the detected source folders (or `--watch`) with `fs.watch`, debounces a burst of saves, maps the changed files to routes with `targetsForChanges` (the route map, Next.js conventions, else the fallback routes) and re-scans only those routes on a loopback dev server with one long-lived browser. Results are compared per route with `diffScans`, so a re-scan of `/checkout` never reports findings of `/` as fixed. Every route the configuration names is scanned once at the start to give later runs a baseline. The orchestration is `watchRepo` in `@clear-a11y/runner`; the CLI only renders its events. See [ADR 0007](adr/0007-watch-mode.md).

## Extension points

- `@clear-a11y/runner` exports `scanRepo(options)` (static + runtime) returning `{ result, detection, notices, runtime }`; `@clear-a11y/repo` keeps the static-only `scanRepo` and the browser-free building blocks: `parseStoryIndex`, `selectStories`, `storyIframeUrl`, `chooseRuntime`, `detectFramework`, `buildDevCommand`, `planDevServer`, `startDevServer`, `killTree`.
- `detectRepo`, `listSourceFiles`, `lintRepo`, `toFindings` and the mapping helpers are exported separately.
- New lint plugins: add a config builder in `src/static/eslint-config.ts`, rules to `RULE_MAP` (the completeness test lists anything missing), and a fixture repo under `fixtures/repos/` with `expected.json`.
- New dev-server frameworks: a case in `detectFramework`, `portArgs` and `DEV_COMMANDS` (`src/runtime/frameworks.ts`), plus a `fixtures/repos/framework-manifests/<name>/package.json` row in the table test.

## Benchmark

`pnpm nx run bench:run` runs the full repo scan (static + Storybook stories; never `--boot`) on every `fixtures/repos/<name>` with an `expected.json` and scores it. There are two kinds of expected issues:

- **source issues** (`file`, `line`): a finding matches when it is in the same file, within ±2 lines, and shares a WCAG SC;
- **story issues** (`story`, `selector`): a finding matches when it is on that story (`iframe.html?id=<story>`), its selector matches (`|` separates alternatives, as for sites) and it shares a WCAG SC.

Any finding in a `correctFiles` file (static findings) or on a `correctStories` story (runtime findings, wherever they map) is noise. The repo table (recall, recall by layer, precision of `violation`, noise) is printed below the site numbers in `bench-results/latest.md` and does not change them.

```json
{
  "repo": "react-sample",
  "title": "React + TypeScript shop with seeded source-level barriers",
  "correctFiles": ["src/components/ProductCardOk.tsx"],
  "issues": [
    {
      "id": "react-sample#product-image-no-alt",
      "file": "src/components/ProductCard.tsx",
      "line": 14,
      "rule": "jsx-a11y/alt-text",
      "wcag": ["1.1.1"],
      "layer": "repo",
      "description": "Product image has no alt attribute."
    }
  ]
}
```

```json
{
  "repo": "storybook-sample",
  "correctStories": ["components-button--primary"],
  "issues": [
    {
      "id": "storybook-sample#icon-button-no-name",
      "story": "components-button--icon-only",
      "selector": "#close-button | .icon-button",
      "wcag": ["4.1.2"],
      "layer": "static",
      "description": "The icon-only close button has no accessible name."
    }
  ]
}
```

`fixtures/repos/storybook-sample/storybook-static/` is a hand-written, format-compatible stand-in for `storybook build` output (an `index.json` with `v: 5` entries and an `iframe.html` that renders each story from plain JavaScript by its `id`), so the benchmark and tests stay offline and need no Storybook install. See `fixtures/README.md`.
