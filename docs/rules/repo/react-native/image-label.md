---
id: repo/react-native/image-label
title: Accessible image without a label
engine: repo-eslint
wcag: [1.1.1]
---

# Accessible image without a label

**Rule:** `repo/react-native/image-label` · **WCAG:** 1.1.1 · **Tier:** `needs-review` · **Engine:** `repo-eslint` (repo scans of React Native apps)

## What it catches

An `Image` or `ImageBackground` (also written as `Animated.Image`) with `accessible` (or `accessible={true}`) and no `accessibilityLabel`, `alt` or `aria-label`. Marking an image accessible makes screen readers stop on it, but without a label there is nothing to read.

Images without `accessible` are not reported: React Native leaves them out of the screen reader's path, which is right for decorative images. When `accessible` is an expression, the rule can't see its value and stays quiet.

## Who it affects

Screen reader users land on the image and hear "image" (or nothing), so they miss what it shows: a sale banner, a chart, a product photo. Braille display users get the same gap.

## Tier

`needs-review`, with the question "Does this image convey information (if so, it needs a label)?". Only a person can tell whether the image carries meaning. If it does, the missing label fails [1.1.1 Non-text Content](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html). If it is decorative, the fix is to stop marking it accessible.

## How to fix

If the image conveys information, describe it in `accessibilityLabel`:

```tsx
<Image accessible accessibilityLabel="Summer sale: 20% off everything" source={saleBanner} />
```

If it is decorative, remove `accessible` so screen readers skip it:

```tsx
<Image source={divider} />
```

Native notes: on Android, set `contentDescription` on the `ImageView` (or `null` and `importantForAccessibility="no"` for decorative images); in Jetpack Compose pass `contentDescription` to `Image` (or `null`). On iOS, set `isAccessibilityElement = true` and `accessibilityLabel` on the `UIImageView`; in SwiftUI use `Image(...).accessibilityLabel("...")`, or `Image(decorative:)` for decoration.

## Examples

Failing:

```tsx
<Image accessible source={saleBanner} />
```

Passing:

```tsx
<Image accessible accessibilityLabel="Summer sale: 20% off everything" source={saleBanner} />
```

- Barrier: [`fixtures/repos/react-native-sample/src/components/CartBar.tsx`](../../../../fixtures/repos/react-native-sample/src/components/CartBar.tsx) (the sale banner)
- Correct pattern: [`fixtures/repos/react-native-sample/src/components/CartBarOk.tsx`](../../../../fixtures/repos/react-native-sample/src/components/CartBarOk.tsx)

How the repo layer works and its limits: [Repo scanning](../../../repo-scanning.md).
