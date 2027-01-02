import { rules } from '../../rules/index.js';
import { WIDGET_KINDS } from '../types.js';
import { KEYBOARD_CONTRACTS } from './index.js';

describe('KEYBOARD_CONTRACTS', () => {
  it('describes every widget kind the engine detects', () => {
    expect(Object.keys(KEYBOARD_CONTRACTS).sort()).toEqual([...WIDGET_KINDS].sort());
    for (const [kind, c] of Object.entries(KEYBOARD_CONTRACTS)) expect(c.kind).toBe(kind);
  });

  it('links each contract to an APG pattern page and at least one widgets rule', () => {
    const ids = new Set(rules.map((r) => r.id));
    for (const c of Object.values(KEYBOARD_CONTRACTS)) {
      expect(c.apg).toMatch(/^https:\/\/www\.w3\.org\/WAI\/ARIA\/apg\/patterns\/[a-z-]+\/$/);
      expect(c.ruleIds.some((id) => ids.has(id))).toBe(true);
      expect(c.checks.length).toBeGreaterThan(0);
      for (const check of c.checks) expect(check.expect.length).toBeGreaterThan(10);
    }
  });

  it('reuses the key lists the drivers press', () => {
    expect(KEYBOARD_CONTRACTS.tabs.checks.flatMap((c) => c.keys)).toEqual(
      expect.arrayContaining(['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End']),
    );
    expect(KEYBOARD_CONTRACTS['menu-button'].checks.flatMap((c) => c.keys)).toEqual(
      expect.arrayContaining(['Enter', 'Space', 'ArrowDown', 'Escape']),
    );
    expect(KEYBOARD_CONTRACTS.slider.checks.flatMap((c) => c.keys)).toEqual([
      'Tab',
      'ArrowRight',
      'ArrowUp',
      'Home',
      'End',
    ]);
    expect(KEYBOARD_CONTRACTS.radiogroup.checks.flatMap((c) => c.keys)).toEqual(
      expect.arrayContaining(['Tab', 'ArrowDown', 'Space']),
    );
    expect(KEYBOARD_CONTRACTS.tree.checks.flatMap((c) => c.keys)).toEqual(
      expect.arrayContaining(['Tab', 'ArrowDown', 'ArrowRight', 'Enter', 'click']),
    );
    expect(KEYBOARD_CONTRACTS.treegrid.checks.flatMap((c) => c.keys)).toEqual(
      expect.arrayContaining(['Tab', 'ArrowDown', 'ArrowRight', 'Enter', 'Space', 'click']),
    );
    expect(KEYBOARD_CONTRACTS.feed.checks.flatMap((c) => c.keys)).toEqual(['Tab', 'Control+End']);
    expect(KEYBOARD_CONTRACTS.grid.checks[1]?.keys).toEqual([
      'ArrowRight',
      'ArrowDown',
      'ArrowLeft',
      'ArrowUp',
    ]);
  });
});
