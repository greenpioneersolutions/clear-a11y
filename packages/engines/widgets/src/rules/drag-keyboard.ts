import type { RuleMeta } from '@clear-a11y/core';
import type { Problem } from '../lib/types.js';

export const dragKeyboardRule: RuleMeta = {
  id: 'widgets/drag-keyboard',
  engine: 'engine-widgets',
  wcag: ['2.1.1', '2.5.7'],
  tier: 'likely',
  title: 'Dragging with no keyboard way to do the same thing',
  description:
    'Finds things moved by dragging (draggable="true" items, drag handles with mouse or pointer listeners, elements marked up by drag-and-drop libraries) and places files are dropped on, then looks for a keyboard way to do the same: a handle that takes focus and moves with Space and the arrow keys, Move up and Move down buttons, a select or a number field. Sortable lists, kanban boards, sliders built from a draggable handle and drop zones with no such way block keyboard and switch users (2.1.1), and often people who cannot hold a press while moving (2.5.7). Findings are never violations: the engine cannot be sure it tried every key a page listens for.',
  fix: 'Give every drag a keyboard way: make the handle a focusable control that picks up with Space, moves with the arrow keys and drops with Space (and say so in its description), or add Move up and Move down buttons, a "Move to" menu or a position field next to each item. For drop zones, add a file field or a button that opens one. Buttons also give pointer users a way that needs no dragging (2.5.7).',
};

/** How the page asks to be dragged. */
export type DragKind = 'sortable' | 'handle' | 'drop-zone';

/** One element that is dragged, or a drop zone, as the page collector reads it. */
export interface RawDragCandidate {
  /** The element itself. */
  selector: string;
  /**
   * `sortable`: a `draggable="true"` item. `handle`: an element dragged with the mouse (down and
   * move listeners, a grab cursor, drag library markup or an `aria-roledescription` that says so).
   * `drop-zone`: an element with its own `drop` listener and nothing draggable in or around it.
   */
  kind: DragKind;
  /** Why it counts as draggable, in words for the finding ("draggable=\"true\"", "cursor: grab"). */
  signals: string[];
  /** The item that moves: the list item around the element, or the element itself. */
  item: string;
  /** The item's list (or the parent several dragged items share), or null for a lone element. */
  list: string | null;
  /** The list's parent (a board holding several lists), or null. */
  listParent: string | null;
  /** What a keyboard user would focus to move it (the item, or a handle in it), or null. */
  focus: string | null;
  /** Name of that element, to keep destructive controls unpressed. */
  focusName: string;
  /**
   * The page says a keyboard way exists: `aria-roledescription` naming dragging or sorting,
   * `aria-grabbed`, or the markup of a library whose handles move with Space and the arrow keys.
   */
  declared: boolean;
  /**
   * A control near it that can do the same job: a button, link or menu item named like a move
   * ("Move up", "Move to Done"), a select, a number, range or spin field; for drop zones a file
   * field or any button. Null when there is none.
   */
  moveControl: string | null;
  /** Other controls inside the item (an "Actions" menu, a link to the card) that might move it. */
  otherControls: number;
}

/** Dragged elements grouped into what a person sees as one thing: a list, a board, a slider. */
export interface DragGroup {
  /** Where the finding goes: the list, the board holding several lists, or the element. */
  selector: string;
  kind: DragKind;
  signals: string[];
  /** How many items move in it. */
  count: number;
  /** The first item: the keyboard script watches whether it moves. */
  item: string;
  /** The first dragged element in it (the handle): watched as well, for sliders. */
  handle: string;
  focus: string | null;
  focusName: string;
  declared: boolean;
  moveControl: string | null;
  otherControls: number;
}

/**
 * Pure: groups dragged elements by their list, then lists that share a parent (the columns of a
 * board) into one group on that parent. Lone elements and drop zones stay on their own. The first
 * element of a group stands for it; a group has a move control when any member has one.
 */
export function groupDragCandidates(raw: readonly RawDragCandidate[]): DragGroup[] {
  const byList = new Map<string, RawDragCandidate[]>();
  for (const c of raw) {
    const key = c.kind === 'drop-zone' ? c.selector : (c.list ?? c.selector);
    byList.set(key, [...(byList.get(key) ?? []), c]);
  }
  const toGroup = (selector: string, members: readonly RawDragCandidate[]): DragGroup => {
    const first = members[0]!;
    const withFocus = members.find((m) => m.focus !== null);
    return {
      selector,
      kind: members.some((m) => m.kind === 'sortable') ? 'sortable' : first.kind,
      signals: [...new Set(members.flatMap((m) => m.signals))],
      count: new Set(members.map((m) => m.item)).size,
      item: (withFocus ?? first).item,
      handle: (withFocus ?? first).selector,
      focus: withFocus?.focus ?? null,
      focusName: withFocus?.focusName ?? first.focusName,
      declared: members.some((m) => m.declared),
      moveControl: members.find((m) => m.moveControl !== null)?.moveControl ?? null,
      otherControls: (withFocus ?? first).otherControls,
    };
  };
  // Lists sharing a parent (board columns) become one group on the parent.
  const byParent = new Map<string, string[]>();
  for (const [key, members] of byList) {
    const first = members[0]!;
    if (first.kind === 'drop-zone' || first.list === null || first.listParent === null) continue;
    byParent.set(first.listParent, [...(byParent.get(first.listParent) ?? []), key]);
  }
  const merged = new Set<string>();
  const out: DragGroup[] = [];
  for (const [parent, keys] of byParent) {
    if (keys.length < 2) continue;
    keys.forEach((k) => merged.add(k));
    out.push(
      toGroup(
        parent,
        keys.flatMap((k) => byList.get(k) ?? []),
      ),
    );
  }
  for (const [key, members] of byList) if (!merged.has(key)) out.push(toGroup(key, members));
  return out;
}

/** Whether the engine should try keys on the group: it has a focus target and no move control. */
export function needsKeyTrial(group: DragGroup): boolean {
  return group.kind !== 'drop-zone' && group.focus !== null && group.moveControl === null;
}

/** One key sequence pressed on the focused handle, on a fresh page. */
export interface KeyTrial {
  keys: readonly string[];
  /** The item or handle changed place: in its list, to another list, or on screen. */
  moved: boolean;
  /**
   * Something else answered (a live region's text, `aria-grabbed`, `aria-pressed` or
   * `aria-valuenow` on the handle), but nothing moved.
   */
  reacted: boolean;
}

export interface DragObservation {
  group: DragGroup;
  /** Key sequences tried, or null when none were (no focus target, a risky name, an error). */
  trials: readonly KeyTrial[] | null;
}

/** Most characters of a name read: control names are short, and it bounds the regex work. */
const MAX_NAME = 120;
const MOVE_NAME =
  /\b(move|moves|reorder|re-order|rearrange|sort|position|priority|up|down|left|right|earlier|later|higher|lower|first|last|top|bottom|forward|backward|backwards|promote|demote|increase|decrease)\b/i;

/** Pure: a control name that says it moves something ("Move up", "Move to Done", "Reorder"). */
export function isMoveName(name: string): boolean {
  return MOVE_NAME.test(name.slice(0, MAX_NAME));
}

const WHAT: Record<DragKind, (g: DragGroup) => string> = {
  sortable: (g) =>
    g.count > 1
      ? `These ${g.count} items are reordered by dragging (${g.signals.join(', ')})`
      : `This item is moved by dragging (${g.signals.join(', ')})`,
  handle: (g) =>
    g.count > 1
      ? `These ${g.count} items are moved by dragging their handles (${g.signals.join(', ')})`
      : `This is moved by dragging (${g.signals.join(', ')})`,
  'drop-zone': (g) => `This area takes files or items dropped on it (${g.signals.join(', ')})`,
};

/**
 * Pure: judges one drag group.
 *
 * - Nothing to report when a move control (buttons, a select, a file field) is nearby, or when a
 *   key sequence moved the item.
 * - `likely`: nothing can take focus to move it and the item holds no other control; or the page
 *   declares a keyboard way (`aria-roledescription`, `aria-grabbed`, a keyboard drag library) and
 *   Space, Enter and the arrow keys measurably move nothing.
 * - `needs-review` otherwise: drop zones (what is dropped, and whether another page offers a
 *   way, can't be known), items with other controls that might move them, and focusable handles
 *   that don't declare which keys they take.
 *
 * Always 2.1.1; 2.5.7 as well when no control near it offers a way without dragging.
 */
export function evaluateDragKeyboard(obs: DragObservation): Problem[] {
  const g = obs.group;
  if (g.moveControl !== null) return [];
  if (obs.trials?.some((t) => t.moved)) return [];
  const wcag = g.otherControls === 0 ? ['2.1.1', '2.5.7'] : ['2.1.1'];
  const base = { ruleId: dragKeyboardRule.id, selector: g.selector, wcag };
  const what = WHAT[g.kind](g);
  const data = {
    kind: g.kind,
    signals: g.signals,
    count: g.count,
    focus: g.focus,
    declared: g.declared,
    otherControls: g.otherControls,
    ...(obs.trials ? { trials: obs.trials.map((t) => ({ ...t, keys: [...t.keys] })) } : {}),
  };
  if (g.kind === 'drop-zone') {
    return [
      {
        ...base,
        wcag: ['2.1.1', '2.5.7'],
        tier: 'needs-review',
        confidence: 0.5,
        message: `${what}, and there is no file field or button next to it. People who use a keyboard, or who cannot hold a press while moving, may have no way to add what this area takes.`,
        question:
          'Clear A11Y found no file field or button near this drop area. Can keyboard users add the same files or items another way, such as a "Choose file" button?',
        data,
      },
    ];
  }
  if (g.focus === null) {
    if (g.otherControls > 0)
      return [
        {
          ...base,
          tier: 'needs-review',
          confidence: 0.5,
          message: `${what}. Neither the item nor a handle in it can take keyboard focus, and the item's only controls are not named like a move (such as "Move up").`,
          question:
            'The item has other controls, such as a menu or a link to its details, but none named like a move. Can keyboard users move it through one of them?',
          data,
        },
      ];
    return [
      {
        ...base,
        tier: 'likely',
        confidence: 0.7,
        message: `${what}. Nothing in it can take keyboard focus and there are no Move up or Move down buttons, menu or field next to it, so keyboard and switch users cannot move it, and neither can people who cannot hold a press while moving.`,
        data,
      },
    ];
  }
  const tried = (obs.trials ?? []).map((t) => t.keys.join(' ')).join('; ');
  if (obs.trials?.some((t) => t.reacted))
    return [
      {
        ...base,
        tier: 'needs-review',
        confidence: 0.5,
        message: `${what}. Its handle takes focus and the page answered the keys Clear A11Y pressed (${tried}), but the item did not move.`,
        question:
          'The handle reacts to Space, Enter or the arrow keys, but the item stayed in place. Can keyboard users move it with other keys?',
        data,
      },
    ];
  if (g.declared && g.otherControls === 0 && obs.trials?.length)
    return [
      {
        ...base,
        tier: 'likely',
        confidence: 0.7,
        message: `${what}. Its handle takes focus and says it can be dragged, but the keys drag-and-drop libraries document (${tried}) moved nothing, and there are no Move up or Move down buttons, menu or field next to it.`,
        data,
      },
    ];
  return [
    {
      ...base,
      tier: 'needs-review',
      confidence: 0.5,
      message: obs.trials?.length
        ? `${what}. Its handle takes focus, but Space, Enter and the arrow keys (${tried}) moved nothing, and nothing near it is named like a move.`
        : `${what}. Its handle takes focus, but Clear A11Y did not press keys on it, and nothing near it is named like a move.`,
      question:
        'The handle takes focus, but the keys Clear A11Y tried moved nothing. Can keyboard users move this item with other keys or another control?',
      data,
    },
  ];
}
