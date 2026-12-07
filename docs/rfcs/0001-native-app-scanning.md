# RFC 0001: Native app scanning

- Status: Accepted
- Author(s): Clear A11Y maintainers
- Date: 2026-12-06
- Issue: native app scanning (tracked in [S17](../slices/S17-native-apps.md))

## Summary

Scan native iOS and Android apps, the way we scan websites. Clear A11Y drives an emulator, simulator or device through Appium, captures each screen (its accessibility tree, a screenshot, the screen at larger text sizes, in landscape, with a keyboard walk and the platform's own audit), and runs deterministic native checks on those captures. An AI judge reviews label quality, React Native source is mapped back to `testID`s, and the findings come out in the same `Finding` and `ScanResult` shapes as every other scan. It works from the CLI (`clear-a11y scan app://...`), the MCP server, the server and desktop app, and inside a team's own mobile tests.

## Motivation

Native apps are a large share of what teams ship, and human audits cover them. We cannot test them today.

[WCAG2ICT](https://www.w3.org/TR/wcag2ict-22/) applies WCAG to non-web software, so the success criteria we already measure (names and roles 4.1.2, target size 2.5.8, contrast 1.4.3, text resize 1.4.4, orientation 1.3.4, keyboard 2.1.1) have direct native equivalents. The barriers are the same ones: an icon button with no label, a tiny close button, low contrast text, text that is cut off at 200%, a screen locked to portrait.

The principles in AGENTS.md carry over. Anything that can be measured (bounds, labels, pixels, focus) is measured in code. AI handles meaning only.

## Detailed design

### Architecture

A new data-access package, `@clear-a11y/device`, drives Appium over plain WebDriver HTTP and normalizes UiAutomator2 (Android) and XCUITest (iOS) page source into one `NativeNode` tree. Everything a check needs is captured into a plain-data `ScreenCapture` (the default snapshot, larger text sizes, landscape, a keyboard walk, the platform audit and screen reader speech). A new engine, `@clear-a11y/engine-native`, is a set of pure functions over captures, so its rules unit-test and benchmark on recordings with no device. The runner coordinates sessions, captures, engines, exploring and source mapping, and returns a normal `ScanResult`.

### Capture model

One screen is captured in several configurations, because many native barriers only show up when something changes:

- **default**: portrait, default text size. Tree, screenshot, screen size, scale.
- **font scaled**: the same screen at each size in `native.fontScales` (default 200%), for 1.4.4.
- **landscape**: after rotating, for 1.3.4. A screen that stays portrait is locked.
- **keyboard walk** (Android): Tab presses with a screenshot crop at each stop, for reachability, focus visibility, order and traps.
- **platform audit** (iOS): Xcode's `performAccessibilityAudit`, as a second opinion.
- **spoken** (Android, opt-in): what TalkBack says while swiping through the screen.

### Projects

| Project                      | Path                      | Tags                                 | Role                                                                                                        |
| ---------------------------- | ------------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `@clear-a11y/device`         | `packages/device`         | `type:data-access`, `publish:public` | Appium session, page source to `NativeNode`, screen capture, pixels, recordings.                            |
| `@clear-a11y/engine-native`  | `packages/engines/native` | `type:engine`, `publish:public`      | Native rules over captures. Never imports another engine.                                                   |
| `@clear-a11y/native-testing` | `packages/native-testing` | `type:feature`, `publish:public`     | `createNativeA11y`: scan from inside a team's own mobile tests (runner-neutral, with a WebdriverIO helper). |

Also changed: `core` (a `native` config section and a `native` layer), `ai` (a native label judge), `repo` (React Native static rules and `testID` source mapping), `runner` (scan an app, scan captures, explore, record), `reporter` (app URLs), `cli`, `mcp-tools`, `server`, `queue`, `desktop`, `bench` and `fixtures`.

### Entry points

- CLI: `clear-a11y scan app://org.example.shop --app app.apk --screen myapp://home`.
- MCP: a `scan_app` tool.
- Server and desktop: accept `app://` targets. The server only runs them when `allowAppScans` is on.
- Tests: `@clear-a11y/native-testing`.

### Deterministic and AI

Labels, roles, bounds, contrast pixels, text clipping, orientation and keyboard behavior are measured in code. Whether a label is a good one ("Button 1" versus "Add to cart") is judgment, so an AI judge (`ai/native-label-quality`) handles it, with the default provider `none`. AI findings are never `violation`.

### Tiers

`native/missing-label` is a `violation` (deterministic, like axe-core's `button-name`). Almost everything else is `likely`, because a native tree cannot always tell a decorative element from a meaningful one. `duplicate-label`, `swipe-order`, `orientation-lock` and `focus-order` are `needs-review` with a yes/no question. The iOS platform audit is `likely` and never a `violation`. The full table is in [ADR 0028](../adr/0028-native-app-scanning.md).

### Evidence

Findings carry the WCAG criterion, a selector (`id=<testID>` or the node's path), the platform and screen as the page (`app://<appId>/<screen>`), a screenshot crop of the element, the node's attributes as `axTree`, and a source location when a React Native `testID` maps to a file and line.

### Configuration

A new `native` config section (app id, build, platform, Appium URL, device, screens, font scales, orientation, keyboard walk, audit, screen reader, explore limits, source root, timeout). The Finding schema does not change.

## Measurement

- A fixture Expo app (`fixtures/native/app`) with one screen per seeded barrier and correct-pattern screens, with expected findings in `fixtures/expected-native/`.
- Real captures of that app, recorded once per platform and committed as plain files, so the **native benchmark layer** scores the checks on every CI run with no device (`pnpm nx run bench:run -- --filter=native`).
- A **live CI job** runs the real scan against an emulator and a simulator, and fails when a seeded barrier is missed or a correct-pattern screen gets a finding.
- Expected effect: new native layer in the benchmark; no change to web recall. Precision of `violation` stays at or above 0.95 on the native layer.

## Security and privacy

- Appium 3 (with its `uiautomator2` or `xcuitest` driver) is installed and run by the user, locally. We do not bundle it or start a remote device farm.
- The server only runs app scans when `allowAppScans` is on, because they drive a device on the server's machine.
- Exploring taps each control once, never types text and skips controls that look destructive (delete, remove, sign out, pay, buy, and similar words).
- Page source, labels, text and spoken phrases are untrusted data. They never steer an AI judge, which gets them as quoted data with the same prompt-injection hardening as page content.
- Screenshots and trees go to a model only when the user configured one. Recorded captures are committed only for our own fixture app.

## Accessibility of anything we ship

Native findings show in the existing HTML report like any page: `app://<appId>/<screen>` is the page, the screenshot crop is the evidence. The report already passes Clear A11Y with zero `violation`s, and the dogfood scan covers a report that contains app findings. The docs page is plain Markdown under the same docs-site dogfood scan.

## Drawbacks

- Emulators and simulators are slow and flaky. That is why checks run on recordings, and only a separate CI job needs a device.
- Appium is a heavy tool to install. We keep it out of the dependency tree and say plainly what is needed.
- A larger surface to maintain: two platforms, two page source formats, and a fixture app that follows Expo releases.

## Alternatives

- **Platform scanners only.** Android's Accessibility Test Framework needs instrumentation inside the app under test. Xcode's accessibility audit runs only on iOS. Neither gives one set of findings, tiers and evidence across both platforms. We use the iOS audit as a second opinion.
- **Maestro or Detox hierarchy APIs.** Their view hierarchy output is not the same on both platforms, and Detox is not cross-platform at all for this. Appium's page source is the common ground, and `createNativeA11y` can be called from any runner.
- **Using webdriverio as a dependency.** Appium speaks plain WebDriver HTTP, which `fetch` handles. Keeping webdriverio out keeps the package small.

## Unresolved questions

- Android's Accessibility Test Framework through instrumentation, for checks we cannot make from the tree.
- iOS keyboard walks (Full Keyboard Access) are not supported yet.
- VoiceOver cannot run in the simulator, so screen reader confirmation is Android only.
- Flutter draws its own widgets: it needs its semantics tree enabled before there is anything to scan.
