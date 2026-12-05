import { evaluateTabsKeyboard, tabsKeyboardRule } from '../../rules/tabs-keyboard.js';
import {
  evaluateTabsSelectedState,
  tabsSelectedStateRule,
  type TabPanelState,
} from '../../rules/tabs-selected-state.js';
import type { Driver } from '../driver.js';
import type { KeyboardContract, Problem, Step, Widget } from '../types.js';

/** Arrow keys for horizontal and vertical (aria-orientation) composites: [next, previous]. */
export const HORIZONTAL_KEYS = ['ArrowRight', 'ArrowLeft'] as const;
export const VERTICAL_KEYS = ['ArrowDown', 'ArrowUp'] as const;
const TABS_BOUNDARY_KEYS = ['Home', 'End'] as const;

interface TabInfo extends TabPanelState {
  tabbable: boolean;
}

/** Runs in the page. */
function readTabs(tablistSelector: string): { vertical: boolean; tabs: TabInfo[] } {
  const h = window.__clearA11y!;
  const tablist = document.querySelector(tablistSelector);
  if (!tablist) return { vertical: false, tabs: [] };
  const shown = (el: Element) => h.isVisible(el) && !el.closest('[hidden]');
  const tabs = Array.from(tablist.querySelectorAll('[role~="tab"]')).filter(
    (t) =>
      t.closest('[role~="tablist"]') === tablist &&
      shown(t) &&
      !(t as HTMLButtonElement).disabled &&
      t.getAttribute('aria-disabled') !== 'true',
  );
  return {
    vertical: tablist.getAttribute('aria-orientation') === 'vertical',
    tabs: tabs.map((t) => {
      const controls = (t.getAttribute('aria-controls') ?? '').split(/\s+/).filter(Boolean)[0];
      const panel =
        (controls ? document.getElementById(controls) : null) ??
        (t.id ? document.querySelector(`[role~="tabpanel"][aria-labelledby~="${t.id}"]`) : null);
      return {
        tab: h.selector(t),
        tabbable: (t as HTMLElement).tabIndex >= 0,
        selected: t.getAttribute('aria-selected') === 'true',
        panel: panel ? h.selector(panel) : null,
        panelVisible: panel ? shown(panel) : false,
      };
    }),
  };
}

const strip = ({ tab, panel, selected, panelVisible }: TabInfo): TabPanelState => ({
  tab,
  panel,
  selected,
  panelVisible,
});

/** Max tabs clicked for the selected-state check. */
const MAX_ACTIVATIONS = 3;

/** APG tabs: arrow-key walk (widgets/tabs-keyboard) and activation state (widgets/tabs-selected-state). */
export async function runTabs(drv: Driver, widget: Widget): Promise<Problem[]> {
  await drv.fresh();
  const info = await drv.evaluate(readTabs, widget.selector);
  if (info.tabs.length < 2) return [];

  const steps: Step[] = [];
  const start =
    info.tabs.find((t) => t.tabbable && t.selected) ?? info.tabs.find((t) => t.tabbable);
  if (start) {
    await drv.focus(start.tab);
    steps.push({ key: 'start', focused: await drv.focused(true) });
    const [next, prev] = info.vertical ? VERTICAL_KEYS : HORIZONTAL_KEYS;
    for (const key of [
      ...Array<string>(info.tabs.length).fill(next),
      ...Array<string>(info.tabs.length).fill(prev),
      ...TABS_BOUNDARY_KEYS,
    ]) {
      steps.push({ key, focused: await drv.press(key) });
    }
  }
  const problems = evaluateTabsKeyboard({
    tablist: widget.selector,
    tabs: info.tabs.map((t) => ({ selector: t.tab, tabbable: t.tabbable })),
    steps,
  });

  const activations: Array<{ clicked: string; after: TabPanelState[] }> = [];
  for (const tab of info.tabs.filter((t) => !t.selected).slice(0, MAX_ACTIVATIONS)) {
    await drv.fresh();
    if (!(await drv.click(tab.tab))) continue;
    const after = await drv.evaluate(readTabs, widget.selector);
    activations.push({ clicked: tab.tab, after: after.tabs.map(strip) });
  }
  problems.push(
    ...evaluateTabsSelectedState({
      tablist: widget.selector,
      initial: info.tabs.map(strip),
      activations,
    }),
  );
  return problems;
}

export const TABS_CONTRACT: KeyboardContract = {
  kind: 'tabs',
  title: 'Tabs',
  roles: ['tablist', 'tab', 'tabpanel'],
  apg: 'https://www.w3.org/WAI/ARIA/apg/patterns/tabs/',
  ruleIds: [tabsKeyboardRule.id, tabsSelectedStateRule.id],
  checks: [
    {
      keys: ['Tab'],
      expect:
        'Tab reaches the tab list. Clear A11Y starts on the selected tab, or the first tab in the Tab sequence.',
    },
    {
      keys: [...HORIZONTAL_KEYS, ...TABS_BOUNDARY_KEYS],
      expect:
        'Every tab can be reached: either it is in the Tab sequence or the arrow keys move focus to it. A tab reachable by neither is a violation; tabs that only work with Tab are reported for review.',
    },
    {
      keys: [...VERTICAL_KEYS],
      expect: 'Used instead of Right/Left when the tab list has aria-orientation="vertical".',
    },
    {
      keys: ['click'],
      expect:
        'Activating a tab shows its panel and moves aria-selected="true" to that tab, and no other tab still claims to be selected.',
    },
  ],
};
