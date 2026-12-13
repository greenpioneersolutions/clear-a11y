import type { RuleMeta } from '@clear-a11y/core';

export const characterKeyShortcutRule: RuleMeta = {
  id: 'at/character-key-shortcut',
  engine: 'engine-at',
  wcag: ['2.1.4'],
  tier: 'needs-review',
  title: 'Single-character keyboard shortcut',
  description:
    'Pressing a single letter, digit or punctuation key (with no Ctrl, Alt or Meta) does something on the page even when no field or widget has focus, and no control on the page turns it off. Speech input users trigger these shortcuts by accident when they dictate words, and keyboard users with tremors hit them by mistake. WCAG allows them only if they can be turned off, remapped to use a modifier, or only work while a specific component has focus; a setting elsewhere on the site needs a human to check.',
  fix: 'Use a modifier key (Ctrl/Alt/Meta) for shortcuts, offer a setting to turn single-key shortcuts off or remap them, or only listen while the related component has focus.',
};

/** What happened after one key press with focus on the page body. */
export interface KeyPressEffect {
  key: string;
  focusMoved: boolean;
  domChanged: boolean;
  scrolled: boolean;
  navigated: boolean;
}

export interface CharacterKeyShortcutInput {
  /** The page changes on its own (timers, animations), so DOM changes prove nothing. */
  baselineChanges: boolean;
  presses: KeyPressEffect[];
}

/**
 * Pure analysis for at/character-key-shortcut: the keys that did something. Native browsers do
 * nothing when a printable key is pressed with focus on the body, so any effect comes from the
 * page's own key handler.
 */
export function detectCharacterKeyShortcut(input: CharacterKeyShortcutInput): KeyPressEffect[] {
  return input.presses.filter(
    (p) => p.focusMoved || p.scrolled || p.navigated || (p.domChanged && !input.baselineChanges),
  );
}

/** Keys the probe presses: letters, digits and the punctuation sites commonly bind. */
export const SHORTCUT_KEYS = [
  ...'abcdefghijklmnopqrstuvwxyz0123456789',
  ...['/', '?', '.', ','],
  // Zoom, add/remove and previous/next.
  ...['+', '-', '=', '[', ']'],
];

/** One try at a control on the page that might turn single-key shortcuts off or remap them. */
export interface ControlTrial {
  /** The control's name (or selector). */
  control: string;
  /** Shortcut keys that did nothing any more after the control was toggled. */
  stopped: string[];
}

/**
 * Pure analysis for at/character-key-shortcut: the keys no control on the page turned off or
 * remapped. For the others 2.1.4's exception applies: pressing the key alone does nothing once
 * the person flips the control (turned off, or now needs a modifier).
 */
export function shortcutsLeftOn(
  keys: readonly string[],
  trials: readonly ControlTrial[],
): string[] {
  return keys.filter((k) => !trials.some((t) => t.stopped.includes(k)));
}

const OPENER_NAME = /\bshort\s?cuts?\b|\bhot\s?keys?\b|\baccess\s?keys?\b|\bkey\s?bindings?\b/i;
/** Names that act on a shortcut ("Delete shortcut", "Add shortcut to Drive") rather than open settings. */
const ACTION_NAME = /\b(delete|remove|add|create|new|save|submit|send|buy|pay|clear|reset)\b/i;

/**
 * True for a button whose name says it opens keyboard shortcut settings ("Keyboard shortcuts",
 * "Shortcut settings"): the probe clicks it to look for a setting behind it. Buttons whose name
 * is an action on a shortcut ("Delete shortcut") are not clicked.
 */
export function isShortcutSettingsOpener(name: string): boolean {
  return OPENER_NAME.test(name) && !ACTION_NAME.test(name);
}

/**
 * Toggles the probe tries as a shortcut setting: their name must mention shortcuts, keys or a
 * modifier. Flipping one is still measured; the name only keeps unrelated controls (a "List view"
 * radio, a "Email me replies" checkbox) from being credited with a key that happens to stop.
 */
export const SHORTCUT_TOGGLE_NAME =
  /short\s?cut|hot\s?key|\bkeys?\b|\bctrl\b|\balt\b|\bmeta\b|\bcmd\b|modifier|keyboard/i;

export function isShortcutToggle(name: string): boolean {
  return SHORTCUT_TOGGLE_NAME.test(name);
}

/** At most this many keys are pressed again per control; the rest stay reported. */
export const MAX_KEYS_PER_TRIAL = 8;

/**
 * Pure decision for one control trial: whether to press the next key. A control that left the
 * first two keys working and stopped none is not a shortcut setting, so the trial ends there.
 */
export function continueTrial(trial: { pressed: number; stopped: number }): boolean {
  if (trial.pressed >= MAX_KEYS_PER_TRIAL) return false;
  return !(trial.pressed - trial.stopped >= 2 && trial.stopped === 0);
}
