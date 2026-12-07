---
engine: engine-native
---

# Native apps (iOS and Android)

The native layer checks screens of iOS and Android apps. Clear A11Y drives an emulator, simulator or device through Appium, captures each screen (its accessibility tree, a screenshot, the screen at a larger text size and in landscape, and on Android an optional keyboard walk), and runs these rules on the captures. Findings are reported on `app://<appId>/<screen>`. See [Native apps](../../native.md) to install Appium and run a scan.

| Rule                                                     | What it catches                                            | WCAG                              | Tier           |
| -------------------------------------------------------- | ---------------------------------------------------------- | --------------------------------- | -------------- |
| [`native/missing-label`](missing-label.md)               | A control or image with no accessibility label and no text | 1.1.1, 4.1.2                      | `violation`    |
| [`native/label-in-name`](label-in-name.md)               | A label that does not contain the control's visible text   | 2.5.3                             | `likely`       |
| [`native/duplicate-label`](duplicate-label.md)           | Several controls on one screen with the same label         | 2.4.6                             | `needs-review` |
| [`native/missing-role`](missing-role.md)                 | A tappable element with no role                            | 4.1.2                             | `likely`       |
| [`native/swipe-order`](swipe-order.md)                   | Screen reader order that differs from the visual order     | 1.3.2                             | `needs-review` |
| [`native/target-size`](target-size.md)                   | A control under 24 by 24 points, too close to others       | 2.5.8                             | `likely`       |
| [`native/contrast`](contrast.md)                         | Text with low contrast, measured on the screenshot         | 1.4.3                             | `likely`       |
| [`native/text-scaling`](text-scaling.md)                 | Text that is cut off or does not grow at 200% text size    | 1.4.4                             | `likely`       |
| [`native/orientation-lock`](orientation-lock.md)         | A screen that stays in portrait in landscape               | 1.3.4                             | `needs-review` |
| [`native/keyboard-unreachable`](keyboard-unreachable.md) | A control Tab never reaches (Android)                      | 2.1.1                             | `likely`       |
| [`native/keyboard-trap`](keyboard-trap.md)               | Keyboard focus stuck on one control (Android)              | 2.1.2                             | `likely`       |
| [`native/focus-order`](focus-order.md)                   | Tab that jumps back up the screen (Android)                | 2.4.3                             | `needs-review` |
| [`native/focus-visible`](focus-visible.md)               | Keyboard focus that cannot be seen (Android)               | 2.4.7                             | `likely`       |
| [`native/platform-audit`](platform-audit.md)             | An issue from Xcode's accessibility audit (iOS)            | 1.1.1, 1.4.3, 1.4.4, 2.5.8, 4.1.2 | `likely`       |

Only `native/missing-label` on a control is a `violation`: a control a screen reader reaches with no name fails with no judgment involved. The rest are `likely` or ask a person a yes/no question, because the accessibility tree cannot always tell decorative from meaningful, or intended from accidental. Some findings get a lower tier than their rule's (an unlabeled image that is not tappable is `likely`; contrast between 3:1 and 4.5:1 is `needs-review`).

Related rules in other layers:

- [`ai/native-label-quality`](../ai/native-label-quality.md) (2.4.6, 1.1.1, `likely`): your AI model judges whether a label says what the control does. It runs only when you configure an AI provider.
- [`repo/react-native/pressable-role`](../repo/react-native/pressable-role.md), [`repo/react-native/pressable-label`](../repo/react-native/pressable-label.md) and [`repo/react-native/image-label`](../repo/react-native/image-label.md): the same kinds of barriers found in React Native source, with no device. See [Repo scanning](../../repo-scanning.md#react-native).

The checks read the accessibility tree and the pixels, not meaning: a screen with no findings still needs a person with a real device and a screen reader. Why and how: [ADR 0026](../../adr/0026-native-app-scanning.md). The seeded barriers these rules are tested against are in `fixtures/native/` and `fixtures/expected-native/`.
