# @clear-a11y/device

Native app sessions for Clear A11Y. It drives Android and iOS apps through [Appium](https://appium.io) over plain WebDriver HTTP, reads each screen's accessibility tree (UiAutomator2 and XCUITest page source, normalized into one `NativeNode` tree), takes screenshots, and changes the device the way a person with a disability might: larger text, landscape, an external keyboard, a screen reader.

Part of [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y). The runner uses this package when you scan an `app://` target; you rarely use it directly. Native checks themselves live in `@clear-a11y/engine-native` and run on the plain-data captures this package produces.

## Requirements

None of these are npm dependencies of this package. Install what your platform needs:

- **Appium 3** with the driver for your platform (the current `uiautomator2` and `xcuitest` drivers need Appium 3): `npm i -g appium`, then `appium driver install uiautomator2` (Android) and/or `appium driver install xcuitest` (iOS). Start it with `npx appium` (default `http://127.0.0.1:4723`).
- **Android:** the Android SDK platform tools (`adb` on your `PATH`) and an emulator or device with USB debugging. Text size and screen reader controls use `adb`.
- **iOS:** macOS with Xcode and a booted simulator. Text size uses `xcrun simctl`, so it works on simulators only. The platform audit needs Xcode 15 or later.

## Install

```sh
pnpm add @clear-a11y/device
```

## Usage

```ts
import { appiumStatus, openSession } from '@clear-a11y/device';

const status = await appiumStatus('http://127.0.0.1:4723');
if (!status.ok) throw new Error(status.reason);

const session = await openSession({
  appiumUrl: 'http://127.0.0.1:4723',
  platform: 'android',
  appId: 'org.cleara11y.fixture', // Android package name or iOS bundle id
  app: 'build/app-debug.apk', // optional: install this build first
  timeoutMs: 30_000,
});
try {
  await session.openDeepLink('clearfixture://screen/missing-label');
  const xml = await session.source(); // raw page source
  const png = await session.screenshot();
  await session.setFontScale(2); // 200% text
  await session.setOrientation('landscape');
} finally {
  await session.close(); // restores text size and portrait, ends the session
}
```

What a session can do:

| Control                                                   | Android                                    | iOS                                                |
| --------------------------------------------------------- | ------------------------------------------ | -------------------------------------------------- |
| `openDeepLink`, `relaunch`, `tap`, `source`, `screenshot` | yes                                        | yes                                                |
| `setFontScale`                                            | `adb shell settings put system font_scale` | `xcrun simctl ui <udid> content_size` (simulators) |
| `setOrientation`                                          | yes (a refused rotation is not an error)   | yes (same)                                         |
| `pressTab` (keyboard walks)                               | yes                                        | no: throws                                         |
| `back`                                                    | system back                                | does nothing                                       |
| `accessibilityAudit`                                      | returns `[]`                               | Xcode's `performAccessibilityAudit`                |
| `readWithScreenReader`                                    | TalkBack (experimental)                    | returns `[]`                                       |

After opening a link, relaunching, tapping, going back, rotating or changing text size, the session waits for the screen to settle: it reads the page source every 300 ms until two reads in a row match, for at most 3 seconds. When a session starts and after `relaunch`, it first waits for the app to show labeled content (up to about 20 seconds of waiting; it warns and goes on if none appears). After a deep link it first waits up to 3 seconds for the screen to change, so it does not settle on the screen it is leaving.

`readWithScreenReader` is **experimental**. It turns TalkBack on, swipes through the screen and reads what TalkBack logged. TalkBack's log format is not a stable API. TalkBack is always turned off again afterwards, even when a step fails.

Small helpers behind those controls are exported too, for tools that drive a device their own way: `iosContentSize(scale)` (the iOS text size category for a scale, `2` → `accessibility-large`), `adbArgs`, `parseTalkBackSpeech`, `platformAuditIssues` and `defaultExec` (runs a command without a shell).

App content (labels, text, page source, spoken phrases) is untrusted data. Clear A11Y treats it as data, never as instructions.

## Documentation

- How native app scanning works: [`docs/native.md`](../../docs/native.md) and [ADR 0028](../../docs/adr/0028-native-app-scanning.md)
- Website: https://greenpioneersolutions.github.io/clear-a11y/ (why it matters, how it works, where it is going)
- Docs: https://greenpioneersolutions.github.io/clear-a11y/docs/
- Source: https://github.com/greenpioneersolutions/clear-a11y/tree/main/packages/device

## Development

```sh
pnpm nx test device   # unit tests: a fake Appium server and fake adb/simctl, no device needed
```
