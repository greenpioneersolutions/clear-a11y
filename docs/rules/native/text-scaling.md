---
id: native/text-scaling
title: Text does not grow or is cut off at a larger text size
engine: engine-native
wcag: [1.4.4]
tier: likely
---

# Text does not grow or is cut off at a larger text size

**Rule:** `native/text-scaling` · **WCAG:** 1.4.4 · **Tier:** `likely` · **Engine:** `engine-native`

## What it catches

What goes wrong when the user picks a larger text size in the phone's settings (Android **Font size**, iOS **Larger Text**):

- **Text doesn't grow.** Most of the screen's text stays the same size (one finding for the whole screen), or a single text stays the same size while the rest grows (one finding on that text), for example a React Native `<Text allowFontScaling={false}>`.
- **Text is truncated.** Text that reads in full at the default size ends with "…" at the larger size, for example a `<Text numberOfLines={1}>` in a fixed-height box.
- **Text is clipped.** Text runs past its container by more than 2 points, or past the right edge of the screen, so part of it is cut off or overlaps other content.

## Who it affects

People with low vision who set a larger text size for every app instead of using a magnifier. If an app ignores the setting, they can't read it; if text gets cut off, they lose part of the content.

## How it's measured

Each screen is captured at the default text size and again at each larger size in `native.fontScales` (200% by default). Every visible text element at the default size is matched with the same text at the larger size: by developer id (Android `resource-id`, iOS `accessibilityIdentifier`, React Native `testID`) first, then by exact text, then truncated text with the full text it starts with. Then, at each larger size:

1. **No growth** (text sizes of 130% and up): a matched text did not grow when it is less than 15% taller. When at least 3 texts matched and at least 60% of them did not grow, there is one screen-level finding: "Text does not get larger when the user picks a larger text size." Otherwise each text that did not grow gets its own finding.
2. **Truncation:** the text ends with "…" or "..." at the larger size but not at the default size.
3. **Clipping:** the text's right edge is past the screen width (more than 1 point), or the text extends more than 2 points past its parent container. Parents that are scroll views or lists, hidden or empty are not compared, because content may scroll past them. Text that was already clipped at the default size is not blamed on the larger size.

Each text gets at most one finding per text size (truncation first, then clipping, then no growth). Findings are reported on the larger-text capture, so the viewport reads like "Pixel 8 · text 200%".

**Limits.** On Android, the accessibility bounds of clipped text are often clipped too, so clipping inside a container is easier to see on iOS; truncation and no growth work on both. Text drawn without an accessibility element isn't checked.

## Tier

`likely`: the sizes and bounds are measured, but some text is allowed not to scale (text in a logo, or a size the user can't change because it is already very large), and a person should confirm.

## How to fix

Let text follow the system text size and let its containers grow with it.

React Native:

```tsx
// Before: ignores the user's text size, and cuts the text off at 200%
<View style={{ height: 20 }}>
  <Text allowFontScaling={false}>Free shipping on orders over $50</Text>
  <Text numberOfLines={1}>Terms and conditions apply to every order</Text>
</View>

// After: scales with the setting and wraps inside a container that grows
<View style={{ minHeight: 20 }}>
  <Text>Free shipping on orders over $50</Text>
  <Text>Terms and conditions apply to every order</Text>
</View>
```

If a very large size breaks a layout, cap it with `maxFontSizeMultiplier` (for example `2`) rather than turning scaling off, and put long screens in a `ScrollView`.

- **Android:** set text sizes in `sp`, not `dp` or `px`, and avoid fixed `layout_height` on text views; use `wrap_content`.
- **iOS:** use Dynamic Type text styles (`UIFont.preferredFont(forTextStyle:)` with `adjustsFontForContentSizeCategory = true`, or SwiftUI `.font(.body)`), and avoid fixed-height frames around text.

## WCAG

[SC 1.4.4 Resize Text](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html) (AA), applied to native apps as described in [WCAG2ICT](https://www.w3.org/TR/wcag2ict-22/), which accepts the platform's text size setting as the way to resize.

## Examples

- Barrier: [`fixtures/expected-native/text-scaling.json`](../../../fixtures/expected-native/text-scaling.json) (the fixture app's `text-scaling` screen: text with `numberOfLines={1}` in a 20pt-high box that truncates at 200%, testID `fixed_height_text`, and a text with `allowFontScaling={false}`, testID `no_scaling_text`)
- Correct pattern: [`fixtures/expected-native/ok-layout.json`](../../../fixtures/expected-native/ok-layout.json) (the `ok-layout` screen: text that wraps at 200%)

How native app scanning works, and its limits: [Native apps](../../native.md).
