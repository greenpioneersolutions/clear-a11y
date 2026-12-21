import type { RuleMeta } from '@clear-a11y/core';
import type { Problem } from '../lib/types.js';

export const treeKeyboardRule: RuleMeta = {
  id: 'widgets/tree-keyboard',
  engine: 'engine-widgets',
  wcag: ['2.1.1', '4.1.2'],
  tier: 'violation',
  title: 'Tree views work with the keyboard and expose names and states',
  description:
    'Focuses tree views (role="tree") and presses Down Arrow, then Right and Left Arrow on a collapsed branch. A tree that is not in the Tab sequence, whose items Down Arrow does not reach, or whose branches open with a click but with no key, blocks keyboard users (2.1.1). A branch that opens on screen while aria-expanded stays "false", or an item with no name at all (only an icon, no text or label), is invisible to screen reader users (4.1.2). A selected look that moves to another item while aria-selected stays where it was is likely a stale state (4.1.2). Branches that open with Enter but not Right Arrow are for review.',
  fix: 'Follow the ARIA Authoring Practices tree view pattern: one Tab stop, Up/Down Arrow move between visible items, Right Arrow opens a closed branch (and moves into an open one), Left Arrow closes it (or moves to the parent), and aria-expanded on each branch matches what is shown. Give every item a name (its text, or aria-label for an icon-only item), and when the tree has a selection, move aria-selected="true" in the same code that moves the selected look, or style the selection from the attribute.',
};

export interface TreeNavStep {
  key: string;
  /** The focused tree item, or the one aria-activedescendant points at. */
  active: string | null;
  /** aria-selected and look of the visible items after the key. */
  states?: TreeItemState[];
}

/** One visible tree item: its aria-selected and its look (class and inline style). */
export interface TreeItemState {
  selector: string;
  selected: string | null;
  look: string;
}

export interface TreeBranchStep {
  key: string;
  expanded: string | null;
  /** Visible tree items in the whole tree. */
  visibleItems: number;
}

export interface TreeObservation {
  tree: string;
  items: number;
  tabbable: boolean;
  allItemsTabbable: boolean;
  /** First entry is the state right after focusing; then ArrowDown presses. */
  nav: TreeNavStep[];
  /** The first collapsed branch (aria-expanded="false"), when there is one. */
  branch?: string;
  /** On the branch: start, ArrowRight, Enter (if Right did nothing). */
  keys?: TreeBranchStep[];
  /** On the branch after a fresh load: start, click. Only when no key opened it. */
  click?: TreeBranchStep[];
  /** The visible items as the page loaded, before anything had focus. */
  loaded?: TreeItemState[];
  /** Visible items with no text, label, title, image alternative or generated content. */
  unnamed?: string[];
}

const base = { ruleId: treeKeyboardRule.id };

const opened = (steps: readonly TreeBranchStep[] | undefined, key: string) => {
  const start = steps?.[0];
  const after = steps?.find((s) => s.key === key);
  if (!start || !after) return { state: false, shown: false };
  return {
    state: start.expanded === 'false' && after.expanded === 'true',
    shown: after.visibleItems > start.visibleItems,
  };
};

/** Pure APG tree view check. */
export function evaluateTree(obs: TreeObservation): Problem[] {
  return [...unnamedItems(obs), ...keyboardAndState(obs)];
}

/** Pure: a violation per visible item with no name (ARIA requires one for treeitem). */
function unnamedItems(obs: TreeObservation): Problem[] {
  return (obs.unnamed ?? []).map((selector) => ({
    ...base,
    wcag: ['4.1.2'],
    tier: 'violation' as const,
    confidence: 0.9,
    selector,
    message:
      'This tree item has no name: no text, label, title or image alternative. Screen readers announce it as an empty "tree item", so their users cannot tell what it is.',
  }));
}

/**
 * Pure: the first item a key press gave the selected look while aria-selected stayed where it
 * was. "Selected look" is the class and inline style the aria-selected="true" item had when the
 * page loaded, before anything had focus, so a focus style is not mistaken for a selection: the
 * look must swap between the two items (the new item looks as the selected one did, the selected
 * one looks as the new one did) while the selected item keeps aria-selected="true".
 */
export function staleSelection(
  loaded: readonly TreeItemState[] | undefined,
  nav: readonly TreeNavStep[],
): { selected: string; looksSelected: string } | null {
  const chosen = (loaded ?? []).filter((i) => i.selected === 'true');
  if (chosen.length !== 1) return null;
  const was = chosen[0]!;
  const at = (states: readonly TreeItemState[], selector: string) =>
    states.find((i) => i.selector === selector);
  for (const step of nav.slice(1)) {
    const now = step.states ?? [];
    const wasNow = at(now, was.selector);
    if (!wasNow || wasNow.selected !== 'true' || wasNow.look === was.look) continue;
    for (const item of now) {
      if (item.selector === was.selector || item.selected === 'true') continue;
      const before = at(loaded ?? [], item.selector);
      if (!before || before.look === was.look) continue;
      if (item.look === was.look && wasNow.look === before.look)
        return { selected: was.selector, looksSelected: item.selector };
    }
  }
  return null;
}

function keyboardAndState(obs: TreeObservation): Problem[] {
  if (obs.items < 2) return [];
  if (!obs.tabbable) {
    return [
      {
        ...base,
        wcag: ['2.1.1'],
        tier: 'violation',
        confidence: 0.9,
        selector: obs.tree,
        message:
          'Neither the tree nor any of its items is in the Tab sequence, so keyboard users cannot reach it.',
      },
    ];
  }
  const out: Problem[] = [];
  const [start, ...rest] = obs.nav;
  const moved = rest.some((s) => s.active !== null && s.active !== start?.active);
  if (start && rest.length && !moved) {
    out.push(
      obs.allItemsTabbable
        ? {
            ...base,
            wcag: ['2.1.1'],
            tier: 'needs-review',
            confidence: 0.5,
            selector: obs.tree,
            message:
              'Every tree item is a separate Tab stop and Down Arrow does nothing, unlike the ARIA Authoring Practices tree view pattern.',
            question: 'Is it acceptable that this tree is navigated with Tab only?',
          }
        : {
            ...base,
            wcag: ['2.1.1'],
            tier: 'violation',
            confidence: 0.85,
            selector: obs.tree,
            message:
              'The tree can be focused, but Down Arrow does not move to another item and the items are not in the Tab sequence, so keyboard users cannot reach them.',
          },
    );
  }
  const stale = staleSelection(obs.loaded, obs.nav);
  if (stale) {
    out.push({
      ...base,
      wcag: ['4.1.2'],
      tier: 'likely',
      confidence: 0.75,
      selector: stale.looksSelected,
      message: `Down Arrow moves the selected look to this item, but aria-selected="true" stays on "${stale.selected}", so screen readers announce the old item as the selected one.`,
      data: { selected: stale.selected },
    });
  }
  if (!obs.branch || !obs.keys) return out;
  const right = opened(obs.keys, 'ArrowRight');
  const enter = opened(obs.keys, 'Enter');
  const click = opened(obs.click, 'click');
  if (right.state) return out;
  if ((right.shown || enter.shown) && !right.state && !enter.state) {
    out.push({
      ...base,
      wcag: ['4.1.2'],
      tier: 'violation',
      confidence: 0.85,
      selector: obs.branch,
      message:
        'The keyboard opens this branch on screen, but aria-expanded stays "false", so screen readers announce it as closed.',
    });
  } else if (enter.state) {
    out.push({
      ...base,
      wcag: ['2.1.1'],
      tier: 'needs-review',
      confidence: 0.5,
      selector: obs.branch,
      message:
        'This branch opens with Enter but not with Right Arrow, unlike the ARIA Authoring Practices tree view pattern.',
      question: 'Is it acceptable that Right Arrow does not open the branches of this tree?',
    });
  } else if (click.state || click.shown) {
    out.push({
      ...base,
      wcag: ['2.1.1'],
      tier: 'violation',
      confidence: 0.85,
      selector: obs.branch,
      message:
        'This branch opens with a mouse click, but neither Right Arrow nor Enter opens it, so keyboard users cannot reach the items inside.',
    });
  }
  return out;
}
