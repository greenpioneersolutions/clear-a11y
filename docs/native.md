# Native apps

Clear A11Y can scan native iOS and Android apps. It drives an emulator, simulator or device through [Appium](https://appium.io), captures each screen you name (what a screen reader sees, a screenshot, the screen at a larger text size and in landscape), and checks those captures. Findings land in the same JSON, SARIF and HTML reports as your web pages. Each one has a WCAG criterion, a tier and evidence, such as the element as the platform's accessibility tree describes it, the measured values (sizes, contrast ratios, colors), or a screenshot crop.

[WCAG2ICT](https://www.w3.org/TR/wcag2ict-22/) applies WCAG to software that is not on the web, so the criteria are the ones you already know: names and roles, target size, contrast, text resize, orientation and keyboard use.

## What it checks

| Rule                                                                              | What it catches                                                                                                                                     | WCAG                              | Tier           |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- | -------------- |
| [`native/missing-label`](rules/native/missing-label.md)                           | A control a screen reader reaches that has no label and no text inside it (an icon-only button), or an image a screen reader stops on with no label | 1.1.1, 4.1.2                      | `violation`    |
| [`native/label-in-name`](rules/native/label-in-name.md)                           | A control whose visible text is not part of its accessibility label ("Send" shown, "Submit form" announced)                                         | 2.5.3                             | `likely`       |
| [`native/duplicate-label`](rules/native/duplicate-label.md)                       | Several controls on one screen with the same label ("More", "More", "More"): a person says whether they do different things                         | 2.4.6                             | `needs-review` |
| [`native/missing-role`](rules/native/missing-role.md)                             | A tappable element with no role, so a screen reader does not say it is a button or link                                                             | 4.1.2                             | `likely`       |
| [`native/swipe-order`](rules/native/swipe-order.md)                               | The order a screen reader swipes through differs from the visual order                                                                              | 1.3.2                             | `needs-review` |
| [`native/target-size`](rules/native/target-size.md)                               | A control smaller than 24 by 24 points that sits too close to other controls                                                                        | 2.5.8                             | `likely`       |
| [`native/contrast`](rules/native/contrast.md)                                     | Text with too little contrast, measured on the screenshot pixels                                                                                    | 1.4.3                             | `likely`       |
| [`native/text-scaling`](rules/native/text-scaling.md)                             | Text that is cut off at 200% text size, or text that ignores the system text size                                                                   | 1.4.4                             | `likely`       |
| [`native/orientation-lock`](rules/native/orientation-lock.md)                     | A screen that stays in portrait when the device rotates                                                                                             | 1.3.4                             | `needs-review` |
| [`native/keyboard-unreachable`](rules/native/keyboard-unreachable.md)             | A control a keyboard user cannot reach with Tab (Android)                                                                                           | 2.1.1                             | `likely`       |
| [`native/keyboard-trap`](rules/native/keyboard-trap.md)                           | Focus that gets stuck while tabbing (Android)                                                                                                       | 2.1.2                             | `likely`       |
| [`native/focus-order`](rules/native/focus-order.md)                               | Tab order that jumps back up the screen (Android)                                                                                                   | 2.4.3                             | `needs-review` |
| [`native/focus-visible`](rules/native/focus-visible.md)                           | Focus that cannot be seen on the focused control (Android)                                                                                          | 2.4.7                             | `likely`       |
| [`native/platform-audit`](rules/native/platform-audit.md)                         | Issues from Xcode's own accessibility audit (iOS)                                                                                                   | 1.1.1, 1.4.3, 1.4.4, 2.5.8, 4.1.2 | `likely`       |
| [`ai/native-label-quality`](rules/ai/native-label-quality.md)                     | A label that is present but unhelpful ("Button 1"), judged by your AI model (only when you configure one)                                           | 2.4.6, 1.1.1                      | `likely`       |
| [`repo/react-native/pressable-role`](rules/repo/react-native/pressable-role.md)   | A React Native `Pressable` or `Touchable*` with `onPress` but no `accessibilityRole` (source scan)                                                  | 4.1.2                             | `likely`       |
| [`repo/react-native/pressable-label`](rules/repo/react-native/pressable-label.md) | A React Native `Pressable` or `Touchable*` with only an icon or image inside and no `accessibilityLabel` (source scan)                              | 4.1.2                             | `likely`       |
| [`repo/react-native/image-label`](rules/repo/react-native/image-label.md)         | A React Native `Image` or `ImageBackground` marked `accessible` with no `accessibilityLabel` (source scan)                                          | 1.1.1                             | `needs-review` |

Only an unlabeled control is a `violation`, safe to fail CI on. `likely` means a strong signal with a small chance of a false positive. `needs-review` means a person answers a yes/no question, for example: Do all 3 controls labeled "More" do the same thing? AI findings are never `violation`.

The tier in the table is each rule's usual tier. A few findings get a lower one when the evidence is weaker: an unlabeled image that is not tappable is `likely`, text with a contrast between 3:1 and 4.5:1 is `needs-review` (it passes if the text is large), a tappable plain `android.view.View` without a role is `needs-review` (React Native reports links and headers that way, and the page source does not show their role), and the AI judge asks a question when it is unsure. A finding can also carry a subset of its rule's criteria. The [native rules overview](rules/native/index.md) has the same list with every rule page.

## Requirements

- **Node.js** 22.23.4 or newer, 24 or 26, to run Clear A11Y.
- **Appium 3** with a driver for your platform: `uiautomator2` for Android, `xcuitest` for iOS. The current versions of both drivers need Appium 3. Appium is not bundled and Clear A11Y never installs it.
- **A device**: an Android emulator or phone, or an iOS simulator or phone, with your app installed or available as a build (`.apk` or `.aab` for Android, `.app` or `.ipa` for iOS).
- **Android:** the Android SDK platform tools, with `adb` on your `PATH` on the machine that runs the scan. Clear A11Y changes the text size (and turns TalkBack on and off) with `adb`.
- **iOS:** macOS with Xcode and a booted simulator. The larger text check uses `xcrun simctl`, so it only works on simulators: on a real iPhone, set `native.fontScales` to `[]`. The iOS accessibility audit needs Xcode 15 or later.

```sh
npm install -g appium                 # Appium 3
appium driver install uiautomator2    # Android
appium driver install xcuitest        # iOS (macOS only)
```

If Appium does not answer, the scan stops with one line saying where it looked.

**The first iOS scan on a machine is slow.** Appium builds WebDriverAgent the first time, which can take several minutes. If that scan times out, run it again once the build has finished.

## Quick start

Start Appium, then scan:

```sh
npx appium
clear-a11y scan app://com.example.shop --app app.apk \
  --screen myapp://home --screen myapp://settings --format json,html --out reports
```

- `app://com.example.shop` names the app: its Android package name or iOS bundle id. Scan one app at a time, and do not mix it with URLs or repo paths.
- `--app` is the build to install. Leave it out when the app is already installed, and pass `--platform android` or `--platform ios` instead: without a build, Clear A11Y cannot tell the platform.
- Each `--screen` is a deep link that opens one screen. Without any, Clear A11Y relaunches the app and scans the screen shown after launch, reported as the screen `launch`.
- Findings are reported on `app://<appId>/<screen>`. The screen name is the last part of the link's path, or its host when it has no path (`myapp://settings` is `settings`, `myapp://screen/checkout` is `checkout`). When two links end the same way, the second gets `-2`, the third `-3`, and so on. Without `--screen`, the screen shown after launch is named `launch`; that name is reserved, so a link that ends in `/launch` is named `launch-2`.
- A screen that cannot be opened or captured within `native.timeoutMs` (2 minutes by default) is listed as an error in the report, and the scan moves on to the next screen.

Open `reports/report.html`. Without `--format` and `--out`, the scan writes only `report.json`, to `.clear-a11y/`.

Other options: `--platform android|ios` (default: from the build's extension), `--appium-url` (default `http://127.0.0.1:4723`), `--device`, `--keyboard`, `--explore`, `--screen-reader`, `--source-root`, `--record`. `clear-a11y scan --help` lists them all. To prove fixes, rebuild and reinstall the app and scan again with `--previous <report.json>` and the same `--screen` links: each earlier finding gets a status (see [Retest](retest.md#app-reports)). `clear-a11y diff <old> <new>` still compares any two reports.

## Configuration

Every option except `--record` can also go in the config file's `native` section, and flags win. The [configuration reference](https://greenpioneersolutions.github.io/clear-a11y/reference/configuration/) lists each `native.*` option with its type and default.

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
- **Larger text:** the system text size is raised to each value in `native.fontScales` (default `[2]`, which is 200%) to find text that is cut off or does not grow. The screen is opened again by its deep link at each size so it lays out fresh, and the text size goes back to normal afterwards.
- **Landscape:** the device is rotated. A screen that stays in portrait is reported for review. Turn off with `native.orientation: false`.
- **Keyboard walk** (Android, `--keyboard`): presses Tab on an external keyboard, up to `native.maxTabStops` times (default 60), and notes where focus goes and whether it can be seen.
- **Platform audit** (iOS, on by default): Xcode's `performAccessibilityAudit` as a second opinion. Its findings are never `violation`.

Findings from the larger text and landscape captures name them in the report's viewport, for example `Pixel 8 (Android 15) · text 200%`. Checks run on the captures, so they give the same result whether the app ran on an emulator today or was recorded last week.

## Keyboard walk

The keyboard walk is Android only (on iOS, `--keyboard` is ignored). iOS needs Full Keyboard Access, which Clear A11Y does not drive yet. The walk checks that every control you can tap can also be reached with Tab, that focus never gets stuck on one control, that Tab does not jump back up the screen, and that the focused control looks different from the unfocused one (it compares screenshot crops). Unreachable controls are only reported when the walk went all the way around the screen and back to the first control: a walk that hits the `maxTabStops` limit first proves nothing about the controls it did not get to. Reaching that limit is now reported: the keyboard rules are marked incomplete on that screen, so the run is `partial` and a keyboard finding there is never counted fixed just because the walk didn't get to it (raise `native.maxTabStops` to trade that back). The walk also ends early when focus stays on the same control, or on nothing, for 6 presses in a row, and that walk proves nothing about unreached controls either: `native/keyboard-unreachable` is marked incomplete on that screen. A control that already has focus when the screen opens (Android does this after an earlier keyboard walk) is recorded as the first stop, number 0; it is not checked for a visible focus style, because the screenshot taken before the walk may already show it.

## Exploring

`--explore` (or `native.explore.enabled`) finds screens you did not list. On each scanned screen it taps each control once, starting from a freshly opened screen every time, and when a tap shows a screen it has not seen yet, it scans that screen too. A screen found this way is reported on the URL of the screen it was found from, with the state `tap:<selector of the control>` (for example `tap:id=open_menu`). It goes one level deep: it does not explore the screens it finds.

It is bounded by `native.explore.maxScreens` (default 10 new screens) and `native.explore.maxTaps` (default 30 taps) per scanned screen. It never types text and never taps text fields. It skips any control whose label, text or `testID` contains one of these words, even inside a longer word: delete, remove, sign out, log out, pay, purchase, buy, order, submit, send, call, uninstall, reset. It also skips any control named with a phrase from the never-press list every engine shares (`NEVER_PRESS_PHRASES` in `@clear-a11y/core`: wipe, erase, discard, close account, clear history, unsubscribe, checkout, transfer, donate and the rest), matched as whole words, so a `testID` like `close_account_button` counts. It is off by default. Run it on a test build and a test account, not on one with real data.

## React Native source mapping

Set `native.sourceRoot` (or `--source-root src`) to your React Native source folder. When a finding is on an element with a `testID`, the finding gets the file and line that sets it (and the component, when it can tell), so a developer can jump straight to the code. Clear A11Y reads `.js`, `.jsx`, `.ts` and `.tsx` files as text and never runs them. It finds literal values only (`testID="cart_button"`, also `nativeID`), skips `node_modules`, build output and test files, and ignores a `testID` that is set in more than one place, because it cannot tell which one the finding is about.

Without a `testID` the finding still has the element's position in the screen tree. Adding unique `testID`s to your controls makes findings easier to place, and also keeps their selectors stable between scans.

Scanning the repo (`clear-a11y scan ./my-app`) also runs the React Native source rules from the table, with no device. See [Repo scanning](repo-scanning.md#react-native).

## TalkBack confirmation (opt-in, experimental)

With `--screen-reader` (or `native.screenReader`), Android screens are also read with TalkBack: Clear A11Y turns TalkBack on, swipes through the screen up to 40 times, records what it says and turns TalkBack off again. That speech only **confirms** findings, for example that a button really is announced as "unlabeled", and raises their confidence. It never adds or removes a finding, and never changes a tier. It needs TalkBack on the emulator and takes time, so it is off by default. See [ADR 0015](adr/0015-real-screen-reader-confirmation.md) for why a real screen reader confirms and does not decide.

## The iOS audit

On iOS, Clear A11Y also runs Xcode's accessibility audit on each screen (`native.audit`, on by default) and reports its issues as `native/platform-audit`, always `likely`. Each audit issue is one finding, mapped to one criterion (contrast to 1.4.3, Dynamic Type and clipped text to 1.4.4, hit regions to 2.5.8, descriptions, traits and element detection to 4.1.2). Audit types without a WCAG mapping are skipped. The audit is a separate opinion, so the same element can show up both as an audit issue and as a finding from one of the native rules, for example low contrast reported by `native/platform-audit` and by `native/contrast`.

## The AI label judge

When you configure an AI provider (see [Providers](providers.md)), each scanned screen also goes through `ai/native-label-quality`: Clear A11Y picks up to 20 labeled controls and images per screen, and your model says whether each label says what the control does. With the default `ai.images: true`, a screenshot crop of each element goes to the model too. With the default provider `none`, nothing leaves your machine.

## Recording captures

Add `--record <dir>` to keep what was captured:

```sh
clear-a11y scan app://com.example.shop --app app.apk \
  --screen myapp://home --screen myapp://settings --record recordings
```

Each scanned screen gets a folder, `<dir>/<platform>/<screen>/`, with a `capture.json` and the tree and screenshot files it names. Screens found by exploring are not recorded. A recording can be scanned again later with no device: `loadCaptures` from `@clear-a11y/device` reads the folders and `scanCaptures` from `@clear-a11y/runner` runs the checks on them. That is how Clear A11Y's own benchmark scores its native checks. Recordings contain your app's screens: do not commit ones from an app you do not own, and sanitize anything with real user data.

## Using it in your tests

`@clear-a11y/native-testing` scans screens from inside your own mobile tests, with the login and state your test already reached. With WebdriverIO, register the service and call `browser.a11yScan`:

```ts
// wdio.conf.ts
import { ClearA11yService } from '@clear-a11y/native-testing';

export const config = {
  services: ['appium', [ClearA11yService, { failOn: 'violation' }]],
  // ...
};

// checkout.e2e.ts
it('checkout screen has no accessibility violations', async () => {
  await $('~checkout').click();
  const findings = await browser.a11yScan('checkout');
  expect(findings.filter((f) => f.tier === 'violation')).toEqual([]);
});
```

For any other runner, hand over the page source and, for contrast checks, a screenshot:

```ts
import { createNativeA11y } from '@clear-a11y/native-testing';

const a11y = createNativeA11y({ failOn: 'violation' });
await a11y.scanScreen({
  platform: 'android',
  appId: 'com.example.shop',
  screen: 'checkout',
  source,
});
a11y.expectNoViolations();
await a11y.writeReports();
```

Detox has no view hierarchy API that works on both platforms, so there is no Detox plugin; use the generic function with your own page source. Test scans capture the one state your test is in, so the larger text, landscape, keyboard and iOS audit checks do not apply. The [package README](../packages/native-testing/README.md) has every option.

## From an AI agent: MCP `scan_app`

The local [MCP server](mcp.md) has a `scan_app` tool, so an agent in your editor can scan an app, read the findings and fix the code. It only talks to an Appium server on your own machine (`localhost`, `127.0.0.1` or `[::1]`), and it is not offered by the shared server's remote MCP endpoint.

## Limits

Native checks read the accessibility tree and the pixels. A scan with no findings is not proof that an app is accessible. What is not checked:

- **Whether a label means the right thing.** Without the AI judge, "Button 1" passes if a name exists.
- **Captions, audio descriptions and media.** Nothing is played.
- **Gestures other than tap.** Custom swipes, drags and multi-finger gestures that have no alternative are not found.
- **VoiceOver.** It cannot run in the iOS simulator, so there is no screen reader confirmation on iOS.
- **iOS keyboard use.** Full Keyboard Access walks are not supported yet.
- **Larger text on a real iPhone.** The text size is changed through the simulator, so turn that check off on devices.
- **Flutter** apps draw their own widgets. Turn on Flutter's semantics tree first or there is almost nothing to scan.
- **Instrumented checks** such as Android's Accessibility Test Framework, which need code inside the app.
- **Screens nobody reached.** Only the screens you list (and, with exploring, the ones a tap opens) are scanned.

A person with a real device and a real screen reader is still part of an accessibility review.

How this was decided, and what we left out: [ADR 0028](adr/0028-native-app-scanning.md) and [RFC 0001](rfcs/0001-native-app-scanning.md).
