---
id: native/duplicate-label
title: Several native controls share the same label
engine: engine-native
wcag: [2.4.6]
tier: needs-review
---

# Several native controls share the same label

**Rule:** `native/duplicate-label` · **WCAG:** 2.4.6 · **Tier:** `needs-review` · **Engine:** `engine-native`

## What it catches

Two or more controls on the same screen have the same accessibility label, for example three "More" buttons, one for each item in a list.

## Who it affects

Screen reader users who swipe through the controls, or open a list of them, hear "More, button" three times and cannot tell which item each one belongs to. Speech control users who say "tap More" get a numbered choice instead of the control they meant.

## How it's measured

On the screen as it opens, the labels of all visible, enabled controls that a screen reader stops on are compared, ignoring case and punctuation. Each group of two or more controls with the same label becomes one finding on the first control in reading order. The finding's evidence lists the selectors of the others.

## Tier

`needs-review`: sharing a label is fine when the controls really do the same thing (two "Home" buttons that both go home). Only a person can tell, so the finding asks: "Do all N controls labeled "More" do the same thing?" If not, the labels fail [2.4.6 Headings and Labels](https://www.w3.org/WAI/WCAG22/Understanding/headings-and-labels.html) because they don't describe the purpose of each control.

## How to fix

Give each control a label that says what it acts on. The visible text can stay short as long as the label starts with it, so speech control still works.

React Native:

```tsx
function MoreButton({ item }: { item: Item }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`More about ${item.name}`}
      onPress={() => openDetails(item)}
    >
      <Text>More</Text>
    </Pressable>
  );
}
```

- **Android:** set a distinct `contentDescription` on each button, or group each item's text and button so the item name is read with the button.
- **iOS:** set a distinct `accessibilityLabel` on each button, or use `accessibilityHint` only for extra detail (VoiceOver users can turn hints off, so the label must be enough on its own).

## Examples

- Barrier: fixture app screen `duplicate-label` (`clearfixture://screen/duplicate-label`): three "More" buttons for different items (testIDs `more_1`, `more_2`, `more_3`). Expected findings: [`fixtures/expected-native/duplicate-label.json`](../../../fixtures/expected-native/duplicate-label.json)
- Correct pattern: fixture app screen `ok-controls`: controls with distinct labels. Expected findings: [`fixtures/expected-native/ok-controls.json`](../../../fixtures/expected-native/ok-controls.json)

Failing:

```tsx
<Pressable testID="more_1" accessibilityRole="button" accessibilityLabel="More" />
<Pressable testID="more_2" accessibilityRole="button" accessibilityLabel="More" />
```

Passing:

```tsx
<Pressable testID="more_1" accessibilityRole="button" accessibilityLabel="More about Blue shoes" />
<Pressable testID="more_2" accessibilityRole="button" accessibilityLabel="More about Red shoes" />
```

How native scanning works, and its limits: [Native app scanning](../../native.md).
