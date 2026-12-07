---
id: native/missing-label
title: Native control or image without an accessibility label
engine: engine-native
wcag: [1.1.1, 4.1.2]
tier: violation
---

# Native control or image without an accessibility label

**Rule:** `native/missing-label` · **WCAG:** 1.1.1, 4.1.2 · **Tier:** `violation` · **Engine:** `engine-native`

## What it catches

A button, link, switch or other control in a native app that a screen reader stops on, but that has no accessibility label and no text anywhere inside it. The usual cause is an icon-only button: a cart, close or menu icon with nothing for the screen reader to say.

It also catches an image that is exposed to screen readers (it is a stop when swiping) but has no label.

## Who it affects

Screen reader users (TalkBack on Android, VoiceOver on iOS) hear only "button", "unlabeled" or nothing, and cannot tell what the control does. Speech control users (Voice Access, Voice Control) have no name to say to activate it.

## How it's measured

On the screen as it opens (portrait, default text size), every visible, enabled element that a screen reader stops on is checked:

- **Controls** (clickable or checkable on Android; button-like on iOS) are reported when neither the control nor anything inside it has a label or text a screen reader could speak. Icon-font glyphs (private-use Unicode characters) don't count as speakable. A control that is named by the text inside it, like a pressable row with a "Continue" text in it, is not reported.
- **Images** that are not controls are reported when they have no label.

Every labeled control is recorded as a pass, so the report can show what was checked.

## Tier

`violation` for controls: a control with nothing to announce fails [4.1.2 Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) with no judgment involved. Image buttons also fail [1.1.1 Non-text Content](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html), so their findings list both criteria; other controls list 4.1.2 only.

`likely` for images that are not controls (1.1.1 only): the image might be decorative and just wrongly exposed, in which case the fix is to hide it rather than label it.

## How to fix

Give the control a short label that says what it does, not what it looks like ("Cart", not "Cart icon").

React Native:

```tsx
<Pressable accessibilityRole="button" accessibilityLabel="Cart" onPress={openCart}>
  <CartIcon />
</Pressable>
```

Hide decorative images from screen readers instead of labeling them:

```tsx
<Image source={divider} accessible={false} importantForAccessibility="no" />
```

- **Android (Views):** set `android:contentDescription` on the `ImageButton`, or `contentDescription` in Compose (`Icon(..., contentDescription = "Cart")`). Use `null` for decorative images in Compose, or `importantForAccessibility="no"`.
- **iOS (UIKit/SwiftUI):** set `accessibilityLabel`, or `.accessibilityLabel("Cart")` in SwiftUI. Use `isAccessibilityElement = false` or `.accessibilityHidden(true)` for decorative images.

## Examples

- Barrier: fixture app screen `missing-label` (`clearfixture://screen/missing-label`): an icon-only Pressable with role button and no label (testID `cart_button`). Expected findings: [`fixtures/expected-native/missing-label.json`](../../../fixtures/expected-native/missing-label.json)
- Correct pattern: fixture app screen `ok-controls`: a labeled icon button. Expected findings: [`fixtures/expected-native/ok-controls.json`](../../../fixtures/expected-native/ok-controls.json)

Failing:

```tsx
<Pressable testID="cart_button" accessibilityRole="button" onPress={openCart}>
  <CartIcon />
</Pressable>
```

Passing:

```tsx
<Pressable
  testID="cart_button"
  accessibilityRole="button"
  accessibilityLabel="Cart"
  onPress={openCart}
>
  <CartIcon />
</Pressable>
```

How native scanning works, and its limits: [Native app scanning](../../native.md).
