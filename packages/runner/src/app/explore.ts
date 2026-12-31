import { isUnsafeToActivate, stableHash } from '@clear-a11y/core';
import {
  nativeSelector,
  parseAndroidSource,
  parseIosSource,
  screenReaderStops,
  visibleText,
  walk,
  type DeviceSession,
  type NativeNode,
  type ScreenCapture,
} from '@clear-a11y/device';
import type { AppScreen } from './screens.js';

/**
 * Controls exploring never taps: anything whose label, text or id suggests it deletes, signs
 * out, spends money, sends something or calls someone. Exploring must not change the user's data.
 * Matched anywhere in the text (so an id like `deleteButton` counts), on top of the never-press
 * list every engine shares (`isUnsafeToActivate` in `@clear-a11y/core`, #119).
 */
export const DESTRUCTIVE_LABEL =
  /delete|remove|sign ?out|log ?out|pay|purchase|buy|order|submit|send|call|uninstall|reset/i;

export interface ExploreLimits {
  /** Upper limit on new screens captured from one scanned screen. */
  maxScreens: number;
  /** Upper limit on taps on one scanned screen. */
  maxTaps: number;
}

/** A new screen reached by tapping a control, captured on the scanned screen's URL. */
export interface ExploredState {
  /** "tap:<selector of the tapped control>", e.g. "tap:id=open_menu". */
  state: string;
  capture: ScreenCapture;
}

export interface ExploreError {
  state: string;
  message: string;
}

export interface ExploreResult {
  found: ExploredState[];
  errors: ExploreError[];
}

/** Captures the screen currently shown (captureScreen with the scan's options). */
export type CaptureFn = (session: DeviceSession, screen: AppScreen) => Promise<ScreenCapture>;

const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/**
 * True when a control looks destructive (`DESTRUCTIVE_LABEL` or `isUnsafeToActivate`). Node values
 * are data only.
 */
export function isDestructive(node: NativeNode): boolean {
  return [node.label, visibleText(node), node.id ?? ''].some(
    (v) => DESTRUCTIVE_LABEL.test(v) || isUnsafeToActivate(v),
  );
}

/**
 * The controls exploring may tap, in document order: accessible, actionable, visible and
 * enabled, not text fields (exploring never types) and not destructive.
 */
export function exploreCandidates(root: NativeNode): NativeNode[] {
  return walk(root).filter(
    (n) =>
      n.accessible &&
      n.actionable &&
      n.visible &&
      n.enabled &&
      n.role !== 'textfield' &&
      !isDestructive(n),
  );
}

/**
 * What a screen looks like to a screen reader, as a hash: the sorted `role|label|id` of its
 * visible, accessible elements. Two trees with the same signature are the same screen.
 */
export function screenSignature(root: NativeNode): string {
  const items = screenReaderStops(root)
    .map((n) => `${n.role}|${n.label}|${n.id ?? ''}`)
    .sort();
  return stableHash(items.join('\n'));
}

/** Opens a screen: its deep link, or a relaunch for the launch screen. */
export async function openScreen(session: DeviceSession, screen: AppScreen): Promise<void> {
  if (screen.link) await session.openDeepLink(screen.link);
  else await session.relaunch();
}

/** Reads and normalizes the page source of the screen currently shown. */
export async function readTree(session: DeviceSession): Promise<NativeNode> {
  const xml = await session.source();
  return session.platform === 'android'
    ? parseAndroidSource(xml, { scale: await session.scale() })
    : parseIosSource(xml);
}

/**
 * Bounded exploring of one scanned screen: taps each candidate control once (from a freshly
 * opened screen), and captures the result when it is a screen not seen before, as state
 * `tap:<selector>` on the same page URL. Goes back after every tap. A failing tap is recorded
 * and exploring moves on to the next control.
 */
export async function exploreScreen(
  session: DeviceSession,
  screen: AppScreen,
  capture: ScreenCapture,
  limits: ExploreLimits,
  captureFn: CaptureFn,
): Promise<ExploreResult> {
  const result: ExploreResult = { found: [], errors: [] };
  const seen = new Set<string>([screenSignature(capture.default.root)]);
  const tried = new Set<string>();
  let taps = 0;
  for (const node of exploreCandidates(capture.default.root)) {
    if (taps >= limits.maxTaps || result.found.length >= limits.maxScreens) break;
    const state = `tap:${nativeSelector(node)}`;
    // Two controls with the same id would report the same state: tap the first only.
    if (tried.has(state)) continue;
    tried.add(state);
    try {
      await openScreen(session, screen);
      taps++;
      await session.tap(node.bounds);
      const signature = screenSignature(await readTree(session));
      if (!seen.has(signature)) {
        seen.add(signature);
        const reached = await captureFn(session, screen);
        result.found.push({
          state,
          capture: { ...reached, screen: capture.screen, url: capture.url },
        });
      }
    } catch (err) {
      result.errors.push({ state, message: errorMessage(err) });
    } finally {
      await session.back().catch(() => undefined);
    }
  }
  return result;
}
