---
id: native/label-in-name
title: Native control label does not include its visible text
engine: engine-native
wcag: [2.5.3]
tier: likely
---

# Native control label does not include its visible text

**Rule:** `native/label-in-name` · **WCAG:** 2.5.3 · **Tier:** `likely` · **Engine:** `engine-native`

## What it catches

A control shows one text on screen, but its accessibility label says something else. For example, a button shows "Send" while its accessibilityLabel is "Submit form".

## Who it affects

Speech control users (Voice Access on Android, Voice Control on iOS) say what they see: "tap Send". The app only knows the button as "Submit form", so nothing happens. Screen reader users who can also see the screen hear a different name from the one shown, which is confusing.

## How it's measured

On the screen as it opens, every visible, enabled control whose label was set by the developer is compared with the text it draws:

- **Android:** the label is the developer's when the element has a `content-desc`.
- **iOS:** the label is the developer's when it differs from the text the element draws.

The visible text is the control's own text plus the text inside it, skipping nested controls (they have their own names). Both are compared ignoring case, punctuation and symbols, as whole words, in order. The rule reports when the label does not contain the visible text. Controls whose visible text is only symbols or icon glyphs are skipped.

## Tier

`likely`: a label that does not contain the visible text usually fails [2.5.3 Label in Name](https://www.w3.org/WAI/WCAG22/Understanding/label-in-name.html), but a large control (a card with a title, a price and a description) can carry visible text that is content rather than its label, which needs a person to judge.

## How to fix

Make the accessibility label start with the visible text, word for word. You can add more after it.

React Native:

```tsx
<Pressable accessibilityRole="button" accessibilityLabel="Send message" onPress={send}>
  <Text>Send</Text>
</Pressable>
```

Often the simplest fix is to remove the accessibilityLabel and let the visible text be the name.

- **Android:** don't set a `contentDescription` on a `Button` or `TextView` that already shows text, or make it start with that text.
- **iOS:** the same for `accessibilityLabel` on a `UIButton` with a title, or `.accessibilityLabel` in SwiftUI.

## Examples

- Barrier: fixture app screen `label-in-name` (`clearfixture://screen/label-in-name`): a button showing "Send" with accessibilityLabel "Submit form" (testID `send_button`). Expected findings: [`fixtures/expected-native/label-in-name.json`](../../../fixtures/expected-native/label-in-name.json)
- Correct pattern: fixture app screen `ok-controls`: a button whose label starts with its visible text. Expected findings: [`fixtures/expected-native/ok-controls.json`](../../../fixtures/expected-native/ok-controls.json)

Failing:

```tsx
<Pressable testID="send_button" accessibilityRole="button" accessibilityLabel="Submit form">
  <Text>Send</Text>
</Pressable>
```

Passing:

```tsx
<Pressable testID="send_button" accessibilityRole="button" accessibilityLabel="Send form">
  <Text>Send</Text>
</Pressable>
```

How native scanning works, and its limits: [Native app scanning](../../native.md).
