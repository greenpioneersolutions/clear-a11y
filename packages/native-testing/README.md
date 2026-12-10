# @clear-a11y/native-testing

Run [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y) inside the mobile tests you already have. Your tests already sign in, open screens and fill forms in your Android or iOS app. This package scans each screen your test reaches, with the data the test has at that moment, and writes one report at the end.

- A WebdriverIO service: `await browser.a11yScan('checkout')` scans the screen the test is on.
- A runner-neutral API, `createNativeA11y()`, for any test runner that can read the page source (Appium XML) of the screen.
- `expectNoViolations()` fails a test on new `violation`s by default. Pick another tier with `failOn`, or keep known findings from failing with a `baseline` report.
- One merged report (`report.json` and `report.html` by default) for every screen scanned, with findings deduplicated by id. Screens an engine did not finish (`incompletePages`) and opt-in families that did not finish (`incompleteFamilies`) are carried into the merged report, so a later retest or run comparison doesn't count their findings as fixed.

## Install

```sh
npm install --save-dev @clear-a11y/native-testing
```

Needs Node.js 22.13 or newer, and tests that drive your app through Appium 3 (the `uiautomator2` driver for Android, `xcuitest` for iOS: `npm i -g appium`, then `appium driver install uiautomator2` or `appium driver install xcuitest`). Appium is not bundled.

## WebdriverIO

Register the service in `wdio.conf.ts`:

```ts
import { ClearA11yService } from '@clear-a11y/native-testing';

export const config: WebdriverIO.Config = {
  // ...your Appium capabilities, e.g.
  // capabilities: [{ platformName: 'Android', 'appium:appPackage': 'com.example.shop', ... }],
  services: ['appium', [ClearA11yService, { failOn: 'violation', outDir: 'clear-a11y-report' }]],
};
```

Then scan screens from your tests. `a11yScan` returns the findings of that screen:

```ts
describe('checkout', () => {
  it('has no accessibility violations', async () => {
    await $('~Cart').click();
    const findings = await browser.a11yScan('cart');
    expect(findings.filter((f) => f.tier === 'violation')).toEqual([]);
  });
});
```

The service reads the platform from `platformName` and the app from `appium:appPackage` (Android) or `appium:bundleId` (iOS), falling back to `native.platform` and `native.appId` in `config`. The device label in the report comes from `appium:deviceName` and `appium:platformVersion`. It asks Appium for the screen density (`mobile: deviceInfo` on Android, `mobile: deviceScreenInfo` on iOS) so sizes are measured in dp and points, as the platform guidelines use them.

The merged report is written when the session ends (the `after` hook), if the session scanned at least one screen. WebdriverIO runs each spec file in its own worker, and each worker writes its own report into `outDir`: give each worker its own `outDir`, or run the scanning specs in one worker, if you need every screen in one report.

For TypeScript, declare the command once in your project:

```ts
// a11y.d.ts
import type { Finding } from '@clear-a11y/native-testing';

declare global {
  namespace WebdriverIO {
    interface Browser {
      a11yScan(screen: string): Promise<Finding[]>;
    }
  }
}
```

## Any other test runner

If your runner can give you the page source of the current screen (Appium's XML from UiAutomator2 or XCUITest), use the runner-neutral API:

```ts
import { createNativeA11y } from '@clear-a11y/native-testing';

const a11y = createNativeA11y({ outDir: 'clear-a11y-report' });

// In a test, after the app shows the checkout screen:
await a11y.scanScreen({
  platform: 'android',
  appId: 'com.example.shop',
  screen: 'checkout',
  source: await driver.getPageSource(), // raw UiAutomator2 / XCUITest XML
  screenshot: pngBytes, // optional: enables contrast checks
  scale: 2.625, // Android: display density / 160. iOS: the screen scale (2 or 3). Default 1.
  device: 'Pixel 8 (Android 15)', // optional label for the report
});
a11y.expectNoViolations(); // throws an Error listing up to 20 findings

// After all tests:
await a11y.writeReports(); // returns the written file paths
```

`a11y.findings()` returns every finding scanned so far, deduplicated. `expectNoViolations(findings)` checks only the findings you pass, for example the ones one `scanScreen` call returned.

### Detox

Detox has no cross-platform API for the accessibility hierarchy, so there is no Detox adapter. If you can get UiAutomator2 or XCUITest page source for a screen yourself, pass it to `createNativeA11y().scanScreen()` as above.

## Options

| Option     | Default            | What it does                                                                                                                    |
| ---------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `failOn`   | `'violation'`      | Lowest tier that fails `expectNoViolations` (`violation`, `likely`, `needs-review`), or `'off'`. Falls back to `config.failOn`. |
| `baseline` | none               | A previous `report.json`; findings already in it never fail a test. A missing file counts as an empty baseline.                 |
| `outDir`   | `.clear-a11y`      | Where the report (and evidence crops) are written.                                                                              |
| `formats`  | `['json', 'html']` | Report formats: `json`, `sarif`, `html`.                                                                                        |
| `config`   | `{}`               | A Clear A11Y config (engine options, AI provider, `native.appId`, `native.platform`).                                           |

## What gets checked

Each scan checks the screen as your test left it: labels, roles, reading order, target size and, with a screenshot, contrast. The checks that need Clear A11Y to drive the app are not run here, because your test drives it: larger text sizes, rotating to landscape, the keyboard walk and the iOS accessibility audit. Run `clear-a11y scan app://<appId>` for those.

Full guide: [Native apps](https://greenpioneersolutions.github.io/clear-a11y/guides/native/) ([source](../../docs/native.md)). Design: [ADR 0028](../../docs/adr/0028-native-app-scanning.md).
