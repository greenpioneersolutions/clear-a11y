import type { RuleMeta } from '@clear-a11y/core';
import {
  COMBOBOX_POPUP_ROLES,
  CONTROLLING_ROLES,
  explicitRole,
  ITEM_ROLES,
  POPUP_ROLES,
  popupOf,
  roleOf,
  TAB_PANEL_ROLE,
  tokens,
} from '../lib/schema/roles.js';
import type { SchemaNode, SchemaProblemKind } from '../lib/schema/types.js';
import type { Problem } from '../lib/types.js';

export const widgetRelationshipsRule: RuleMeta = {
  id: 'widgets/widget-relationships',
  engine: 'engine-widgets',
  wcag: ['4.1.2'],
  tier: 'violation',
  title: 'Widget parts point at the right roles',
  description:
    'Checks that the parts of an ARIA widget point at each other correctly: aria-haspopup matches the role of the popup the control opens, a combobox controls a listbox, tree, grid or dialog, aria-activedescendant points at an item inside the widget (an option in the combobox listbox), and a tab controls a tabpanel. axe-core checks that a referenced id exists, not what it points at. When the link is wrong, screen readers announce the wrong kind of popup, announce no active option, or cannot tell which panel belongs to a tab.',
  fix: 'Point each relationship at the right element: give the popup the role that aria-haspopup announces (or change aria-haspopup to match it), give the element a combobox controls role="listbox" (or tree, grid, dialog), point aria-activedescendant at the option element itself inside the popup the combobox controls, and point each tab’s aria-controls at its role="tabpanel".',
};

/** Options for the pure check. */
export interface WidgetRelationshipsOptions {
  /**
   * The element list was cut short (a very large page). Descendants may be missing, so checks
   * that rely on the absence of a descendant are reported as `likely`, never `violation`.
   */
  truncated?: boolean;
}

interface Index {
  nodes: readonly SchemaNode[];
  byId: Map<string, number>;
  children: number[][];
}

function buildIndex(nodes: readonly SchemaNode[]): Index {
  const byId = new Map<string, number>();
  const children: number[][] = nodes.map(() => []);
  nodes.forEach((n, i) => {
    const id = n.attrs['id'];
    // Like getElementById: the first element with an id wins.
    if (id && !byId.has(id)) byId.set(id, i);
    if (n.parent >= 0 && n.parent < i) children[n.parent]!.push(i);
  });
  return { nodes, byId, children };
}

/** Elements an IDREF list attribute points at that exist (missing ids are axe-core's to report). */
function refs(ix: Index, i: number, attr: string): number[] {
  const out: number[] = [];
  for (const id of tokens(ix.nodes[i]!.attrs[attr])) {
    const t = ix.byId.get(id);
    if (t !== undefined && t !== i && !out.includes(t)) out.push(t);
  }
  return out;
}

/** True when `node` is `root` or inside it. */
function isInside(ix: Index, node: number, root: number): boolean {
  for (let n = node; n >= 0; n = ix.nodes[n]!.parent) if (n === root) return true;
  return false;
}

/** First descendant of `root` (not `root` itself) whose role passes `test`. */
function findDescendant(ix: Index, root: number, test: (role: string | null) => boolean) {
  const stack = [...ix.children[root]!];
  while (stack.length) {
    const n = stack.pop()!;
    if (test(roleOf(ix.nodes[n]!))) return n;
    stack.push(...ix.children[n]!);
  }
  return undefined;
}

/** `root` or an element inside it renders something we can't see (see SchemaNode.opaque). */
function opaqueWithin(ix: Index, root: number): boolean {
  const stack = [root];
  while (stack.length) {
    const n = stack.pop()!;
    if (ix.nodes[n]!.opaque) return true;
    stack.push(...ix.children[n]!);
  }
  return false;
}

const hasContent = (ix: Index, n: number) => ix.children[n]!.length > 0 || !!ix.nodes[n]!.text;

const describe = (ix: Index, n: number): string => {
  const node = ix.nodes[n]!;
  const role = roleOf(node);
  return `${node.selector || `<${node.tag}>`} (${role ? `role ${role}` : `a <${node.tag}> with no widget role`})`;
};

const article = (word: string) => (/^[aeiou]/.test(word) ? `an ${word}` : `a ${word}`);

interface Draft {
  kind: SchemaProblemKind;
  tier: 'violation' | 'likely';
  confidence: number;
  subject: number;
  target: number;
  message: string;
  expected: readonly string[];
}

/** aria-haspopup (and a combobox's implicit listbox popup) against the role of what it controls. */
function checkPopup(ix: Index, i: number, opts: WidgetRelationshipsOptions): Draft | null {
  const node = ix.nodes[i]!;
  const combobox = explicitRole(node) === 'combobox';
  const declared = node.attrs['aria-haspopup'];
  let popup = popupOf(declared);
  if (popup === undefined) return null; // invalid value: axe-core's aria-valid-attr-value
  if (combobox && declared === undefined) popup = 'listbox'; // ARIA 1.2: implicit listbox
  if (popup === null) return null;
  const targets = combobox
    ? [...new Set([...refs(ix, i, 'aria-controls'), ...refs(ix, i, 'aria-owns')])]
    : refs(ix, i, 'aria-controls');
  if (!targets.length) return null;
  const roles = targets.map((t) => POPUP_ROLES[roleOf(ix.nodes[t]!) ?? ''] ?? null);
  if (roles.includes(popup)) return null;
  if (targets.some((t) => ix.nodes[t]!.opaque)) return null; // its role is unknown
  const said =
    declared === undefined
      ? 'A combobox without aria-haspopup announces a listbox popup'
      : `aria-haspopup="${declared.trim()}" announces ${article(popup)} popup`;

  const wrongPopup = roles.findIndex((r) => r !== null);
  if (wrongPopup >= 0) {
    const t = targets[wrongPopup]!;
    return {
      kind: 'popup-role-mismatch',
      tier: 'violation',
      confidence: combobox ? 0.95 : 0.9,
      subject: i,
      target: t,
      expected: [popup],
      message: `${said}, but the popup it controls is ${describe(ix, t)}. Screen readers tell users to expect ${article(popup)} and they find ${article(roles[wrongPopup]!)}, with different keys and announcements.`,
    };
  }

  // None of the controlled elements has a popup role. A popup-role element inside one is a
  // wrapper (likely); content with no popup role anywhere means the popup has no role at all.
  // A component or custom element inside could render the popup, so nothing is proven then.
  if (targets.some((t) => opaqueWithin(ix, t))) return null;
  for (const t of targets) {
    const inner = findDescendant(ix, t, (r) => !!r && r in POPUP_ROLES);
    if (inner !== undefined)
      return {
        kind: 'popup-not-a-popup',
        tier: 'likely',
        confidence: 0.7,
        subject: i,
        target: t,
        expected: [popup],
        message: `${said}, but it controls ${describe(ix, t)}, a wrapper around ${describe(ix, inner)}. Point aria-controls at the popup itself so its role and items are announced.`,
      };
  }
  const filled = targets.find((t) => hasContent(ix, t));
  if (filled === undefined) return null; // an empty container may get its popup later
  if (combobox)
    return {
      kind: 'combobox-popup-role',
      tier: opts.truncated ? 'likely' : 'violation',
      confidence: 0.9,
      subject: i,
      target: filled,
      expected: COMBOBOX_POPUP_ROLES,
      message: `The combobox controls ${describe(ix, filled)}, but a combobox popup must be a listbox, tree, grid or dialog. Screen readers don't announce the suggestions as options, so users can't tell how many there are or which one is active.`,
    };
  return {
    kind: 'popup-not-a-popup',
    tier: 'likely',
    confidence: 0.75,
    subject: i,
    target: filled,
    expected: [popup],
    message: `${said}, but the content it controls is ${describe(ix, filled)}. Screen reader users are told to expect ${article(popup)} and get ordinary content, with none of the keys ${article(popup)} has.`,
  };
}

/** aria-activedescendant: the target must be inside the widget, and should be one of its items. */
function checkActiveDescendant(
  ix: Index,
  i: number,
  opts: WidgetRelationshipsOptions,
): Draft | null {
  const node = ix.nodes[i]!;
  const ids = tokens(node.attrs['aria-activedescendant']);
  if (ids.length !== 1) return null; // empty, or several ids (an invalid value for axe-core)
  const t = ix.byId.get(ids[0]!);
  if (t === undefined || t === i || ix.nodes[t]!.opaque) return null;

  // ARIA 1.2: the target is owned by the focused element (a descendant or aria-owns), or by an
  // element that a combobox, textbox or searchbox controls. An ARIA 1.1 combobox wrapper around
  // the input lends its own owned and controlled elements.
  const roots = [i, ...refs(ix, i, 'aria-owns')];
  if (CONTROLLING_ROLES.has(roleOf(node) ?? '')) roots.push(...refs(ix, i, 'aria-controls'));
  for (let a = node.parent; a >= 0; a = ix.nodes[a]!.parent) {
    if (explicitRole(ix.nodes[a]!) !== 'combobox') continue;
    roots.push(a, ...refs(ix, a, 'aria-owns'), ...refs(ix, a, 'aria-controls'));
    break;
  }
  const root = roots.find((r) => isInside(ix, t, r));
  if (root === undefined) {
    const controlling = CONTROLLING_ROLES.has(roleOf(node) ?? '');
    return {
      kind: 'activedescendant-outside',
      tier: opts.truncated ? 'likely' : 'violation',
      confidence: 0.9,
      subject: i,
      target: t,
      expected: [],
      message: `aria-activedescendant points at ${describe(ix, t)}, which is not inside this element, not inside an element it owns (aria-owns)${controlling ? ' and not inside the popup it controls (aria-controls)' : ''}. Screen readers can't place the active item in this widget, so they announce it without its list, position or state, or not at all.`,
    };
  }

  // The nearest composite widget around the target, up to the root it was found in.
  const targetRole = roleOf(ix.nodes[t]!);
  for (let a = ix.nodes[t]!.parent; a >= 0; a = ix.nodes[a]!.parent) {
    if (ix.nodes[a]!.opaque) return null; // it may be the item itself
    const items = ITEM_ROLES[roleOf(ix.nodes[a]!) ?? ''];
    if (items) {
      if (targetRole && items.includes(targetRole)) return null;
      let item: number | undefined;
      for (let b = ix.nodes[t]!.parent; b >= 0 && b !== a; b = ix.nodes[b]!.parent)
        if (items.includes(roleOf(ix.nodes[b]!) ?? '')) item = b;
      return {
        kind: 'activedescendant-role',
        tier: 'likely',
        confidence: 0.75,
        subject: i,
        target: t,
        expected: items,
        message: `aria-activedescendant points at ${describe(ix, t)} inside ${describe(ix, a)}, where the active item should be ${items.map((r) => article(r)).join(' or ')}${item !== undefined && ix.nodes[item]!.selector ? `: point it at ${ix.nodes[item]!.selector} instead` : ''}. Screen readers announce the text but not that it is ${article(items[0]!)}, nor its position or selected state.`,
      };
    }
    if (a === root) break;
  }
  return null;
}

/** A tab's aria-controls should reach its tabpanel (ARIA 1.2 tabpanel: SHOULD). */
function checkTab(ix: Index, i: number): Draft | null {
  const node = ix.nodes[i]!;
  if (explicitRole(node) !== 'tab') return null;
  const targets = refs(ix, i, 'aria-controls');
  if (!targets.length) return null;
  if (targets.some((t) => roleOf(ix.nodes[t]!) === TAB_PANEL_ROLE || ix.nodes[t]!.opaque))
    return null;
  const t = targets[0]!;
  return {
    kind: 'tab-controls-not-tabpanel',
    tier: 'likely',
    confidence: 0.8,
    subject: i,
    target: t,
    expected: [TAB_PANEL_ROLE],
    message: `The tab's aria-controls points at ${describe(ix, t)}, not at a role="tabpanel". Screen readers don't announce a tab panel there, so users can't tell which content belongs to the tab.`,
  };
}

/**
 * Pure widget schema check for widgets/widget-relationships: for every element of a page or
 * snippet, checks that the widget parts it points at have the roles the ARIA 1.2 spec requires
 * (violation, where the spec says MUST and the markup proves the link wrong) or recommends
 * (likely). Missing ids and invalid values are left to axe-core, so nothing is reported twice.
 */
export function evaluateWidgetRelationships(
  nodes: readonly SchemaNode[],
  opts: WidgetRelationshipsOptions = {},
): Problem[] {
  const ix = buildIndex(nodes);
  const problems: Problem[] = [];
  // One tab finding per tablist: its tabs share the cause, so the others are listed in it.
  const byTablist = new Map<number, Problem>();
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i]!.attrs;
    const drafts: (Draft | null)[] = [
      'aria-haspopup' in a || 'aria-controls' in a || 'aria-owns' in a
        ? checkPopup(ix, i, opts)
        : null,
      'aria-activedescendant' in a ? checkActiveDescendant(ix, i, opts) : null,
      'aria-controls' in a ? checkTab(ix, i) : null,
    ];
    for (const d of drafts) {
      if (!d) continue;
      const subject = nodes[d.subject]!;
      const target = nodes[d.target]!;
      let tablist = -1;
      if (d.kind === 'tab-controls-not-tabpanel') {
        for (let a = subject.parent; a >= 0 && tablist < 0; a = nodes[a]!.parent)
          if (explicitRole(nodes[a]!) === 'tablist') tablist = a;
        const earlier = byTablist.get(tablist);
        if (earlier) {
          const data = earlier.data!;
          data['otherTabs'] = [
            ...((data['otherTabs'] as string[] | undefined) ?? []),
            subject.selector,
          ];
          continue;
        }
      }
      const problem: Problem = {
        ruleId: widgetRelationshipsRule.id,
        wcag: ['4.1.2'],
        tier: d.tier,
        confidence: d.confidence,
        selector: subject.selector,
        message: d.message,
        data: {
          kind: d.kind,
          target: target.selector,
          targetRole: roleOf(target),
          ...(d.expected.length ? { expected: d.expected } : {}),
          ...(subject.line !== undefined ? { line: subject.line } : {}),
        },
      };
      if (tablist >= 0) byTablist.set(tablist, problem);
      problems.push(problem);
    }
  }
  return problems;
}
