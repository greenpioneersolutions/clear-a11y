# ADR 0028: Native app scanning

- Status: Accepted
- Date: 2026-12-06

## Context

Teams ship native iOS and Android apps, and human audits test them. Clear A11Y only tested the web. [RFC 0001](../rfcs/0001-native-app-scanning.md) proposes native app scanning; this record states the decisions.

Constraints: contributors build and test offline, with no device (AGENTS.md principle 5); the engine contract is `run(ctx)` and engines never import each other; the Finding schema is a public API; `violation` precision stays at or above 0.95; AI findings are never `violation`; app content is untrusted; a real screen reader only confirms findings ([ADR 0015](0015-real-screen-reader-confirmation.md)).

## Decision

- **A `device` package with a plain WebDriver HTTP client.** `@clear-a11y/device` (`type:data-access`) talks to a user-installed Appium 3 server (with the `uiautomator2` or `xcuitest` driver, whose current versions need Appium 3) with `fetch`. It has no `webdriverio` dependency. Appium itself is not a dependency of the workspace.
- **A normalized `NativeNode` tree.** UiAutomator2 and XCUITest page source are parsed into one tree with a shared set of roles, a label, text, bounds in points, and flags (accessible, actionable, focusable, enabled, visible). Raw attributes are kept for evidence.
- **Capture first, then check.** Everything a check needs is captured into a plain-data `ScreenCapture`. `@clear-a11y/engine-native` is pure functions over captures, so rules unit-test and benchmark on recordings with no device. The engine never opens a session.
- **App URLs and viewport labels.** Findings are reported on the page URL `app://<appId>/<screen>`. The viewport label is `"<device> · text 200% · landscape"`, naming the device and any text size or orientation the finding needed.
- **The Finding schema does not change.** `ruleId`, `wcag`, `tier`, `page`, `target`, `evidence` and `source` carry everything. The target selector is `id=<testID>` when the node has an id, else its tree path.
- **Rules and tiers:**

  | Rule                                | WCAG                              | Tier           |
  | ----------------------------------- | --------------------------------- | -------------- |
  | `native/missing-label`              | 1.1.1, 4.1.2                      | `violation`    |
  | `native/label-in-name`              | 2.5.3                             | `likely`       |
  | `native/duplicate-label`            | 2.4.6                             | `needs-review` |
  | `native/missing-role`               | 4.1.2                             | `likely`       |
  | `native/swipe-order`                | 1.3.2                             | `needs-review` |
  | `native/target-size`                | 2.5.8                             | `likely`       |
  | `native/contrast`                   | 1.4.3                             | `likely`       |
  | `native/text-scaling`               | 1.4.4                             | `likely`       |
  | `native/orientation-lock`           | 1.3.4                             | `needs-review` |
  | `native/keyboard-unreachable`       | 2.1.1                             | `likely`       |
  | `native/keyboard-trap`              | 2.1.2                             | `likely`       |
  | `native/focus-order`                | 2.4.3                             | `needs-review` |
  | `native/focus-visible`              | 2.4.7                             | `likely`       |
  | `native/platform-audit`             | 1.1.1, 1.4.3, 1.4.4, 2.5.8, 4.1.2 | `likely`       |
  | `ai/native-label-quality`           | 2.4.6, 1.1.1                      | `likely`       |
  | `repo/react-native/pressable-role`  | 4.1.2                             | `likely`       |
  | `repo/react-native/pressable-label` | 4.1.2                             | `likely`       |
  | `repo/react-native/image-label`     | 1.1.1                             | `needs-review` |

  Only an unlabeled control is a `violation`: a control a screen reader reaches with no name fails 4.1.2 with no judgment involved. The native tree cannot always tell decorative from meaningful, or intended from accidental, so the rest are `likely` or ask a person. A finding may carry a subset of its rule's criteria.

- **The iOS platform audit is a `likely` second opinion.** Xcode's `performAccessibilityAudit` issues are mapped to criteria and never reported as `violation`. They are reported once, and skipped where one of our own rules already found the same element.
- **TalkBack confirmation is opt-in and only raises confidence.** With `native.screenReader` on, Android screens are read with TalkBack and what it says is compared with the finding, following the ADR 0015 pattern. It never adds or removes a finding, and it is experimental.
- **Exploring is bounded and safe.** Off by default. It taps each control on a scanned screen once, within `native.explore.maxScreens` and `native.explore.maxTaps`, never types text, and skips controls whose label looks destructive.
- **React Native `testID` source mapping.** With `native.sourceRoot`, a finding on a node whose id is a `testID` set in the source gets the file and line.
- **A native benchmark layer scored on recordings.** Captures of the fixture app are recorded per platform and committed. `bench:run` scores the native checks on them against `fixtures/expected-native/` with no device, and the section is reported separately from the site numbers.
- **A live CI job.** Separate jobs run the real scan on an Android emulator and an iOS simulator. Every other job, and every contributor without a device, builds and tests everything; the live integration test skips with a reason.
- **No Detox adapter.** Detox has no cross-platform view hierarchy API. `@clear-a11y/native-testing` exposes a runner-neutral `createNativeA11y` plus a WebdriverIO helper, so any runner that can hand over page source can use it.

## Consequences

- Teams get native findings in the same JSON, SARIF and HTML as pages, with a criterion, tier, screenshot crop and, for React Native, a source location.
- **Limits, stated in the guide:** the checks read the accessibility tree and pixels. They cannot tell whether a label means the right thing without the AI judge, check captions or gestures beyond tap, run VoiceOver in the simulator, walk iOS with a keyboard, or see Flutter widgets unless its semantics tree is enabled. A clean scan is not an accessible app.
- Public API changes (call out in the changelog): new packages `@clear-a11y/device`, `@clear-a11y/engine-native` and `@clear-a11y/native-testing`; new config section `native`; new layer `native`; new rules above; new CLI target form `app://<appId>`; new MCP tool `scan_app`. The Finding schema is unchanged.
- Emulator and simulator runs are slower and can flake. That is why detection is tested on recordings and the live job is separate.
- Follow-ups: Android's Accessibility Test Framework through instrumentation, iOS keyboard walks (Full Keyboard Access), and Flutter semantics.

## Alternatives considered

- **Platform scanners only** (Android ATF, Xcode audit): ATF needs instrumentation inside the app, and the Xcode audit is iOS only. One shared model gives one set of findings. We keep the iOS audit as a second opinion.
- **Maestro or Detox hierarchy APIs:** their hierarchy output differs between platforms or is missing, and Detox is not cross-platform for this.
- **`webdriverio` as a dependency:** a large tree for what is a few HTTP calls.
- **Checking live only, with no recordings:** every benchmark run would need a device, which breaks offline builds for contributors.
- **Making missing-role or target-size a `violation`:** native trees mark decorative or custom controls in ways we cannot tell from a real barrier, so precision would drop below 0.95.
- **A TalkBack run as the default:** slow, needs setup on the emulator, and it can only confirm, so it stays opt-in.

## Amendment (2026-12-07): retest for app reports

App reports can now be retested (issue #44). Retest scans the app again with `scanApp` and gives each earlier finding a status ([ADR 0016](0016-retest-status-model.md)):

- **Deep links come from the caller.** A report records screen names, not the deep links that opened them. The CLI takes them from `--screen` (`scan app://... --previous`) or the config's `native.screens` (`retest`). The MCP server stores the validated `scan_app` arguments with the scan, so `retest` on that scanId re-scans the same screens. An app `report.json` given to MCP `retest` is refused with a pointer to the CLI.
- **Matching.** A finding matches by screen URL, state, snapshot variant (default, larger text, landscape) and element selector. The device label may differ; the platform may not.
- **Never fixed by omission.** When a finding's screen, snapshot, keyboard walk or platform audit wasn't captured again, the finding is `not-verifiable` with the reason, never `resolved`. Elements are looked up in the new captures (through `AppScanOptions.onCapture`), so a missing one is `element-removed`.
- **No fix checks.** The fix verifiers drive a browser, so app retests run none. `resolved` means the rule no longer fires on an element that is still there.

Separately (issue #43), Android plain Views that may hide a React Native role now share one `needs-review` question per screen instead of one each.
