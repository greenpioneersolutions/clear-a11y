import {
  dialogInitialFocusRule,
  evaluateDialog,
  type DialogObservation,
} from '../../rules/dialog-initial-focus.js';
import { dialogControlsKeyboardRule } from '../../rules/dialog-controls-keyboard.js';
import { CommitLikeControl, type Driver } from '../driver.js';
import type { KeyboardContract, Problem, Widget } from '../types.js';
import {
  checkDialogControls,
  DIALOG_CONTROLS_CHECK,
  OPEN_WAIT_MS,
  type DialogOpener,
} from './dialog-controls.js';

const OPEN_KEY = 'Enter';

interface DialogRead {
  open: boolean;
  focusInside: boolean;
  focused: string | null;
  name: string;
}

/** Runs in the page. */
function readDialogs(selectors: string[]): DialogRead[] {
  const h = window.__clearA11y!;
  const active = document.activeElement;
  const focused =
    active && active !== document.body && active !== document.documentElement
      ? h.selector(active)
      : null;
  return selectors.map((selector) => {
    const el = document.querySelector(selector);
    if (!el) return { open: false, focusInside: false, focused, name: '' };
    const isDialogEl = el.tagName.toLowerCase() === 'dialog';
    const open =
      (!isDialogEl || (el as HTMLDialogElement).open) && h.isVisible(el) && !el.closest('[hidden]');
    const labelledby = (el.getAttribute('aria-labelledby') ?? '')
      .split(/\s+/)
      .filter(Boolean)
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ')
      .trim();
    const name =
      labelledby ||
      (el.getAttribute('aria-label') ?? '').trim() ||
      (el.getAttribute('title') ?? '').trim();
    return { open, focusInside: !!active && el.contains(active), focused, name };
  });
}

const observation = (dialog: string, trigger: string, r: DialogRead): DialogObservation => ({
  dialog,
  trigger,
  opened: r.open,
  focusInside: r.focusInside,
  focused: r.focused,
  name: r.name,
});

/**
 * Opens a dialog from its linked trigger with the keyboard (mouse as a fallback), checks focus
 * and name, then walks its controls (widgets/dialog-controls-keyboard), opened the same way.
 */
export async function runDialog(drv: Driver, widget: Widget): Promise<Problem[]> {
  const trigger = widget.trigger;
  if (!trigger) return [];
  await drv.fresh();
  const [initial] = await drv.evaluate(readDialogs, [widget.selector]);
  if (!initial || initial.open) return [];
  let how: 'Enter' | 'click' = OPEN_KEY;
  await drv.focus(trigger);
  await drv.press(OPEN_KEY);
  await drv.page.waitForTimeout(OPEN_WAIT_MS);
  let [r] = await drv.evaluate(readDialogs, [widget.selector]);
  if (!r?.open) {
    // Keyboard activation is engine-keyboard's concern; open it with the mouse to check focus.
    how = 'click';
    await drv.fresh();
    await drv.click(trigger);
    await drv.page.waitForTimeout(OPEN_WAIT_MS);
    [r] = await drv.evaluate(readDialogs, [widget.selector]);
  }
  if (!r) return [];
  const problems = evaluateDialog(observation(widget.selector, trigger, r));
  if (!r.open) return problems;
  const open: DialogOpener = async () => {
    await drv.fresh();
    if (how === 'click') {
      if (!(await drv.click(trigger))) return null;
    } else {
      await drv.focus(trigger);
      await drv.press(OPEN_KEY);
    }
    await drv.page.waitForTimeout(OPEN_WAIT_MS);
    const [d] = await drv.evaluate(readDialogs, [widget.selector]);
    return d?.open ? widget.selector : null;
  };
  problems.push(...(await checkDialogControls(drv, open, trigger)));
  return problems;
}

/**
 * For hidden dialogs with no linked trigger: press Enter on candidate buttons (never submit
 * buttons) until each dialog has been opened once.
 */
export async function probeOrphanDialogs(
  drv: Driver,
  dialogs: readonly string[],
  buttons: readonly string[],
  maxProbes: number,
  outOfTime: () => boolean,
): Promise<Problem[]> {
  const pending = new Set(dialogs);
  const problems: Problem[] = [];
  for (const button of buttons.slice(0, maxProbes)) {
    if (pending.size === 0 || outOfTime()) break;
    try {
      await drv.fresh();
      await drv.focus(button);
      await drv.press(OPEN_KEY);
      await drv.page.waitForTimeout(OPEN_WAIT_MS);
      const list = [...pending];
      const reads = await drv.evaluate(readDialogs, list);
      reads.forEach((r, i) => {
        if (!r.open) return;
        pending.delete(list[i]!);
        problems.push(...evaluateDialog(observation(list[i]!, button, r)));
      });
    } catch {
      // The button navigated away or detached: try the next one.
    }
    // On a flow page a button with a commit-like name isn't pressed: skip it and go on. The engine
    // reports the rule incomplete (`drv.refused`). No replay left stops the probes.
    if (drv.stoppedBy() instanceof CommitLikeControl) drv.clearStop();
    else if (drv.stoppedBy()) break;
  }
  return problems;
}

export const DIALOG_CONTRACT: KeyboardContract = {
  kind: 'dialog',
  title: 'Dialog (modal)',
  roles: ['dialog', 'alertdialog', '<dialog>'],
  apg: 'https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/',
  ruleIds: [
    dialogInitialFocusRule.id,
    dialogControlsKeyboardRule.id,
    'keyboard/escape-does-not-close',
    'keyboard/focus-not-returned',
  ],
  checks: [
    {
      keys: [OPEN_KEY],
      expect:
        'Pressing Enter on the trigger opens the dialog and moves focus inside it (a mouse click is used as a fallback to test focus).',
    },
    {
      keys: [],
      expect: 'The open dialog has an accessible name (aria-labelledby, aria-label or title).',
    },
    DIALOG_CONTROLS_CHECK,
    {
      keys: ['Escape'],
      expect:
        'Escape closes the dialog and focus returns to the trigger. engine-keyboard checks these, not the widgets engine.',
    },
  ],
};
