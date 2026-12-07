---
id: native/focus-visible
title: Keyboard focus not visible
engine: engine-native
wcag: [2.4.7]
tier: likely
---

# Keyboard focus not visible

**Rule:** `native/focus-visible` · **WCAG:** 2.4.7 · **Tier:** `likely` · **Engine:** `engine-native` (Android, opt-in with `native.keyboard`)

## What it catches

A control looks exactly the same with and without keyboard focus. In React Native this is common with `Pressable` and custom buttons: they change on press, but nothing draws a focus style.

## Who it affects

Sighted people who use a hardware keyboard or switch device cannot tell which control is focused, so they can't predict what Enter or Space will do. People with low vision miss faint changes.

## Tier

`likely`: [2.4.7 Focus Visible](https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html) requires a visible keyboard focus indicator. The check compares real pixels, but the indicator might be drawn outside the cropped area (on a parent card, for example), so a person confirms.

## How to fix

Track focus and change the style. In React Native:

```tsx
// Fails: nothing changes on focus.
<Pressable onPress={save} style={styles.button}>
  <Text>Save</Text>
</Pressable>;

// Passes: a visible border while focused.
function FocusableButton({ onPress, children }: Props) {
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={[styles.button, focused && { borderWidth: 3, borderColor: '#1a5fb4' }]}
    >
      {children}
    </Pressable>
  );
}
```

Native Android: use a state-list drawable with an `android:state_focused="true"` item, or keep the platform's default focus highlight (`android:defaultFocusHighlightEnabled`). In Jetpack Compose, read `interactionSource.collectIsFocusedAsState()` and draw a border.

## How it's detected

During the keyboard walk (see [`native/keyboard-unreachable`](keyboard-unreachable.md)), the scan takes a screenshot crop of each focused element's bounds plus an 8pt margin while it has focus, and the same region from the default (unfocused) screenshot. When fewer than 1% of the pixels differ, the element is reported once, with confidence 0.8 and the focused crop as the screenshot. Text fields are skipped: they show a caret and the on-screen keyboard instead. Crops that can't be decoded are skipped and logged.

## Limitations

- Android only.
- An indicator drawn more than 8pt outside the element is not seen; mark the finding as a false positive.
- Faint indicators (a 1px border in a light gray) count as visible here; contrast of the indicator is not checked.

## Examples

- Barrier: the fixture app's `keyboard` screen (`clearfixture://screen/keyboard`): a `Pressable` whose look does not change on focus (`testID="no_focus_style"`).
- Correct pattern: the fixture app's `ok-keyboard` screen (`clearfixture://screen/ok-keyboard`): every control has a visible focus style. Expected findings: [`fixtures/expected-native/ok-keyboard.json`](../../../fixtures/expected-native/ok-keyboard.json)
