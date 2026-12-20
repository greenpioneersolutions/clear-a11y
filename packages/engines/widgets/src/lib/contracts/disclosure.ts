import {
  disclosureKeyboardRule,
  evaluateDisclosure,
  isOffCanvas,
  type DisclosureState,
  type RegionPlacement,
} from '../../rules/disclosure-keyboard.js';
import type { Driver } from '../driver.js';
import type { KeyboardContract, Problem, Widget } from '../types.js';

const TOGGLE_ACTIONS = ['Enter', 'Space', 'click'] as const;

interface DisclosureReading {
  expanded: string | null;
  /** The region is rendered (not display:none, hidden, invisible or zero-sized); null when unknown. */
  regionRendered: boolean | null;
  placement: RegionPlacement | null;
  tabbable: boolean;
}

/** Runs in the page. */
function readDisclosure(arg: { button: string; region: string | null }): DisclosureReading | null {
  const h = window.__clearA11y!;
  const button = document.querySelector(arg.button) as HTMLElement | null;
  if (!button) return null;
  const region = arg.region ? document.querySelector(arg.region) : null;
  const shown = (el: Element) => h.isVisible(el) && !el.closest('[hidden]');
  let placement: RegionPlacement | null = null;
  if (region) {
    let fixed = false;
    for (let e: Element | null = region; e && !fixed; e = e.parentElement)
      fixed = getComputedStyle(e).position === 'fixed';
    const r = region.getBoundingClientRect();
    const root = document.documentElement;
    placement = {
      left: r.left,
      top: r.top,
      right: r.right,
      bottom: r.bottom,
      fixed,
      viewport: { width: root.clientWidth, height: root.clientHeight },
      scroll: { x: window.scrollX, y: window.scrollY },
      page: { width: root.scrollWidth, height: root.scrollHeight },
    };
  }
  return {
    expanded: button.getAttribute('aria-expanded'),
    regionRendered: region ? shown(region) : null,
    placement,
    tabbable: button.tabIndex >= 0 && shown(button),
  };
}

/** Shown means rendered and placed where people can see it (an off-canvas drawer counts as closed). */
function toState(r: DisclosureReading): DisclosureState {
  return {
    expanded: r.expanded,
    regionVisible:
      r.regionRendered === null
        ? null
        : r.regionRendered && !(r.placement && isOffCanvas(r.placement)),
  };
}

/** APG disclosure: Enter, Space and click each on a fresh page; aria-expanded vs visibility. */
export async function runDisclosure(drv: Driver, widget: Widget): Promise<Problem[]> {
  const arg = { button: widget.selector, region: widget.related ?? null };
  await drv.fresh();
  const reading = await drv.evaluate(readDisclosure, arg);
  if (!reading) return [];
  const initial = toState(reading);
  const after = {} as Record<'Enter' | 'Space' | 'click', DisclosureState>;
  for (const action of TOGGLE_ACTIONS) {
    await drv.fresh();
    if (action === 'click') await drv.click(widget.selector);
    else {
      await drv.focus(widget.selector);
      await drv.press(action);
    }
    const r = await drv.evaluate(readDisclosure, arg);
    after[action] = r ? toState(r) : initial;
  }
  return evaluateDisclosure({
    button: widget.selector,
    region: widget.related ?? null,
    tabbable: reading.tabbable,
    initial,
    after,
  });
}

export const DISCLOSURE_CONTRACT: KeyboardContract = {
  kind: 'disclosure',
  title: 'Disclosure (show/hide)',
  roles: ['button[aria-expanded]', '[role="button"][aria-expanded]'],
  apg: 'https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/',
  ruleIds: [disclosureKeyboardRule.id],
  checks: [
    {
      keys: ['Tab'],
      expect: 'The toggle button is in the Tab sequence.',
    },
    {
      keys: [...TOGGLE_ACTIONS],
      expect:
        'If a click toggles the content, Enter and Space toggle it too, like a native button (only one of the two working is reported for review).',
    },
    {
      keys: [],
      expect:
        'aria-expanded matches the controlled region at load and after every toggle: "true" only while it is shown.',
    },
  ],
};
