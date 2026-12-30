import type { Page } from '@clear-a11y/browser';
import { performAction, snapshot } from './actions.js';
import type { StepAction } from './descriptor.js';
import type { SelectSwitchControl, SwitchControl } from './language-in-page.js';
import type { StatesOptions } from './options.js';
import { sameDocument } from './safety.js';
import { newTexts, type TextEntry } from './visible-set-diff.js';

/**
 * Language switchers inside menus and `<select>` pickers (#209, SC 3.1.1). engine-at presses a
 * language switcher it can see on the page; one hidden in a closed menu, or offered as an option
 * of a select, needs the explorer to open the menu or choose the option first. The explorer does
 * that once per page and records the result as a `language` state, so every engine sees the page
 * in the other language, and engine-at checks that `<html lang>` followed.
 *
 * The explorer doesn't know languages: whether a control names one comes from the caller
 * (`LanguageTargetOf`). The runner passes engine-at's, so engines never import each other.
 */

/**
 * The language (a primary subtag such as "fr") a control switches the page to, or null when its
 * name doesn't name a language other than the page's. Given by the runner.
 */
export type LanguageTargetOf = (
  control: Pick<SwitchControl, 'name' | 'lang' | 'hreflang'>,
  pageLang: string | null,
) => string | null;

/** Switches tried per page, at most: the first one that changes the page's text is kept. */
export const MAX_SWITCH_TRIES = 3;
/** Letters of new text needed before a switch counts as having changed the page. */
export const MIN_NEW_LETTERS = 20;

/** Controls found in one opened menu (or popover, disclosure, dialog). */
export interface MenuControls {
  /** How the menu was opened from a fresh page. */
  open: StepAction;
  /** The name of the control that opens it, for the label. */
  via: string;
  controls: SwitchControl[];
}

/** One way to switch the page's language, and the language it should switch to. */
export interface SwitchPlan {
  control: 'menu' | 'select';
  /** Opens the menu the control sits in (menus only). */
  open?: StepAction;
  /** Chooses the language. */
  choose: StepAction;
  /** The control (the menu item, or the select). */
  selector: string;
  /** The control's name (the option's label for a select). */
  name: string;
  target: string;
  /** Menus: the name of the control that opens the menu. */
  via?: string;
}

/**
 * Pure: the switches worth trying, menus first, then select options, at most `max`, one per
 * target language.
 */
export function planSwitches(
  menus: readonly MenuControls[],
  selects: readonly SelectSwitchControl[],
  pageLang: string | null,
  targetOf: LanguageTargetOf,
  max = MAX_SWITCH_TRIES,
): SwitchPlan[] {
  const plans: SwitchPlan[] = [];
  const targets = new Set<string>();
  const push = (plan: SwitchPlan) => {
    if (plans.length >= max || targets.has(plan.target)) return;
    targets.add(plan.target);
    plans.push(plan);
  };
  for (const menu of menus)
    for (const c of menu.controls) {
      const target = targetOf(c, pageLang);
      if (!target) continue;
      push({
        control: 'menu',
        open: menu.open,
        choose: { type: 'click', selector: c.selector },
        selector: c.selector,
        name: c.name,
        target,
        via: menu.via,
      });
    }
  for (const o of selects) {
    const target = targetOf(o, pageLang);
    if (!target) continue;
    push({
      control: 'select',
      choose: { type: 'select', selector: o.selector, index: o.index },
      selector: o.selector,
      name: o.name,
      target,
    });
  }
  return plans;
}

const letters = (text: string) => text.match(/\p{L}/gu)?.length ?? 0;

/**
 * Pure: after a switch, the new text on the page (elements that appeared, or whose own text
 * changed) when it holds at least `MIN_NEW_LETTERS` letters; returns the longest new text (an
 * element's own text, as the snapshot read it) to verify the state with. Null when the switch
 * changed too little.
 */
export function switchedText(
  before: readonly TextEntry[],
  after: readonly TextEntry[],
): string | null {
  const added = newTexts(before, after);
  let total = 0;
  let sample = '';
  for (const [, text] of added) {
    total += letters(text);
    if (letters(text) > letters(sample)) sample = text;
  }
  return total >= MIN_NEW_LETTERS && sample ? sample : null;
}

/** The plan as one replayable action: open the menu, then choose; or choose the option. */
export function switchAction(
  plan: SwitchPlan,
): StepAction | { type: 'sequence'; steps: StepAction[] } {
  return plan.open ? { type: 'sequence', steps: [plan.open, plan.choose] } : plan.choose;
}

/** The state's label for reports. */
export function switchLabel(plan: SwitchPlan): string {
  return plan.control === 'menu'
    ? `Language switched by choosing "${plan.name}" in the menu opened by "${plan.via ?? ''}"`
    : `Language switched by choosing "${plan.name}" in a language picker`;
}

/**
 * Tries each plan on a freshly loaded page (open the menu, then choose; or choose the option) and
 * returns the first that keeps the page on this document and changes its text, with a sample of
 * the new text. `fresh` gives the page as it loaded (reloaded, or on a recorded flow's step a
 * replay of the journey), or undefined when none is left, which ends the search. Stops when
 * `exhausted()` says the budget is used up.
 */
export async function findLanguageSwitch(
  fresh: () => Promise<Page | undefined>,
  url: string,
  plans: readonly SwitchPlan[],
  opts: StatesOptions,
  exhausted: () => boolean,
): Promise<{ plan: SwitchPlan; sample: string } | null> {
  for (const plan of plans) {
    if (exhausted()) return null;
    const page = await fresh();
    if (!page) return null;
    try {
      if (plan.open) await performAction(page, plan.open, opts);
      const before = await snapshot(page, opts.maxElements);
      await performAction(page, plan.choose, opts);
      if (!sameDocument(page.url(), url)) continue;
      const after = await snapshot(page, opts.maxElements);
      const sample = switchedText(before.texts, after.texts);
      if (sample) return { plan, sample };
    } catch {
      // The control went away or couldn't be used: try the next one.
    }
  }
  return null;
}
