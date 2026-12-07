---
id: native/keyboard-unreachable
title: Control not reachable with a keyboard
engine: engine-native
wcag: [2.1.1]
tier: likely
---

# Control not reachable with a keyboard

**Rule:** `native/keyboard-unreachable` · **WCAG:** 2.1.1 · **Tier:** `likely` · **Engine:** `engine-native` (Android, opt-in with `native.keyboard`)

## What it catches

A button, link, switch or other control on an Android screen never receives focus when you press Tab on a hardware keyboard. The usual cause in React Native is `focusable={false}` on a `Pressable` or `Touchable`; on Android views, `android:focusable="false"` on a clickable view.

When nothing on the screen receives keyboard focus at all, the rule reports the whole screen once instead of every control.

## Who it affects

People who use a hardware keyboard, a switch device or other keyboard-like input (Android Switch Access sends key events) cannot reach the control, so they cannot use what it does. That includes people with tremors or limited hand movement who find touch hard.

## Tier

`likely`: [2.1.1 Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html) requires every function to work from a keyboard. The walk presses real keys, but a control can still be reachable another way (arrow keys inside a list, a keyboard shortcut), so a person should confirm before it blocks a release.

## How to fix

Keep controls focusable. In React Native, remove `focusable={false}` from anything people need to press:

```tsx
// Fails: Tab skips this button.
<Pressable focusable={false} onPress={addToCart} accessibilityRole="button" accessibilityLabel="Add to cart">
  <CartIcon />
</Pressable>

// Passes: Pressable is focusable by default on Android.
<Pressable onPress={addToCart} accessibilityRole="button" accessibilityLabel="Add to cart">
  <CartIcon />
</Pressable>
```

Native Android: keep `android:focusable="true"` (the default for `Button`) on clickable views, and for custom views call `setFocusable(true)`. In Jetpack Compose, `Modifier.clickable` is focusable; don't add `Modifier.focusProperties { canFocus = false }` to a control.

## How it's detected

With `native.keyboard` on, the scan connects a hardware keyboard to the Android emulator or device and presses Tab up to `native.maxTabStops` times (default 60), recording the focused element after each press. The walk ends early when focus comes back to the first stop: a full cycle. It also ends when focus stays on one control, or on nothing, for 6 presses in a row. A control that already has focus when the screen opens is recorded as stop 0. Stops are matched to the screen's default snapshot by developer id (`testID`), then tree path, then bounds within 2pt.

- No stop had a focused element, and the screen has controls: one screen-level finding (confidence 0.7).
- The walk completed a full cycle: every accessible, actionable, visible and enabled control that was never focused gets a finding (confidence 0.8). Focus on a focusable child inside a clickable row counts as reaching the row.

## Limitations

- Android only: iOS keyboard walks are not captured.
- A walk that hits the press limit, or ends because focus stopped moving, before cycling proves nothing about the controls it didn't reach, so nothing is reported for them. Raise `native.maxTabStops` on long screens.
- Controls reachable only with arrow keys (inside a list or grid) are reported; mark those as false positives.

## Examples

- Barrier: the fixture app's `keyboard` screen (`clearfixture://screen/keyboard`): a `Pressable` with `focusable={false}` (`testID="unreachable_button"`).
- Correct pattern: the fixture app's `ok-keyboard` screen (`clearfixture://screen/ok-keyboard`): every control focusable. Expected findings: [`fixtures/expected-native/ok-keyboard.json`](../../../fixtures/expected-native/ok-keyboard.json)
