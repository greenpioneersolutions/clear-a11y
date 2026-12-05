import type { RuleMeta } from '@clear-a11y/core';
import type { Problem } from '../lib/types.js';

export const treeKeyboardRule: RuleMeta = {
  id: 'widgets/tree-keyboard',
  engine: 'engine-widgets',
  wcag: ['2.1.1', '4.1.2'],
  tier: 'violation',
  title: 'Tree views work with the keyboard and expose expanded state',
  description:
    'Focuses tree views (role="tree") and presses Down Arrow, then Right and Left Arrow on a collapsed branch. A tree that is not in the Tab sequence, whose items Down Arrow does not reach, or whose branches open with a click but with no key, blocks keyboard users (2.1.1). A branch that opens on screen while aria-expanded stays "false" is invisible to screen reader users (4.1.2). Branches that open with Enter but not Right Arrow are for review.',
  fix: 'Follow the ARIA Authoring Practices tree view pattern: one Tab stop, Up/Down Arrow move between visible items, Right Arrow opens a closed branch (and moves into an open one), Left Arrow closes it (or moves to the parent), and aria-expanded on each branch matches what is shown.',
};

export interface TreeNavStep {
  key: string;
  /** The focused tree item, or the one aria-activedescendant points at. */
  active: string | null;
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
