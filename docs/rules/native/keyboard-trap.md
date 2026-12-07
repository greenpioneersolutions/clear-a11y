---
id: native/keyboard-trap
title: Keyboard focus stuck on one control
engine: engine-native
wcag: [2.1.2]
tier: likely
---

# Keyboard focus stuck on one control

**Rule:** `native/keyboard-trap` · **WCAG:** 2.1.2 · **Tier:** `likely` · **Engine:** `engine-native` (Android, opt-in with `native.keyboard`)

## What it catches

Pressing Tab on a hardware keyboard leaves focus on the same control five times in a row, while the screen has other controls to move to. Common causes: a key handler that swallows Tab, or code that calls `requestFocus()` (or `.focus()` on a ref) again whenever the control loses focus.

## Who it affects

Keyboard and switch users are stuck on one control. They cannot reach the rest of the screen, and often have to close the app to get out.

## Tier

`likely`: [2.1.2 No Keyboard Trap](https://www.w3.org/WAI/WCAG22/Understanding/no-keyboard-trap.html) requires that focus can always be moved away with the keyboard. The walk only presses Tab; if the control documents another way out (Escape, arrow keys), it is not a trap, so a person confirms.

## How to fix

Let Tab move focus on. In React Native, don't pull focus back in `onBlur`:

```tsx
// Fails: focus is forced back every time it leaves.
<TextInput ref={ref} onBlur={() => ref.current?.focus()} />

// Passes: focus moves on when the user presses Tab.
<TextInput ref={ref} onBlur={validate} />
```

Native Android: don't return `true` from `onKeyDown` or `dispatchKeyEvent` for `KEYCODE_TAB` unless you move focus yourself, and don't call `requestFocus()` in an `OnFocusChangeListener` when focus is lost. In Jetpack Compose, don't consume `Key.Tab` in `Modifier.onKeyEvent`.

## How it's detected

During the keyboard walk (see [`native/keyboard-unreachable`](keyboard-unreachable.md)), the rule counts consecutive stops on the same element (same id, and the same tree path or bounds within 2pt). At 5 in a row it reports that element once, with confidence 0.85, unless it is the screen's only control: then there is nowhere else for focus to go.

## Limitations

- Android only.
- Only Tab is pressed. A component that traps Tab but offers Escape or arrow keys as a documented exit is reported; mark it as a false positive.
- A loop between two or more controls (Tab goes A, B, A, B...) is not counted as a trap by this rule.

## Examples

- Barrier: the fixture app has no seeded trap; the unit tests in [`packages/engines/native/src/rules/keyboard.test.ts`](../../../packages/engines/native/src/rules/keyboard.test.ts) cover 4 and 5 presses in a row.
- Correct pattern: the fixture app's `ok-keyboard` screen (`clearfixture://screen/ok-keyboard`): Tab moves through every control and wraps to the first. Expected findings: [`fixtures/expected-native/ok-keyboard.json`](../../../fixtures/expected-native/ok-keyboard.json)
