import { isCommitLikeName, type RuleMeta } from '@clear-a11y/core';

export const keyboardTrapRule: RuleMeta = {
  id: 'keyboard/keyboard-trap',
  engine: 'engine-keyboard',
  wcag: ['2.1.2'],
  tier: 'violation',
  title: 'Keyboard trap',
  description:
    'Once keyboard focus enters this part of the page, Tab, Shift+Tab, Escape and any exit key the page advises cannot move it out. Keyboard-only and switch users are stuck and must reload the page.',
  fix: 'Let Tab and Shift+Tab leave the component. If the component needs Tab (a code editor), provide a documented exit such as Escape followed by Tab. Modal dialogs may contain focus only if Escape or a close button closes them.',
};

export interface KeyboardTrapInput {
  /** Distinct stops Tab kept cycling through. */
  cycleSize: number;
  /** Tabbable elements on the page. */
  tabbableCount: number;
  /** Shift+Tab moved focus outside the cycle. */
  escapedBackward: boolean;
  /** Escape followed by Tab moved focus outside the cycle. */
  escapedAfterEscape: boolean;
  /** The cycle is inside an open modal dialog that has its own close control. */
  modalWithCloseControl: boolean;
  /**
   * A key combination the page tells users to press (for example "Press Ctrl+M to exit") moved
   * focus out of the cycle. SC 2.1.2 allows a non-standard exit when users are advised of it.
   */
  escapedByAdvisedKey?: boolean;
}

/**
 * Pure analysis for keyboard/keyboard-trap: a strict subset of the stops captures Tab,
 * Shift+Tab and Escape, and it is not a modal dialog that can be closed from inside.
 */
export function detectKeyboardTrap(input: KeyboardTrapInput): boolean {
  return (
    input.cycleSize > 0 &&
    input.cycleSize < input.tabbableCount &&
    !input.escapedBackward &&
    !input.escapedAfterEscape &&
    !input.modalWithCloseControl &&
    !input.escapedByAdvisedKey
  );
}

const MODIFIERS: Record<string, string> = {
  ctrl: 'Control',
  control: 'Control',
  alt: 'Alt',
  option: 'Alt',
  shift: 'Shift',
  cmd: 'Meta',
  command: 'Meta',
  meta: 'Meta',
};
const NAMED_KEYS: Record<string, string> = {
  esc: 'Escape',
  escape: 'Escape',
  enter: 'Enter',
  return: 'Enter',
  tab: 'Tab',
  space: 'Space',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
};
/** Browser shortcuts a scan must never send, even if a page advertises them. */
const UNSAFE = new Set([
  'Control+w',
  'Control+q',
  'Control+r',
  'Control+t',
  'Control+n',
  'Control+l',
  'Meta+w',
  'Meta+q',
  'Meta+r',
  'Meta+t',
  'Meta+n',
  'Meta+l',
  'Alt+F4',
]);
const MAX_ADVISED_KEYS = 3;

/**
 * Key combinations a page advises in its visible text, as Playwright key strings: "Press Ctrl+M
 * to exit" gives `Control+m`, "press Alt + Shift + Q" gives `Alt+Shift+q`. Only combinations with
 * a modifier are taken (plain Tab, Shift+Tab and Escape are already tried), at most three, and
 * never a browser shortcut such as Ctrl+W.
 */
export function parseAdvisedExitKeys(text: string): string[] {
  const out: string[] = [];
  const mod = '(?:ctrl|control|alt|option|shift|cmd|command|meta)';
  const keyPattern = `f\\d{1,2}|${Object.keys(NAMED_KEYS).join('|')}|[a-z0-9]`;
  const re = new RegExp(`\\b((?:${mod}\\s*[+-]\\s*)+)(${keyPattern})\\b`, 'gi');
  for (const m of text.matchAll(re)) {
    const mods = [
      ...new Set(
        (m[1] ?? '')
          .split(/[+-]/)
          .map((t) => MODIFIERS[t.trim().toLowerCase()])
          .filter((t): t is string => t !== undefined),
      ),
    ];
    const raw = (m[2] ?? '').toLowerCase();
    const key = NAMED_KEYS[raw] ?? (/^f\d{1,2}$/.test(raw) ? raw.toUpperCase() : raw);
    const combo = [...mods, key].join('+');
    if (mods.length === 0 || UNSAFE.has(combo) || out.includes(combo)) continue;
    out.push(combo);
    if (out.length === MAX_ADVISED_KEYS) break;
  }
  return out;
}

/** Keys that activate the focused control. */
const ACTIVATION_KEYS = new Set(['enter', 'space']);
/** Roles of fields where Enter can submit the form they sit in. */
const TEXT_ENTRY_ROLES = new Set(['textbox', 'searchbox', 'combobox', 'spinbutton']);

/**
 * True when an advised exit key must not be pressed on a page a recorded flow reached (ADR 0035):
 * it ends in Enter or Space, which activate the focused control, and that control has a
 * commit-like name ("Place order", `isCommitLikeName`) or is a text field, where Enter can submit
 * the form. A flow page may act for a signed-in account. Pure.
 */
export function advisedKeyUnsafeOnFlowStep(
  key: string,
  focused: { name?: string; role?: string },
): boolean {
  const last = (key.split('+').pop() ?? '').toLowerCase();
  if (!ACTIVATION_KEYS.has(last)) return false;
  return isCommitLikeName(focused.name ?? '') || TEXT_ENTRY_ROLES.has(focused.role ?? '');
}

const HELP_NAME = /\b(?:help|how to|instructions?|keyboard|shortcuts?|exit|leave|escape)\b/i;

/**
 * The first member of a focus loop that is a link or button named like help or exit
 * instructions ("Keyboard help", "How to go to the next element"), or undefined. The page may
 * explain the exit behind that control, which a scan can't read, so a trap that holds one is
 * `needs-review` instead of `violation`.
 */
export function helpControlInCycle(
  stops: readonly { selector: string; role?: string; name?: string }[],
  members: ReadonlySet<string>,
): string | undefined {
  return stops.find(
    (stop) =>
      members.has(stop.selector) &&
      (stop.role === 'link' || stop.role === 'button') &&
      HELP_NAME.test(stop.name ?? ''),
  )?.selector;
}
