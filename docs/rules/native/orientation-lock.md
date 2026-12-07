---
id: native/orientation-lock
title: Screen locked to portrait
engine: engine-native
wcag: [1.3.4]
tier: needs-review
---

# Screen locked to portrait

**Rule:** `native/orientation-lock` · **WCAG:** 1.3.4 · **Tier:** `needs-review` · **Engine:** `engine-native`

## What it catches

A screen that stays in portrait when the device is turned to landscape, because the app (or this screen) locks the orientation.

## Who it affects

People who have their phone or tablet mounted in a fixed orientation, for example on a wheelchair or a bed arm, and people who can't easily turn the device. If the app refuses the orientation they have, they have to read it sideways or can't use it at all.

## How it's measured

When `native.orientation` is on (the default), each screen is captured once more after asking the device to rotate to landscape. The screen is reported when that capture is still portrait: the platform reports portrait orientation, or the app still draws a screen that is taller than it is wide.

The finding is about the whole screen (selector `screen`) and is reported on the landscape capture. Its evidence has the reported `orientation` and the screen `width` and `height` in points.

**Limits.** A device or emulator with auto-rotate turned off, or a tablet in a dock, can refuse to rotate on its own; check that rotation works for other apps on the same device. Locks to landscape only aren't detected, because the default capture is portrait.

## Tier

`needs-review`: WCAG allows one orientation when it is essential, such as a camera screen for depositing a bank check. Only a person can decide that, so the finding asks: "Is portrait-only essential for this screen (for example a bank check deposit)?"

## How to fix

Support both orientations, and lock a single screen only when its orientation is essential.

React Native (Expo):

```jsonc
// app.json: before, the whole app is portrait-only
{ "expo": { "orientation": "portrait" } }

// after: follow the device
{ "expo": { "orientation": "default" } }
```

```tsx
// Lock only the screen that needs it, and unlock when it closes
import * as ScreenOrientation from 'expo-screen-orientation';

useEffect(() => {
  ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP);
  return () => {
    ScreenOrientation.unlockAsync();
  };
}, []);
```

Then make the layout work in landscape: use flexible layouts, and a `ScrollView` for content that no longer fits the shorter screen.

- **Android:** remove `android:screenOrientation="portrait"` from activities in `AndroidManifest.xml` (or use `fullUser`), and keep state across configuration changes.
- **iOS:** list both portrait and landscape in **Supported Interface Orientations** (`UISupportedInterfaceOrientations`), and don't restrict `supportedInterfaceOrientations` in view controllers that don't need it.

## WCAG

[SC 1.3.4 Orientation](https://www.w3.org/WAI/WCAG22/Understanding/orientation.html) (AA), applied to native apps as described in [WCAG2ICT](https://www.w3.org/TR/wcag2ict-22/).

## Examples

- Barrier: [`fixtures/expected-native/orientation-lock.json`](../../../fixtures/expected-native/orientation-lock.json) (the fixture app's `orientation-lock` screen locks itself to portrait on mount)
- Correct pattern: [`fixtures/expected-native/ok-layout.json`](../../../fixtures/expected-native/ok-layout.json) (the `ok-layout` screen follows the device orientation)

How native app scanning works, and its limits: [Native apps](../../native.md).
