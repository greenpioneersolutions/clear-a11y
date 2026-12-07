---
id: native/target-size
title: Touch target smaller than 24 by 24 points without spacing
engine: engine-native
wcag: [2.5.8]
tier: likely
---

# Touch target smaller than 24 by 24 points without spacing

**Rule:** `native/target-size` · **WCAG:** 2.5.8 · **Tier:** `likely` · **Engine:** `engine-native`

## What it catches

A button, link, switch or other control in a native app that is smaller than 24 × 24 points (iOS pt, Android dp) and packed so close to other controls that a 24-point circle centered on it touches another control, for example a tiny close "×" right next to a "Save" button.

## Who it affects

People with hand tremors, limited dexterity or large fingers, and anyone using a phone one-handed or on the move. They miss the control or tap the wrong one, which can be costly when the neighbour is "Delete" or "Pay".

## How it's measured

On the screen as it opens (portrait, default text size), from the accessibility tree:

1. **Targets** are elements that are accessible, actionable (clickable, long-clickable or checkable on Android; a button-like type or trait on iOS), visible and enabled.
2. **Inline links are exempt.** A link whose parent is a text element (a link inside a sentence) is skipped, as WCAG allows.
3. **Spacing test.** For each target smaller than 24 points in width or height, a 24-point circle centered on it must not intersect another target's bounds, nor the circle of another small target. Circles that only touch (exactly 24 points apart) pass. A control is never compared with a control that contains it, or that it contains (a small button inside a tappable list row).
4. Targets of 24 × 24 points or more are recorded as passes.

The evidence has the target's `width` and `height` in points.

**Limits.** The check measures the element's accessibility bounds. A touch area enlarged with React Native `hitSlop` or a custom `touchDelegate` doesn't change those bounds, so it isn't seen; WCAG also measures the visible target, so prefer padding. The engine can't know whether the same action is available from a larger control elsewhere on the screen (the "equivalent" exception).

## Tier

`likely`: the size and spacing are measured exactly, but a small control that is an equivalent of a larger one, or whose size is essential, still needs a person to confirm.

## How to fix

Give the control a touchable area of at least 24 × 24 points, or more space around it. Platform guidelines ask for more: 44 × 44 pt on iOS and 48 × 48 dp on Android.

React Native:

```tsx
// Before: a 16 × 16 close button next to another control
<Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={close}>
  <Text style={{ fontSize: 12 }}>×</Text>
</Pressable>

// After: padding makes the touchable area 48 × 48 without changing the icon
<Pressable
  accessibilityRole="button"
  accessibilityLabel="Close"
  onPress={close}
  style={{ minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}
>
  <Text style={{ fontSize: 12 }}>×</Text>
</Pressable>
```

- **Android (Views/Compose):** set `android:minWidth`/`android:minHeight` to `48dp`, or use `Modifier.minimumInteractiveComponentSize()` in Compose.
- **iOS (UIKit/SwiftUI):** make the button frame at least 44 × 44 pt, for example `.frame(minWidth: 44, minHeight: 44)` with `.contentShape(Rectangle())`.

## WCAG

[SC 2.5.8 Target Size (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) (AA, new in WCAG 2.2), applied to native apps as described in [WCAG2ICT](https://www.w3.org/TR/wcag2ict-22/).

## Examples

- Barrier: [`fixtures/expected-native/target-size.json`](../../../fixtures/expected-native/target-size.json) (the fixture app's `target-size` screen: a 16 × 16 close button labeled "Close", testID `close_small`)
- Correct pattern: [`fixtures/expected-native/ok-layout.json`](../../../fixtures/expected-native/ok-layout.json) (the `ok-layout` screen: 48 × 48 targets)

How native app scanning works, and its limits: [Native apps](../../native.md).
