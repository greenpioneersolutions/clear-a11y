import type {
  ClearA11yConfig,
  Finding,
  RetestFacts,
  ScannedPage,
  ScanResult,
} from '@clear-a11y/core';
import {
  nativeSelector,
  snapshotViewport,
  walk,
  type NativeSnapshot,
  type ScreenCapture,
} from '@clear-a11y/device';

/** Selector of findings about a whole screen (no element), e.g. native/orientation-lock. */
export const SCREEN_SELECTOR = 'screen';

/** Rules that need the Android keyboard walk (`native.keyboard`). */
const KEYBOARD_RULES = new Set([
  'native/keyboard-unreachable',
  'native/keyboard-trap',
  'native/focus-order',
  'native/focus-visible',
]);

/** Rules that need Xcode's accessibility audit (`native.audit`, iOS). */
const AUDIT_RULES = new Set(['native/platform-audit']);

/** The device part of a native viewport label ("Pixel 8 (Android 15) · text 200%"). */
const SEPARATOR = ' · ';

/** The snapshot part of a native viewport label ("text 200%", "landscape"); '' for the default. */
export function viewportVariant(viewport: string): string {
  return viewport.split(SEPARATOR).slice(1).join(SEPARATOR);
}

/** The platform a device label names ("Pixel 8 (Android 15)", "iPhone 16 (iOS 18.2)"). */
export function platformOfDevice(label: string): 'android' | 'ios' | undefined {
  const match = /\((Android|iOS)\b/.exec(label);
  if (!match) return undefined;
  return match[1] === 'iOS' ? 'ios' : 'android';
}

interface ScreenView {
  /** Element selectors per snapshot variant ('' = default, "text 200%", "landscape"). */
  variants: Map<string, Set<string>>;
  keyboard: boolean;
  audit: boolean;
}

/**
 * What an app retest saw on each screen and state: the elements of every snapshot, which text
 * sizes and orientations were captured, and whether the keyboard walk and the platform audit ran.
 * Fed from `scanApp`'s `onCapture`.
 */
export interface AppElementIndex {
  add(capture: ScreenCapture, state: string): void;
  get(url: string, state: string): ScreenView | undefined;
}

const viewKey = (url: string, state: string) => JSON.stringify([url, state]);

export function createAppElementIndex(): AppElementIndex {
  const views = new Map<string, ScreenView>();
  const selectors = (s: NativeSnapshot) => new Set(walk(s.root).map((n) => nativeSelector(n)));
  return {
    add(capture, state) {
      const variants = new Map<string, Set<string>>();
      for (const s of [
        capture.default,
        ...capture.fontScaled,
        ...(capture.landscape ? [capture.landscape] : []),
      ])
        variants.set(viewportVariant(snapshotViewport(capture.device, s)), selectors(s));
      views.set(viewKey(capture.url, state), {
        variants,
        keyboard: capture.keyboard !== undefined,
        audit: capture.platformAudit !== undefined,
      });
    },
    get: (url, state) => views.get(viewKey(url, state)),
  };
}

/** The screen name of an `app://<appId>/<screen>` URL, for messages. */
const screenOf = (url: string): string => url.replace(/^app:\/\/[^/]*\/?/i, '') || url;

export interface AppRetestInput {
  /** Findings of the new app scan. */
  current: readonly Finding[];
  /** Screens of the new app scan (`ScanResult.pages`). */
  pages: readonly ScannedPage[];
  elements: AppElementIndex;
  /** Whether the engine that produced a finding ran in this retest. */
  engineRan: (engine: string) => boolean;
  /** Every finding of the previous report: rules already known on an element are not "changed". */
  previousAll: readonly Finding[];
}

/**
 * What an app retest measured about one previous finding, for `decideRetestStatus`. Findings are
 * matched by screen, state, snapshot (text size, orientation) and element selector. The device may
 * differ between the two scans; the platform may not. A finding is never called fixed when its
 * screen, snapshot, keyboard walk or audit was not captured again: it is not verifiable instead.
 */
export function appRetestFacts(
  previous: Finding,
  input: AppRetestInput,
): RetestFacts & { currentSelector?: string } {
  const { url, state, viewport } = previous.page;
  const selector = previous.target.selector;
  const variant = viewportVariant(viewport);
  const base = {
    engineRan: input.engineRan(previous.engine),
    stateReached: false,
    locatedBy: 'none' as const,
    sameRule: [],
    otherRules: [],
  };
  const page = input.pages.find((p) => p.url === url);
  const notChecked = (pageError: string) => ({ ...base, pageError });
  if (!page)
    return notChecked(
      `the screen "${screenOf(url)}" was not part of this scan; scan the same screens (deep links) as the earlier report`,
    );
  if (page.error) return notChecked(page.error);
  const before = platformOfDevice(viewport);
  const now = platformOfDevice(page.viewport);
  if (before && now && before !== now)
    return notChecked(
      `the earlier report scanned ${before === 'ios' ? 'iOS' : 'Android'}, this scan ran on ${page.viewport}`,
    );
  const view = input.elements.get(url, state);
  if (!view) {
    if (state === 'default') return notChecked(`the screen "${screenOf(url)}" was not captured`);
    // An explored state (a tap) that was not reached again.
    return base;
  }
  const elements = view.variants.get(variant);
  if (!elements)
    return notChecked(
      `this scan did not capture the screen at ${variant} (native.fontScales, native.orientation)`,
    );
  if (KEYBOARD_RULES.has(previous.ruleId) && !view.keyboard)
    return notChecked('this scan did not walk the screen with a keyboard (native.keyboard)');
  if (AUDIT_RULES.has(previous.ruleId) && !view.audit)
    return notChecked("this scan did not run Xcode's accessibility audit (native.audit)");

  const on = input.current.filter(
    (c) =>
      c.page.url === url &&
      c.page.state === state &&
      viewportVariant(c.page.viewport) === variant &&
      c.target.selector === selector,
  );
  const knownBefore = new Set(
    input.previousAll
      .filter(
        (p) =>
          p.page.url === url &&
          p.page.state === state &&
          viewportVariant(p.page.viewport) === variant &&
          p.target.selector === selector,
      )
      .map((p) => p.ruleId),
  );
  const located = selector === SCREEN_SELECTOR || elements.has(selector);
  return {
    ...base,
    stateReached: true,
    locatedBy: located ? 'selector' : 'none',
    sameRule: on.filter((c) => c.ruleId === previous.ruleId),
    otherRules: on.filter((c) => c.ruleId !== previous.ruleId && !knownBefore.has(c.ruleId)),
    ...(located ? { currentSelector: selector } : {}),
  };
}

/**
 * The config to scan the app of an earlier app report again: `native.appId` and
 * `native.platform` default to the report's app and device when the config leaves them unset.
 * Screens come from the config only (a report does not record deep links).
 */
export function appRetestConfig(
  config: ClearA11yConfig,
  previous: Pick<ScanResult, 'targets' | 'pages'>,
): ClearA11yConfig {
  const appId =
    config.native.appId ??
    // scanApp records the bare app id; accept an app:// target too.
    previous.targets
      .map((t) => t.replace(/^app:\/\//i, '').replace(/[/?#].*$/s, ''))
      .find(Boolean) ??
    previous.pages.map((p) => /^app:\/\/([^/?#]+)/i.exec(p.url)?.[1]).find(Boolean);
  const platform =
    config.native.platform ?? previous.pages.map((p) => platformOfDevice(p.viewport)).find(Boolean);
  return {
    ...config,
    native: {
      ...config.native,
      ...(appId ? { appId } : {}),
      ...(platform ? { platform } : {}),
    },
  };
}
