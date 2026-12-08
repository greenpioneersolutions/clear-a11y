---
id: native/missing-role
title: Native control without a role
engine: engine-native
wcag: [4.1.2]
tier: likely
---

# Native control without a role

**Rule:** `native/missing-role` · **WCAG:** 4.1.2 · **Tier:** `likely` · **Engine:** `engine-native`

## What it catches

Something people can tap that a screen reader stops on but that exposes no role: it is not announced as a button, link, switch, checkbox or any other control. In React Native this is usually a `Pressable` or `TouchableOpacity` without `accessibilityRole`.

## Who it affects

Screen reader users hear "Continue" but not "Continue, button", so they may not know they can activate it. Switch access and speech control users can also have trouble finding it among the controls on the screen.

## How it's measured

On the screen as it opens, every visible, enabled element that a screen reader stops on and that is tappable (clickable, long-clickable or checkable on Android; button-like on iOS) is reported when its normalized role is `none`. The role comes from the Android class name or the iOS element type and traits.

## Tier

`likely`: a tappable element with no role fails [4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html), but sometimes the tap target is a container whose purpose is clear from its content (a list row that opens a detail screen), and some platforms announce such rows reasonably anyway. A person should confirm.

On Android, an element whose class is a plain `android.view.View` is reported as `needs-review` with a question instead. React Native reports roles that have no Android widget class, such as `accessibilityRole="link"` or `"header"`, that way. TalkBack still announces them, but the page source does not show the role, so only a person listening with TalkBack can tell. When a screen has several of them (a list of links, say), they share one question instead of one each: the finding sits on the first, names up to three in its question, and lists the others in its evidence (`count` and `others`).

## How to fix

Set the role that matches what the control does.

React Native:

```tsx
<Pressable accessibilityRole="button" onPress={next}>
  <Text>Continue</Text>
</Pressable>
```

Use `"link"` for navigation to another place, `"switch"`, `"checkbox"` or `"radio"` (with `accessibilityState`) for things that toggle.

- **Android (Views):** use a `Button` or set `AccessibilityNodeInfo.className` through an `AccessibilityDelegate`; in Compose, use `Modifier.clickable(role = Role.Button)` or `Modifier.semantics { role = Role.Button }`.
- **iOS (UIKit/SwiftUI):** add the `.button` (or `.link`) accessibility trait, or `.accessibilityAddTraits(.isButton)` in SwiftUI. A SwiftUI `Button` has it already.

## Examples

- Barrier: fixture app screen `missing-role` (`clearfixture://screen/missing-role`): a Pressable with text "Continue" and no accessibilityRole (testID `continue_pressable`). Expected findings: [`fixtures/expected-native/missing-role.json`](../../../fixtures/expected-native/missing-role.json)
- Correct pattern: fixture app screen `ok-controls`: every control has a role. Expected findings: [`fixtures/expected-native/ok-controls.json`](../../../fixtures/expected-native/ok-controls.json)

Failing:

```tsx
<Pressable testID="continue_pressable" onPress={next}>
  <Text>Continue</Text>
</Pressable>
```

Passing:

```tsx
<Pressable testID="continue_pressable" accessibilityRole="button" onPress={next}>
  <Text>Continue</Text>
</Pressable>
```

How native scanning works, and its limits: [Native app scanning](../../native.md).
