# Native fixture app

A small Expo (React Native) app with one screen per seeded native accessibility barrier, plus correct-pattern screens that must produce no findings. It is the native counterpart of `fixtures/site/`: the benchmark scores the native engine against recordings of these screens, and the live integration test scans the app on an emulator or simulator.

```
app/                         The Expo app (TypeScript). NOT part of the pnpm workspace.
../expected-native/<screen>.json
                             What a human auditor would log on each screen (scored by bench).
recorded/<platform>/<screen>/
                             Recorded captures of each screen (capture.json + the files it names).
```

The app has its own `package.json` and `package-lock.json` and is installed with npm, not pnpm. `pnpm install`, Nx, ESLint and Prettier all ignore `app/` (see `.nxignore`, `.prettierignore` and `eslint.config.mjs`), so contributors never need the React Native toolchain to build and test the rest of the repo.

## Identity

| What                          | Value                          |
| ----------------------------- | ------------------------------ |
| Android package / iOS bundle  | `org.cleara11y.fixture`        |
| URL scheme                    | `clearfixture`                 |
| Open a screen                 | `clearfixture://screen/<name>` |
| Unknown screen name or no URL | opens `home`                   |

There is no navigation library: `App.tsx` reads the launch URL and every URL opened while the app runs (`expo-linking`) and shows that screen. On Android the back button returns to `home`.

## Screens

| Screen             | Seeded barrier (`testID`)                                                                                      | Rule                                              |
| ------------------ | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `missing-label`    | icon-only button with the button role and no label (`cart_button`)                                             | native/missing-label                              |
| `label-in-name`    | button showing "Send" with the label "Submit form" (`send_button`)                                             | native/label-in-name                              |
| `duplicate-label`  | three "More" buttons for different invoices (`more_1`, `more_2`, `more_3`)                                     | native/duplicate-label                            |
| `missing-role`     | pressable "Continue" with no accessibilityRole (`continue_pressable`)                                          | native/missing-role                               |
| `swipe-order`      | "Step 2" absolutely positioned above "Step 1" but read after it (`step_1`, `step_2`)                           | native/swipe-order                                |
| `target-size`      | 16×16 point close button labeled "Close" (`close_small`)                                                       | native/target-size                                |
| `contrast`         | #AAAAAA text "Terms apply" on #FFFFFF (`low_contrast_text`)                                                    | native/contrast                                   |
| `text-scaling`     | one-line text in a 20 point tall box (`fixed_height_text`); text with allowFontScaling off (`no_scaling_text`) | native/text-scaling                               |
| `orientation-lock` | locks to portrait when it opens (`expo-screen-orientation`), unlocks when it closes                            | native/orientation-lock                           |
| `keyboard`         | Pressable with `focusable={false}` (`unreachable_button`); Pressable with no focus style (`no_focus_style`)    | native/keyboard-unreachable, native/focus-visible |
| `ok-controls`      | correct pattern: labeled icon button, label matches visible text, distinct labels, roles                       | none                                              |
| `ok-layout`        | correct pattern: 48×48 targets, #595959 on #FFFFFF, text that wraps at 200%, visual order = reading order      | none                                              |
| `ok-keyboard`      | correct pattern: every control focusable with a visible focus style                                            | none                                              |
| `home`             | launch screen with a link to every screen (used when exploring)                                                | none                                              |

Each screen is one file in `app/src/screens/`, and its comment says exactly what is seeded. Apart from its seeded barrier, every screen follows the correct pattern (48 point targets, 4.5:1 text contrast, labeled controls with roles, a visible focus style, scrolling content), so a finding that is not in `expected-native/` is a real false positive. Icons are drawn with plain Views, never text glyphs, so no hidden text can become an accessible name.

The `keyboard` screen's issues are expected on Android only: Clear A11Y does not walk iOS with a keyboard.

## Expected findings format

`fixtures/expected-native/<screen>.json`, one per screen except `home`:

```json
{
  "screen": "missing-label",
  "title": "Icon-only button without a label",
  "correctPattern": false,
  "issues": [
    {
      "id": "native/missing-label#cart_button",
      "rule": "native/missing-label",
      "wcag": ["4.1.2"],
      "target": "cart_button",
      "platforms": ["android", "ios"],
      "description": "The cart button is an icon with no accessibility label."
    }
  ]
}
```

- `target` is the `testID` the finding must point at (its selector is `id=<target>`). Screen-level issues, such as the orientation lock, have no `target`: any finding on that screen with a matching success criterion counts.
- `platforms` lists where the issue is expected (both when omitted).
- Correct-pattern screens have `"correctPattern": true` and `"issues": []`. Any finding on them is noise.

If you change a screen, update its expected file in the same change, then re-record its captures.

## Build the app

You need Node 22 or later. Install the app's own dependencies first (this is the only place in the repo that uses npm):

```sh
cd fixtures/native/app
npm ci
```

`npx expo prebuild` generates the `android/` and `ios/` projects from `app.json`. They are generated output and are git-ignored; never edit or commit them.

### Android

Needs the Android SDK and a JDK (17 or later).

```sh
cd fixtures/native/app
npx expo prebuild --platform android --clean
cd android
./gradlew assembleRelease
# -> android/app/build/outputs/apk/release/app-release.apk (signed with the debug key)
```

Install it on a running emulator with `adb install -r android/app/build/outputs/apk/release/app-release.apk`.

### iOS (simulator)

Needs macOS with Xcode and CocoaPods. `prebuild` runs `pod install` for you.

```sh
cd fixtures/native/app
npx expo prebuild --platform ios --clean
xcodebuild \
  -workspace ios/ClearA11YFixture.xcworkspace \
  -scheme ClearA11YFixture \
  -configuration Release \
  -sdk iphonesimulator \
  -derivedDataPath ios/build \
  CODE_SIGNING_ALLOWED=NO
# -> ios/build/Build/Products/Release-iphonesimulator/ClearA11YFixture.app
```

The workspace and scheme names come from the app name; if yours differ, check `ls ios/*.xcworkspace`. Install the build on a booted simulator with `xcrun simctl install booted <path to .app>`.

### Try a screen by hand

```sh
adb shell am start -a android.intent.action.VIEW -d clearfixture://screen/contrast   # Android
xcrun simctl openurl booted clearfixture://screen/contrast                           # iOS
```

## Scan and record captures

Scanning drives the app through Appium 3, which you install yourself (it is not a dependency of this repo). The current `uiautomator2` and `xcuitest` drivers need Appium 3:

```sh
npm install -g appium               # Appium 3
appium driver install uiautomator2   # Android
appium driver install xcuitest       # iOS
appium                               # leave it running
```

Then scan screens from the repo root and record what the scan captured:

```sh
clear-a11y scan app://org.cleara11y.fixture \
  --app <path to app-release.apk or ClearA11YFixture.app> \
  --screen clearfixture://screen/missing-label \
  --screen clearfixture://screen/contrast \
  --record fixtures/native/recorded
```

Pass one `--screen` per screen you want (all screens except `home` for a full recording). Recordings land in `fixtures/native/recorded/<platform>/<screen>/` as a `capture.json` plus the JSON and PNG files it names. Record each platform separately, and commit only recordings of this fixture app, never of a real app.

## Benchmark and live test

```sh
pnpm nx run bench:run -- --filter=native        # scores the recordings; no device needed
CLEAR_A11Y_NATIVE=android CLEAR_A11Y_NATIVE_APP=<path to build> \
  pnpm nx run @clear-a11y/runner:test-integration -- test/native.integration.test.ts
```

The live test skips with a reason unless both variables are set (`CLEAR_A11Y_NATIVE` is `android` or `ios`).
