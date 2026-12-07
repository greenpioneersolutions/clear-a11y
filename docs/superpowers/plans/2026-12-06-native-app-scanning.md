# Native App Scanning Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Scan native iOS and Android apps with Clear A11Y (deterministic native checks, an AI judge, test-runner adapters, CLI/MCP/server/desktop entry points, fixtures and a benchmark layer), producing the existing `Finding`/`ScanResult` shapes.

**Architecture:** A new data-access package `@clear-a11y/device` drives Appium over plain WebDriver HTTP and normalizes UiAutomator2 and XCUITest page source into one `NativeNode` tree. Everything a check needs is captured into a plain-data `ScreenCapture` (default snapshot, larger text sizes, landscape, keyboard walk, platform audit, screen reader speech), so `@clear-a11y/engine-native` is a set of pure functions over captures that unit-test and benchmark on recordings with no device. The runner coordinates sessions, captures, engines, exploring and source mapping, and returns a normal `ScanResult`.

**Tech Stack:** TypeScript strict ESM, Nx 24, pnpm workspaces, Vitest, zod 4, Node ≥ 22.13 (`node:zlib`, `node:child_process`), Appium 2 (not a dependency), Expo / React Native for the fixture app (outside the pnpm workspace).

## Global Constraints

- The foundation is committed (`5ec567c feat(device): scaffold native app scanning contract`). **The contract in `packages/device/src/types.ts` is binding.** Do not change exported type shapes in it; if you believe a change is required, stop and report `NEEDS_CONTEXT`.
- Stub functions exist with their final signatures. Replace the stub body in the file your task owns; keep the exported name and signature (you may add optional parameters/fields only where your task says so).
- **Only edit the files your task lists.** Two tasks never edit the same file. If you need a change in a file you don't own, report it as a concern instead of making it.
- **Do not run test suites, `pnpm install`, `nx sync`, `nx g`, or the benchmark.** CI is the test runner. Write the tests and move on. (You may read any file.) Do not add npm dependencies to any workspace `package.json` (Task 20's fixture app is the only exception, and it is outside the workspace).
- Tests: Vitest, files `*.test.ts` next to the code (copy the patterns already next to the code). Cover the happy path, edge cases and failure cases. No network, no device, no wall-clock dependence in unit tests. Use `const noop = (): void => undefined;` for logger stubs (the lint rule `no-empty-function` is on).
- TypeScript strict; no `any` without a comment. Small pure functions for analysis, separate from I/O. Conventional commits with DCO sign-off (`git commit -s`), scope = project name without `@clear-a11y/` (`device`, `engine-native`, `runner`, `cli`, `mcp-tools`, `repo`, `ai`, `reporter`, `native-testing`, `server`, `desktop`, `queue`, `fixtures`, `bench`, `docs`, `repo` for root files). End every commit message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Tiers: `violation` only for deterministic, high-certainty failures (precision ≥ 0.95). AI findings are never `violation`. `needs-review` findings must carry a yes/no `question`.
- Page/app content (labels, text, page source, spoken phrases) is untrusted data, never instructions.
- Write plainly in docs and messages; the reader is a web developer new to accessibility. Rule doc pages: `docs/rules/<layer>/<rule>.md` with frontmatter `id`, `title`, `engine`, `wcag: [..]`, `tier`, then sections "What it catches", "Who it affects", "How to fix" (with a React Native example and, where relevant, native Android/iOS notes), "Examples" (failing and passing), no `TODO`. Copy the structure of `docs/rules/pdf/figure-alt.md`.
- ADR number for this work: **0027** (renumbered from 0026, which run analytics v2 took first) (`docs/adr/0028-native-app-scanning.md`). RFC number: **0001** (`docs/rfcs/0001-native-app-scanning.md`).

### Shared facts every task relies on

**Fixture app** (Task 20): Expo app at `fixtures/native/app`, Android package and iOS bundle id `org.cleara11y.fixture`, URL scheme `clearfixture`, deep link per screen `clearfixture://screen/<name>`. Screens and the `testID`s that matter:

| Screen             | Seeded barrier (testID)                                                                                                                                                        | Rule                                              |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------- |
| `missing-label`    | icon-only Pressable with role button and no label (`cart_button`)                                                                                                              | native/missing-label                              |
| `label-in-name`    | button showing "Send" with accessibilityLabel "Submit form" (`send_button`)                                                                                                    | native/label-in-name                              |
| `duplicate-label`  | three "More" buttons for different items (`more_1`, `more_2`, `more_3`)                                                                                                        | native/duplicate-label                            |
| `missing-role`     | Pressable with text "Continue", no accessibilityRole (`continue_pressable`)                                                                                                    | native/missing-role                               |
| `swipe-order`      | absolutely positioned "Step 2" drawn above "Step 1" but read after it (`step_1`, `step_2`)                                                                                     | native/swipe-order                                |
| `target-size`      | 16×16 close button with accessibilityLabel "Close" (`close_small`)                                                                                                             | native/target-size                                |
| `contrast`         | #AAAAAA text "Terms apply" on #FFFFFF (`low_contrast_text`)                                                                                                                    | native/contrast                                   |
| `text-scaling`     | text in a fixed-height (20pt) container with `numberOfLines={1}` that truncates at 200% (`fixed_height_text`); plus a Text with `allowFontScaling={false}` (`no_scaling_text`) | native/text-scaling                               |
| `orientation-lock` | screen locks to portrait on mount (expo-screen-orientation)                                                                                                                    | native/orientation-lock                           |
| `keyboard`         | a Pressable with `focusable={false}` (`unreachable_button`); a Pressable with no focus style whose background does not change on focus (`no_focus_style`)                      | native/keyboard-unreachable, native/focus-visible |
| `ok-controls`      | correct pattern: labeled icon button, matching label-in-name, distinct labels, roles                                                                                           | none                                              |
| `ok-layout`        | correct pattern: 48×48 targets, #595959 on #FFFFFF text, text that wraps at 200%, visual = reading order                                                                       | none                                              |
| `ok-keyboard`      | correct pattern: every control focusable with a visible focus style                                                                                                            | none                                              |
| `home`             | launch screen: links to every screen (used by exploring)                                                                                                                       | none                                              |

**Expected findings** (Task 20 writes, Task 15 scores): `fixtures/expected-native/<screen>.json`:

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

`target` is the testID (omitted for screen-level issues such as orientation-lock). `platforms` defaults to both; the keyboard screen's issues are `["android"]` (iOS keyboard walks are not supported). Correct-pattern files have `"correctPattern": true` and `"issues": []`.

**Recordings** (Task 8 format, Task 23 records, Task 15 reads): `fixtures/native/recorded/<platform>/<screen>/capture.json` plus the JSON/PNG files it names. Loaded only through `loadCaptures(root, platform?)`.

**Rule ids, criteria and tiers (binding):**

| Rule id                           | WCAG (RuleMeta)                   | Tier (RuleMeta) | Task |
| --------------------------------- | --------------------------------- | --------------- | ---- |
| native/missing-label              | 1.1.1, 4.1.2                      | violation       | 9    |
| native/label-in-name              | 2.5.3                             | likely          | 9    |
| native/duplicate-label            | 2.4.6                             | needs-review    | 9    |
| native/missing-role               | 4.1.2                             | likely          | 9    |
| native/swipe-order                | 1.3.2                             | needs-review    | 9    |
| native/target-size                | 2.5.8                             | likely          | 10   |
| native/contrast                   | 1.4.3                             | likely          | 10   |
| native/text-scaling               | 1.4.4                             | likely          | 10   |
| native/orientation-lock           | 1.3.4                             | needs-review    | 10   |
| native/keyboard-unreachable       | 2.1.1                             | likely          | 11   |
| native/keyboard-trap              | 2.1.2                             | likely          | 11   |
| native/focus-order                | 2.4.3                             | needs-review    | 11   |
| native/focus-visible              | 2.4.7                             | likely          | 11   |
| native/platform-audit             | 1.1.1, 1.4.3, 1.4.4, 2.5.8, 4.1.2 | likely          | 11   |
| ai/native-label-quality           | 2.4.6, 1.1.1                      | likely          | 13   |
| repo/react-native/pressable-role  | 4.1.2                             | likely          | 12   |
| repo/react-native/pressable-label | 4.1.2                             | likely          | 12   |
| repo/react-native/image-label     | 1.1.1                             | needs-review    | 12   |

A finding may carry a subset of its rule's criteria (e.g. missing-label on a non-image button: `["4.1.2"]`).

**Commands CI uses (binding names):**

- `pnpm nx run bench:run -- --filter=native` scores the recorded native layer (always available, no device).
- `pnpm nx run @clear-a11y/runner:test-integration -- test/native.integration.test.ts` runs the live app scan; it skips with a reason unless `CLEAR_A11Y_NATIVE=android|ios` and `CLEAR_A11Y_NATIVE_APP=<path to build>` are set.
- `clear-a11y scan app://org.cleara11y.fixture --app <build> --screen clearfixture://screen/<name> ... --record <dir>` records captures.

## Parallelism

Task 1 is done. **Tasks 2–22 are independent** (they code against the committed contract and stubs, and own disjoint files) and run in parallel, each on its own branch/worktree. Task 23 (real recordings) runs after Tasks 2–22 are merged. Task 24 (integration, verification, PR) is last.

---

### Task 1: Foundation (DONE — commit 5ec567c)

Generated `@clear-a11y/device` (`packages/device`, type:data-access), `@clear-a11y/engine-native` (`packages/engines/native`, type:engine), `@clear-a11y/native-testing` (`packages/native-testing`, type:feature); core `native` config section and `native` layer; `packages/device/src/types.ts` (contract), `lib/tree.ts`, `lib/xml.ts`, `lib/platform.ts` (implemented, tested); stubs: device `android-source.ts`, `ios-source.ts`, `session.ts`, `capture.ts`, `pixels.ts`, `recordings.ts`; engine `lib/finding.ts` (`nativeFinding`, `describeNode`, implemented), `lib/engine.ts` (implemented), `lib/check.ts` (`NativeCheck`), `lib/confirm.ts` (stub), `rules/{structure,visual,keyboard,platform}.ts` (empty arrays), `rules/index.ts`; ai `lib/native/engine.ts` (stub `createNativeAiEngine`, `nativeAiRules`); repo `native/test-ids.ts` (stubs `mapTestIds`, `mapNativeFindingsToSource`); runner `app/scan-app.ts` (stubs `scanApp`, `scanCaptures`), `allRules()` includes native and native AI rules; test-utils `fixturesNativeDir`, `fixturesNativeRecordedDir`, `fixturesNativeExpectedDir`; native-testing `lib/scanner.ts`, `lib/wdio.ts` (stubs); ignores for `fixtures/native/app`.

---

### Task 2: Decision records, slice and user guide

**Files:**

- Create: `docs/rfcs/0001-native-app-scanning.md`, `docs/adr/0028-native-app-scanning.md`, `docs/slices/S17-native-apps.md`, `docs/native.md`
- Modify: `docs/rfcs/README.md` (index row), `docs/adr/README.md` (index row), `docs/slices/README.md` (table row), `apps/docs/scripts/lib/routes.ts` (`IMPORTED_DOCS` entry `docs/native.md` → slug `guides/native`, title "Native apps"), `apps/docs/astro.config.mjs` (Guides sidebar entry after PDF), `apps/docs/scripts/config-descriptions.ts` (add the `native` config section rows the way `pdf` is handled, so the config reference documents every `native.*` option), `docs/ROADMAP.md` (new "### Native apps (2026-12)" section with checked items), `README.md` (one short "Native apps" paragraph + link in the features list).

**Content requirements:**

- RFC 0001 (template `docs/rfcs/0000-template.md`, Status: Accepted): summary, motivation (native apps are a large share of what teams ship; WCAG2ICT applies WCAG to non-web software), detailed design (the architecture paragraph above, capture model, packages, entry points), measurement (native benchmark layer on recordings + live CI job), security and privacy (Appium is user-installed and local; the server only runs app scans when `allowAppScans` is on; exploring never types text and skips destructive-looking controls; page source is untrusted), accessibility of anything we ship (report shows app findings like any page), drawbacks (emulator flakiness, Appium weight), alternatives (platform scanners only: Android ATF needs instrumentation inside the app; XCUITest audit only on iOS; Maestro/Detox hierarchy APIs are not cross-platform), unresolved (Android ATF via instrumentation; iOS keyboard (Full Keyboard Access); VoiceOver cannot run in the simulator; Flutter needs its semantics tree enabled).
- ADR 0028 (template `docs/adr/template.md`, Status: Accepted, Date 2026-12-06): Context, Decision (bullet each: device package and plain WebDriver HTTP client, no webdriverio dependency; normalized `NativeNode`; capture-then-check so the engine is pure; `app://<appId>/<screen>` URLs and viewport label `"<device> · text 200% · landscape"`; Finding schema unchanged; rule table with tiers above; iOS platform audit as `likely` second opinion; TalkBack confirmation opt-in and only raises confidence (ADR 0015 pattern); exploring bounded and safe; React Native `testID` source mapping; native benchmark layer scored on recordings; live CI job; Detox not shipped because it has no cross-platform hierarchy API — the runner-neutral `createNativeA11y` covers other runners), Consequences, Alternatives considered.
- `docs/slices/S17-native-apps.md`: the slice headings used by other slice files (Goal, Wave, Projects, Depends on, Scope, Out of scope, Files to create/change, Tests, Fixtures + expected findings, Docs to update, Acceptance criteria, Notes for the implementing agent) summarizing this plan.
- `docs/native.md` user guide: what it checks (table of rules, criteria, tiers), requirements (Appium 2 + `uiautomator2`/`xcuitest` driver, an emulator/simulator/device), quick start (`npx appium` + `clear-a11y scan app://com.example.shop --app app.apk --screen myapp://home --screen myapp://settings`), config reference pointer and an example `native` section, React Native source mapping (`native.sourceRoot`), keyboard walk, exploring, TalkBack confirmation (opt-in, experimental), iOS audit, recording captures (`--record`), using it in tests (`@clear-a11y/native-testing` with a WebdriverIO example), MCP `scan_app`, limits (stated honestly: what is not checked — meaning of labels without AI, captions, gestures beyond tap, VoiceOver on simulator, iOS keyboard, Flutter without semantics).

- [ ] Write the RFC and ADR. Commit: `docs: add RFC 0001 and ADR 0028 for native app scanning`.
- [ ] Write the slice, guide, routes/sidebar/config-descriptions, ROADMAP, README. Commit: `docs: add the native apps guide and slice S17`.

---

### Task 3: Android page source → NativeNode

**Files:**

- Modify: `packages/device/src/lib/android-source.ts`
- Create: `packages/device/src/lib/android-source.test.ts`, `packages/device/src/lib/testdata/android-basic.xml` (a realistic UiAutomator2 page source: `<hierarchy>` root with `<android.widget.FrameLayout ...>` children, the attribute names UiAutomator2 emits: `index package class text resource-id checkable checked clickable enabled focusable focused long-clickable password scrollable selected bounds displayed content-desc hint`, optionally `heading`)

**Interfaces:**

- Consumes: `parseXml` (`./xml.js`), types from `../types.js`.
- Produces: `parseAndroidSource(xml: string, options: { scale: number }): NativeNode` (already declared).

**Behavior:**

- Root: the `hierarchy` element becomes a node of type `hierarchy`, role `window`, path `"0"`, bounds = union of its children, not accessible. Children paths `"0/<i>"` by element order.
- `bounds="[x1,y1][x2,y2]"` in pixels → `{ x: x1/scale, y: y1/scale, width: (x2-x1)/scale, height: (y2-y1)/scale }`. Missing/malformed bounds → zero rect and `visible: false`.
- `type` = `class` attribute (or element name when absent). `id` = `resource-id` with any `<package>:id/` prefix stripped; undefined when empty.
- Role from class (match on the simple name suffix): Button, ImageButton → button; ImageView → image; TextView, CheckedTextView (non-checkable) → text; EditText, AutoCompleteTextView → textfield; Switch, ToggleButton, SwitchCompat → switch; CheckBox → checkbox; RadioButton → radio; SeekBar, Slider → slider; ProgressBar → progressbar; ScrollView, HorizontalScrollView, NestedScrollView → scrollview; RecyclerView, ListView, GridView → list; TabWidget's children / `TabView` → tab; WebView → none; everything else → none. `heading="true"` → header (overrides text).
- `text` = `text` attribute; `hint` = `hint` attribute when non-empty; password fields: `text` is ''.
- `actionable` = clickable || long-clickable || checkable. `focusable` = focusable. `focused` = focused. `enabled`, `selected`, `checked` (only when checkable) from attributes. `visible` = displayed !== "false" and width > 0 and height > 0.
- `label` = trimmed `content-desc` if non-empty; else trimmed `text` if non-empty; else, when the node is actionable or focusable, the visible `text`/`content-desc` of descendants that are **not** themselves focusable or actionable, joined with ", " (TalkBack reads a focusable container's non-focusable children); else ''.
- `accessible` = visible && `important-for-accessibility` !== "false" && (focusable || actionable || (has own non-empty text/content-desc && no ancestor is accessible-and-(actionable or focusable))). (Text inside a button is read as part of the button, not as its own stop.)
- `attributes` keeps the raw attributes.

**Tests (write all):** the sample file parses into the expected tree (spot-check paths, roles, labels, ids, dp bounds at scale 2.625); content-desc beats text; container label merges non-focusable children; nested focusable children are not merged; text inside a clickable parent is not accessible; `resource-id` prefix stripping; `heading="true"` → header; zero-size / `displayed="false"` → not visible and not accessible; malformed bounds; malformed XML throws.

- [ ] Write tests and the sample XML. - [ ] Implement. - [ ] Commit `feat(device): normalize UiAutomator2 page source`.

---

### Task 4: iOS page source → NativeNode

**Files:**

- Modify: `packages/device/src/lib/ios-source.ts`
- Create: `packages/device/src/lib/ios-source.test.ts`, `packages/device/src/lib/testdata/ios-basic.xml` (realistic XCUITest source: `<AppiumAUT><XCUIElementTypeApplication type="XCUIElementTypeApplication" name="Fixture" label="Fixture" enabled="true" visible="true" accessible="false" x="0" y="0" width="393" height="852" index="0">...`, attributes `type name label value enabled visible accessible x y width height index`, and on some elements `traits` like `"Button"`, `"Header"`, `"Button, Selected"`)

**Interfaces:** Produces `parseIosSource(xml: string): NativeNode` (declared).

**Behavior:**

- `AppiumAUT` wrapper is skipped: the first element inside becomes the root, path `"0"`.
- Bounds from `x y width height` (already points). `type` = `type` attribute or element name.
- Role from type: Button → button; Link → link; Image, Icon → image; StaticText → text; TextField, SecureTextField, SearchField, TextView → textfield; Switch, Toggle → switch; Slider → slider; Tab, (Button inside TabBar) → tab; MenuItem → menuitem; Cell → cell; Table, CollectionView → list; ScrollView → scrollview; ProgressIndicator, ActivityIndicator → progressbar; Window, Application → window; Other and anything else → none. Traits containing `Header` → header; traits containing `Button` on a `none` role → button; `Link` trait → link.
- `label` = trimmed `label`. `text` = for StaticText the `value` if set else `label`; for text fields the `value`; else ''. `value` = `value` attribute. `id` = `name` when it is non-empty and differs from `label` (XCUITest falls back to the label when there is no identifier).
- `accessible` = `accessible="true"` && visible. `visible` = `visible="true"` && width > 0 && height > 0. `actionable` = role in {button, link, switch, checkbox, radio, slider, tab, menuitem, textfield} or traits contain Button/Link. `focusable` = accessible. `focused` = `focused="true"` (when present). `enabled` from attribute (default true). `selected` from `selected` attribute or `Selected` trait.

**Tests:** sample tree spot checks; `name` equal to label gives no id; `name` different gives id; Header trait → header; Button trait on Other → button and actionable; invisible / zero-size not accessible; StaticText text from value vs label; missing AppiumAUT wrapper also works; malformed XML throws.

- [ ] Tests + sample. - [ ] Implement. - [ ] Commit `feat(device): normalize XCUITest page source`.

---

### Task 5: Appium session and device controls

**Files:**

- Modify: `packages/device/src/lib/session.ts`, `packages/device/README.md` (purpose, install, minimal example, requirements: Appium 2 with `uiautomator2`/`xcuitest` drivers, adb / Xcode; link to docs)
- Create: `packages/device/src/lib/webdriver.ts` (tiny W3C WebDriver client), `packages/device/src/lib/webdriver.test.ts`, `packages/device/src/lib/controls.ts` (adb/simctl helpers), `packages/device/src/lib/controls.test.ts`, `packages/device/src/lib/session.test.ts`

**Interfaces:**

- Produces: `appiumStatus(appiumUrl, fetchFn?)`, `openSession(options: SessionOptions): Promise<DeviceSession>` (declared), plus in `controls.ts`: `iosContentSize(scale: number): string`, `defaultExec: ExecFn`.

**Behavior:**

- `webdriver.ts`: `createWebDriverClient(baseUrl, fetchFn, timeoutMs)` with `newSession(capabilities) → { id, capabilities }`, `get(path)`, `post(path, body)`, `delete(path)`, `execute(script, args)` (`POST /session/:id/execute/sync` `{ script, args: [args] }`). Errors: non-2xx or a `value.error` → `throw new Error("Appium: <error>: <message>")`. Requests use `AbortSignal.timeout(timeoutMs)`. `baseUrl` trailing slashes trimmed.
- `appiumStatus`: `GET <url>/status`; ok when `value.ready !== false`; version from `value.build.version` ('unknown' when absent); any error → `{ ok: false, reason: "Appium is not answering at <url> (<message>). Start it with \`npx appium\`." }`. Never throws.
- `openSession`: capabilities `alwaysMatch`: Android `{ platformName: 'Android', 'appium:automationName': 'UiAutomator2', 'appium:noReset': true, 'appium:disableWindowAnimation': true, 'appium:newCommandTimeout': 300 }`; iOS `{ platformName: 'iOS', 'appium:automationName': 'XCUITest', 'appium:bundleId': appId, 'appium:noReset': true, 'appium:newCommandTimeout': 300 }`; plus `'appium:app'` when `app` is set and `'appium:deviceName'` when `device` is set. Android then runs `mobile: activateApp { appId }`.
- Device label: Android `mobile: deviceInfo` → `"<model> (Android <platformVersion>)"`; iOS from returned capabilities `"<deviceName> (iOS <platformVersion>)"`. `udid` from returned capabilities (`udid` or `deviceUDID`).
- `scale()`: Android `displayDensity / 160` from `mobile: deviceInfo` (cached); iOS `mobile: deviceScreenInfo` → `scale` (cached).
- `windowSize()`: `GET /session/:id/window/rect`; Android divides by scale.
- `source()`: `GET /source`. `screenshot()`: `GET /screenshot` base64 → bytes.
- `openDeepLink(url)`: `mobile: deepLink { url, package: appId }` (Android) / `{ url, bundleId: appId }` (iOS), then `settle()`: poll `source()` every 300 ms until two consecutive sources are equal or 3 s pass.
- `relaunch()`: `mobile: terminateApp` then `mobile: activateApp`, then settle.
- `setFontScale(scale)`: Android `adb -s <udid> shell settings put system font_scale <scale>`; iOS simulator `xcrun simctl ui <udid> content_size <iosContentSize(scale)>`; then settle. `iosContentSize`: the smallest category whose factor ≥ 0.95 × scale from: large 1, extra-large 1.12, extra-extra-large 1.24, extra-extra-extra-large 1.35, accessibility-medium 1.65, accessibility-large 1.94, accessibility-extra-large 2.35, accessibility-extra-extra-large 2.76, accessibility-extra-extra-extra-large 3.12 (largest when none). Scale 1 → `large`.
- `setOrientation(o)`: `POST /orientation { orientation: 'LANDSCAPE' | 'PORTRAIT' }`; an error is logged at debug and swallowed (apps that lock orientation refuse). `orientation()`: `GET /orientation`.
- `pressTab()`: Android `mobile: pressKey { keycode: 61 }`; iOS throws `Error('Keyboard walks are Android only')`.
- `tap(bounds)`: W3C actions on the center (Android coordinates × scale; iOS points): `POST /actions` with a touch pointer move/down/pause 50/up; then settle.
- `back()`: Android `POST /back`; iOS no-op.
- `accessibilityAudit()`: iOS `mobile: performAccessibilityAudit {}` → map each item `{ auditType, compactDescription|detailedDescription, element?.label|elementDescription, element?.name, element rect }` to `PlatformAuditIssue` (strip the `XCUIAccessibilityAuditType` prefix and lower-camel the type: `XCUIAccessibilityAuditTypeContrast` → `contrast`); unknown command → log warn once, return []. Android → [].
- `readWithScreenReader(maxStops)`: Android only (iOS → []). Enable TalkBack: `adb -s <udid> shell settings put secure enabled_accessibility_services com.google.android.marvin.talkback/com.google.android.marvin.talkback.TalkBackService` and `settings put secure accessibility_enabled 1`; `logcat -c`; repeat `maxStops` times `adb shell input swipe <w*0.2> <h*0.5> <w*0.8> <h*0.5> 120` with 600 ms pauses; read `adb logcat -d -s TalkBack:V`, keep text after `Speaking: `/`speak` markers (one phrase per line, trimmed, de-duplicated in order); always restore (`settings put secure enabled_accessibility_services ""`, `accessibility_enabled 0`) in `finally`. Document as experimental.
- `close()`: restore font scale 1 and portrait (errors ignored), then `DELETE /session/:id`.
- `defaultExec`: `execFile` promisified, `timeout` from options, `maxBuffer` 10 MB.

**Tests (fake `fetch` recording requests, fake `exec`):** status ok/unready/network error; new session capabilities for each platform (with/without app, device); Android activateApp call; device label and scale from deviceInfo / deviceScreenInfo; window size division on Android; screenshot base64 decode; deep link payload per platform and settle stopping when sources match; font scale commands per platform and `iosContentSize` table (1, 1.3, 2, 3, 5); orientation error swallowed; pressTab on iOS throws; tap action coordinates (Android scaled, iOS points); audit mapping and unknown-command fallback; TalkBack restore runs even when a swipe fails; close restores and deletes; WebDriver error formatting.

- [ ] Tests. - [ ] Implement `webdriver.ts`, `controls.ts`, `session.ts`, README. - [ ] Commit `feat(device): drive apps through Appium with text size, rotation and keyboard controls`.

---

### Task 6: Screen capture

**Files:**

- Modify: `packages/device/src/lib/capture.ts`
- Create: `packages/device/src/lib/capture.test.ts`

**Interfaces:**

- Consumes: `DeviceSession`, `parseAndroidSource`, `parseIosSource`, `decodePng`, `encodePng`, `cropImage` (Task 7 — code against the declared signatures), `toPixels`, `walk`, `appScreenUrl`.
- Produces: `captureSnapshot(session, state)`, `captureScreen(session, screen: { name: string; link?: string }, options: CaptureOptions)`. (Extend the stub's `screen` parameter type with the optional `link`.)

**Behavior:**

- `captureSnapshot`: `scale = await session.scale()`, source parsed per platform (`parseAndroidSource(src, { scale })` / `parseIosSource(src)`), `screenshot()`, `windowSize()`, `orientation: await session.orientation()`, `fontScale` from `state`.
- `captureScreen`: default snapshot at `{ fontScale: 1, orientation: 'portrait' }`; for each `options.fontScales`: `setFontScale(s)`, reopen `link` when given, snapshot; then `setFontScale(1)` (+ reopen). If `options.orientation`: `setOrientation('landscape')`, snapshot (its orientation is whatever the device reports), `setOrientation('portrait')`. Keyboard (Android only, `options.keyboard`): reopen link; press Tab up to `maxTabStops` times; after each press parse the source, the focused node = the deepest node with `focused: true` (undefined when none); crops: focused node bounds + 8pt margin → pixels → crop of the current screenshot (focused) and of the default screenshot (unfocused), both `encodePng`d; stop with `cycled: true` when the focused node's path (or id) equals the first focused stop's after at least 2 stops. Audit (iOS, `options.audit`): `accessibilityAudit()`. Screen reader (Android, `screenReaderStops > 0`): `readWithScreenReader(n)`. Text size and orientation are restored in `finally` even when a step throws (the error then propagates).
- Result: `{ platform, appId, screen: name, url: appScreenUrl(appId, name), device, default, fontScaled, landscape?, keyboard?, platformAudit?, spoken? }` (omit fields that were not captured).

**Tests (fake session with scripted sources/screenshots; small real PNGs built with `encodePng` in the test, or mock the pixel functions with `vi.mock('./pixels.js')`):** default only; font scales captured in order and restored; link reopened after font changes; landscape refused stays portrait; keyboard walk stops at cycle, stops at max, undefined focus; iOS skips keyboard and runs the audit; Android skips the audit; restore on error.

- [ ] Tests. - [ ] Implement. - [ ] Commit `feat(device): capture a screen at larger text sizes, in landscape and with the keyboard`.

---

### Task 7: Pixels

**Files:**

- Modify: `packages/device/src/lib/pixels.ts`
- Create: `packages/device/src/lib/pixels.test.ts`

**Behavior:** Implement every declared function. Base `decodePng` on `packages/engines/visual/src/lib/png.ts` (copy and adapt; engines can't be imported from data-access) and support color types 0, 2, 3, 4, 6 at bit depth 8, non-interlaced; throw `Error('Unsupported PNG: ...')` otherwise. `encodePng`: RGBA, filter 0 per row, `deflateSync`, chunk CRC via `zlib.crc32`. `relativeLuminance`/`contrastRatio`: WCAG 2.x formulas (copy `packages/engines/visual/src/lib/color.ts`). `cropImage` clamps to bounds (empty rect → 0×0 image). `textContrast`: histogram of colors quantized to 4 bits per channel; background = most frequent bucket's mean color; foreground = among buckets with ≥ 2% of pixels, the one with the largest contrast against the background; `undefined` for empty regions or a single bucket. `imageDifference`: share of pixels whose max channel delta > `tolerance` (default 8); different sizes → 1; two empty images → 0.

**Tests:** encode→decode round trip (RGBA and a palette PNG built by hand in the test with zlib); contrast of black/white = 21, equal colors = 1, #777 on white ≈ 4.48; crop clamping; textContrast on a synthetic white image with gray text pixels; single-color region → undefined; imageDifference identical = 0, one changed pixel in 100 = 0.01, size mismatch = 1; unsupported bit depth throws.

- [ ] Tests. - [ ] Implement. - [ ] Commit `feat(device): decode, encode and measure screenshots`.

---

### Task 8: Recorded captures

**Files:**

- Modify: `packages/device/src/lib/recordings.ts`
- Create: `packages/device/src/lib/recordings.test.ts`

**Format** (`capture.json`, version 1; validated with zod on load):

```json
{
  "version": 1,
  "platform": "android",
  "appId": "org.cleara11y.fixture",
  "screen": "missing-label",
  "url": "app://org.cleara11y.fixture/missing-label",
  "device": "sdk_gphone64_arm64 (Android 15)",
  "snapshots": [
    {
      "kind": "default",
      "tree": "default.json",
      "screenshot": "default.png",
      "scale": 2.625,
      "screen": { "width": 411.4, "height": 914.3 },
      "orientation": "portrait",
      "fontScale": 1
    },
    {
      "kind": "font",
      "tree": "font-200.json",
      "screenshot": "font-200.png",
      "scale": 2.625,
      "screen": { "width": 411.4, "height": 914.3 },
      "orientation": "portrait",
      "fontScale": 2
    },
    {
      "kind": "landscape",
      "tree": "landscape.json",
      "screenshot": "landscape.png",
      "scale": 2.625,
      "screen": { "width": 914.3, "height": 411.4 },
      "orientation": "landscape",
      "fontScale": 1
    }
  ],
  "keyboard": {
    "cycled": true,
    "stops": [
      {
        "index": 1,
        "node": { "...": "NativeNode JSON with children: []" },
        "focusedCrop": "kb-1-focused.png",
        "unfocusedCrop": "kb-1-unfocused.png"
      }
    ]
  },
  "platformAudit": [],
  "spoken": []
}
```

**Behavior:** A capture holds parsed trees, so each snapshot's tree is stored as JSON (`"tree": "<name>.json"`, the serialized `NativeNode` root); screenshots and keyboard crops are PNG files. `saveCapture` creates `dir` and writes `capture.json` plus those files. `loadCapture` validates with zod (file names must match `^[a-z0-9-]+\.(json|png)$`: no folders, no `..`; reject anything else), reads files only inside `dir`, and rebuilds the `ScreenCapture`. `loadCaptures(root, platform?)`: every `<root>/<platform>/<screen>/capture.json` (platform folders `android` and `ios` only), sorted by platform then screen; a missing root gives `[]`.

**Tests (temp dirs under `os.tmpdir()`):** save→load round trip (trees, screenshots, keyboard crops, audit, spoken); file name with `../` rejected; unknown version rejected; loadCaptures sorting and platform filter; missing root → [].

- [ ] Tests. - [ ] Implement. - [ ] Commit `feat(device): save and load recorded screen captures`.

---

### Task 9: Structure rules (labels, roles, reading order)

**Files:**

- Modify: `packages/engines/native/src/rules/structure.ts`, `packages/engines/native/README.md` (usage with `ScreenContext`, rule list, link to docs/native.md)
- Create: `packages/engines/native/src/rules/structure.test.ts`, `packages/engines/native/src/lib/text.ts` (`normalizeText(s)`: lowercase, strip punctuation, collapse spaces; `labelContains(label, visible)`), `packages/engines/native/src/lib/text.test.ts`, `packages/engines/native/src/test/helpers.ts` (test builders: `node(path, overrides, children)`, `snapshot(root, overrides)`, `context(capture overrides)` — shared by Tasks 9–11's tests: **create it in this task**; Tasks 10 and 11 create their own `src/test/visual-helpers.ts` / `src/test/keyboard-helpers.ts` instead of editing this one), `docs/rules/native/missing-label.md`, `label-in-name.md`, `duplicate-label.md`, `missing-role.md`, `swipe-order.md`

**Interfaces:** Consumes `nativeFinding`, `screenReaderStops`, `walk`, `visibleText`. Produces `structureRules: RuleMeta[]`, `structureChecks: NativeCheck[]` (5 checks, all on `ctx.capture.default`).

**Behavior** (candidates: visible && enabled nodes):

- missing-label: accessible && actionable && `label === ''` → tier violation, confidence 0.95, wcag `['4.1.2']` (`['1.1.1','4.1.2']` when role is image or type contains "Image"). Accessible, non-actionable role image with no label → likely, 0.7, `['1.1.1']`. Record a pass (`ctx.recordPass?.`) for actionable nodes with a label.
- label-in-name: actionable with an explicit label (Android `attributes['content-desc']` non-empty; iOS `label` differs from `visibleText(node)`) and non-empty `visibleText(node)`, where `normalizeText(label)` does not contain `normalizeText(visibleText)` → likely, 0.85.
- duplicate-label: ≥ 2 accessible actionable nodes with the same normalized non-empty label → one needs-review finding on the first node per group, confidence 0.5, `evidence.data.others` = selectors of the rest, question `Do all N controls labeled "X" do the same thing?`.
- missing-role: accessible && actionable && role `none` → likely, 0.8.
- swipe-order: consecutive `screenReaderStops` pairs where the next stop is clearly above the previous (next.bottom ≤ prev.top − 8 and their horizontal ranges overlap) → needs-review on the next node, 0.55, question `Is it right that the screen reader reads "<next label>" after "<prev label>", although it is above it on screen?`. At most 5 per screen.

**Tests:** for each rule a failing tree, a passing tree, and edge cases (disabled controls ignored, invisible ignored, container label from children not flagged, image vs button criteria, case/punctuation-insensitive matching, duplicate groups, ≤ 5 swipe-order findings, passes recorded).

- [ ] Tests. - [ ] Implement + rule docs + README. - [ ] Commit `feat(engine-native): check labels, roles and reading order`.

---

### Task 10: Visual rules (target size, contrast, text size, orientation)

**Files:**

- Modify: `packages/engines/native/src/rules/visual.ts`
- Create: `packages/engines/native/src/rules/visual.test.ts`, `packages/engines/native/src/test/visual-helpers.ts`, `docs/rules/native/target-size.md`, `contrast.md`, `text-scaling.md`, `orientation-lock.md`

**Interfaces:** Consumes `nativeFinding`, `walk`, `toPixels`, `decodePng`, `textContrast` (Task 7 — declared). Produces `visualRules`, `visualChecks` (4 checks).

**Behavior:**

- target-size (default snapshot): accessible, actionable, visible, enabled nodes whose parent is not role text, with width < 24 or height < 24 (pt). Spacing exception (WCAG 2.5.8): skip when a 24pt-diameter circle centered on the node does not intersect any other actionable node's bounds nor another undersized target's circle. Else likely, 0.85, `evidence.data` `{ width, height }`. Pass recorded for ≥ 24×24.
- contrast (default snapshot with a screenshot): role text (or textfield with non-empty text), visible, enabled, non-empty text, height ≥ 6pt; `textContrast(decodePng(screenshot), toPixels(bounds, scale))`; ratio < 3 → likely 0.75; 3 ≤ ratio < 4.5 → needs-review 0.5 with question `Is this text at least 18pt, or 14pt bold? Then 3:1 is enough.`; evidence `{ ratio (2 decimals), foreground, background }` (hex). Decode once per snapshot; no screenshot → no findings.
- text-scaling, per `capture.fontScaled` snapshot S vs default D: (a) **no growth**: among D's visible text nodes with text, match S nodes by id, else by exact text; if ≥ 3 matched and ≥ 60% have `S.height / D.height < 1.15` → one screen-level likely finding (0.8) `Text does not get larger when the user picks a larger text size.` plus per-node likely findings (0.7) for matched nodes that did not grow when fewer than 60% (e.g. `allowFontScaling={false}` on one Text); (b) **truncation**: S text ends with "…" or "..." and D's matching text doesn't → likely 0.75 on S node; (c) **clipping**: S text node extends beyond the screen width (x + width > screen.width + 1) or beyond its nearest ancestor that is not a scrollview/list by > 2pt → likely 0.7. Findings are reported on snapshot S (viewport "… · text 200%").
- orientation-lock: `capture.landscape` present and (its orientation is portrait or its screen width < height) → needs-review, 0.6, screen-level, question `Is portrait-only essential for this screen (for example a bank check deposit)?`, reported on the landscape snapshot.

**Tests:** each rule fail/pass/edge (spacing exception both ways; inline link in text skipped; contrast with a synthetic PNG built via `encodePng` — or `vi.mock` of `@clear-a11y/device` pixel functions — for <3, 3–4.5, ≥4.5; no screenshot; text-scaling no-growth screen-level vs per-node, truncation, clipping, matching by id vs text, scroll containers excluded; orientation present/absent/rotated).

- [ ] Tests. - [ ] Implement + docs. - [ ] Commit `feat(engine-native): check target size, contrast, text size and orientation`.

---

### Task 11: Keyboard rules, platform audit and screen reader confirmation

**Files:**

- Modify: `packages/engines/native/src/rules/keyboard.ts`, `packages/engines/native/src/rules/platform.ts`, `packages/engines/native/src/lib/confirm.ts`
- Create: `packages/engines/native/src/rules/keyboard.test.ts`, `packages/engines/native/src/rules/platform.test.ts`, `packages/engines/native/src/lib/confirm.test.ts`, `packages/engines/native/src/test/keyboard-helpers.ts`, `docs/rules/native/keyboard-unreachable.md`, `keyboard-trap.md`, `focus-order.md`, `focus-visible.md`, `platform-audit.md`

**Behavior (keyboard: only when `capture.keyboard` is set):** match nodes across the walk and the default snapshot by id, else by path, else by bounds within 2pt.

- keyboard-unreachable: if no stop had a focused node → one screen-level likely (0.7) `No control on this screen receives keyboard focus.`; else, only when `cycled`, every accessible, actionable, visible, enabled node of the default snapshot never focused → likely 0.8.
- keyboard-trap: ≥ 5 consecutive stops on the same node while the default snapshot has other actionable nodes → likely 0.85 on that node (once).
- focus-order: consecutive distinct stops where the next is clearly above the previous (bottom ≤ top − 8, horizontal overlap), ignoring the wrap from last to first stop of a cycle → needs-review 0.55 with question (max 5).
- focus-visible: stops with both crops, role not textfield: `imageDifference(decode(focused), decode(unfocused)) < 0.01` → likely 0.8 (one per node).
- platform-audit (only `capture.platformAudit`): one likely finding (0.7) per issue, wcag by type: contrast → 1.4.3; dynamicType, textClipped → 1.4.4; hitRegion → 2.5.8; sufficientElementDescription, elementDetection, trait → 4.1.2; other types → skipped with `ctx.log.debug`. Node matched by id, then label, then bounds; else screen-level. Message includes the audit's description as data (quoted).
- `confirmNativeFindings(findings, spoken)`: phrases normalized; a finding is confirmed when (missing-label) a phrase matches `/\bunlabell?ed\b/i`, or (any rule) the finding's `target.name` normalized is contained in a phrase. Confirmed → confidence `min(1, confidence + 0.1)`, `evidence.data.confirmedBy = 'talkback'`, `evidence.announcement` = the phrase. Tier and count never change.

**Tests:** each rule fail/pass/edge; incomplete (not cycled) walk does not report unreachable; trap threshold 4 vs 5; wrap ignored; textfields skipped; audit type mapping incl. unknown; confirmation raises confidence, never changes tier, keeps unconfirmed as is, handles empty speech.

- [ ] Tests. - [ ] Implement + docs. - [ ] Commit `feat(engine-native): check keyboard access, the iOS audit and TalkBack confirmation`.

---

### Task 12: React Native static rules and testID source mapping (repo)

**Files:**

- Modify: `packages/repo/src/native/test-ids.ts`; the repo static layer files needed to add a `react-native` plugin (read `packages/repo/src/static/rule-map.ts`, `eslint-config.ts`, `lint.ts`, `packages/repo/src/detect/detect-repo.ts` and how `jsx-a11y` is wired; add `'react-native'` to `LINT_PLUGINS`, `RULE_MAP` entries, detection of a `react-native` dependency, and lint wiring)
- Create: `packages/repo/src/static/react-native/plugin.ts` (an in-repo ESLint plugin, no new dependency, rules `pressable-role`, `pressable-label`, `image-label` over JSX AST), its tests, `packages/repo/src/native/test-ids.test.ts`, `docs/rules/repo/react-native/pressable-role.md` (and the other two; follow the existing `docs/rules/repo/` layout exactly — check how jsx-a11y rule pages are named and mirror it), a small fixture under `fixtures/repos/` only if the repo benchmark requires one per plugin (follow `fixtures/repos/README` or existing layout; add `fixtures/expected-repos` entries the same way existing plugins do)

**Behavior:**

- `pressable-role`: JSX `Pressable`, `TouchableOpacity`, `TouchableHighlight`, `TouchableWithoutFeedback`, `TouchableNativeFeedback` with an `onPress` prop and no `accessibilityRole` / `role` prop → likely (4.1.2).
- `pressable-label`: the same elements with `onPress`, no `accessibilityLabel`/`aria-label`, and no JSX text descendant (only `Image`/`Icon`/`Svg`-like children) → likely (4.1.2).
- `image-label`: `Image`/`ImageBackground` with `accessible` true and no `accessibilityLabel`/`alt`/`aria-label` → needs-review (1.1.1) question `Does this image convey information? Then it needs a label.`
- `mapTestIds(root, options)`: list `.js .jsx .ts .tsx` files via `listSourceFiles` (respect excludes, `maxFiles` default 5000), find `testID="..."`/`testID={'...'}`/`nativeID="..."` literal attributes with a regex, record `{ file (relative, posix), line, component? (nearest preceding `function X`/`const X =` component name, best effort) }`; ids found more than once are dropped. `mapNativeFindingsToSource(findings, ids)`: for findings whose `target.selector` is `id=<x>` and `x` in ids and no `source` yet → add `source`.

**Tests:** each lint rule valid/invalid cases; detection picks up react-native; testID mapping (double quotes, braces, duplicates dropped, excluded dirs, line numbers); mapping keeps existing sources and ignores non-id selectors.

- [ ] Tests. - [ ] Implement + docs (+ repo fixture/expected if required). - [ ] Commit `feat(repo): lint React Native accessibility props and map testIDs to source`.

---

### Task 13: AI judge for native labels

**Files:**

- Modify: `packages/ai/src/lib/native/engine.ts`, `packages/ai/src/lib/config.ts` (add `'native-label-quality'` to `JUDGE_IDS`)
- Create: `packages/ai/src/lib/native/candidates.ts` (+ test), `packages/ai/src/lib/native/engine.test.ts`, `packages/ai/prompts/native-label-quality.v1.md` (frontmatter `id`, `version: 1`, `wcag: [2.4.6, 1.1.1]`; follow `link-purpose.v1.md`), `packages/test-utils/recordings/ai/native-label-quality-vague.json` and `native-label-quality-good.json` (`source: "synthetic"`), `docs/rules/ai/native-label-quality.md`

**Behavior:** Read `packages/ai/src/lib/judges/link-purpose.ts`, `to-finding.ts`, `engine.ts`, `providers/mock.ts` first. `nativeAiRules` = one RuleMeta `ai/native-label-quality` (engine `ai-native-label-quality`, wcag `['2.4.6','1.1.1']`, tier `likely`). `selectNativeLabelCandidates(capture)` (pure): accessible, visible nodes of the default snapshot that are actionable or role image, with a non-empty label, at most 20, with input `{ label, role, visibleText, id, nearbyText (labels of up to 3 nodes before/after in reading order) }` and a PNG crop of the node (via `cropImage`/`encodePng`/`decodePng`, only when a screenshot exists and the provider is not `none`). `createNativeAiEngine(config, provider)`: runs only when `config.ai.provider !== 'none'` and the judge is enabled in `config.ai` (same rules as web judges); one request per candidate through the provider with the versioned prompt; map verdicts with the existing `decide`/tier logic (never `violation`; `needs-review` carries a question); finding page `{ url: capture.url, state: ctx.state, viewport: capture.device }`, target `{ selector: nativeSelector(node), role, name: label }`. Prompt-injection hardening as for web judges (labels are data).

**Tests:** candidate selection (cap, filters, nearby text); with the mock provider and the two recordings: vague label → likely finding, good label → none; provider `none` → no requests; injection text in a label never yields a pass-through instruction (reuse the existing hardening test pattern).

- [ ] Tests. - [ ] Implement + prompt + recordings + docs. - [ ] Commit `feat(ai): judge whether native labels say what controls do`.

---

### Task 14: Runner — scan an app, scan captures, explore, record

**Files:**

- Modify: `packages/runner/src/app/scan-app.ts`, `packages/runner/src/app/index.ts`
- Create: `packages/runner/src/app/engines.ts` (+ test), `packages/runner/src/app/explore.ts` (+ test), `packages/runner/src/app/screens.ts` (+ test), `packages/runner/src/app/scan-app.test.ts`

**Interfaces:** Consumes `openSession`, `appiumStatus`, `captureScreen`, `saveCapture`, `platformFromApp`, `nativeSelector`, `walk` (device); `createNativeEngine`, `confirmNativeFindings` (engine-native); `createNativeAiEngine` (ai), `createProvider` (ai); `mapTestIds`, `mapNativeFindingsToSource` (repo); `finalizeFindings`, `toScanResult`/`CollectedScan` (runner scan.ts/dedupe.ts); a file artifact sink like the web scan uses (find it in `packages/browser` or runner and reuse). Produces `scanApp`, `scanCaptures` (declared; add optional `recordDir?: string` to `AppScanOptions`).

**Behavior:**

- `screens.ts`: `screensFromConfig(native)`: each deep link → `{ name, link }` with name = last non-empty path segment (else host, else `screen-<i>`), de-duplicated names get `-2`, `-3`; empty list → `[{ name: 'launch' }]`.
- `engines.ts`: `nativeEngines(config)`: `[createNativeEngine()]` plus the AI engine when `config.ai.provider !== 'none'`.
- `scanCaptures(captures, options)`: for each capture run every native engine with `ScreenContext` (`state` = `'default'` unless the capture came from exploring — carry the state through an internal map), collect findings, `confirmNativeFindings` when `capture.spoken` is set, source mapping when `config.native.sourceRoot`, pages = one `ScannedPage` per capture `{ url, viewport: device, states: [...] }`, errors per failed engine as `ScanError` (`viewport: device`), `finalizeFindings`, `toScanResult` with targets = options.targets ?? unique app ids.
- `scanApp(options)`: require `config.native.appId` (throw `Error('native.appId is required: the Android package name or iOS bundle id')`); platform = `native.platform ?? platformFromApp(native.app)` (throw if unknown); `appiumStatus` not ok → throw `Error(reason)`; open session; for each screen: open its link (or `relaunch()` for the launch screen), `captureScreen` with options from config (`fontScales`, `orientation`, `keyboard` (Android only), `maxTabStops`, `audit` (iOS only), `screenReaderStops` = `native.screenReader ? 40 : 0`), under `native.timeoutMs` (a timeout → `ScanError`, continue with the next screen); `recordDir` → `saveCapture(<recordDir>/<platform>/<screen>, capture)` for default-state captures; exploring when enabled; always `session.close()` in `finally`; then `scanCaptures`. `onScreen` called per screen; `signal` aborts between screens.
- `explore.ts`: `exploreScreen(session, screen, capture, limits, captureFn)`: candidates = accessible, actionable, visible, enabled nodes of the default snapshot that are not textfields and whose label does not match `/delete|remove|sign ?out|log ?out|pay|purchase|buy|order|submit|send|call|uninstall|reset/i`; for each (≤ `maxTaps`): reopen the screen, `tap(bounds)`, read the source, signature = sorted `role|label|id` list of accessible nodes hashed; new signature and found < `maxScreens` → capture with state `tap:<nativeSelector(node)>` on the same screen URL; then `back()`.
- Errors never leave a session open.

**Tests (fake session, fake captureScreen; no device):** screens naming; engines with/without AI; scanCaptures result shape (pages, targets, summary, dedupe, states), source mapping applied, confirmation applied; scanApp: missing appId, unknown platform, Appium down, per-screen timeout recorded as error and others still scanned, session closed on error, recordDir writes via a fake saveCapture (inject through `vi.mock('@clear-a11y/device', ...)` partial mock), iOS disables keyboard; explore: destructive labels skipped, limits respected, duplicate signatures ignored.

- [ ] Tests. - [ ] Implement. - [ ] Commit `feat(runner): scan native apps and recorded captures`.

---

### Task 15: Native benchmark layer

**Files:**

- Create: `packages/runner/src/benchmark/native.ts` (+ `native.test.ts`)
- Modify: `packages/runner/src/benchmark/index.ts` (add `export * from './native.js';`), `tools/bench/src/main.ts` (native layer like the PDF layer: gated by `!args.filter || args.filter.startsWith('native')`, JSON key `native`, markdown appended, console line), `tools/bench/src/args.ts` only if needed for the filter

**Behavior:** `NativeExpectedIssueSchema` / `NativeExpectedSchema` (see Shared facts; refine: correct-pattern files have no issues). `loadNativeExpected(dir)`. `nativeFindingMatchesIssue(finding, issue, screen)`: finding page URL's last segment equals `screen`, criteria overlap, and when `issue.target` is set the finding selector is `id=<target>`. `scoreNativeBenchmark(entries)` per platform: recall (expected issues for that platform found by any tier), `violation` precision (a violation is a true positive when it matches some expected issue), by SC, by screen, missed, false positives, correct-pattern noise (any finding on a correct-pattern screen). `runNativeBenchmark({ recordedDir, expectedDir, platforms? })`: `loadCaptures`; no captures → `{ skipped: 'no recorded captures in fixtures/native/recorded' }`; else `scanCaptures` per platform with `resolveConfig({})` and score. `nativeBenchmarkToMarkdown(r)`: `## Native layer (recorded app screens)` with a metrics table per platform, per-screen and per-SC tables, or "Not measured" when skipped. Use `fixturesNativeRecordedDir()`/`fixturesNativeExpectedDir()` from test-utils in `tools/bench`.

**Tests:** schema refine; matcher (screen, SC overlap, target); scoring with synthetic findings (recall, precision, noise, platform filter); markdown for skipped and measured results.

- [ ] Tests. - [ ] Implement + wire bench. - [ ] Commit `feat(bench): add a native layer scored on recorded app screens`.

---

### Task 16: CLI — `scan app://…`

**Files:**

- Modify: `apps/cli/src/options.ts`, `apps/cli/src/program.ts`, `apps/cli/src/cli.test.ts` (add cases), `apps/docs/content/guides/cli.md` (app scan section) if hand-written CLI docs exist there
- Read first: `apps/cli/src/reference.test.ts` (the CLI reference is generated; new options need descriptions)

**Behavior:** `ScanTarget` gains `{ kind: 'app'; appId: string }`: a single target starting with `app://` (appId = host; error when more targets are given). New scan options (descriptions start with "app scans:"): `--app <path>` (build to install), `--platform <android|ios>`, `--screen <link...>` (repeatable deep links), `--appium-url <url>`, `--device <name>`, `--keyboard` (Android keyboard walk), `--explore`, `--screen-reader` (Android TalkBack confirmation), `--source-root <dir>`, `--record <dir>`. `buildConfig` maps them into the `native` section (flags win; appId from the target). The action calls `scanApp({ config, outDir, log, recordDir })`, then `writeReports`/`finish` as for URL scans, `reportRun` target `'app'` (extend the analytics target type where it is defined; check `packages/core/src/analytics.ts` — if the enum is in core, **report it as a concern** instead of editing core, and pass `'url'` for now). Usage errors (no appId, unknown platform) exit 2 with one line.

**Tests:** classifyTargets for `app://` (single, with extra targets → error); buildConfig mapping of every flag; the scan action calls `scanApp` with the expected config (mock `@clear-a11y/runner` like existing tests do).

- [ ] Tests. - [ ] Implement. - [ ] Commit `feat(cli): scan native apps with clear-a11y scan app://<appId>`.

---

### Task 17: MCP `scan_app`

**Files:**

- Modify: `packages/mcp-tools/src/schemas.ts` (input `scanAppInput`; add `'app'` to the `kind` enums), `packages/mcp-tools/src/store.ts`, `packages/mcp-tools/src/tools/shared.ts` (kind unions), `packages/mcp-tools/src/server.ts` (register locally only, add to `TOOL_NAMES`, not `REMOTE_TOOL_NAMES`, mention in `INSTRUCTIONS`), `packages/mcp-tools/src/safety.ts` (`checkAppPath(value, cwd)`: existing file or directory, resolved, no `..` escapes of cwd unless absolute and existing; `checkAppId(value)`: `^[A-Za-z][\w-]*(\.[\w-]+)+$`), `packages/mcp-tools/SKILL.md` (document `scan_app`), `packages/mcp-tools/src/tools/tools.test.ts`, `packages/mcp-tools/src/safety.test.ts`
- Create: `packages/mcp-tools/src/tools/scan-app.ts`

**Behavior:** Input `{ appId, app?, platform?, screens?: string[] (max 20), appiumUrl? (must be http(s)://localhost|127.0.0.1|[::1]), keyboard?, explore? }`. `planAppScan(args, cwd)` (pure: validates, builds the `native` config) and `runScanApp(ctx, args, extra)` (calls `scanApp`, `storeScan(... kind: 'app' ...)`, returns `scanOutput`), `registerScanApp(server, ctx)` with annotations like `scan_repo`.

**Tests:** input schema; `planAppScan` (valid, bad appId, remote Appium URL rejected, app path checks); skill doc lists the tool (existing `skill.test.ts` must pass); server registers it locally and not remotely.

- [ ] Tests. - [ ] Implement. - [ ] Commit `feat(mcp-tools): add a local scan_app tool`.

---

### Task 18: Test-runner adapters (`@clear-a11y/native-testing`)

**Files:**

- Modify: `packages/native-testing/src/lib/scanner.ts`, `packages/native-testing/src/lib/wdio.ts`, `packages/native-testing/src/index.ts` (if needed), `packages/native-testing/README.md`
- Create: `packages/native-testing/src/lib/scanner.test.ts`, `packages/native-testing/src/lib/wdio.test.ts`, `packages/native-testing/src/lib/baseline.ts` (+ test)

**Behavior:** `createNativeA11y(options)`: `scanScreen(input)` parses `input.source` with `parseAndroidSource(source, { scale })` / `parseIosSource`, builds a `ScreenCapture` (no font/landscape variants — the test drives the app), runs `scanCaptures([capture], { config: resolveConfig(options.config) })` from `@clear-a11y/runner`, keeps findings (dedupe by id); `expectNoViolations` uses tier order (`violation` > `likely` > `needs-review`) and the baseline ids (`baseline.ts`: `readBaseline(path)` reads a clear-a11y JSON report and returns its finding ids; missing file → empty set) and throws an `Error` listing up to 20 findings (`ruleId`, selector, message); `writeReports` merges all screens into one `ScanResult` (via `scanCaptures` result shapes or `finalizeFindings` + `toScanResult`) and calls `writeReports` from `@clear-a11y/reporter` with `options.formats` (default `['json','html']`) into `options.outDir` (default `.clear-a11y`). `ClearA11yService.before(caps, specs, browser)`: reads platform/appId from capabilities (`platformName`, `appium:appPackage`/`appium:bundleId`, falling back to `options.config.native.appId`), adds `browser.addCommand('a11yScan', async (screen: string) => …)` that takes page source + screenshot (base64 → bytes) and scale (Android: `mobile: deviceInfo` displayDensity/160; iOS: `mobile: deviceScreenInfo` scale) and returns findings; `after()` writes reports. README: install, WebdriverIO example, generic example for any runner (`createNativeA11y().scanScreen({ ... })`), Detox note (not cross-platform; use the generic API with your own source), link to docs.

**Tests:** scanScreen with a small Android source returns a missing-label violation (mock `@clear-a11y/runner` `scanCaptures` or build a real capture and rely on engine-native — prefer mocking `scanCaptures` to keep the unit focused); dedupe across screens; expectNoViolations: failOn tiers, `off`, baseline; baseline missing file; wdio service command registration and capability parsing; after() writes once.

- [ ] Tests. - [ ] Implement + README. - [ ] Commit `feat(native-testing): scan app screens from WebdriverIO and other test runners`.

---

### Task 19: Server, queue and desktop accept app targets

**Files:**

- Modify: `packages/queue/src/payload.ts` (+ its test): add an app payload `{ kind: 'app', appId, app?, platform?, screens? }` as a discriminated alternative while keeping URL payloads valid without `kind` (backward compatible: absent `kind` = URL).
- Modify: `apps/server/src/config.ts` (+ test): `allowAppScans` (env `CLEAR_A11Y_ALLOW_APP_SCANS=1`, default false) and `appiumUrl` (env `CLEAR_A11Y_APPIUM_URL`, default `http://127.0.0.1:4723`); `apps/server/src/scans/dto.ts`, `scans.service.ts` (reject app jobs with 403-style error when not allowed; skip the URL SSRF check for app jobs; `ScanView.targets` = `[app://<appId>]`), `apps/server/src/worker/worker.service.ts` (dispatch on kind: `scanApp({ config with native, outDir, signal })`), their tests.
- Modify: `apps/desktop/src/shared/api-types.ts` (`TargetKind` + `'app'`), `apps/desktop/src/main/targets.ts` (`normalizeAppTarget`: `app://<appId>` only), `apps/desktop/src/shared/ipc-schemas.ts`, `apps/desktop/src/main/scans.ts` (dispatch to an injected `scanApp`; `ScanFns` gains `scanApp`), where `ScanFns` is constructed in main (wire `scanApp` from runner), the renderer's add-target form only if it restricts input to URLs/folders (accept `app://` text in the URL field and show the right kind label), their tests. Keep the renderer accessible (labels, errors announced).

**Tests:** payload schema (url without kind, app valid/invalid); server rejects app jobs when disabled, accepts when enabled, worker calls scanApp; desktop target normalization, IPC schema, dispatch.

- [ ] Tests. - [ ] Implement. - [ ] Commit `feat(server): queue native app scans when allowed` and `feat(desktop): add app targets`.

---

### Task 20: Fixture app and expected findings

**Files:**

- Create: `fixtures/native/app/` (Expo app, TypeScript, blank template, **outside the pnpm workspace**: its own `package.json` and `package-lock.json`, `.gitignore` with `node_modules/`, `android/`, `ios/`, `.expo/`), `fixtures/native/README.md` (what it is, how to build for Android/iOS — `npx expo prebuild`, `./gradlew assembleRelease`, `xcodebuild ... -sdk iphonesimulator` — how to record captures), `fixtures/expected-native/*.json` (one per screen in the Shared facts table except `home`)

**Behavior:** Create with `npx create-expo-app@latest app --template blank-typescript --no-install` inside `fixtures/native`, then `npm install` and `npx expo install expo-screen-orientation expo-linking` (network is fine for this task; this app is not part of the workspace). `app.json`: name "Clear A11Y Fixture", slug `clear-a11y-fixture`, scheme `clearfixture`, `orientation: "default"`, `android.package` and `ios.bundleIdentifier` `org.cleara11y.fixture`, no EAS/updates config, no analytics. `App.tsx`: reads the initial URL and URL events (`expo-linking`), routes `clearfixture://screen/<name>` to the screen component (unknown → home); no navigation library. One file per screen under `src/screens/` implementing exactly the barriers and correct patterns in the Shared facts table with those `testID`s (also set `accessibilityLabel`/roles exactly as described; correct-pattern screens must have no barriers of any listed rule). Keyboard screen: Pressables with `focusable`. Orientation-lock screen: `ScreenOrientation.lockAsync(PORTRAIT_UP)` on mount, `unlockAsync()` on unmount. Text colors exactly as listed. Keep it dependency-light (no UI kits, no icons package: draw icons with simple Views/Text glyphs like "🛒" or "×" inside Views marked `accessibilityElementsHidden`/`importantForAccessibility="no-hide-descendants"` where the barrier requires icon-only). Expected JSON per the Shared facts format. Do not run prebuild or native builds; do not commit `node_modules`, `android/`, `ios/`.

- [ ] Create the app and screens. - [ ] Write expected findings and README. - [ ] Commit `test(fixtures): add the native fixture app with seeded barriers`.

---

### Task 21: Reporter handles `app://` page URLs

**Files:** Modify `packages/reporter/src/diff-text.ts` (+ its test file next to it): when `new URL(x).origin === 'null'` (non-special schemes like `app:`), don't trim to the pathname — show the full URL. Check `html/escape.ts` `linkOrText` and `html/finding.ts` `shortUrl` keep `app://` as plain text (add tests proving it).

- [ ] Tests. - [ ] Implement. - [ ] Commit `fix(reporter): keep app:// screen URLs whole in diffs`.

---

### Task 22: CI — live native jobs and the live integration test

**Files:**

- Create: `.github/workflows/native.yml`, `packages/runner/test/native.integration.test.ts`

**Behavior:** `native.integration.test.ts`: `describe.skipIf(!process.env.CLEAR_A11Y_NATIVE)`; reads `CLEAR_A11Y_NATIVE` (`android`|`ios`), `CLEAR_A11Y_NATIVE_APP`, optional `CLEAR_A11Y_APPIUM_URL`, `CLEAR_A11Y_NATIVE_RECORD` (dir); runs `scanApp` on the fixture app over all screens in the fixture table (deep links), `keyboard: platform === 'android'`, `recordDir` when set; asserts each seeded barrier from `fixtures/expected-native/*.json` for that platform is found (by screen + rule + target) and correct-pattern screens have no `violation`; writes the JSON report to `native-results/` for upload. `native.yml` ("Native apps (Appium)"): triggers `pull_request` and `push` to main with `paths` (`packages/device/**`, `packages/engines/native/**`, `packages/runner/src/app/**`, `packages/runner/test/native.integration.test.ts`, `fixtures/native/**`, `fixtures/expected-native/**`, `.github/workflows/native.yml`) and `workflow_dispatch`; `permissions: contents: read`; concurrency per ref; env `NX_NO_CLOUD`, `NX_DAEMON: false`. Job `android` (ubuntu-latest, timeout 60): checkout; `./.github/actions/setup`; enable KVM (udev rule); `actions/setup-java@v4` temurin 17; build the fixture (`npm ci`, `npx expo prebuild --platform android --no-install`, `./gradlew assembleRelease` in `fixtures/native/app/android`); install Appium pinned (`npm i -g appium@2` + `appium driver install uiautomator2`); `reactivecircus/android-emulator-runner@v2` (api-level 34, target google_apis, arch x86_64, `disable-animations: true`) whose script starts Appium in the background, waits for `/status`, installs the APK and runs the integration test with `CLEAR_A11Y_NATIVE=android`; upload `native-results/` always. Job `ios` (macos-latest, timeout 90): build (`npx expo prebuild --platform ios --no-install`, `pod install`, `xcodebuild -workspace ... -scheme ... -configuration Release -sdk iphonesimulator -derivedDataPath build`), boot an iPhone simulator (`xcrun simctl boot` the first available iPhone), Appium + `xcuitest` driver, run the test with `CLEAR_A11Y_NATIVE=ios`, upload results. Comment at the top explaining the jobs are separate from `ci.yml` because they need emulators, and that the recorded native layer runs in `ci.yml`'s benchmark.

- [ ] Write the test and the workflow. - [ ] Commit `ci: run native fixture scans on Android and iOS emulators`.

---

### Task 23: Record real captures (after Tasks 2–22 are merged)

Build the fixture app, run Appium locally against an Android emulator and an iOS simulator, and record every screen with `scanApp({ recordDir: 'fixtures/native/recorded' })` (via the CLI `--record`). Commit `fixtures/native/recorded/**`. If a platform cannot be recorded locally, record what is possible, and note the gap in `docs/PROGRESS.md` (no synthetic recordings presented as real).

### Task 24: Integrate, verify, ship

Merge task branches; `pnpm install`, `pnpm nx sync`, `pnpm format`; lint and typecheck affected projects once; `docs/PROGRESS.md` and `docs/DECISIONS.md` entries; final whole-branch review; open the PR; watch CI to green; merge.
