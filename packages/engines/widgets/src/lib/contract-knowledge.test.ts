import { WIDGET_KINDS } from './types.js';
import { CONTRACTS, WIDGET_CONTRACT_KNOWLEDGE } from './contract-knowledge.js';
import type { Driver } from './driver.js';

const items = [
  { selector: '#a', tabbable: true },
  { selector: '#b', tabbable: false },
];
const tabInfo = {
  tabs: items.map(({ selector, tabbable }) => ({
    tab: selector,
    tabbable,
    selected: tabbable,
    panel: `${selector}-panel`,
    panelVisible: tabbable,
  })),
};
const closed = { open: false, focusInside: false, focused: '#trigger', name: '' };

// Drive the real contracts with synthetic observations so no browser opens.
// These stand-ins represent the contract inputs, while the traces come from the probe itself.
async function trace(kind: (typeof WIDGET_KINDS)[number], vertical = false) {
  const actions = new Set<string>();
  const reads: string[] = [];
  let isOpen = false;
  let focus = '#a';
  const driver = {
    page: { waitForTimeout: async () => undefined },
    async fresh() {
      isOpen = false;
    },
    async focus(selector: string) {
      focus = selector;
      actions.add('focus');
    },
    async focused() {
      return focus;
    },
    async press(key: string) {
      actions.add(key);
      isOpen = key !== 'Escape' && kind !== 'dialog';
      return focus;
    },
    async type() {
      actions.add('typing');
      isOpen = true;
    },
    async click() {
      actions.add('click');
      isOpen = true;
      return true;
    },
    async evaluate(probe: (...args: never[]) => unknown) {
      reads.push(probe.name);
      switch (probe.name) {
        case 'readTabs':
          return { vertical, ...tabInfo };
        case 'readMenu':
          return {
            open: isOpen,
            expanded: String(isOpen),
            focusInMenu: isOpen,
            items,
            focusOnButton: !isOpen,
            tabbable: true,
          };
        case 'readMenubar':
          return { vertical, items };
        case 'readCombobox':
          return {
            input: '#input',
            editable: true,
            tabbable: true,
            popupVisible: isOpen,
            expanded: String(isOpen),
            options: 2,
            firstOptionText: 'alpha',
            activeOption: '#a',
            focusedOption: null,
            look: '',
            value: '',
          };
        case 'readListbox':
          return {
            options: 2,
            tabbable: true,
            allOptionsTabbable: false,
            target: '#input',
            step: { activeOption: '#a', focusedOption: null, selected: [], look: '' },
          };
        case 'readDialogs':
          return [isOpen ? { ...closed, open: true } : closed];
        case 'readDisclosure':
          return { expanded: String(isOpen), regionVisible: isOpen, tabbable: true };
        case 'readGrid':
          return { cells: items.map((item) => ({ ...item, interactive: true })), start: '#a' };
        case 'readFocusedCell':
          return focus;
        default:
          throw new Error(`Unexpected executable probe ${probe.name}`);
      }
    },
  };
  const findings = await CONTRACTS[kind].run(driver as unknown as Driver, {
    kind,
    selector: '#widget',
    trigger: '#trigger',
  });
  if (kind !== 'listbox') actions.delete('focus'); // setup, rather than a documented action
  return { actions, reads, findings };
}

describe('widget contract knowledge', () => {
  it('covers every executable widget kind with local contract facts and authoritative links', () => {
    expect(Object.keys(WIDGET_CONTRACT_KNOWLEDGE)).toEqual([...WIDGET_KINDS]);
    for (const kind of WIDGET_KINDS) {
      const record = WIDGET_CONTRACT_KNOWLEDGE[kind];
      expect(record.name).toBe(kind);
      expect(record.relatedRuleIds.length).toBeGreaterThan(0);
      expect(record.wcag.length).toBeGreaterThan(0);
      expect(record.interactions.length).toBeGreaterThan(0);
      expect(record.apgLink).toMatch(/^https:\/\/www\.w3\.org\/WAI\/ARIA\/apg\/patterns\//);
      expect(record.interactions.every(({ action, expected }) => action && expected)).toBe(true);
    }
  });

  it('uses the rule and criterion mapping defined by the executable contracts', () => {
    expect(WIDGET_CONTRACT_KNOWLEDGE.tabs).toMatchObject({
      relatedRuleIds: ['widgets/tabs-keyboard', 'widgets/tabs-selected-state'],
      wcag: ['2.1.1', '4.1.2'],
    });
    expect(WIDGET_CONTRACT_KNOWLEDGE.dialog.wcag).toEqual(['2.4.3', '4.1.2']);
    expect(WIDGET_CONTRACT_KNOWLEDGE.grid.wcag).toEqual(['2.1.1']);
  });

  it.each([
    ['tabs', ['readTabs', 'readTabs']],
    ['menu-button', Array<string>(6).fill('readMenu')],
    ['menubar', ['readMenubar']],
    ['combobox', Array<string>(11).fill('readCombobox')],
    ['listbox', Array<string>(4).fill('readListbox')],
    ['dialog', Array<string>(3).fill('readDialogs')],
    ['disclosure', Array<string>(4).fill('readDisclosure')],
    ['grid', ['readGrid', ...Array<string>(7).fill('readFocusedCell')]],
  ] as const)('%s documents the actual actions and state probes', async (kind, reads) => {
    const normal = await trace(kind);
    const alternate = kind === 'tabs' || kind === 'menubar' ? await trace(kind, true) : normal;
    const record = WIDGET_CONTRACT_KNOWLEDGE[kind];
    const documented = record.interactions.flatMap(({ action }) => action.split(', '));
    expect(new Set(documented)).toEqual(new Set([...normal.actions, ...alternate.actions]));
    expect(normal.reads).toEqual(reads);
    for (const finding of normal.findings) expect(record.relatedRuleIds).toContain(finding.ruleId);
  });
});
