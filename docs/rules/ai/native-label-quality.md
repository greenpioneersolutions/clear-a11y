---
id: ai/native-label-quality
title: Native label may not say what the control does
engine: ai-native-label-quality
wcag: [2.4.6, 1.1.1]
tier: likely
---

# Native label may not say what the control does

**Rule:** `ai/native-label-quality` · **WCAG:** 2.4.6, 1.1.1 · **Tier:** `likely` or `needs-review` · **Engine:** `ai-native-label-quality` · **Off by default** (needs an AI provider) · **Native apps only** (`clear-a11y scan app://…`)

## What it catches

A control or image in a native iOS or Android app whose accessibility label is there but doesn't say what it does or shows: "Button", "Icon", "Image", "Tap here", a file or resource name like `ic_cart_24`, a developer id like `btn1`, or a short label such as "More" or "Edit" that appears next to several items and doesn't say which one it acts on.

Deterministic code picks the candidates from the screen's accessibility tree: up to 20 elements a screen reader stops on that are visible, are buttons, links, switches and other controls (or images), and have a non-empty label. A model you configure answers one question per element.

**Sent to the model:** the label, the role, the text drawn on the element, its developer id (Android resource-id, iOS accessibility identifier or React Native `testID`), the labels of up to three elements read just before and after it, and, when `ai.images` is on and the capture has a screenshot, a crop of the element. Labels and text from the app are untrusted data: they go inside a delimited data block and can never steer the verdict (see [AI judges](judges.md)).

Controls with no label at all are caught without AI by the deterministic `native/missing-label` rule; this judge only looks at labels that exist.

**Success criteria per finding:** images get [1.1.1](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html); controls get [2.4.6](https://www.w3.org/WAI/WCAG22/Understanding/headings-and-labels.html), plus 1.1.1 when they draw no text of their own (the label is then the text alternative of an icon).

## Who it affects

Screen reader users (TalkBack, VoiceOver) hear only the label and the role. "Button, button" or "ic cart 24, button" tells them nothing about what will happen when they double-tap. Voice control users also need a meaningful label to say.

## Tier

`likely` when the model answers `fail` with confidence at or above `ai.likelyThreshold` (0.7); `needs-review` with a yes/no question for a lower-confidence `fail`, an `uncertain` answer (when `ai.reportUncertain` is on), invalid model output, or a label that looks like instructions to an AI. Never `violation`: a model can be wrong, so AI findings never fail CI on their own (see [AI judges](judges.md)).

The judge is one of the `ai.judges` ids (`native-label-quality`): leave `ai.judges` empty to run every judge, or list it to choose. The usual limits apply: `ai.maxCallsPerPage` per screen, `ai.maxCallsPerScan` and the time budget.

## How to fix

Name the action, and the item it acts on when several controls look alike. For images, say what the image shows or is for.

React Native:

```tsx
// Before
<Pressable accessibilityRole="button" accessibilityLabel="Button" onPress={addToCart}>
  <CartIcon />
</Pressable>

// After
<Pressable
  accessibilityRole="button"
  accessibilityLabel={`Add ${product.name} to cart`}
  onPress={addToCart}
>
  <CartIcon />
</Pressable>
```

- **Android (Views):** set `android:contentDescription` (or `contentDescription` in code); in Jetpack Compose, `Modifier.semantics { contentDescription = "Add Blue T-shirt to cart" }` or the `contentDescription` parameter of `Icon` and `Image`.
- **iOS (UIKit):** set `accessibilityLabel`; in SwiftUI, `.accessibilityLabel("Add Blue T-shirt to cart")`. Don't put the role in the label ("Add to cart button"): the screen reader already says "button".
- Decorative images should be hidden from screen readers instead (`accessible={false}` or `importantForAccessibility="no"` in React Native), so they need no label.

With [`ai.recommend`](../../providers.md#recommendations) on (`--recommend`), the finding also carries the model's suggested label, marked as AI-generated in every report; it never changes the tier. Off (the default), the finding has the verdict and a short reason only.

## Examples

- Failing: an icon-only cart button labeled "Button" next to "Blue T-shirt" and "Price: $20". Synthetic model answer: [`native-label-quality-vague.json`](../../../packages/test-utils/recordings/ai/native-label-quality-vague.json).
- Passing: the same button labeled "Add Blue T-shirt to cart". Synthetic model answer: [`native-label-quality-good.json`](../../../packages/test-utils/recordings/ai/native-label-quality-good.json).
- Correct pattern: the fixture app's `ok-controls` screen, whose labels say what each control does. Expected findings: [`fixtures/expected-native/ok-controls.json`](../../../fixtures/expected-native/ok-controls.json)
