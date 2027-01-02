---
title: Paste blocked on password and code fields in source (3.3.8)
engine: repo-eslint
wcag: [3.3.8]
---

# Paste blocked on password and code fields in source (3.3.8)

**Rule:** `repo/auth-paste/paste-blocked` (`likely`) · **WCAG:** 3.3.8 · **Engine:** `repo-eslint` (repo scans of React, Preact and Vue components)

## What it catches

A password field or one-time code field in your components whose paste handler cancels the paste (failure F109), found in source with exact file and line.

A field counts as a password or code field when it is an `<input>` (or a library field component named exactly `Input`, `TextField` or `Field`, such as `<Form.Input>`) and:

- its `type` is `password`, written out or as one side of a show/hide toggle (`type={show ? 'text' : 'password'}`);
- its `autocomplete` has `current-password`, `new-password` or `one-time-code`; or
- the words of its `name`, `id`, `placeholder`, `aria-label` or `label` prop say so: password, passwd, pwd, passcode, OTP, TOTP, MFA or 2FA, or "code" together with a word such as verification, verify, auth, authentication, SMS, login, sign-in, one-time, confirmation or access. camelCase, kebab-case and snake_case names are split into words (`otpCode`, `sms-code`, `auth_code`).

Payment card fields are left out (an `autocomplete` token starting with `cc-`, or the words card, CVC, CVV or CSC), and so is a field that only says "security code": a card's security code is not a sign-in step.

A paste handler cancels the paste when:

- in JSX, `onPaste` or `onPasteCapture` runs code that calls `preventDefault()` on the event;
- in Vue, `@paste` or `v-on:paste` has the `.prevent` modifier (with or without a handler), or its code calls `$event.preventDefault()` or is the statement `return false`.

The rule follows the handler into the file's own functions, up to three calls deep: an arrow function or function bound directly, a named function (`onPaste={blockPaste}`), a `useCallback`, a Vue method or a `<script setup>` function. The finding is reported at the field's opening tag; `evidence.data` has `field` (`password` or `one-time-code`), `handler` (the code that cancels the paste, such as `e.preventDefault()` or `@paste.prevent`) and `handlerLine`.

What source can't show is skipped rather than guessed:

- a handler that reads what was pasted (`event.clipboardData`, `getData()` or `navigator.clipboard`): a split code box that cancels the browser's paste to spread the pasted code over its boxes is the correct pattern;
- handlers passed in from outside (`onPaste={props.onPaste}`) or imported from another module, and handlers that pass the event on to such a function: the code that runs is somewhere else;
- a paste handler on a wrapping element (a `<div onPaste>` around the field) rather than on the field itself;
- a repo's own field components (`<PasswordInput>`): what they render isn't in the file;
- Angular templates: their handlers are in the component class, in another file.

## Who it affects

People who use a password manager, or who copy a code from a text message, an email or an authenticator app. Many of them have memory, dyslexia, dyscalculia or motor disabilities: they can't reliably remember a password or copy a code character by character. Blocking paste turns signing in into a memory and transcription test, which 3.3.8 doesn't allow unless another way to sign in is offered.

## Why it is `likely`

3.3.8 is met when the page offers another way to sign in that needs no such test (a passkey, a link sent by email, a sign-in with another provider), and source can't see the whole page. Code alone also can't prove the handler runs. The rule is never `violation`.

On a running page, engine-at pastes into each password and code field and checks whether the paste is cancelled ([`at/auth-paste-blocked`](../at/auth-paste-blocked.md)). The repo rule adds the file and line before the page is built.

## How to fix

Remove the code that cancels paste, and give the field the right `autocomplete` token:

```tsx
<label htmlFor="password">Password</label>
<input id="password" type="password" name="password" autoComplete="current-password" />
```

If the paste handler exists to fill split code boxes, read the pasted text and put it in the boxes instead of dropping it:

```tsx
function fillBoxes(event: ClipboardEvent<HTMLInputElement>) {
  event.preventDefault();
  const pasted = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
  setDigits([0, 1, 2, 3, 4, 5].map((i) => pasted.charAt(i)));
}
```

In Vue, drop `.prevent` from `@paste`, or read `event.clipboardData.getData('text')` in the handler. Each finding's `fix` names the code to remove.

## Examples

- Barriers: [`fixtures/repos/react-sample/src/components/SignInForm.tsx`](../../../fixtures/repos/react-sample/src/components/SignInForm.tsx) (a password field with an inline `preventDefault()` and a code field with a named `blockPaste` handler), [`fixtures/repos/vue-sample/src/components/CodeForm.vue`](../../../fixtures/repos/vue-sample/src/components/CodeForm.vue) (a code field with `@paste.prevent`)
- Correct patterns: [`fixtures/repos/react-sample/src/components/SignInFormOk.tsx`](../../../fixtures/repos/react-sample/src/components/SignInFormOk.tsx) (a password field that accepts paste, and split code boxes that spread the pasted code), [`fixtures/repos/vue-sample/src/components/CodeFormOk.vue`](../../../fixtures/repos/vue-sample/src/components/CodeFormOk.vue) (a code field that cleans up the pasted code)

References: [Understanding 3.3.8 Accessible Authentication (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html), [F109: preventing password or code re-entry in the same format](https://www.w3.org/WAI/WCAG22/Techniques/failures/F109). How the repo layer works and its limits: [Repo scanning](../../repo-scanning.md).
