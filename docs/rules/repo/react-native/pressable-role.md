---
id: repo/react-native/pressable-role
title: Pressable without an accessibility role
engine: repo-eslint
wcag: [4.1.2]
---

# Pressable without an accessibility role

**Rule:** `repo/react-native/pressable-role` · **WCAG:** 4.1.2 · **Tier:** `likely` · **Engine:** `repo-eslint` (repo scans of React Native apps)

## What it catches

A `Pressable`, `TouchableOpacity`, `TouchableHighlight`, `TouchableWithoutFeedback` or `TouchableNativeFeedback` that has an `onPress` handler but no `accessibilityRole` (or `role`) prop. React Native gives these components no role by default, so VoiceOver and TalkBack read the text inside without saying it is a button.

The rule runs when the repo (or one of its workspace packages) depends on `react-native`. It is not reported for elements without `onPress`, for elements with `accessible={false}` (hidden from screen readers, which is a different problem), or when the role is an expression such as `accessibilityRole={role}`, because lint can't see its value.

## Who it affects

Screen reader users hear "Continue" but not "button", so they can't tell a control from plain text and may never try to activate it. Switch Access and Full Keyboard Access users get the same missing information.

## Tier

`likely`: lint reads the source, not what renders. A role can still arrive through spread props (`{...props}`), so a person should confirm. A native app scan reads the real accessibility tree and reports the same barrier as `native/missing-role`. Mapped to [4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html).

## How to fix

Give every pressable element the role that matches what it does: `button` for actions, `link` for opening a web page or another app, or `checkbox`, `switch`, `tab` and so on for those widgets.

```tsx
<Pressable accessibilityRole="button" onPress={checkout}>
  <Text>Continue</Text>
</Pressable>
```

`role="button"` (React Native 0.71 and later) works the same way. React Native's own `Button` component already has the role.

Native notes: on Android, use a `Button`, or in Jetpack Compose add `Modifier.semantics { role = Role.Button }` to a clickable element. On iOS, set `accessibilityTraits = .button` in UIKit or use `.accessibilityAddTraits(.isButton)` in SwiftUI.

## Examples

Failing:

```tsx
<TouchableOpacity onPress={checkout}>
  <Text>Continue</Text>
</TouchableOpacity>
```

Passing:

```tsx
<TouchableOpacity accessibilityRole="button" onPress={checkout}>
  <Text>Continue</Text>
</TouchableOpacity>
```

- Barrier: [`fixtures/repos/react-native-sample/src/components/CartBar.tsx`](../../../../fixtures/repos/react-native-sample/src/components/CartBar.tsx) (the "Continue" button)
- Correct pattern: [`fixtures/repos/react-native-sample/src/components/CartBarOk.tsx`](../../../../fixtures/repos/react-native-sample/src/components/CartBarOk.tsx)

How the repo layer works and its limits: [Repo scanning](../../../repo-scanning.md).
