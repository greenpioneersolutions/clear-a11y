import type { RuleMeta } from '@clear-a11y/core';
import { list } from '../lib/roving.js';
import type { Problem } from '../lib/types.js';

export const treegridKeyboardRule: RuleMeta = {
  id: 'widgets/treegrid-keyboard',
  engine: 'engine-widgets',
  wcag: ['2.1.1', '4.1.2'],
  tier: 'violation',
  title: 'Treegrid rows can be reached and opened with the keyboard',
  description:
    'Focuses each role="treegrid", presses Down Arrow, then Right Arrow, Enter and Space on its first collapsed row. A treegrid that nothing in the Tab sequence reaches while it has rows to open, rows with controls (or tabindex) that Down Arrow does not reach and Tab skips, or a row that opens with a click but with no key, blocks keyboard users (2.1.1). A row that a key opens on screen while aria-expanded stays "false" is announced as closed (4.1.2). A row that opens with Enter or Space but not Right Arrow, while focus is on the row, is for review.',
  fix: 'Follow the ARIA Authoring Practices treegrid pattern: one Tab stop, Up/Down Arrow move between rows, Right Arrow opens a collapsed row (and then moves into its cells), Left Arrow closes an open row (or moves to its parent), and aria-expanded on the row matches whether its child rows are shown. When only cells take focus, Enter on the first cell opens and closes the row.',
};

/** What Down Arrow moved to: the row holding focus (or the aria-activedescendant item). */
export interface TreegridNavStep {
  key: string;
  active: string | null;
}

/** State of the collapsed row after a key or click. */
export interface TreegridBranchStep {
  key: string;
  /** aria-expanded on the element that carries it (the row, or a cell or button in it). */
  expanded: string | null;
  /** Visible data rows in the whole treegrid. */
  visibleRows: number;
}

export interface TreegridObservation {
  treegrid: string;
  /** Visible data rows (header rows left out). */
  rows: number;
  /** The treegrid, a row, a cell or a control in it is in the Tab sequence. */
  tabbable: boolean;
  /** Every visible data row is reached by Tab (the row, or a cell or control in it). */
  allRowsTabbable: boolean;
  /**
   * Rows the author made focusable or operable (tabindex, a control inside, aria-expanded) that
   * Tab doesn't reach.
   */
  unreached: string[];
  /** First entry is the state right after focusing; then Down Arrow presses. */
  nav: TreegridNavStep[];
  /** The first visible collapsed row and what carries its aria-expanded. */
  branch?: { row: string; holder: string; rowFocus: boolean };
  /** On the branch: start, then ArrowRight, Enter and Space until one opens it. */
  keys?: TreegridBranchStep[];
  /** After a fresh load: start, click. Only when no key opened it. */
  click?: TreegridBranchStep[];
}

const base = { ruleId: treegridKeyboardRule.id };

const opened = (steps: readonly TreegridBranchStep[] | undefined, key: string) => {
  const start = steps?.[0];
  const after = steps?.find((s) => s.key === key);
  if (!start || !after) return { state: false, shown: false };
  return {
    state: start.expanded === 'false' && after.expanded === 'true',
    shown: after.visibleRows > start.visibleRows,
  };
};

/** Pure APG treegrid check. */
export function evaluateTreegrid(obs: TreegridObservation): Problem[] {
  if (obs.rows < 2 && !obs.branch) return [];
  if (!obs.tabbable) {
    return [
      obs.branch
        ? {
            ...base,
            wcag: ['2.1.1'],
            tier: 'violation',
            confidence: 0.9,
            selector: obs.treegrid,
            message:
              'Neither the treegrid nor any row, cell or control in it is in the Tab sequence, so keyboard users cannot reach it or open its rows.',
          }
        : {
            ...base,
            wcag: ['2.1.1'],
            tier: 'needs-review',
            confidence: 0.5,
            selector: obs.treegrid,
            message:
              'No row, cell or control of this treegrid can be focused, so keyboard users cannot move through it.',
            question:
              'Is this really a static table (so role="treegrid" should be removed), with nothing keyboard users need to operate?',
          },
    ];
  }
  return [...navigation(obs), ...branch(obs)];
}

function navigation(obs: TreegridObservation): Problem[] {
  const [start, ...rest] = obs.nav;
  if (!start || !rest.length) return [];
  const moved = rest.some((s) => s.active !== null && s.active !== start.active);
  if (moved) return [];
  if (obs.unreached.length) {
    return [
      {
        ...base,
        wcag: ['2.1.1'],
        tier: 'violation',
        confidence: 0.85,
        selector: obs.treegrid,
        message: `Down Arrow does not move to another row of this treegrid, and ${list(obs.unreached)} ${obs.unreached.length === 1 ? 'is' : 'are'} not in the Tab sequence, so keyboard users cannot reach ${obs.unreached.length === 1 ? 'it' : 'them'}.`,
        data: {
          unreached: obs.unreached,
          steps: obs.nav.map((s) => ({ key: s.key, focused: s.active })),
        },
      },
    ];
  }
  return [
    obs.allRowsTabbable
      ? {
          ...base,
          wcag: ['2.1.1'],
          tier: 'needs-review',
          confidence: 0.5,
          selector: obs.treegrid,
          message:
            'Every row of this treegrid is a separate Tab stop and Down Arrow does nothing, unlike the ARIA Authoring Practices treegrid pattern.',
          question: 'Is it acceptable that this treegrid is navigated with Tab only?',
        }
      : {
          ...base,
          wcag: ['2.1.1'],
          tier: 'needs-review',
          confidence: 0.5,
          selector: obs.treegrid,
          message:
            'Down Arrow does not move to another row of this treegrid, and some rows cannot be focused.',
          question:
            'Can keyboard users get to all the information in this treegrid without the arrow keys?',
        },
  ];
}

function branch(obs: TreegridObservation): Problem[] {
  if (!obs.branch || !obs.keys) return [];
  const { row, holder, rowFocus } = obs.branch;
  const right = opened(obs.keys, 'ArrowRight');
  const enter = opened(obs.keys, 'Enter');
  const space = opened(obs.keys, 'Space');
  const click = opened(obs.click, 'click');
  if (right.state) return [];
  const anyState = enter.state || space.state;
  if ((right.shown || enter.shown || space.shown) && !anyState) {
    return [
      {
        ...base,
        wcag: ['4.1.2'],
        tier: 'violation',
        confidence: 0.85,
        selector: holder,
        message:
          'The keyboard shows the child rows of this row, but aria-expanded stays "false", so screen readers announce it as closed.',
      },
    ];
  }
  if (anyState) {
    // With cell-only focus the APG opens a row with Enter on its first cell.
    if (!rowFocus) return [];
    const key = enter.state ? 'Enter' : 'Space';
    return [
      {
        ...base,
        wcag: ['2.1.1'],
        tier: 'needs-review',
        confidence: 0.5,
        selector: row,
        message: `This row opens with ${key} but not with Right Arrow, unlike the ARIA Authoring Practices treegrid pattern.`,
        question: 'Is it acceptable that Right Arrow does not open the rows of this treegrid?',
      },
    ];
  }
  if (click.state || click.shown) {
    return [
      {
        ...base,
        wcag: ['2.1.1'],
        tier: 'violation',
        confidence: 0.85,
        selector: row,
        message:
          'This row opens with a mouse click, but neither Right Arrow, Enter nor Space opens it, so keyboard users cannot reach its child rows.',
      },
    ];
  }
  return [];
}
