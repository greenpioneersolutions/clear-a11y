import {
  evaluateTree,
  treeKeyboardRule,
  type TreeBranchStep,
  type TreeItemState,
  type TreeNavStep,
} from '../../rules/tree-keyboard.js';
import type { Driver } from '../driver.js';
import type { KeyboardContract, Problem, Widget } from '../types.js';

/** Moves between tree items. */
export const TREE_NAV_KEY = 'ArrowDown';
/** Opens a collapsed branch: Right Arrow first, then Enter if Right did nothing. */
export const TREE_OPEN_KEYS = ['ArrowRight', 'Enter'] as const;

interface TreeRead {
  items: number;
  tabbable: boolean;
  allItemsTabbable: boolean;
  /** What Tab lands on: the tree itself or its tabbable item. */
  target: string | null;
  /** The first visible collapsed branch. */
  branch: string | null;
  active: string | null;
  /** aria-selected and look of the first visible items. */
  states: TreeItemState[];
  /** Visible items with no name from any source (see `hasName` in `readTree`). */
  unnamed: string[];
}

/** Runs in the page. */
function readTree(selector: string): TreeRead | null {
  const h = window.__clearA11y!;
  const tree = document.querySelector(selector) as HTMLElement | null;
  if (!tree) return null;
  const items = Array.from(tree.querySelectorAll('[role~="treeitem"]')).filter(
    (i) => i.closest('[role~="tree"]') === tree && h.isVisible(i),
  ) as HTMLElement[];
  const tabbableItems = items.filter((i) => i.tabIndex >= 0);
  const treeTabbable = tree.tabIndex >= 0 && h.isVisible(tree);
  const target = treeTabbable ? tree : (tabbableItems[0] ?? null);
  const branch = items.find((i) => i.getAttribute('aria-expanded') === 'false') ?? null;
  const id = tree.getAttribute('aria-activedescendant');
  const activeEl = id ? document.getElementById(id) : null;
  const focused = document.activeElement as HTMLElement | null;
  const active =
    activeEl && items.includes(activeEl as HTMLElement)
      ? activeEl
      : focused && items.includes(focused)
        ? focused
        : null;
  // Conservative: any text, label, title, image alt or CSS-generated content anywhere inside the
  // item (its child items included) counts as a name, so only items that are certainly unnamed
  // are reported.
  const generated = (n: Element, pseudo: string) => {
    const c = getComputedStyle(n, pseudo).content;
    return c !== 'none' && c !== 'normal' && c !== '""' && c !== "''";
  };
  const hasName = (item: Element) =>
    !!item.textContent?.trim() ||
    [item, ...Array.from(item.querySelectorAll('*'))].some(
      (n) =>
        !!n.getAttribute('aria-label')?.trim() ||
        n.hasAttribute('aria-labelledby') ||
        !!n.getAttribute('title')?.trim() ||
        !!n.getAttribute('alt')?.trim() ||
        (n instanceof HTMLInputElement && !!n.value.trim()) ||
        generated(n, '::before') ||
        generated(n, '::after'),
    );
  // The first 50 items only: trees in the wild can be large.
  const firstItems = items.slice(0, 50);
  return {
    items: items.length,
    tabbable: !!target,
    allItemsTabbable: items.length > 0 && tabbableItems.length === items.length,
    target: target ? h.selector(target) : null,
    branch: branch ? h.selector(branch) : null,
    active: active ? h.selector(active) : null,
    states: firstItems.map((i) => ({
      selector: h.selector(i),
      selected: i.getAttribute('aria-selected'),
      look: `${i.getAttribute('class') ?? ''}|${i.getAttribute('style') ?? ''}`,
    })),
    unnamed: firstItems.filter((i) => !hasName(i)).map((i) => h.selector(i)),
  };
}

/** Runs in the page: the branch's state and how many items of its tree are visible. */
function readBranch(arg: { tree: string; branch: string }): Omit<TreeBranchStep, 'key'> | null {
  const h = window.__clearA11y!;
  const tree = document.querySelector(arg.tree);
  const branch = document.querySelector(arg.branch);
  if (!tree || !branch) return null;
  return {
    expanded: branch.getAttribute('aria-expanded'),
    visibleItems: Array.from(tree.querySelectorAll('[role~="treeitem"]')).filter((i) =>
      h.isVisible(i),
    ).length,
  };
}

/** APG tree view: Down Arrow moves between items; Right Arrow (or Enter) opens a branch. */
export async function runTree(drv: Driver, widget: Widget): Promise<Problem[]> {
  await drv.fresh();
  const initial = await drv.evaluate(readTree, widget.selector);
  if (!initial) return [];
  const nav: TreeNavStep[] = [];
  if (initial.target) {
    await drv.focus(initial.target);
    const start = (await drv.evaluate(readTree, widget.selector))!;
    nav.push({ key: 'start', active: start.active, states: start.states });
    for (let i = 0; i < 2; i++) {
      await drv.press(TREE_NAV_KEY);
      const r = await drv.evaluate(readTree, widget.selector);
      if (r) nav.push({ key: TREE_NAV_KEY, active: r.active, states: r.states });
    }
  }
  const seen = {
    tree: widget.selector,
    items: initial.items,
    tabbable: initial.tabbable,
    allItemsTabbable: initial.allItemsTabbable,
    loaded: initial.states,
    unnamed: initial.unnamed,
  };
  const branch = initial.branch;
  if (!branch || !initial.target) return evaluateTree({ ...seen, nav });
  const arg = { tree: widget.selector, branch };
  const read = async (key: string): Promise<TreeBranchStep | undefined> => {
    const r = await drv.evaluate(readBranch, arg);
    return r ? { key, ...r } : undefined;
  };
  const keys: TreeBranchStep[] = [];
  await drv.fresh();
  // Roving focus: focus the branch itself. aria-activedescendant trees keep focus on the tree,
  // and the arrow keys have already moved the active item; focus the tree and walk to the branch.
  await drv.focus(initial.target === widget.selector ? widget.selector : branch);
  const first = await read('start');
  if (first) keys.push(first);
  await drv.press(TREE_OPEN_KEYS[0]);
  const right = await read(TREE_OPEN_KEYS[0]);
  if (right) keys.push(right);
  let click: TreeBranchStep[] | undefined;
  if (right && right.expanded !== 'true' && right.visibleItems === first?.visibleItems) {
    await drv.press(TREE_OPEN_KEYS[1]);
    const enter = await read(TREE_OPEN_KEYS[1]);
    if (enter) keys.push(enter);
    if (enter && enter.expanded !== 'true' && enter.visibleItems === first?.visibleItems) {
      await drv.fresh();
      const before = await read('start');
      await drv.click(branch);
      const after = await read('click');
      click = [before, after].filter((s): s is TreeBranchStep => !!s);
    }
  }
  return evaluateTree({ ...seen, nav, branch, keys, ...(click ? { click } : {}) });
}

export const TREE_CONTRACT: KeyboardContract = {
  kind: 'tree',
  title: 'Tree view',
  roles: ['tree', 'treeitem', 'group'],
  apg: 'https://www.w3.org/WAI/ARIA/apg/patterns/treeview/',
  ruleIds: [treeKeyboardRule.id],
  checks: [
    {
      keys: ['Tab'],
      expect:
        'Tab reaches the tree: one item (or the tree itself) is in the Tab sequence. Every visible item has a name: an item with no text, label, title or image alternative at all is a violation.',
    },
    {
      keys: [TREE_NAV_KEY],
      expect:
        'Down Arrow moves to the next visible item. A tree whose items are only reachable with Tab is reported for review. When the tree marks its selected item with aria-selected, a selected look that moves to another item while aria-selected stays where it was is reported as likely.',
    },
    {
      keys: [...TREE_OPEN_KEYS],
      expect:
        'Right Arrow opens a collapsed branch and aria-expanded becomes "true". Enter instead of Right Arrow is reported for review; a branch that shows its children while aria-expanded stays "false" is a violation.',
    },
    {
      keys: ['click'],
      expect:
        'Only when no key opened the branch: a click that opens it shows the branch is mouse-only, a violation.',
    },
  ],
};
