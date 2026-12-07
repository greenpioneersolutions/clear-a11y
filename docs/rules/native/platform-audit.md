---
id: native/platform-audit
title: Issue reported by the platform accessibility audit
engine: engine-native
wcag: [1.1.1, 1.4.3, 1.4.4, 2.5.8, 4.1.2]
tier: likely
---

# Issue reported by the platform accessibility audit

**Rule:** `native/platform-audit` · **WCAG:** 1.1.1, 1.4.3, 1.4.4, 2.5.8, 4.1.2 · **Tier:** `likely` · **Engine:** `engine-native` (iOS, on by default with `native.audit`)

## What it catches

Issues that Xcode's own accessibility audit (`performAccessibilityAudit`, the same checks as Accessibility Inspector) finds on an iOS screen. Each audit issue becomes one finding with the criterion that matches its type:

| Audit type                     | What it means                                | WCAG  |
| ------------------------------ | -------------------------------------------- | ----- |
| `contrast`                     | Text contrast is too low                     | 1.4.3 |
| `dynamicType`                  | Text does not grow with the system text size | 1.4.4 |
| `textClipped`                  | Text is cut off                              | 1.4.4 |
| `hitRegion`                    | Touch target is too small                    | 2.5.8 |
| `sufficientElementDescription` | Missing or unclear label                     | 4.1.2 |
| `elementDetection`             | Element VoiceOver cannot find                | 4.1.2 |
| `trait`                        | Missing or wrong trait (role)                | 4.1.2 |

Other audit types are skipped. The finding's message quotes the audit's own description.

## Who it affects

Depends on the issue: people with low vision (contrast, text size, clipped text), people with tremors or limited dexterity (small targets), and VoiceOver users (descriptions, traits, undetectable elements).

## Tier

`likely`: it is a second opinion from Apple's tool, and the audit has false positives (contrast on text over images, for example). It is never a `violation`. The rule lists all the criteria its types map to; each finding carries just the one for its type.

## How to fix

Fix what the description says. Common React Native fixes:

```tsx
// Label and role for an icon button (sufficientElementDescription, trait).
<Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={close}>
  <CloseIcon />
</Pressable>

// Text that grows and wraps with Dynamic Type (dynamicType, textClipped):
// no allowFontScaling={false}, no fixed height, no numberOfLines={1} on long text.
<Text style={{ color: '#595959' }}>Terms apply to all orders over $50.</Text>

// A touch target of at least 44x44pt (hitRegion).
<Pressable style={{ minWidth: 44, minHeight: 44 }} accessibilityRole="button" accessibilityLabel="Close" onPress={close}>
  <CloseIcon />
</Pressable>
```

Native iOS: set `accessibilityLabel` and `accessibilityTraits` (UIKit) or `.accessibilityLabel` and `.accessibilityAddTraits` (SwiftUI), use text styles with `adjustsFontForContentSizeCategory`, and keep tappable areas at least 44x44pt.

## How it's detected

On iOS, with `native.audit` on (the default), the scan runs Xcode's accessibility audit through Appium on each screen. Each issue is matched to an element of the screen's default snapshot by its identifier (`testID`), then its label, then its frame within 2pt; when none matches, the finding is on the whole screen. Each issue keeps its own finding id, so two issues on the same element are both reported. Confidence 0.7.

## Limitations

- iOS only (Xcode 15 or later). Android has no built-in audit to run this way.
- Audit descriptions are Apple's wording; they are treated as data and shown in quotes.
- These findings often overlap with Clear A11Y's own native rules (`native/contrast`, `native/target-size`, `native/missing-label`); both are kept so you can compare.

## Examples

- Barriers: the fixture app's `contrast`, `target-size`, `text-scaling` and `missing-label` screens (`clearfixture://screen/<name>`) usually trigger the matching audit types on iOS.
- Correct pattern: the fixture app's `ok-layout` and `ok-controls` screens. Expected findings: [`fixtures/expected-native/ok-layout.json`](../../../fixtures/expected-native/ok-layout.json), [`fixtures/expected-native/ok-controls.json`](../../../fixtures/expected-native/ok-controls.json)
