import type { RuleMeta } from '@clear-a11y/core';
import type { Problem } from '../lib/types.js';

export const unmarkedWidgetKeyboardRule: RuleMeta = {
  id: 'widgets/unmarked-widget-keyboard',
  engine: 'engine-widgets',
  wcag: ['2.1.1'],
  tier: 'likely',
  title: 'Tabs, accordions and menus built without ARIA open from the keyboard',
  description:
    'Finds components that look like tabs, accordions or drop-down menus by their structure but declare no ARIA roles (a strip of links to hidden panels, headings followed by hidden sections, a trigger followed by a hidden list of links). For each, it clicks a control and checks that its content appears, then tries Enter and Space on it from a fresh page. Content a click shows but the keyboard cannot blocks keyboard and switch users (2.1.1). Because the pattern is inferred, findings are never violations.',
  fix: 'Make each control a native <button> (or a link), so it takes focus and Enter and Space work, and give the component the roles and states of its ARIA pattern: tabs (role="tablist", "tab", "tabpanel"), an accordion (a button with aria-expanded in each heading), or a disclosure menu (a button with aria-expanded that shows the list of links).',
};

/** The kinds of unmarked component the engine recognizes. */
export type UnmarkedKind = 'unmarked-tabs' | 'unmarked-accordion' | 'unmarked-menu';

/** What happened for one control, each step on a fresh page. */
export interface RevealResult {
  trigger: string;
  /** A click showed the content. */
  click: boolean;
  /** The control, or something inside it, can take focus. */
  focusable: boolean;
  /** Enter or Space on the focused control showed the content. */
  keys: boolean;
}

export interface UnmarkedObservation {
  kind: UnmarkedKind;
  /** The group (tab strip, accordion) or the menu's trigger. */
  selector: string;
  results: readonly RevealResult[];
}

const NOUN: Record<
  UnmarkedKind,
  { what: string; item: string; items: string; content: string; contents: string }
> = {
  'unmarked-tabs': {
    what: 'a set of tabs',
    item: 'tab',
    items: 'tabs',
    content: 'its panel',
    contents: 'their panels',
  },
  'unmarked-accordion': {
    what: 'an accordion',
    item: 'heading',
    items: 'headings',
    content: 'its section',
    contents: 'their sections',
  },
  'unmarked-menu': {
    what: 'a drop-down menu',
    item: 'trigger',
    items: 'triggers',
    content: 'its list of links',
    contents: 'their lists of links',
  },
};

/** "its tab" for a lone control, "2 of 3 tabs" when there are several. */
const count = (n: number, total: number, one: string, many: string) =>
  total === 1 ? `its ${one}` : `${n} of ${total} ${many}`;

/**
 * Pure: judges an unmarked component from its click and key results. Only controls whose click
 * showed the content count; when none did, there is nothing to report.
 *
 * - `likely`: a control that can take focus shows its content on a click but not on Enter or Space.
 * - `needs-review`: a control whose click shows the content can't take focus at all. Keyboard
 *   users may have another way to the content, which the engine can't know.
 */
export function evaluateUnmarked(obs: UnmarkedObservation): Problem[] {
  const tested = obs.results.filter((r) => r.click);
  if (!tested.length) return [];
  const n = NOUN[obs.kind];
  const base = { ruleId: unmarkedWidgetKeyboardRule.id, selector: obs.selector, wcag: ['2.1.1'] };
  const problems: Problem[] = [];
  const dead = tested.filter((r) => r.focusable && !r.keys);
  const unfocusable = tested.filter((r) => !r.focusable);
  if (dead.length) {
    problems.push({
      ...base,
      tier: 'likely',
      confidence: 0.75,
      message: `This looks like ${n.what} built without ARIA roles. Clicking ${count(dead.length, tested.length, n.item, n.items)} shows ${dead.length === 1 ? n.content : n.contents}, but Enter and Space on ${dead.length === 1 ? 'it' : 'them'} do nothing, so keyboard users cannot show that content.`,
      data: { kind: obs.kind, triggers: dead.map((r) => r.trigger) },
    });
  }
  if (unfocusable.length) {
    problems.push({
      ...base,
      tier: 'needs-review',
      confidence: 0.5,
      message: `This looks like ${n.what} built without ARIA roles. Clicking ${count(unfocusable.length, tested.length, n.item, n.items)} shows ${unfocusable.length === 1 ? n.content : n.contents}, but ${unfocusable.length === 1 ? 'it' : 'they'} cannot take keyboard focus, so the Tab key never reaches ${unfocusable.length === 1 ? 'it' : 'them'}.`,
      question: `Can keyboard users show this content another way, such as a link or button elsewhere on the page?`,
      data: { kind: obs.kind, triggers: unfocusable.map((r) => r.trigger) },
    });
  }
  return problems;
}
