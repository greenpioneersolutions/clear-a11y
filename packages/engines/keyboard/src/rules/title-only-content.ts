import type { RuleMeta, Tier } from '@clear-a11y/core';
import { hasHoverText, normalizeText } from './hover-only-content.js';

export const titleOnlyContentRule: RuleMeta = {
  id: 'keyboard/title-only-content',
  engine: 'engine-keyboard',
  wcag: ['2.1.1'],
  tier: 'needs-review',
  title: "Text in a title tooltip the keyboard can't reach",
  description:
    "An element that can't take keyboard focus has a `title` attribute whose text isn't shown anywhere else. Browsers show a title only as a tooltip while the mouse pointer rests on the element, so keyboard-only, switch and voice control users who can see the screen never see it. Some screen readers read it, others don't.",
  fix: 'Put the information in visible text, next to the element or in a hint under it. If it has to stay a tooltip, attach it to a real control (`<button type="button" aria-describedby="tip">`) that shows it on focus as well as on hover. Keep `title` only for text that repeats what is already on screen.',
};

/** What the page read says about one element with a `title` attribute. */
export interface TitleOnlyFacts {
  /** Lower-case tag name (`svg` for any SVG or MathML element). */
  tag: string;
  role: string;
  title: string;
  /** The element's own visible text. */
  ownText: string;
  visible: boolean;
  /** It takes focus with Tab. */
  focusable: boolean;
  /** A control around it takes focus (a link or a button holding it). */
  insideControl: boolean;
  /** It is inside a `<label>` or `<legend>`: the field rules decide about form text. */
  insideLabel: boolean;
  /** The title text (20 characters or more) shows on the page as visible text. */
  elsewhere: boolean;
}

/**
 * Elements whose `title` is a name or is shown another way, or that other rules check: images,
 * frames, embedded objects, media, form fields, links and buttons, and abbreviations
 * (`<abbr title>` is how HTML expands one, technique H28; W3C's own demo pages use it).
 */
const SKIP_TAGS = new Set([
  'img',
  'area',
  'iframe',
  'frame',
  'object',
  'embed',
  'video',
  'audio',
  'input',
  'select',
  'textarea',
  'option',
  'optgroup',
  'button',
  'a',
  'abbr',
  'acronym',
  'svg',
  'link',
  'style',
  'script',
  'html',
  'body',
]);

/**
 * Roles other rules check: a widget that can't take focus is keyboard/click-not-focusable's, and
 * the title of a `role="img"` element is its name (engine-at's image rules).
 */
const WIDGET_ROLES = new Set([
  'button',
  'link',
  'checkbox',
  'radio',
  'switch',
  'tab',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'slider',
  'spinbutton',
  'textbox',
  'combobox',
  'searchbox',
  'treeitem',
  'gridcell',
  'img',
]);

/**
 * Pure analysis for keyboard/title-only-content (2.1.1). `needs-review` when a visible element
 * that the keyboard can't reach has a `title` with words that aren't already on screen: not its
 * own text, not visible text elsewhere on the page. Null otherwise, and for elements other rules
 * check (`SKIP_TAGS`, widget roles) or that sit inside a focusable control or a label.
 */
export function classifyTitleOnly(f: TitleOnlyFacts): Tier | null {
  if (!f.visible || f.focusable || f.insideControl || f.insideLabel || f.elsewhere) return null;
  if (SKIP_TAGS.has(f.tag)) return null;
  const role = f.role.trim().toLowerCase().split(/\s+/)[0] ?? '';
  if (WIDGET_ROLES.has(role)) return null;
  if (!hasHoverText(f.title)) return null;
  const own = normalizeText(f.ownText);
  if (own && own.includes(normalizeText(f.title))) return null;
  return 'needs-review';
}

/** One finding: the first element with a title text, and how many more share it. */
export interface TitleOnlyGroup {
  selector: string;
  title: string;
  ownText: string;
  /** Other elements with the same title text (selectors, at most 5). */
  others: string[];
  /** Elements with this title text in all. */
  count: number;
}

/**
 * Groups reported elements by their title text (normalized), in document order, so one repeated
 * tooltip (a status icon on every row) is one finding. At most `max` groups. Pure.
 */
export function groupTitleOnly(
  items: readonly { selector: string; title: string; ownText: string }[],
  max: number,
): TitleOnlyGroup[] {
  const groups = new Map<string, TitleOnlyGroup>();
  for (const it of items) {
    const key = normalizeText(it.title);
    const g = groups.get(key);
    if (g) {
      g.count++;
      if (g.others.length < 5) g.others.push(it.selector);
      continue;
    }
    if (groups.size >= max) continue;
    groups.set(key, {
      selector: it.selector,
      title: it.title.replace(/\s+/g, ' ').trim(),
      ownText: it.ownText,
      others: [],
      count: 1,
    });
  }
  return [...groups.values()];
}

/** The message for one group. Pure. */
export function titleOnlyMessage(g: TitleOnlyGroup): string {
  const title = g.title.length > 120 ? `${g.title.slice(0, 119)}…` : g.title;
  const own = g.ownText.replace(/\s+/g, ' ').trim();
  const who = own ? `"${own.length > 60 ? `${own.slice(0, 59)}…` : own}"` : 'This element';
  const more =
    g.count > 1
      ? ` ${g.count - 1} more element${g.count > 2 ? 's have' : ' has'} the same title.`
      : '';
  return `${who} has the title "${title}", which browsers show only as a tooltip while the mouse pointer rests on it. It can't take keyboard focus, so keyboard-only, switch and voice control users who can see the screen never see that text.${more}`;
}

export const TITLE_ONLY_QUESTION =
  "This text is only in a title attribute, which browsers show as a tooltip while the mouse pointer rests on the element, and the keyboard can't reach the element. Can keyboard users who can see the screen do without this text?";
