---
id: native/focus-order
title: Keyboard focus jumps back up the screen
engine: engine-native
wcag: [2.4.3]
tier: needs-review
---

# Keyboard focus jumps back up the screen

**Rule:** `native/focus-order` · **WCAG:** 2.4.3 · **Tier:** `needs-review` · **Engine:** `engine-native` (Android, opt-in with `native.keyboard`)

## What it catches

Pressing Tab moves keyboard focus to a control drawn clearly above the previous one, against the top-to-bottom reading order. A typical React Native cause is absolute positioning: a "Step 2" view drawn above "Step 1" but placed after it in the component tree.

## Who it affects

Keyboard and switch users lose their place when focus jumps back up. People using screen magnification, who only see part of the screen, have to hunt for where focus went.

## Tier

`needs-review`: [2.4.3 Focus Order](https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html) asks for an order that preserves meaning and operability, not a strict top-to-bottom order. A jump up can be right (a "Back to top" link, a second column), so a person answers: "Is this focus order logical for this screen?"

## How to fix

Put views in the component tree in the order people read them, and lay them out with flexbox instead of moving them with absolute positioning:

```tsx
// Needs review: Step 2 is drawn above Step 1 but focused after it.
<View>
  <Step testID="step_1" title="Step 1" style={{ position: 'absolute', top: 200 }} />
  <Step testID="step_2" title="Step 2" style={{ position: 'absolute', top: 100 }} />
</View>

// Passes: Step 1 comes first in the tree and on screen.
<View>
  <Step testID="step_1" title="Step 1" />
  <Step testID="step_2" title="Step 2" />
</View>
```

Native Android: order views in the layout as they are read; override with `android:nextFocusForward` only when the result reads naturally. In Jetpack Compose, use `Modifier.focusProperties { next = ... }` sparingly.

## How it's detected

During the keyboard walk (see [`native/keyboard-unreachable`](keyboard-unreachable.md)), each pair of consecutive stops on different elements is compared. The pair is reported when the next element's bottom edge is at least 8pt above the previous element's top edge and the two overlap horizontally, so moving between side-by-side columns is not reported. Coming back to the first stop at the end of a cycle is the normal wrap and is skipped. At most 5 findings per screen, confidence 0.55. The evidence holds both stops as a focus path.

## Limitations

- Android only.
- Only upward jumps are checked; a right-to-left jump on the same row is not.
- Screens with deliberate jumps (a floating action button placed last in the tree) are reported for a person to decide.

## Examples

- Barrier: the fixture app has no seeded focus-order screen; the unit tests in [`packages/engines/native/src/rules/keyboard.test.ts`](../../../packages/engines/native/src/rules/keyboard.test.ts) cover the jump, the 8pt margin, side-by-side columns and the wrap at the end of a cycle. The same layout read by a screen reader is checked by `native/swipe-order` on the `swipe-order` screen.
- Correct pattern: the fixture app's `ok-keyboard` screen (`clearfixture://screen/ok-keyboard`). Expected findings: [`fixtures/expected-native/ok-keyboard.json`](../../../fixtures/expected-native/ok-keyboard.json)
