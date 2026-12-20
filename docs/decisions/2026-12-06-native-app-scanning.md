## 2026-12-06: Native app scanning

- **Decision:** An `app://<appId>` target is the opt-in; there is no `engines.native` toggle. Web scans never start Appium.
- **Why:** A native scan needs a device and an Appium server the user runs, so asking for an app target is already an explicit choice.
- **Alternatives:** An `engines.native` flag (one more thing to turn on with no case where it is useful off).

- **Decision:** Appium 3 with the current `uiautomator2` and `xcuitest` drivers, driven over plain W3C WebDriver HTTP. Appium is installed by the user, not a dependency.
- **Why:** The current drivers refuse to install on Appium 2. A small HTTP client keeps `@clear-a11y/device` free of webdriverio and lets tests fake the server.
- **Alternatives:** webdriverio as a dependency; supporting Appium 2 with older drivers.

- **Decision:** No Detox adapter. `@clear-a11y/native-testing` ships the runner-neutral `createNativeA11y` and a WebdriverIO service.
- **Why:** Detox has no cross-platform API for the accessibility hierarchy, so an adapter would scan less than Appium does.
- **Alternatives:** A Detox adapter with Android-only checks.

- **Decision:** Android's Accessibility Test Framework is not used. Xcode's `performAccessibilityAudit` is used on iOS as a `likely` second opinion (`native/platform-audit`) and is not part of the expected findings.
- **Why:** ATF needs instrumentation inside the app under test. The Xcode audit runs through XCUITest with no app changes.
- **Alternatives:** Asking users to add ATF to their app.

- **Decision:** On Android, a tappable element whose class is exactly `android.view.View` and has no role gets `native/missing-role` as `needs-review` with a question, not `likely`.
- **Why:** Checked on an emulator: React Native reports roles without an Android widget class (`link`, `header`) that way and TalkBack announces them through a role description the page source does not list. A pressable with no role is `android.view.ViewGroup`. A native custom view with no role is also `android.view.View`, so it is still reported, for a person to confirm.
- **Alternatives:** Skipping plain Views (misses real custom views); keeping `likely` (false positives on every React Native link).

- **Decision:** The keyboard walk records a control that is already focused before the first Tab as stop 0 (no unfocused crop), and ends after 6 presses in a row on the same node or on none.
- **Why:** Out of touch mode Android focuses the first control as a screen opens, which made the walk report it last. Pressing Tab 60 times on a one-control screen saved 120 crops and found nothing the trap check (5 in a row) would not.
- **Alternatives:** Tapping the screen to return to touch mode (could activate a control).

- **Decision:** The iOS parser merges a labeled element with its only child when both have the same type, label and frame, keeping the outer identifier.
- **Why:** XCUITest on iOS 27 lists each text twice (outer element with the `testID`, inner accessible copy). Without merging, labels and visible text doubled and findings lost their ids.
- **Alternatives:** Ignoring inaccessible elements (loses the ids).

- **Decision:** This work used the user's pasted delivery workflow. Its developer-portal card, Academy lessons and changelog fragments do not exist in this repo, so the branch is `feat/native-apps`, docs go to the docs site, and `nx release` writes the changelog from the conventional commits.
- **Why:** Map each step to what this repo has instead of inventing new systems.
