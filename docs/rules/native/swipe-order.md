---
id: native/swipe-order
title: Screen reader order differs from the visual order
engine: engine-native
wcag: [1.3.2]
tier: needs-review
---

# Screen reader order differs from the visual order

**Rule:** `native/swipe-order` · **WCAG:** 1.3.2 · **Tier:** `needs-review` · **Engine:** `engine-native`

## What it catches

When you swipe through the screen with a screen reader, it reaches an element right after one that is drawn below it. For example "Step 2" is positioned above "Step 1" on screen, but the screen reader reads "Step 1" first because "Step 2" comes later in the view tree.

## Who it affects

Screen reader users who can see the screen (many have some vision) hear the content in a different order from what they see. Blind users get steps, form fields or prices in an order that may not make sense. Switch access users move through the screen in the same jumbled order.

## How it's measured

The engine lists the elements a screen reader stops on, in the order it visits them (tree order, visible and enabled elements only), on the screen as it opens. For each pair of consecutive stops, it reports the second one when:

- its bottom edge is at least 8 points above the top edge of the stop read before it, and
- the two overlap horizontally (so two columns read one after the other are not reported).

At most 5 findings are reported per screen; past that, one review covers the pattern. The evidence holds both stops as a short focus path.

## Tier

`needs-review`: a different order only fails [1.3.2 Meaningful Sequence](https://www.w3.org/WAI/WCAG22/Understanding/meaningful-sequence.html) when the order carries meaning. A floating header read after the content, or a badge read after its card, may be fine. The finding asks: "Is it right that the screen reader reads "Step 2" after "Step 1", although it is above it on screen?"

## How to fix

Put views in the tree in the order they appear on screen, instead of moving them around with absolute positioning or negative margins.

React Native:

```tsx
<View>
  <Text testID="step_1">Step 1: Choose a plan</Text>
  <Text testID="step_2">Step 2: Pay</Text>
</View>
```

If the visual position really has to differ from the tree order, reorder the views in the code, or set the traversal order explicitly:

- **Android:** `android:accessibilityTraversalBefore` / `accessibilityTraversalAfter`, or `Modifier.semantics { traversalIndex = ... }` in Compose.
- **iOS:** set the container's `accessibilityElements` array in the order to read, or `.accessibilitySortPriority` in SwiftUI.

## Examples

- Barrier: fixture app screen `swipe-order` (`clearfixture://screen/swipe-order`): "Step 2" is absolutely positioned above "Step 1" but read after it (testIDs `step_1`, `step_2`). Expected findings: [`fixtures/expected-native/swipe-order.json`](../../../fixtures/expected-native/swipe-order.json)
- Correct pattern: fixture app screen `ok-layout`: the visual order matches the reading order. Expected findings: [`fixtures/expected-native/ok-layout.json`](../../../fixtures/expected-native/ok-layout.json)

Failing:

```tsx
<View>
  <Text testID="step_1" style={{ marginTop: 60 }}>
    Step 1
  </Text>
  <Text testID="step_2" style={{ position: 'absolute', top: 0 }}>
    Step 2
  </Text>
</View>
```

Passing:

```tsx
<View>
  <Text testID="step_1">Step 1</Text>
  <Text testID="step_2">Step 2</Text>
</View>
```

How native scanning works, and its limits: [Native app scanning](../../native.md).
