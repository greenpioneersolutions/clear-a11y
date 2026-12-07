---
id: repo/react-native/pressable-label
title: Icon-only pressable without a label
engine: repo-eslint
wcag: [4.1.2]
---

# Icon-only pressable without a label

**Rule:** `repo/react-native/pressable-label` · **WCAG:** 4.1.2 · **Tier:** `likely` · **Engine:** `repo-eslint` (repo scans of React Native apps)

## What it catches

A `Pressable`, `TouchableOpacity`, `TouchableHighlight`, `TouchableWithoutFeedback` or `TouchableNativeFeedback` with an `onPress` handler, no `accessibilityLabel` (or `aria-label`, `accessibilityLabelledBy`, `aria-labelledby`), and no text inside: its children are only images, icons or SVGs (`Image`, `ImageBackground`, `Svg`, `Icon`, components whose names end in `Icon` or `Icons`, and the `@expo/vector-icons` families such as `Ionicons` and `Feather`), or it has no children at all.

The rule stays quiet when it can't tell what renders: children passed in as `{children}` or another expression, a render function, or a custom component such as `<Badge />`. Text components (`Text` and names ending in `Text`) and images that have their own `accessibilityLabel` count as a name. Elements with `accessible={false}` are skipped.

## Who it affects

Screen reader users hear "button", or nothing useful, with no idea whether it opens the cart, closes a dialog or deletes something. Voice Control users can't say the control's name to tap it.

## Tier

`likely`: lint reads the source, not what renders. A label can still arrive through spread props (`{...props}`), and an icon component might draw text, so a person should confirm. A native app scan reads the real accessibility tree and reports the same barrier as `native/missing-label`. Mapped to [4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html).

## How to fix

Add an `accessibilityLabel` that says what the control does, not what the icon looks like.

```tsx
<Pressable accessibilityRole="button" accessibilityLabel="Open cart" onPress={openCart}>
  <Ionicons name="cart" size={24} />
</Pressable>
```

`aria-label="Open cart"` (React Native 0.71 and later) works the same way. If the button also shows visible text, put it in a `<Text>` instead and the label is not needed.

Native notes: on Android, set `contentDescription` on the view, or in Jetpack Compose give the `Icon` a `contentDescription`. On iOS, set `accessibilityLabel` on the `UIButton`, or use `.accessibilityLabel("Open cart")` in SwiftUI.

## Examples

Failing:

```tsx
<Pressable accessibilityRole="button" onPress={openCart}>
  <Image source={cartIcon} />
</Pressable>
```

Passing:

```tsx
<Pressable accessibilityRole="button" accessibilityLabel="Open cart" onPress={openCart}>
  <Image source={cartIcon} />
</Pressable>
```

- Barrier: [`fixtures/repos/react-native-sample/src/components/CartBar.tsx`](../../../../fixtures/repos/react-native-sample/src/components/CartBar.tsx) (the cart button)
- Correct pattern: [`fixtures/repos/react-native-sample/src/components/CartBarOk.tsx`](../../../../fixtures/repos/react-native-sample/src/components/CartBarOk.tsx)

How the repo layer works and its limits: [Repo scanning](../../../repo-scanning.md).
