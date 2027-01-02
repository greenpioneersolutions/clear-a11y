import type { RuleMeta, Tier } from '@clear-a11y/core';

export const pointerOnlyStateRule: RuleMeta = {
  id: 'keyboard/pointer-only-state',
  engine: 'engine-keyboard',
  wcag: ['2.1.1'],
  tier: 'likely',
  title: 'Content only a mouse can open',
  description:
    "Clicking or hovering this control opens something, such as a menu, a dialog, a panel or a tooltip, but the keyboard can't open it: the control can't take focus and nothing else opens the same content, or it takes focus and Enter and Space on it do nothing. Keyboard-only, switch and voice control users never get to what it shows.",
  fix: 'Make the trigger a real button (`<button type="button" aria-expanded="false" aria-controls="menu-id">`), which Tab reaches and Enter and Space press, and open the content from its `click` handler. A native button turns Enter and Space into `click`. If the trigger has to stay a `div` or `span`, give it `tabindex="0"`, a role and a `keydown` handler for Enter and Space. Content shown on `:hover` should also show on `:focus-within` or from a button.',
};

/** Keys pressed on a trigger's keyboard entry point. */
export const PARITY_KEYS = ['Enter', 'Space', 'ArrowDown'] as const;
export type ParityKey = (typeof PARITY_KEYS)[number];

/** How a keyboard user gets to the trigger of a state. */
export type ParityEntry =
  /** The trigger takes focus with Tab. */
  | 'self'
  /** A control around the trigger takes focus (a link or button holding an icon). */
  | 'ancestor'
  /** A control inside the trigger takes focus (a wrapper holding a button). */
  | 'descendant'
  /** The trigger is a `<label>`, or sits in one, and the field it labels takes focus. */
  | 'label-control'
  /** Another control on the page names the content (`aria-controls`, `href="#id"`, `popovertarget`). */
  | 'alternative'
  /** Nothing: no Tab stop leads to the trigger. */
  | 'none';

/** What the entry point is, for choosing the keys its role expects. */
export interface EntryRole {
  tag: string;
  role: string;
  /** `type` of an `<input>` or `<button>`, lower-cased ('' otherwise). */
  type: string;
  /** `aria-haspopup` is set to something other than "false". */
  haspopup: boolean;
  /** Enter on it would follow a link to another page. */
  navigates: boolean;
  /** Enter or Space on it could submit a form. */
  submits: boolean;
  /** Its name says pressing it could change data or a setting ("Sign out", "Accept"). */
  unsafe: boolean;
}

/**
 * The keys a keyboard user would press on the entry point, by its role (ARIA Authoring
 * Practices): Enter for links, Space for checkboxes and radios, Enter and Space for buttons and
 * everything else that takes focus, plus Down Arrow when it says it opens a popup. `skipped` are
 * standard keys left out because pressing them could follow a link, submit a form or change a
 * setting; Down Arrow is never standard, so it is never in `skipped`. Pure.
 */
export function parityKeys(entry: EntryRole): { keys: ParityKey[]; skipped: ParityKey[] } {
  const link =
    entry.role === 'link' || ((entry.tag === 'a' || entry.tag === 'area') && entry.role === '');
  const toggle =
    entry.tag === 'input' &&
    (entry.type === 'checkbox' || entry.type === 'radio') &&
    entry.role === '';
  const standard: ParityKey[] = link ? ['Enter'] : toggle ? ['Space'] : ['Enter', 'Space'];
  const blocked = (k: ParityKey): boolean => {
    if (entry.unsafe || entry.submits) return true;
    return k === 'Enter' && entry.navigates;
  };
  const keys = standard.filter((k) => !blocked(k));
  const skipped = standard.filter((k) => blocked(k));
  if (entry.haspopup && !entry.unsafe && !entry.submits) keys.push('ArrowDown');
  return { keys, skipped };
}

/** What the keyboard check found out about one state the pointer opened. */
export interface ParityFacts {
  /** The state's kind from engine-states: menu, dialog, accordion, tab, tooltip, disclosure, popover. */
  kind: string;
  /** The trigger wasn't on the freshly loaded page, so nothing could be tried. */
  missing: boolean;
  /** The state's content already shows on a fresh load: it isn't hidden. */
  shownAtRest: boolean;
  /**
   * The trigger is an item of an ARIA composite widget (tab, menu item, option, tree item, grid
   * cell, radio), sits inside one, or is an editable field or combobox: engine-widgets checks
   * those against their keyboard contracts.
   */
  widget: boolean;
  entry: ParityEntry;
  /** Moving focus to the entry point alone showed the state. */
  shownOnFocus: boolean;
  /** Keys pressed on the entry point, in order. */
  keysTried: readonly ParityKey[];
  /** Standard keys of the entry's role not pressed because pressing them wasn't safe. */
  keysSkipped: readonly ParityKey[];
  /** The key whose press opened the state, as the pointer did. */
  openedBy: ParityKey | null;
  /** The first key that changed the page (text or rendered elements) without opening the state. */
  changedBy: ParityKey | null;
  /**
   * With no entry point: a Tab walk from the top of the page. `complete` when focus went all the
   * way round (or left the page) and never showed the state or landed in it, `capped` when the
   * walk stopped at its limit or the time ran out first, `revealed` when a Tab stop showed the
   * state or landed in its content, `not-run` when no walk was needed.
   */
  walk: 'complete' | 'capped' | 'revealed' | 'not-run';
  /**
   * The keyboard got stuck on the state's last step (default). False when it got stuck on an
   * earlier step of a path several steps deep (#193): that step's job was to show the next step's
   * trigger, not the state itself.
   */
  lastStep?: boolean;
}

export type ParityReason = 'not-focusable' | 'keys-no-effect' | 'partial';

export type ParityVerdict =
  | { outcome: 'reached'; via: ParityKey | 'focus' | 'tab' | 'shown' }
  | {
      outcome: 'pointer-only';
      tier: Tier;
      reason: ParityReason;
      /**
       * The case was deterministic: nothing could take focus and a complete Tab walk never
       * showed it, or the trigger itself took focus and every standard key did nothing. Kept in
       * the evidence so a later promotion to `violation` can be measured first.
       */
      proven: boolean;
    }
  | { outcome: 'unjudged'; reason: 'missing' | 'widget' | 'unsafe' | 'path-unfinished' };

/**
 * Pure analysis for keyboard/pointer-only-state (2.1.1): can keyboard users open what the pointer
 * opened?
 *
 * - `likely` for every state only the pointer opened, except the ones below. `proven` marks the
 *   deterministic cases: no Tab stop leads to the trigger, no other control names the content,
 *   and a complete Tab walk never showed it; or the trigger itself takes focus, every standard
 *   key of its role was pressed, and none changed anything. The rule ships at `likely` until the
 *   benchmark measures those cases' precision on the seeded and external suites (#193).
 * - `needs-review` when a key changed the page but the state as recorded didn't show (a partial
 *   match), and for tooltips: their text is often on screen already or in the control's
 *   accessible description, which needs a person to judge.
 */
export function parityVerdict(f: ParityFacts): ParityVerdict {
  if (f.missing) return { outcome: 'unjudged', reason: 'missing' };
  if (f.shownAtRest) return { outcome: 'reached', via: 'shown' };
  if (f.widget) return { outcome: 'unjudged', reason: 'widget' };
  if (f.openedBy) return { outcome: 'reached', via: f.openedBy };
  if (f.shownOnFocus) return { outcome: 'reached', via: 'focus' };
  const tooltip = f.kind === 'tooltip';
  if (f.entry === 'none') {
    // A Tab stop showed the next step's trigger, but the rest of the path wasn't followed.
    if (f.walk === 'revealed' && f.lastStep === false) {
      return { outcome: 'unjudged', reason: 'path-unfinished' };
    }
    if (f.walk === 'revealed') return { outcome: 'reached', via: 'tab' };
    return {
      outcome: 'pointer-only',
      tier: tooltip ? 'needs-review' : 'likely',
      reason: 'not-focusable',
      proven: !tooltip && f.walk === 'complete',
    };
  }
  if (!f.keysTried.length) return { outcome: 'unjudged', reason: 'unsafe' };
  if (f.changedBy) {
    return { outcome: 'pointer-only', tier: 'needs-review', reason: 'partial', proven: false };
  }
  if (tooltip) {
    return {
      outcome: 'pointer-only',
      tier: 'needs-review',
      reason: 'keys-no-effect',
      proven: false,
    };
  }
  return {
    outcome: 'pointer-only',
    tier: 'likely',
    reason: 'keys-no-effect',
    proven: f.entry === 'self' && f.keysSkipped.length === 0,
  };
}

/** How many of a page's pointer-opened states the keyboard reached. */
export interface ParityTally {
  /** States opened by a click or hover that were checked. */
  checked: number;
  /** Of those, the ones the keyboard opened too (or that were showing already). */
  reached: number;
  /** Of those, the ones only the pointer opened (findings). */
  pointerOnly: number;
  /**
   * Of those, the ones the check couldn't judge (a widget's contract, unsafe keys, trigger gone, or
   * a path whose rest wasn't followed).
   */
  unjudged: number;
}

/** Counts verdicts for the page's "N of M" line. Pure. */
export function parityTally(verdicts: readonly ParityVerdict[]): ParityTally {
  const count = (o: ParityVerdict['outcome']) => verdicts.filter((v) => v.outcome === o).length;
  return {
    checked: verdicts.length,
    reached: count('reached'),
    pointerOnly: count('pointer-only'),
    unjudged: count('unjudged'),
  };
}

const KIND_NOUN: Record<string, string> = {
  menu: 'a menu',
  dialog: 'a dialog',
  accordion: 'an accordion panel',
  tab: 'a tab panel',
  tooltip: 'a tooltip',
  disclosure: 'hidden content',
  popover: 'a popover',
};

const KEY_LABEL: Record<ParityKey, string> = {
  Enter: 'Enter',
  Space: 'Space',
  ArrowDown: 'Down Arrow',
};

const listKeys = (keys: readonly ParityKey[]): string => {
  const labels = keys.map((k) => KEY_LABEL[k]);
  return labels.length > 1
    ? `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}`
    : (labels[0] ?? '');
};

/** What the message needs about the state and its trigger. */
export interface ParityMessageInput {
  kind: string;
  /** The pointer action that opened it. */
  pointer: 'click' | 'hover';
  /** The trigger's accessible name (page text: untrusted, quoted as data) or ''. */
  triggerName: string;
  trigger: string;
  reason: ParityReason;
  entry: ParityEntry;
  keysTried: readonly ParityKey[];
  changedBy: ParityKey | null;
  /**
   * For a path several steps deep (#193): the steps before the one the keyboard got stuck on (the
   * pointer action and the trigger's name or selector, page text quoted as data), this step's
   * number from 1, and how many steps the path has. Absent for one-step states.
   */
  path?: {
    earlier: readonly { pointer: 'click' | 'hover'; who: string }[];
    step: number;
    steps: number;
  };
}

const gerund = (pointer: 'click' | 'hover'): string =>
  pointer === 'hover' ? 'resting the pointer on' : 'clicking';

const opens = (
  i: Pick<ParityMessageInput, 'kind' | 'pointer' | 'triggerName' | 'trigger' | 'path'>,
) => {
  const who = i.triggerName ? `"${i.triggerName}"` : i.trigger;
  const noun = KIND_NOUN[i.kind] ?? 'content';
  const verb = i.pointer === 'hover' ? 'Resting the pointer on' : 'Clicking';
  const path = i.path && i.path.steps > 1 ? i.path : undefined;
  if (!path) return { who, text: `${verb} ${who} opens ${noun}` };
  if (path.step < path.steps) {
    // Stuck before the last step: this step shows the way to the state.
    return {
      who,
      text: `${verb} ${who} is step ${path.step} of ${path.steps} a mouse takes to open ${noun}`,
    };
  }
  const before = path.earlier.map((e) => `${gerund(e.pointer)} ${e.who}`).join(', then ');
  return {
    who,
    text: `After ${before || 'the earlier steps'}, ${gerund(i.pointer)} ${who} opens ${noun}`,
  };
};

/** The finding's message. Pure. */
export function parityMessage(i: ParityMessageInput): string {
  const { who, text } = opens(i);
  const why =
    i.reason === 'not-focusable'
      ? `${who} can't take keyboard focus, nothing around or inside it can, and no other control on the page opens it`
      : i.reason === 'partial'
        ? `${i.changedBy ? KEY_LABEL[i.changedBy] : 'A key'} on ${i.entry === 'self' ? who : 'the control keyboard users reach'} changed the page, but the check couldn't find the same content open`
        : `${i.entry === 'self' ? who : 'the control keyboard users reach for it'} takes focus, but ${listKeys(i.keysTried)} on it don't open it`;
  return `${text}, but the keyboard can't open it: ${why}. Keyboard-only, switch and voice control users never get to what it shows.`;
}

/** The yes/no question for a `needs-review` finding (context first, question last). Pure. */
export function parityQuestion(i: ParityMessageInput): string {
  const { text } = opens(i);
  if (i.reason === 'partial') {
    return `${text}. ${i.changedBy ? KEY_LABEL[i.changedBy] : 'A key'} changed the page too, but the check couldn't confirm it opened the same content. Can keyboard users get to everything the pointer opens here?`;
  }
  return `${text} that focus and the keys don't show. Is what it says also available to keyboard users, for example as visible text or in the control's accessible description?`;
}
