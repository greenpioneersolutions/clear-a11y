import {
  evaluateTreegrid,
  treegridKeyboardRule,
  type TreegridBranchStep,
  type TreegridNavStep,
} from '../../rules/treegrid-keyboard.js';
import type { Driver } from '../driver.js';
import { isDestructiveName, PressGuard } from '../safety.js';
import type { KeyboardContract, Problem, Widget } from '../types.js';

/** Moves between rows. */
export const TREEGRID_NAV_KEY = 'ArrowDown';
/** Opens a collapsed row: Right Arrow first, then Enter, then Space. */
export const TREEGRID_OPEN_KEYS = ['ArrowRight', 'Enter', 'Space'] as const;

interface TreegridRead {
  rows: number;
  tabbable: boolean;
  allRowsTabbable: boolean;
  unreached: string[];
  /** What Tab lands on: the treegrid itself (aria-activedescendant) or the first reachable row. */
  target: string | null;
  /** The target is the treegrid itself. */
  container: boolean;
  /** The first visible collapsed row. */
  branch: {
    row: string;
    holder: string;
    /** What to focus before the keys: the row, or a cell or control in it. */
    focus: string | null;
    rowFocus: boolean;
    /** What to click: the element carrying aria-expanded, or the row's first cell. */
    click: string;
    /** Text of the focus and click targets, for the never-press list. */
    name: string;
    /** The focus target is a link: Enter would follow it. */
    link: boolean;
  } | null;
  active: string | null;
}

/** Runs in the page. */
function readTreegrid(selector: string): TreegridRead | null {
  const h = window.__clearA11y!;
  const grid = document.querySelector(selector) as HTMLElement | null;
  if (!grid) return null;
  const MAX_ROWS = 200;
  const FOCUSABLE =
    'a[href], button, input, select, textarea, [tabindex], [contenteditable=""], [contenteditable="true"]';
  const own = (el: Element) => el.closest('[role~="treegrid"]') === grid;
  const rowOf = (el: Element | null) => {
    const row = el?.closest('[role~="row"]') ?? null;
    return row && own(row) ? row : null;
  };
  const rows = Array.from(grid.querySelectorAll('[role~="row"]'))
    .filter(
      (r) =>
        own(r) &&
        h.isVisible(r) &&
        !(r.querySelector('[role~="columnheader"]') && !r.querySelector('[role~="gridcell"]')),
    )
    .slice(0, MAX_ROWS) as HTMLElement[];
  const inRow = (row: Element) =>
    (Array.from(row.querySelectorAll(FOCUSABLE)) as HTMLElement[]).filter(
      (el) => rowOf(el) === row,
    );
  const tabbableEl = (el: HTMLElement) =>
    el.tabIndex >= 0 && h.isVisible(el) && !(el as HTMLButtonElement).disabled;
  const reachOf = (row: HTMLElement) =>
    tabbableEl(row) ? row : (inRow(row).find(tabbableEl) ?? null);
  const gridTabbable = grid.tabIndex >= 0 && h.isVisible(grid);
  const reached = rows.map(reachOf);
  const firstReach = reached.find((r) => !!r) ?? null;
  const target = gridTabbable ? grid : firstReach;
  const unreached = rows
    .filter((row, i) => {
      if (reached[i]) return false;
      return (
        row.hasAttribute('tabindex') ||
        row.hasAttribute('aria-expanded') ||
        inRow(row).length > 0 ||
        !!row.querySelector('[aria-expanded]')
      );
    })
    .map((r) => h.selector(r));
  const branchRow =
    rows.find(
      (r) =>
        r.getAttribute('aria-expanded') === 'false' ||
        Array.from(r.querySelectorAll('[aria-expanded="false"]')).some((e) => rowOf(e) === r),
    ) ?? null;
  let branch: TreegridRead['branch'] = null;
  if (branchRow) {
    const holder =
      branchRow.getAttribute('aria-expanded') === 'false'
        ? branchRow
        : Array.from(branchRow.querySelectorAll('[aria-expanded="false"]')).find(
            (e) => rowOf(e) === branchRow,
          )!;
    const rowFocus = branchRow.hasAttribute('tabindex');
    const holderFocusable = holder !== branchRow && holder.matches(FOCUSABLE);
    const focusEl = rowFocus
      ? branchRow
      : holderFocusable
        ? holder
        : (inRow(branchRow).find((el) => el.hasAttribute('tabindex')) ?? null);
    const clickEl =
      holder !== branchRow
        ? holder
        : (Array.from(branchRow.querySelectorAll('[role~="gridcell"], [role~="rowheader"]')).find(
            (c) => rowOf(c) === branchRow,
          ) ?? branchRow);
    const text = (el: Element | null) =>
      (el?.getAttribute('aria-label') || el?.textContent || '').replace(/\s+/g, ' ').trim();
    branch = {
      row: h.selector(branchRow),
      holder: h.selector(holder),
      focus: focusEl ? h.selector(focusEl) : null,
      rowFocus,
      click: h.selector(clickEl),
      name: `${text(focusEl)} ${text(clickEl)}`.slice(0, 160),
      link: !!focusEl && focusEl.matches('a[href]'),
    };
  }
  const id = grid.getAttribute('aria-activedescendant');
  const activeEl = id ? document.getElementById(id) : null;
  const focused = document.activeElement;
  const activeRow =
    gridTabbable && activeEl && own(activeEl) ? rowOf(activeEl) : rowOf(focused ?? null);
  return {
    rows: rows.length,
    tabbable: !!target,
    allRowsTabbable: rows.length > 0 && reached.every((r) => !!r),
    unreached,
    target: target ? h.selector(target) : null,
    container: !!target && target === grid,
    branch,
    active: activeRow ? h.selector(activeRow) : null,
  };
}

/** Runs in the page: the collapsed row's state and how many data rows are visible. */
function readBranch(arg: { grid: string; holder: string }): Omit<TreegridBranchStep, 'key'> | null {
  const h = window.__clearA11y!;
  const grid = document.querySelector(arg.grid);
  const holder = document.querySelector(arg.holder);
  if (!grid || !holder) return null;
  return {
    expanded: holder.getAttribute('aria-expanded'),
    visibleRows: Array.from(grid.querySelectorAll('[role~="row"]')).filter(
      (r) =>
        r.closest('[role~="treegrid"]') === grid &&
        h.isVisible(r) &&
        !(r.querySelector('[role~="columnheader"]') && !r.querySelector('[role~="gridcell"]')),
    ).length,
  };
}

/**
 * APG treegrid: Down Arrow moves between rows; Right Arrow (or, with cell-only focus, Enter)
 * opens a collapsed row. Runs under the press guard, since Enter, Space and the click can reach
 * a link or a control in the row.
 */
export async function runTreegrid(drv: Driver, widget: Widget): Promise<Problem[]> {
  const guard = await PressGuard.install(drv);
  try {
    await guard.fresh();
    const initial = await drv.evaluate(readTreegrid, widget.selector);
    if (!initial) return [];
    const nav: TreegridNavStep[] = [];
    if (initial.target) {
      await drv.focus(initial.target);
      const start = await drv.evaluate(readTreegrid, widget.selector);
      nav.push({ key: 'start', active: start?.active ?? null });
      for (let i = 0; i < 2; i++) {
        await drv.press(TREEGRID_NAV_KEY);
        const r = await drv.evaluate(readTreegrid, widget.selector);
        nav.push({ key: TREEGRID_NAV_KEY, active: r?.active ?? null });
      }
    }
    const seen = {
      treegrid: widget.selector,
      rows: initial.rows,
      tabbable: initial.tabbable,
      allRowsTabbable: initial.allRowsTabbable,
      unreached: initial.unreached,
      nav,
    };
    const b = initial.branch;
    // aria-activedescendant treegrids keep focus on the container: their rows aren't opened here.
    if (!b || !b.focus || initial.container || isDestructiveName(b.name)) {
      return evaluateTreegrid({
        ...seen,
        ...(b ? { branch: { row: b.row, holder: b.holder, rowFocus: b.rowFocus } } : {}),
      });
    }
    const arg = { grid: widget.selector, holder: b.holder };
    const read = async (key: string): Promise<TreegridBranchStep | undefined> => {
      const r = await drv.evaluate(readBranch, arg);
      return r ? { key, ...r } : undefined;
    };
    const keys: TreegridBranchStep[] = [];
    await guard.fresh();
    await drv.focus(b.focus);
    const first = await read('start');
    if (!first) return evaluateTreegrid(seen);
    keys.push(first);
    let open = false;
    for (const key of TREEGRID_OPEN_KEYS) {
      // Enter and Space on a link would follow it, not open the row.
      if (key !== 'ArrowRight' && b.link) break;
      // Right Arrow may have moved focus to the next cell: go back before the next key.
      await drv.focus(b.focus);
      await drv.press(key);
      const after = await read(key);
      if (!after) break;
      keys.push(after);
      if (after.expanded === 'true' || after.visibleRows > first.visibleRows) {
        open = true;
        break;
      }
    }
    let click: TreegridBranchStep[] | undefined;
    if (!open) {
      await guard.fresh();
      const before = await read('start');
      if (await drv.click(b.click)) {
        const after = await read('click');
        click = [before, after].filter((s): s is TreegridBranchStep => !!s);
      }
    }
    return evaluateTreegrid({
      ...seen,
      branch: { row: b.row, holder: b.holder, rowFocus: b.rowFocus },
      keys,
      ...(click ? { click } : {}),
    });
  } finally {
    await guard.dispose();
  }
}

export const TREEGRID_CONTRACT: KeyboardContract = {
  kind: 'treegrid',
  title: 'Treegrid',
  roles: ['treegrid', 'row', 'gridcell', 'columnheader', 'rowheader'],
  apg: 'https://www.w3.org/WAI/ARIA/apg/patterns/treegrid/',
  ruleIds: [treegridKeyboardRule.id],
  checks: [
    {
      keys: ['Tab'],
      expect:
        'Tab reaches the treegrid: the treegrid itself, or one row, cell or control in it, is in the Tab sequence.',
    },
    {
      keys: [TREEGRID_NAV_KEY],
      expect:
        'Down Arrow moves to the next visible row. If it does not, rows with controls (or tabindex) that Tab skips are a violation; a treegrid navigated with Tab only is for review.',
    },
    {
      keys: [...TREEGRID_OPEN_KEYS],
      expect:
        'Right Arrow opens a collapsed row and aria-expanded becomes "true". With focus on the row, Enter or Space instead of Right Arrow is for review; with cell-only focus, Enter on the first cell is the APG way. Child rows shown while aria-expanded stays "false" are a violation.',
    },
    {
      keys: ['click'],
      expect:
        'Only when no key opened the row: a click that opens it shows the row is mouse-only, a violation.',
    },
  ],
};
