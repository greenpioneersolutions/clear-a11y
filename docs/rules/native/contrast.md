---
id: native/contrast
title: Text with low contrast
engine: engine-native
wcag: [1.4.3]
tier: likely
---

# Text with low contrast

**Rule:** `native/contrast` · **WCAG:** 1.4.3 · **Tier:** `likely` (under 3:1) / `needs-review` (3:1 to 4.5:1) · **Engine:** `engine-native`

## What it catches

Text in a native app drawn in a color too close to its background, measured on a real screenshot of the screen. For example light gray `#AAAAAA` text on white is 2.3:1, well under the 4.5:1 that normal-size text needs.

## Who it affects

People with low vision or color vision deficiencies, older users, and anyone reading a phone in bright sunlight or with the screen dimmed. Low-contrast text is hard or impossible for them to read.

## How it's measured

On the screen as it opens (portrait, default text size), when a screenshot was captured:

1. **Text** is every element with role text (or a text field with text in it) that is visible, enabled and at least 6 points tall. Disabled controls are exempt in WCAG, and tiny elements are too small to measure.
2. The screenshot is decoded once. For each text element, its bounds are converted from points to screenshot pixels, and the pixels inside are measured: the most common color is the background, and the color farthest from it in luminance (covering at least 2% of the area) is the text color.
3. The WCAG contrast ratio of the two colors decides the result:
   - under **3:1**: `likely`, because this fails for text of any size;
   - from **3:1 up to 4.5:1**: `needs-review`, with the question "Is this text at least 18pt, or 14pt bold? Then 3:1 is enough." The accessibility tree doesn't say how large or bold the font is;
   - **4.5:1 or more**: passes.

The evidence has the `ratio` (two decimals) and the `foreground` and `background` colors as hex.

**Limits.** Text over a photo or gradient is measured against its most common color, which may not be the color right behind the letters. Text drawn without an accessibility element (inside an image, or in a custom-drawn view) isn't measured. Without a screenshot there are no findings.

## Tier

`likely` under 3:1: the pixels are measured, but anti-aliasing, shadows and busy backgrounds can make the measured colors differ from the design. `needs-review` from 3:1 to 4.5:1, because only large text may use 3:1.

## How to fix

Darken the text or lighten the background until the ratio is at least 4.5:1 (3:1 for text at least 18pt, or 14pt bold). Check colors with a contrast checker before you ship them, and check dark mode too.

React Native:

```tsx
// Before: #AAAAAA on white is 2.3:1
<Text style={{ color: '#AAAAAA' }}>Terms apply</Text>

// After: #595959 on white is 7:1
<Text style={{ color: '#595959' }}>Terms apply</Text>
```

- **Android:** use theme colors such as `?attr/colorOnSurface` and `colorOnSurfaceVariant`, which Material's color system keeps readable on the matching surfaces. Android Studio's Accessibility Scanner also flags low contrast.
- **iOS:** prefer system colors such as `.label` and `.secondaryLabel`, which adapt to dark mode and the "Increase Contrast" setting. Xcode's Accessibility Inspector has a contrast audit.

## WCAG

[SC 1.4.3 Contrast (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) (AA), applied to native apps as described in [WCAG2ICT](https://www.w3.org/TR/wcag2ict-22/).

## Examples

- Barrier: [`fixtures/expected-native/contrast.json`](../../../fixtures/expected-native/contrast.json) (the fixture app's `contrast` screen: `#AAAAAA` text "Terms apply" on `#FFFFFF`, testID `low_contrast_text`)
- Correct pattern: [`fixtures/expected-native/ok-layout.json`](../../../fixtures/expected-native/ok-layout.json) (the `ok-layout` screen: `#595959` text on `#FFFFFF`)

How native app scanning works, and its limits: [Native apps](../../native.md).
