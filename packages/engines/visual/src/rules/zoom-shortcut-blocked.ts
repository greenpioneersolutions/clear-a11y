import type { RuleMeta } from '@clear-a11y/core';

export const zoomShortcutBlockedRule: RuleMeta = {
  id: 'visual/zoom-shortcut-blocked',
  engine: 'engine-visual',
  wcag: ['1.4.4'],
  tier: 'needs-review',
  title: "Page cancels the browser's zoom shortcuts",
  description:
    "A script on the page cancels the browser's zoom-in shortcuts (Ctrl or Cmd with +, or Ctrl with the mouse wheel or a trackpad pinch) with preventDefault(). People with low vision who zoom with the keyboard or a pinch can't enlarge the page that way and have to find zoom in the browser menu.",
  fix: 'Leave Ctrl/Cmd + "+" and Ctrl + wheel to the browser. If the page needs its own zoom (a map or an editor canvas), only cancel the event while the pointer or focus is on that canvas, and keep the rest of the page zoomable.',
};

/** What the probe saw when it sent the zoom-in shortcuts to the page. */
export interface ZoomShortcutProbe {
  /** Names of the zoom-in key combinations whose `keydown` the page cancelled ("Ctrl+="). */
  blockedKeys: string[];
  /** The page cancelled a Ctrl + wheel-up event (pinch zoom on a trackpad sends the same). */
  wheelBlocked: boolean;
}

export interface ZoomShortcutBlocked {
  /** How people zoom that the page stops: key combinations and `Ctrl+wheel`. */
  blocked: string[];
}

/** Asked for every finding: the page may give the shortcut a zoom of its own. */
export const ZOOM_SHORTCUT_QUESTION =
  "The page cancels the browser's zoom-in shortcuts, so people who zoom with the keyboard or a pinch have to use the browser menu instead. When people press these keys, does the page enlarge its text to at least 200% another way, for example with a zoom of its own?";

/**
 * Pure analysis for visual/zoom-shortcut-blocked (SC 1.4.4): the page cancels at least one
 * zoom-in shortcut. Zooming out doesn't matter for 1.4.4. Always `needs-review`: browser zoom from
 * the menu still works, and an app may use the keys for a zoom of its own.
 */
export function detectZoomShortcutBlocked(
  probe: ZoomShortcutProbe,
): ZoomShortcutBlocked | undefined {
  const blocked = [...new Set(probe.blockedKeys)];
  if (probe.wheelBlocked) blocked.push('Ctrl+wheel');
  return blocked.length ? { blocked } : undefined;
}
