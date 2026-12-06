# Native apps

Clear A11Y can scan native iOS and Android apps. It drives an emulator, simulator or device through [Appium](https://appium.io), captures each screen you name (what a screen reader sees, a screenshot, the screen at larger text sizes and in landscape), and checks those captures. Findings land in the same report, SARIF and HTML as your web pages, each with a WCAG criterion, a tier and a screenshot crop.

[WCAG2ICT](https://www.w3.org/TR/wcag2ict-22/) applies WCAG to software that is not on the web, so the criteria are the ones you already know: names and roles, target size, contrast, text resize, orientation and keyboard use.

## What it checks

| Rule | What it catches | WCAG | Tier |
| --- | --- | --- | --- |
| `native/missing-label` | A control a screen reader reaches that has no accessible name (an icon-only button, an unlabeled image link) | 1.1.1, 4.1.2 | `violation` |
| `native/label-in-name` | A control whose visible text is not part of its accessibility label ("Send" shown, "Submit form" announced) | 2.5.3 | `likely` |
| `native/duplicate-label` | Several controls with the same label that do different things ("More", "More", "More") | 2.4.6 | `needs-review` |
| `native/missing-role` | A tappable element with no role, so a screen reader does not say it is a button or link | 4.1.2 | `likely` |
| `native/swipe-order` | The order a screen reader swipes through differs from the visual order | 1.3.2 | `needs-review` |
| `native/target-size` | Controls smaller than the target size minimum | 2.5.8 | `likely` |
| `native/contrast` | Text with too little contrast, measured on the screenshot pixels | 1.4.3 | `likely` |
| `native/text-scaling` | Text that is cut off at 200% text size, or text that ignores the system text size | 1.4.4 | `likely` |
| `native/orientation-lock` | A screen that stays in portrait when the device rotates | 1.3.4 | `needs-review` |
| `native/keyboard-unreachable` | A control a keyboard user cannot reach with Tab (Android) | 2.1.1 | `likely` |
| `native/keyboard-trap` | Focus that gets stuck while tabbing (Android) | 2.1.2 | `likely` |
| `native/focus-order` | Tab order that does not follow the visual order (Android) | 2.4.3 | `needs-review` |
| `native/focus-visible` | Focus that cannot be seen on the focused control (Android) | 2.4.7 | `likely` |
| `native/platform-audit` | Issues from Xcode's own accessibility audit (iOS) | 1.1.1, 1.4.3, 1.4.4, 2.5.8, 4.1.2 | `likely` |
| `ai/native-label-quality` | A label that is present but unhelpful ("Button 1"), judged by your AI model (opt-in) | 2.4.6, 1.1.1 | `likely` |
| `repo/react-native/pressable-role` | A React Native `Pressable` with no `accessibilityRole` (source scan) | 4.1.2 | `likely` |
| `repo/react-native/pressable-label` | A React Native `Pressable` with no text and no `accessibilityLabel` (source scan) | 4.1.2 | `likely` |
| `repo/react-native/image-label` | A React Native `Image` with no `accessibilityLabel` (source scan) | 1.1.1 | `needs-review` |

Only an unlabeled control is a `violation`, safe to fail CI on. `likely` means a strong signal with a small chance of a false positive. `needs-review` means a person answers a yes/no question, for example "Should these three buttons say what they belong to?". AI findings are never `violation`. Each rule's page is in the rules reference of this site. A finding can carry a subset of its rule's criteria.

## Requirements

- **Node.js** 22.23.4 or newer, 24 or 26, to run Clear A11Y.
- **Appium 2** with a driver for your platform: `uiautomator2` for Android, `xcuitest` for iOS. Appium is not bundled and Clear A11Y never installs it.
- **A device**: an Android emulator or phone, or an iOS simulator or phone, with your app installed or available as a build (`.apk`, `.app` or `.ipa`).
- Xcode (iOS) or the Android SDK with `adb` (Android), as Appium requires.

```sh
npm install -g appium
appium driver install uiautomator2    # Android
appium driver install xcuitest        # iOS (macOS only)
```

If Appium does not answer, the scan stops with one line saying where it looked.

## Quick start

Start Appium, then scan:

```sh
npx appium
clear-a11y scan app://com.example.shop --app app.apk --screen myapp://home --screen myapp://settings
```

- `app://com.example.shop` names the app: its Android package name or iOS bundle id.
- `--app` is the build to install. Leave it out when the app is already installed.
- Each `--screen` is a deep link that opens one screen. Without any, Clear A11Y scans the screen shown after the app launches.
- Findings are reported on `app://<appId>/<screen>`. The screen name is the last part of the link.

Open `reports/report.html`. Other options: `--platform android|ios` (default: from the build's extension), `--appium-url`, `--device`, `--keyboard`, `--explore`, `--screen-reader`, `--source-root`, `--record`. `clear-a11y scan --help` lists them all.

## Configuration

Every option can also go in the config file's `native` section, and flags win. The [configuration reference](/reference/configuration/) lists each `native.*` option with its type and default.

```json
{
  "native": {
    "appId": "com.example.shop",
    "app": "build/app.apk",
    "screens": ["myapp://home", "myapp://settings", "myapp://checkout"],
    "fontScales": [2],
    "orientation": true,
    "keyboard": true,
    "sourceRoot": "src"
  }
}
```

## Each screen, several ways

Many native barriers only show when something changes, so each screen is captured more than once:

- **Default:** portrait, default text size. Labels, roles, sizes, contrast and reading order.
- **Larger text:** the system text size is raised to each value in `native.fontScales` (default 200%) to find clipped or overlapping text.
- **Landscape:** the device is rotated. A screen that stays in portrait is reported for review. Turn off with `native.orientation: false`.
- **Keyboard walk** (Android, `--keyboard`): presses Tab on an external keyboard, up to `native.maxTabStops` times, and notes where focus goes and whether it can be seen.
- **Platform audit** (iOS, on by default): Xcode's `performAccessibilityAudit` as a second opinion. Its findings are never `violation`.

Checks run on the captures, so they are the same whether the app ran on an emulator today or a recording from last week.

## Keyboard walk

The keyboard walk is Android only. iOS needs Full Keyboard Access, which Clear A11Y does not drive yet. The walk checks that every control you can tap can also be reached with Tab, that focus never gets stuck, that the Tab order roughly follows the layout, and that the focused control looks different from the unfocused one (it compares screenshot crops).

## Exploring

`--explore` (or `native.explore.enabled`) taps each control on a scanned screen once and scans any new screen it opens, so you do not have to list every screen. It is bounded by `native.explore.maxScreens` (default 10) and `native.explore.maxTaps` (default 30) per scanned screen. It never types text, and it skips controls whose label looks destructive (delete, remove, sign out, pay, buy and similar). It is off by default. Run it on a test build and a test account, not on one with real data.

## React Native source mapping

Set `native.sourceRoot` (or `--source-root src`) to your React Native source folder. When a finding is on an element with a `testID`, the finding gets the file and line that sets it, so a developer can jump straight to the code. Without a `testID` the finding still has the element's position in the screen tree. Adding `testID`s to your controls makes findings easier to place, and also makes them stable between scans.

Scanning the repo (`clear-a11y scan ./my-app`) also runs the React Native source rules from the table, with no device.

## TalkBack confirmation (opt-in, experimental)

With `--screen-reader` (or `native.screenReader`), Android screens are also read with TalkBack: Clear A11Y swipes through the screen and records what it says. That speech only **confirms** findings, for example that a button really is announced with no name, and raises their confidence. It never adds or removes a finding. It needs TalkBack on the emulator and takes time, so it is off by default. See [ADR 0015](adr/0015-real-screen-reader-confirmation.md) for why a real screen reader confirms and does not decide.

## The iOS audit

On iOS, Clear A11Y also runs Xcode's accessibility audit on each screen (`native.audit`, on by default) and reports its issues as `native/platform-audit`, always `likely`. An issue on an element that one of our own rules already found is not reported twice.

## Recording captures

Add `--record <dir>` to keep what was captured:

```sh
clear-a11y scan app://com.example.shop --app app.apk \
  --screen myapp://home --screen myapp://settings --record recordings/android
```

Each screen gets a folder with a `capture.json` and the tree and screenshot files it names. A recording can be scanned later with no device, which is how Clear A11Y's own benchmark scores its native checks. Recordings contain your app's screens: do not commit ones from an app you do not own, and sanitize anything with real user data.

## Using it in your tests

`@clear-a11y/native-testing` scans screens from inside your own mobile tests, with the login and state your test already reached. With WebdriverIO, register the service and call `browser.a11yScan`:

```ts
// wdio.conf.ts
import { ClearA11yService } from '@clear-a11y/native-testing';

export const config = {
  services: [[ClearA11yService, { failOn: 'violation' }]],
  // ...
};

// checkout.e2e.ts
it('checkout screen has no accessibility violations', async () => {
  await $('~checkout').click();
  const findings = await browser.a11yScan('checkout');
  expect(findings.filter((f) => f.tier === 'violation')).toEqual([]);
});
```

For any other runner, hand over the page source and a screenshot:

```ts
import { createNativeA11y } from '@clear-a11y/native-testing';

const a11y = createNativeA11y({ failOn: 'violation' });
await a11y.scanScreen({ platform: 'android', appId: 'com.example.shop', screen: 'checkout', source });
a11y.expectNoViolations();
await a11y.writeReports();
```

Detox has no view hierarchy API that works on both platforms, so there is no Detox plugin; use the generic function with your own page source. Test scans capture the one state your test is in, so larger text and landscape checks do not apply.

## From an AI agent: MCP `scan_app`

The local [MCP server](mcp.md) has a `scan_app` tool, so an agent in your editor can scan an app, read the findings and fix the code. It only talks to an Appium server on your own machine.

## Limits

Native checks read the accessibility tree and the pixels. A scan with no findings is not proof that an app is accessible. What is not checked:

- **Whether a label means the right thing.** Without the AI judge, "Button 1" passes if a name exists.
- **Captions, audio descriptions and media.** Nothing is played.
- **Gestures other than tap.** Custom swipes, drags and multi-finger gestures that have no alternative are not found.
- **VoiceOver.** It cannot run in the iOS simulator, so there is no screen reader confirmation on iOS.
- **iOS keyboard use.** Full Keyboard Access walks are not supported yet.
- **Flutter** apps draw their own widgets. Turn on Flutter's semantics tree first or there is almost nothing to scan.
- **Instrumented checks** such as Android's Accessibility Test Framework, which need code inside the app.
- **Screens nobody reached.** Only the screens you list (and, with exploring, the ones a tap opens) are scanned.

A person with a real device and a real screen reader is still part of an accessibility review.

How this was decided, and what we left out: [ADR 0026](adr/0026-native-app-scanning.md) and [RFC 0001](rfcs/0001-native-app-scanning.md).
