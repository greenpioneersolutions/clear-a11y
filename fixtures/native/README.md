# Native fixture app

A small Expo (React Native) app with one screen per seeded native accessibility barrier, plus correct-pattern screens that must produce no findings. It is the native counterpart of `fixtures/site/`: the benchmark scores the native engine against recordings of these screens, and the live integration test scans the app on an emulator or simulator.

```
app/                         The Expo app (TypeScript). NOT part of the pnpm workspace.
scripts/                     Live scan scripts that CI runs (Appium, emulator, simulator).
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

| Screen             | Seeded barrier (`testID`)                                                                                          | Rule                                              |
| ------------------ | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------- |
| `missing-label`    | icon-only button with the button role and no label (`cart_button`)                                                 | native/missing-label                              |
| `label-in-name`    | button showing "Send" with the label "Submit form" (`send_button`)                                                 | native/label-in-name                              |
| `duplicate-label`  | three "More" buttons for different invoices; one finding for the group, on `more_1` (`more_1`, `more_2`, `more_3`) | native/duplicate-label                            |
| `missing-role`     | pressable "Continue" with no accessibilityRole (`continue_pressable`)                                              | native/missing-role                               |
| `swipe-order`      | "Step 2" drawn above "Step 1" but read after it; the finding is on `step_2` (`step_1`, `step_2`)                   | native/swipe-order                                |
| `target-size`      | 16×16 point close button labeled "Close" (`close_small`), 2 points from another button                             | native/target-size                                |
| `contrast`         | #AAAAAA text "Terms apply" on #FFFFFF (`low_contrast_text`)                                                        | native/contrast                                   |
| `text-scaling`     | one-line text in a 20 point tall box (`fixed_height_text`); text with allowFontScaling off (`no_scaling_text`)     | native/text-scaling                               |
| `orientation-lock` | locks to portrait when it opens (`expo-screen-orientation`), unlocks when it closes                                | native/orientation-lock                           |
| `keyboard`         | button that is not keyboard-focusable (`unreachable_button`); button with no visible focus (`no_focus_style`)      | native/keyboard-unreachable, native/focus-visible |
| `ok-controls`      | correct pattern: labeled icon button, label matches visible text, distinct labels, roles                           | none                                              |
| `ok-layout`        | correct pattern: 48×48 targets, #595959 on #FFFFFF, text that wraps at 200%, visual order = reading order          | none                                              |
| `ok-keyboard`      | correct pattern: every control focusable with a visible focus style                                                | none                                              |
| `home`             | launch screen with a link to every screen (used when exploring)                                                    | none                                              |

Each screen is one file in `app/src/screens/`, and its comment says exactly what is seeded. Apart from its seeded barrier, every screen follows the correct pattern (48 point targets, 4.5:1 text contrast, labeled controls with roles, a visible focus style, scrolling content except on `swipe-order`), so a finding that is not in `expected-native/` is a real false positive. Icons are drawn with plain Views, never text glyphs, so no hidden text can become an accessible name.

The `keyboard` screen's issues are expected on Android only: Clear A11Y does not walk iOS with a keyboard. The `label-in-name` and `missing-role` issues are also Android only; see [Known gaps](#known-gaps).

## How the tricky barriers are built

Some barriers need care so that they really are barriers on a device, and so that Clear A11Y's checks see them the same way a person would. Each screen's comment has the details; in short:

- **`keyboard`, `unreachable_button`.** The keyboard check only reports a control that the Android page source marks as clickable (`clickable="true"`) and that Tab never focuses, so this button needs `clickable="true"` and `focusable="false"` in the page source. In React Native's Android code (as read in the 0.83 sources), the `focusable` prop only adds or removes the click listener, and `accessible` (true by default on a `Pressable`) decides whether a view is _keyboard-focusable_. So `<Pressable focusable={false}>` is still reachable with Tab. The barrier is the native version of a web `<div role="button" onclick>`: a plain `View` with touch handlers, `accessibilityRole="button"`, an `accessibilityLabel`, and `accessible={false}` on Android. A finger can tap it and Tab should never reach it. It has no click listener, but React Native marks button-role nodes as clickable for accessibility services, so the page source says `clickable="true"`. This was checked on an Android 15 emulator with the version this app pins; see [Check the keyboard barrier on an emulator](#check-the-keyboard-barrier-on-an-emulator) to check it again.
- **`keyboard`, `discard_button`.** A correct button with a focus style. The keyboard check only reports a control that focus never reached after Tab has gone all the way around the screen, which needs at least two reachable controls.
- **`keyboard`, `no_focus_style`.** Android 8 and later draw a faint default highlight on a focused view that has no focus style of its own. A copy of the button's look is drawn on top of the `Pressable` (it ignores touches and is hidden from screen readers), so nothing on screen changes when the button gets focus.
- **`target-size`.** WCAG 2.5.8 lets a small target pass when a 24 point circle around it touches no other target. The 16 point close button sits 2 points from the "Track order" button, so it fails.
- **`swipe-order`.** Android orders sibling views by their position on screen before screen readers see them, so "Step 1" and "Step 2" each sit in their own container (`collapsable={false}` keeps React Native from removing it), and the screen does not scroll (a scrolling `ScrollView` is focusable on Android, and its plain text would not be separate stops in the page source).
- **`text-scaling`.** The one-line text's line height fills its 20 point box exactly, so at 200% the visible part does not grow (Android reports bounds clipped to the box) or the text runs past the box (where the full height is reported). The heading, intro and last paragraph grow, so the check reports one finding per text and not one for the whole screen.
- **Correct-pattern screens** fit on a phone screen at 200% text size. Android reports text cut off at the bottom of the screen with a smaller height, which would look like text that does not grow.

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

Use an emulator with a phone-sized screen (CI uses the `pixel_6` profile): the correct-pattern screens are laid out to fit on one screen at 200% text size.

### iOS (simulator)

Needs macOS with Xcode and CocoaPods. `prebuild` runs `pod install` for you. Expo names the workspace and scheme after the app name without spaces or special characters: "Clear A11Y Fixture" becomes `ClearA11YFixture`.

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

If yours differ, check `ls ios/*.xcworkspace`. Install the build on a booted simulator with `xcrun simctl install booted <path to .app>`. `scripts/run-ios.sh` does all of this for you (see below).

### Try a screen by hand

```sh
adb shell am start -a android.intent.action.VIEW -d clearfixture://screen/contrast   # Android
xcrun simctl openurl booted clearfixture://screen/contrast                           # iOS
```

### Check the keyboard barrier on an emulator

The `unreachable_button` barrier rests on React Native details (see [Known gaps](#known-gaps)). They were checked on an Android 15 emulator with the React Native version this app pins. Check again after every React Native or Expo upgrade:

```sh
adb shell am start -a android.intent.action.VIEW -d clearfixture://screen/keyboard
adb shell uiautomator dump /sdcard/keyboard.xml
adb pull /sdcard/keyboard.xml
grep -o '<node [^>]*resource-id="unreachable_button"[^>]*>' keyboard.xml
```

The dump is a single line of XML, so `grep -o` prints only the button's own `<node ...>` tag. The node must show both `clickable="true"` and `focusable="false"`. You can also check by hand: click the emulator window and press Tab on your computer's keyboard (the emulator needs hardware keyboard input turned on, `hw.keyboard=yes` in the device's `config.ini`). Focus should stop on "Discard" and "Send now", never on "Save draft". If the node shows `clickable="false"`, the keyboard check skips it and the expected `native/keyboard-unreachable` finding is missed. If it shows `focusable="true"`, Tab reaches it and the barrier is gone. Either way, fix the screen before you record captures.

`scripts/run-android.sh` runs this check for you before every scan, so CI checks it on every run. It prints the button's node in the log, adds a warning to the GitHub Actions run when the node is not `clickable="true"` and `focusable="false"`, and saves the whole page source as `native-results/android-keyboard.xml` (in CI, part of the `native-results-android` artifact). The check never fails the run on its own; the scan test does that when the finding is missed. If it ever shows `clickable="false"`, switch the screen to the fallback described in [Known gaps](#known-gaps).

## Scan and record captures

Scanning drives the app through Appium 3, which you install yourself (it is not a dependency of this repo). The current `uiautomator2` and `xcuitest` drivers need Appium 3:

```sh
npm install -g appium@3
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

The live test skips with a reason unless both variables are set (`CLEAR_A11Y_NATIVE` is `android` or `ios`). It also reads `CLEAR_A11Y_NATIVE_DEVICE` (the Appium device name), `CLEAR_A11Y_APPIUM_URL` (default `http://127.0.0.1:4723`) and `CLEAR_A11Y_NATIVE_RECORD` (a folder to record captures to). It writes its report to `native-results/<platform>.json`.

### The scripts CI runs

`.github/workflows/native.yml` runs on every pull request, but its Android and iOS jobs only start when the pull request changes a native path (`packages/device`, `packages/engines/native`, `packages/runner/src/app`, the live test, `fixtures/native`, `fixtures/expected-native` or the workflow itself). Its last job, `native-gate`, always reports a result: it passes when nothing native changed, and otherwise only when both device jobs passed. `native-gate` is the check to require in branch protection. Don't require the device jobs themselves: they are skipped on most pull requests. If a device job fails because of the emulator or simulator rather than the change (a system dialog over the app, for example), re-run the failed jobs.

The device jobs run the live test through two scripts, which you can also run yourself once Appium 3 and its driver are installed (they start and stop Appium themselves):

```sh
# Android: an emulator must be running, and the release APK built (see above).
fixtures/native/scripts/run-android.sh [path to app-release.apk]

# iOS (macOS): after `npx expo prebuild --platform ios`. Picks the newest iPhone simulator,
# boots it, builds the app, installs it and scans it.
fixtures/native/scripts/run-ios.sh
```

Both write the report and the Appium log to `native-results/` and fail when the test was skipped. Before it installs the app, `run-android.sh` turns off Android's error and "isn't responding" dialogs on the emulator and closes one that is already showing. On the slow CI emulator the home screen app (Pixel Launcher) sometimes stops responding, and its dialog would cover the fixture app on every screen. `run-android.sh` also saves the keyboard screen's page source there and checks `unreachable_button` first (see [Check the keyboard barrier on an emulator](#check-the-keyboard-barrier-on-an-emulator)). `run-ios.sh` creates its own simulator, named "ClearA11Y Fixture iPhone", on the newest iOS runtime, so Appium cannot pick another simulator with the same name; it reads `SIM_UDID` to use a given simulator instead and `FIXTURE_APP` to skip the build and use a `.app` you already have.

## Known gaps

Some barriers on these screens cannot be seen on every platform, or rely on details of React Native that may change. They are recorded here so a missed finding is easy to explain.

- **`label-in-name` and `missing-role` are expected on Android only.** On iOS, an accessible React Native control is a single element in the page source: the text inside it is not listed, so the label-in-name check has no visible text to compare with the label. And a control without a role has no button trait, so nothing in the iOS page source says it can be tapped, which the missing-role check needs.
- **`unreachable_button` relies on React Native details that may change.** The keyboard check needs the button's node to say `clickable="true"` and `focusable="false"`. `focusable="false"` comes from `accessible={false}`, which React Native's Android code turns into "not keyboard-focusable". `clickable="true"` comes from React Native's accessibility delegate, which marks every button-role node as clickable for accessibility services (`ReactAccessibilityDelegate.setRole`), even though the `View` has no click listener. Both were checked on an Android 15 emulator with the React Native version in `app/package.json`. If a later version stops marking the node clickable, the check never looks at the button and the finding is missed. The fallback is `<Pressable accessible={false}>`: its default `focusable` installs a real click listener, so the node is clickable. But its `focusable` prop also turns keyboard focus on while `accessible={false}` turns it off, so the result depends on the order in which React Native applies the two props. `scripts/run-android.sh` prints the button's node before every scan (look for `unreachable_button:` in the log, or open `android-keyboard.xml` in the `native-results-android` artifact).
- **`no_focus_style`** relies on the copy drawn on top hiding Android's default focus highlight. A change in how Android draws that highlight (for example outside the view's bounds) would make focus visible again.
- **`fixed_height_text` on iOS** is found only when the iOS page source lists the 20 point box (`fixed_height_box`) as the text's parent, or reports the text's height clipped to it. If neither holds on a given iOS version, the finding is missed there.
- **`swipe-order` on Android** relies on the two step containers keeping their tree order when Android sorts views by position (the first container starts 8 points above the second). Plain text inside a scrolling `ScrollView` is not a separate stop in the Android page source, so this screen does not scroll.
- **Xcode's accessibility audit** (iOS, `native/platform-audit`) is not part of the expected files. Its findings, also on correct-pattern screens, are counted as noise and not as misses.
