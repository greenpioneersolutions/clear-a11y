---
title: Changes of context in source (3.2.1, 3.2.2)
engine: repo-eslint
wcag: [3.2.1, 3.2.2]
---

# Changes of context in source (3.2.1, 3.2.2)

**Rules:** `repo/context-change/on-input` (`needs-review`), `repo/context-change/on-focus` (`likely`) · **WCAG:** 3.2.2, 3.2.1 · **Engine:** `repo-eslint` (repo scans of React, Preact, Vue and Angular components)

## What it catches

Event handlers in your components that take people somewhere they didn't ask to go, found in source with exact file and line:

- **`on-input`** (3.2.2 On Input): a `<select>`, checkbox or radio button whose change handler (`onChange` or `onInput` in JSX, `@change` or `@input` in Vue, `(change)`, `(input)` or `(ngModelChange)` in Angular) loads another page, opens a window or submits the form. This is the classic "jump menu" (failure F36 for auto-submitting forms, F37 for radio buttons and checkboxes that open a window). Angular Material's `mat-select` (`(selectionChange)`), `mat-checkbox` and `mat-radio-group` count as the same controls.
- **`on-focus`** (3.2.1 On Focus): any element whose focus handler (`onFocus` or `onFocusCapture`, `@focus` or `@focusin`, Angular `(focus)` or `(focusin)`) does one of those things.

The rules follow the handler into the file's own functions, up to three calls deep: a function or arrow function bound directly, a named function (`onChange={goToStore}`), a `useCallback`, a Vue method (`methods: { openCategory() {} }`), a `<script setup>` function or an Angular component method (`(change)="goToStore($event.target.value)"` calling `this.router.navigate()`). They also follow a handler imported from the repo's own code by a relative path (`import { goToRegion } from '../lib/region'`, a named or default import), resolved the way a bundler does (`.ts`, `.tsx`, `.js`, `.jsx`, then an `index` file), and one re-export further when that file is a barrel (`export { goToRegion } from './go-to-region'` or `export * from './go-to-region'`). The imported file is read as text, never run, and only when it is inside the scanned repo (symlinks included) and outside `node_modules`; at most 16 modules are read for one component, and the imported function's own imports are not followed. What counts as a change of context:

- loading a page: `router.push()`, `router.replace()`, `router.navigate()` and `navigateByUrl()` (React Router, Next.js, Vue Router, Angular's `Router`), `this.$router.push()`, React Router's `navigate()`, Nuxt's `navigateTo()`, `history.push()`, `location.assign()`, `location.replace()`, `location.reload()`, and assigning `window.location`, `location.href`, `location.pathname` or `location.search`;
- opening a window: `window.open()`;
- submitting a form: `form.submit()` and `form.requestSubmit()`.

What source can't show is skipped rather than guessed:

- handlers passed in from outside (`onChange={props.onChange}`): the code that runs is in another component;
- handlers imported from a package, through a path alias (`@/lib/nav`) or a namespace import (`import * as nav`), and functions more than one module away: the rules don't guess how the project resolves them;
- a router call that only changes the query or hash (`router.replace({ query: { sort } })`): the page stays, and a filter that keeps the URL in step is a change of content, not of context;
- `history.pushState()` and `replaceState()`, and changing `location.hash`, for the same reason;
- moving focus with `.focus()` (a focus trap's sentinel does this on purpose);
- text fields, buttons and links: a button or link that navigates when activated is what people expect;
- an Angular handler that emits an output (`(change)="picked.emit($event)"`): the code that runs is in the parent component.

### Angular

An Angular handler is a call into the component class, which lives in another file than a `templateUrl` template, so a lint rule on the template alone can't read it. A repo-wide pass reads each `@Component` class with the TypeScript parser, finds its template (`templateUrl`, or an inline `template`, reported at its line in the `.ts` file), scans the template's start tags by hand and follows each handler into the class's methods. It needs no Angular packages, so it runs without `--trust-repo-plugins`. Handlers that call into an injected service are followed only as far as the class: `this.stores.open(id)` is skipped unless the call itself is a router, `location`, `window.open()` or `form.submit()` call.

## Why the tiers differ

3.2.2 allows a change of context on input when people are told about it before they use the control (technique G13), for example "Choosing a store opens its page" in the label. Source can't tell a warning from other text, so `on-input` is a `needs-review` question: does text before the control, or its label, say what changing it does? 3.2.1 has no such exception, and the handler is attached to focus itself, so `on-focus` is `likely`. Neither is `violation`: code alone can't prove the handler runs (a wrapper may stop it, or the element may never be focusable).

On a running page, engine-states changes the controls it finds ([`states/context-change-on-input`](../states/context-change-on-input.md)) and engine-keyboard records what each Tab press does ([`keyboard/context-change-on-focus`](../keyboard/context-change-on-focus.md)). The repo rules add the file and line, before the page is built. When a repo scan also runs the app (its Storybook, or the dev server with `--boot`) and a runtime finding is on the same element, the two become one finding: the runtime one, which proves the change, with the handler's line as its `source`. Each finding's `evidence.data.handlerLine` (and `handlerFile`, when that code is in another file: an Angular `templateUrl` whose method is in the component class, or a module the handler was imported from) is where that line comes from. See [Repo scanning](../../repo-scanning.md#changes-of-context-the-handler-line).

## Who it affects

Keyboard and screen reader users explore a page by moving focus and by trying the values of a control, usually with the arrow keys, which change a select's value one option at a time. When moving focus or the first arrow press loads a page, they lose their place, and they may never reach the option or the content they wanted. People with cognitive disabilities may not understand why the page changed.

## How to fix

Let people choose first and act on a button. Keep the change handler to updating state, and load the page from a "Go" or submit button next to the control:

```tsx
const [store, setStore] = useState('london');
return (
  <form
    onSubmit={(event) => {
      event.preventDefault();
      navigate(`/stores/${store}`);
    }}
  >
    <label>
      Visit a store
      <select value={store} onChange={(event) => setStore(event.target.value)}>
        …
      </select>
    </label>
    <button type="submit">Go to store</button>
  </form>
);
```

The same in Vue: `<select v-model="category">`, and a `<button @click="openCategory">` whose method calls the router. In Angular, keep `(change)` to updating a property and navigate from `(submit)` on the form or `(click)` on a button:

```html
<form (submit)="go($event)">
  <label for="store-pick">Visit a store</label>
  <select id="store-pick" (change)="remember($any($event.target).value)">
    …
  </select>
  <button type="submit">Go to store</button>
</form>
```

If the control must act on change, say so in text before it. Never change the context on focus: move the action into a click handler on a link or button. Each finding's `fix` names the call to move, and `evidence.data` has `change` (`navigation`, `new-window` or `submit`) and `code` (the call as written).

## Examples

- Barriers: [`fixtures/repos/context-images-sample/apps/react-store/src/components/StoreJump.tsx`](../../../fixtures/repos/context-images-sample/apps/react-store/src/components/StoreJump.tsx) (a jump menu), [`StockFilter.tsx`](../../../fixtures/repos/context-images-sample/apps/react-store/src/components/StockFilter.tsx) (a checkbox that submits its form), [`HelpLink.tsx`](../../../fixtures/repos/context-images-sample/apps/react-store/src/components/HelpLink.tsx) (a window opened on focus), [`SortJump.vue`](../../../fixtures/repos/context-images-sample/apps/vue-store/src/components/SortJump.vue) (a Vue method that calls `this.$router.push()`), [`store-jump.component.html`](../../../fixtures/repos/context-images-sample/apps/angular-store/src/app/store-jump/store-jump.component.html) (an Angular `(change)` whose method calls `this.router.navigate()`), [`size-help.component.ts`](../../../fixtures/repos/context-images-sample/apps/angular-store/src/app/size-help/size-help.component.ts) (an inline template's `(focus)` that opens a window)
- Correct patterns: [`StoreJumpOk.tsx`](../../../fixtures/repos/context-images-sample/apps/react-store/src/components/StoreJumpOk.tsx), [`StockFilterOk.tsx`](../../../fixtures/repos/context-images-sample/apps/react-store/src/components/StockFilterOk.tsx), [`HelpLinkOk.tsx`](../../../fixtures/repos/context-images-sample/apps/react-store/src/components/HelpLinkOk.tsx), [`SortJumpOk.vue`](../../../fixtures/repos/context-images-sample/apps/vue-store/src/components/SortJumpOk.vue), [`store-jump-ok.component.html`](../../../fixtures/repos/context-images-sample/apps/angular-store/src/app/store-jump-ok/store-jump-ok.component.html)

References: [Understanding 3.2.1 On Focus](https://www.w3.org/WAI/WCAG22/Understanding/on-focus.html), [Understanding 3.2.2 On Input](https://www.w3.org/WAI/WCAG22/Understanding/on-input.html). How the repo layer works and its limits: [Repo scanning](../../repo-scanning.md).
