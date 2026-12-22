import { widgetRelationshipsRule } from '../../rules/widget-relationships.js';
import { KEYBOARD_CONTRACTS } from '../contracts/index.js';
import { WIDGET_KINDS } from '../types.js';
import { checkWidgetSnippet } from './index.js';
import { RELATIONSHIP_REQUIREMENTS } from './requirements.js';
import {
  COMBOBOX_POPUP_ROLES,
  ITEM_ROLES,
  POPUP_ROLES,
  popupRolesFor,
  TAB_PANEL_ROLE,
} from './roles.js';

const entries = WIDGET_KINDS.flatMap((kind) =>
  RELATIONSHIP_REQUIREMENTS[kind].map((r, i) => ({ name: `${kind} #${i + 1} (${r.kind})`, r })),
);

describe('RELATIONSHIP_REQUIREMENTS', () => {
  it('has a list for every widget kind, and relationships for every ARIA composite pattern', () => {
    expect(Object.keys(RELATIONSHIP_REQUIREMENTS).sort()).toEqual([...WIDGET_KINDS].sort());
    for (const kind of [
      'tabs',
      'menu-button',
      'menubar',
      'combobox',
      'listbox',
      'dialog',
      'disclosure',
      'grid',
      'radiogroup',
      'tree',
    ] as const)
      expect(RELATIONSHIP_REQUIREMENTS[kind].length, kind).toBeGreaterThan(0);
    // Parts that point at nothing: no relationship to check.
    for (const kind of ['slider', 'custom-control', 'drag'] as const)
      expect(RELATIONSHIP_REQUIREMENTS[kind]).toEqual([]);
  });

  it.each(entries)('$name: the check passes the example', ({ r }) => {
    expect(checkWidgetSnippet(r.example).problems).toEqual([]);
  });

  it.each(entries)(
    '$name: the check reports the counterexample as that kind, at that tier',
    ({ r }) => {
      const { problems } = checkWidgetSnippet(r.counterexample);
      expect(problems.map((p) => [p.data?.['kind'], p.tier])).toEqual([[r.kind, r.tier]]);
      expect(problems[0]?.ruleId).toBe(widgetRelationshipsRule.id);
    },
  );

  it('takes the roles from the tables the check reads', () => {
    expect(RELATIONSHIP_REQUIREMENTS.dialog[0]?.pointsAt).toEqual(popupRolesFor('dialog'));
    expect(popupRolesFor('dialog')).toEqual(['dialog', 'alertdialog']);
    expect(RELATIONSHIP_REQUIREMENTS['menu-button'][0]?.pointsAt).toEqual(['menu']);
    expect(
      RELATIONSHIP_REQUIREMENTS.combobox.find((r) => r.kind === 'combobox-popup-role')?.pointsAt,
    ).toEqual(COMBOBOX_POPUP_ROLES);
    expect(RELATIONSHIP_REQUIREMENTS.tabs[0]?.pointsAt).toEqual([TAB_PANEL_ROLE]);
    for (const [kind, container] of [
      ['listbox', 'listbox'],
      ['grid', 'grid'],
      ['tree', 'tree'],
      ['radiogroup', 'radiogroup'],
      ['menubar', 'menubar'],
      ['tabs', 'tablist'],
    ] as const)
      expect(
        RELATIONSHIP_REQUIREMENTS[kind].find((r) => r.kind === 'activedescendant-role')?.pointsAt,
        kind,
      ).toEqual(ITEM_ROLES[container]);
    // Every popup role the check knows is named by some pattern.
    const named = new Set(
      WIDGET_KINDS.flatMap((k) => RELATIONSHIP_REQUIREMENTS[k].flatMap((r) => r.pointsAt)),
    );
    for (const role of Object.keys(POPUP_ROLES)) expect(named.has(role), role).toBe(true);
  });

  it('writes plain sentences with the attribute and the element that carries it', () => {
    for (const { name, r } of entries) {
      expect(r.attributes.length, name).toBeGreaterThan(0);
      for (const a of r.attributes) expect(a, name).toMatch(/^aria-[a-z]+$/);
      expect(r.on.length, name).toBeGreaterThan(5);
      expect(r.expect, name).toMatch(/^[A-Za-z].*\.$/);
    }
  });

  it('is part of each keyboard contract, which then names the rule', () => {
    for (const kind of WIDGET_KINDS) {
      const contract = KEYBOARD_CONTRACTS[kind];
      expect(contract.relationships, kind).toBe(RELATIONSHIP_REQUIREMENTS[kind]);
      expect(contract.ruleIds.includes(widgetRelationshipsRule.id), kind).toBe(
        RELATIONSHIP_REQUIREMENTS[kind].length > 0,
      );
      expect(new Set(contract.ruleIds).size, kind).toBe(contract.ruleIds.length);
    }
  });
});
