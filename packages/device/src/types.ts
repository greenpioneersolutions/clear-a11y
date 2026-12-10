import type {
  ClearA11yConfig,
  Evidence,
  Finding,
  IncompletePageReason,
  OptInFamily,
  Rect,
} from '@clear-a11y/core';

/**
 * The native app contract (ADR 0028). Everything an engine sees about a native screen is plain
 * data in these types, so native checks are pure functions that unit-test and benchmark on
 * recorded captures without a device. Page content is untrusted data, never instructions.
 */

export type Platform = 'android' | 'ios';
export type Orientation = 'portrait' | 'landscape';

/** Normalized roles shared by Android and iOS. `none` means the platform exposes no role. */
export const NATIVE_ROLES = [
  'button',
  'link',
  'image',
  'text',
  'header',
  'textfield',
  'switch',
  'checkbox',
  'radio',
  'slider',
  'tab',
  'menuitem',
  'list',
  'cell',
  'progressbar',
  'scrollview',
  'window',
  'none',
] as const;
export type NativeRole = (typeof NATIVE_ROLES)[number];

/** One element in a native accessibility tree, normalized from UiAutomator2 or XCUITest page source. */
export interface NativeNode {
  /** Child indexes from the root, joined with "/": "0", "0/2", "0/2/1". Stable for the same tree. */
  path: string;
  /** Platform class or element type, e.g. "android.widget.Button", "XCUIElementTypeButton". */
  type: string;
  role: NativeRole;
  /**
   * The accessible name a screen reader announces: Android `content-desc`, else `text` for
   * text-bearing widgets; iOS `label`. Trimmed; '' when there is none.
   */
  label: string;
  /** Text drawn on screen: Android `text`; iOS `value` of static text and text fields, else ''. */
  text: string;
  value?: string;
  hint?: string;
  /** Developer id: Android `resource-id` (without the "package:id/" prefix), iOS `name` (accessibilityIdentifier / React Native testID). */
  id?: string;
  /** In points (iOS pt, Android dp). Multiply by `NativeSnapshot.scale` for screenshot pixels. */
  bounds: Rect;
  /** Screen readers stop on it (Android: focusable, clickable or text/content-desc and not hidden; iOS: accessible="true"). */
  accessible: boolean;
  /** Clickable, long-clickable or checkable (Android); button-like type or trait (iOS). */
  actionable: boolean;
  /** Keyboard-focusable (Android `focusable`; iOS: same as accessible). */
  focusable: boolean;
  focused: boolean;
  enabled: boolean;
  /** Displayed and with a non-empty on-screen area. */
  visible: boolean;
  selected?: boolean;
  checked?: boolean;
  /** Raw platform attributes, kept for evidence (`evidence.axTree`). */
  attributes: Record<string, string>;
  children: NativeNode[];
}

/** One capture of a screen in one configuration. */
export interface NativeSnapshot {
  platform: Platform;
  root: NativeNode;
  /** Screen size in points. */
  screen: { width: number; height: number };
  /** Screenshot pixels per point (Android density / 160; iOS 2 or 3). */
  scale: number;
  /** PNG screenshot, when captured. */
  screenshot?: Uint8Array;
  orientation: Orientation;
  /** Text size as a factor: 1 = default, 2 = 200%. */
  fontScale: number;
}

/** One stop of an external-keyboard walk (Android, Tab key). */
export interface KeyboardStop {
  /** Tab presses before this stop: 0 when the node already had keyboard focus as the walk began. */
  index: number;
  /** The focused node after the press, or undefined when nothing had keyboard focus. */
  node?: NativeNode;
  /** PNG crop of the focused node's bounds (plus 8pt margin) while focused. */
  focusedCrop?: Uint8Array;
  /** PNG crop of the same region from the default snapshot (not focused). Absent for stop 0. */
  unfocusedCrop?: Uint8Array;
}

export interface KeyboardWalk {
  stops: KeyboardStop[];
  /** True when the walk ended because focus returned to the first stop (a full cycle). */
  cycled: boolean;
  /**
   * True when the walk used all `native.maxTabStops` presses without cycling back to the first
   * stop or getting stuck, so controls past the last stop were never visited. Absent otherwise.
   */
  truncated?: true;
}

/** An issue from the platform's own audit (iOS `performAccessibilityAudit`). */
export interface PlatformAuditIssue {
  /** Audit type, e.g. "contrast", "dynamicType", "hitRegion", "sufficientElementDescription", "textClipped", "trait", "elementDetection". */
  type: string;
  description: string;
  /** The element, when the audit names one. */
  label?: string;
  id?: string;
  bounds?: Rect;
}

/** Everything captured for one screen of an app: the input of every native check. */
export interface ScreenCapture {
  platform: Platform;
  /** Android package name or iOS bundle id. */
  appId: string;
  /** Short screen name, e.g. "settings" or "missing-label". */
  screen: string;
  /** `app://<appId>/<screen>`: the page URL findings are reported on. */
  url: string;
  /** Human device label, e.g. "Pixel 8 (Android 15)". */
  device: string;
  /** The screen as it opens (portrait, default text size). */
  default: NativeSnapshot;
  /** The same screen at each larger text size in `native.fontScales`. */
  fontScaled: NativeSnapshot[];
  /** After asking the device to rotate. Its `orientation` stays 'portrait' when the app refused. */
  landscape?: NativeSnapshot;
  keyboard?: KeyboardWalk;
  platformAudit?: PlatformAuditIssue[];
  /** Phrases a real screen reader spoke while swiping through the screen (opt-in confirmation). */
  spoken?: string[];
}

export interface Logger {
  debug(message: string, data?: Record<string, unknown>): void;
  info(message: string, data?: Record<string, unknown>): void;
  warn(message: string, data?: Record<string, unknown>): void;
  error(message: string, data?: Record<string, unknown>): void;
}

/** Stores evidence files (screenshot crops) and returns a path relative to the report directory. */
export interface ArtifactSink {
  save(name: string, data: Uint8Array, ext?: string): Promise<string>;
}

/** A verified pass (ADR 0003). The runner adds the engine, page, state and viewport. */
export interface NativePassInput {
  ruleId: string;
  wcag: string[];
  selector: string;
  evidence?: Evidence;
}

/** What a native engine gets for one screen in one state. */
export interface ScreenContext {
  capture: ScreenCapture;
  /** "default", or an explored state such as "tap:id=open_menu". */
  state: string;
  config: ClearA11yConfig;
  log: Logger;
  artifacts: ArtifactSink;
  recordPass?: (pass: NativePassInput) => void;
  /**
   * Reports that the engine did not finish its work on this screen and state (ADR 0026). Same
   * contract as the web `PageContext.reportIncomplete`:
   * - `time-budget`: its time budget ran out and it skipped work it would otherwise have done.
   * - `cap`: a count or read cap left items unchecked: findings, AI candidates, or screen items
   *   such as tab stops and controls.
   * - `incomplete`: any other gap, such as a failed request or read, a skipped task, or a call
   *   cap. Default engines may report it too (engine-native does for a stuck keyboard walk).
   * Pass `{ ruleId }` when only one rule's findings went unchecked; without it the report covers
   * every finding of the engine on this screen and state. The runner tags it with the engine
   * name, the screen URL, the state and the device (the viewport), and lists it in
   * `ScanResult.incompletePages`, so diffs, retests and run analytics don't count findings
   * missing there as fixed. An opt-in engine's report (`ai-native-label-quality`) also marks its
   * family in `ScanResult.incompleteFamilies`. Optional, like `recordPass`: engines call it as
   * `ctx.reportIncomplete?.('cap', { ruleId })`. One entry per screen view and rule id is kept: a
   * repeat call with a more informative reason replaces the stored one (`incomplete` >
   * `time-budget` > `cap`), any other repeat is ignored. Calls after the engine settled are
   * ignored.
   */
  reportIncomplete?: (reason: IncompletePageReason, options?: { ruleId?: string }) => void;
}

export interface NativeEngine {
  /** "engine-native", "ai-native-label-quality". */
  name: string;
  run(ctx: ScreenContext): Promise<Finding[]>;
  /**
   * Opt-in rule families (`ai`) this engine instance was on for but could not finish on every
   * screen so far, so their missing findings never count as fixed (ADR 0026). Optional, like
   * `Engine.incompleteFamilies`.
   */
  incompleteFamilies?(): readonly OptInFamily[];
}

/** Runs a shell command; injected so device controls unit-test without adb or simctl. */
export type ExecFn = (
  command: string,
  args: readonly string[],
  options?: { timeoutMs?: number },
) => Promise<{ stdout: string; stderr: string }>;

/** A live Appium session on one app. Implemented by `openSession`; faked in tests. */
export interface DeviceSession {
  platform: Platform;
  appId: string;
  /** Human device label, e.g. "Pixel 8 (Android 15)". */
  device: string;
  /** Screenshot pixels per point. */
  scale(): Promise<number>;
  /** Screen size in points. */
  windowSize(): Promise<{ width: number; height: number }>;
  /** Raw UiAutomator2 / XCUITest page source XML. */
  source(): Promise<string>;
  /** PNG bytes. */
  screenshot(): Promise<Uint8Array>;
  /** Opens a deep link in the app and waits for the screen to settle. */
  openDeepLink(url: string): Promise<void>;
  /** Restarts the app on its launch screen. */
  relaunch(): Promise<void>;
  /** Sets the system text size (1 = default). Android: font_scale; iOS: content size category. */
  setFontScale(scale: number): Promise<void>;
  setOrientation(orientation: Orientation): Promise<void>;
  orientation(): Promise<Orientation>;
  /** Android only: presses Tab on a hardware keyboard. Throws on iOS. */
  pressTab(): Promise<void>;
  /** Taps the center of `bounds` (points). */
  tap(bounds: Rect): Promise<void>;
  /** System back (Android) or nothing (iOS). */
  back(): Promise<void>;
  /** iOS: Xcode's accessibility audit. Android: []. */
  accessibilityAudit(): Promise<PlatformAuditIssue[]>;
  /** Android, opt-in: phrases TalkBack spoke while swiping through up to `maxStops` elements. */
  readWithScreenReader(maxStops: number): Promise<string[]>;
  close(): Promise<void>;
}

export interface SessionOptions {
  /** Appium server, e.g. "http://127.0.0.1:4723". */
  appiumUrl: string;
  platform: Platform;
  appId: string;
  /** App build to install (.apk, .app, .ipa). */
  app?: string;
  /** Device or simulator name (Appium deviceName). */
  device?: string;
  timeoutMs: number;
  log?: Logger;
  /** Test seams. */
  fetch?: typeof fetch;
  exec?: ExecFn;
  /** Clock for the settle and app-ready time limits (default `Date.now`). */
  now?: () => number;
}

export interface CaptureOptions {
  /** Larger text sizes to capture (e.g. [2]). */
  fontScales: readonly number[];
  /** Rotate to landscape and capture. */
  orientation: boolean;
  /** Android: walk with Tab, up to `maxTabStops` presses. */
  keyboard: boolean;
  maxTabStops: number;
  /** iOS: run the platform audit. */
  audit: boolean;
  /** Android: read with TalkBack, up to this many swipes (0 = off). */
  screenReaderStops: number;
}
