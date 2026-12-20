import type { RuleMeta, Tier } from '@clear-a11y/core';

export const reflowContentLostRule: RuleMeta = {
  id: 'visual/reflow-content-lost',
  engine: 'engine-visual',
  wcag: ['1.4.10'],
  tier: 'needs-review',
  title: 'Content or functions lost at 320 CSS px',
  description:
    'Links, buttons or form fields that the page shows at its full width disappear at 320 CSS px wide (what a 1280px screen shows at 400% zoom), and nothing on the narrow page leads to them (WCAG failure F102). People who zoom in lose those functions.',
  fix: 'Keep every function available at narrow widths: stack hidden navigation into a menu behind a button that opens it, move secondary links into the footer, and never hide form fields or controls with display: none in a small-screen media query unless the same function is reachable another way.',
};

export type ContentKind = 'link' | 'button' | 'control';

/** A link, button or form control the page shows, as the probe measured it. */
export interface ContentItem {
  /** Stable per-page element id (from the in-page probe). */
  id: number;
  selector: string;
  kind: ContentKind;
  /** Lower-case accessible name (or visible text), whitespace collapsed, for matching; may be empty. */
  name: string;
  /** The same name as people read it (original case, at most 80 characters), for messages. */
  label: string;
  /** Absolute link target, without a same-page `#` fragment; links only. */
  href?: string;
  /** Inside navigation (`nav`, `role="navigation"`). */
  nav?: true;
  /**
   * Shows or hides other content when activated: `aria-expanded="false"`, `popovertarget`,
   * `commandfor`, or the summary of a closed `<details>`.
   */
  toggle?: true;
  /** Selector of the region the item sits in (nav, header, footer, aside, form, main...). */
  region: string;
}

/** Schemes that lead somewhere. Anything else (javascript:, data:, vbscript:, blob:) is not. */
const DESTINATION_SCHEMES = new Set(['http:', 'https:', 'file:', 'mailto:', 'tel:']);

/**
 * The link target to compare items by: the resolved URL when it is an http(s), file, mailto or tel URL,
 * otherwise undefined (a `javascript:`, `data:` or `vbscript:` href runs or embeds something; it
 * isn't a destination two links can share). An allow-list, so no script scheme slips through. Pure.
 */
export function linkTarget(href: string | undefined): string | undefined {
  if (!href) return undefined;
  let url: URL;
  try {
    url = new URL(href.trim());
  } catch {
    return undefined;
  }
  return DESTINATION_SCHEMES.has(url.protocol) ? url.href : undefined;
}

/** The item with its `href` kept only when it is a real link target (see `linkTarget`). Pure. */
export function withLinkTarget(item: ContentItem): ContentItem {
  if (item.href === undefined) return item;
  const { href, ...rest } = item;
  const target = linkTarget(href);
  return target ? { ...rest, href: target } : rest;
}

/** True when `b` offers what `a` offers: the same link target, or the same named function. */
export function sameFunction(a: ContentItem, b: ContentItem): boolean {
  if (a.href && b.href && a.href === b.href) return true;
  if (!a.name || a.name !== b.name) return false;
  // A form field matches a form field; links and buttons stand in for each other (a "Sign in"
  // link on the wide page and a "Sign in" button in the narrow menu do the same thing).
  return (a.kind === 'control') === (b.kind === 'control');
}

/**
 * Items shown in the wide layout that the narrow layout no longer shows, with nothing equivalent
 * (same link target or same named function) shown in their place. Pure.
 */
export function lostItems(
  wide: readonly ContentItem[],
  narrow: readonly ContentItem[],
): ContentItem[] {
  const shown = new Set(narrow.map((i) => i.id));
  return wide.filter((w) => !shown.has(w.id) && !narrow.some((n) => sameFunction(w, n)));
}

/** Items the narrow layout shows that the wide layout didn't: a menu button, a "back" link... */
export function newItems(
  wide: readonly ContentItem[],
  narrow: readonly ContentItem[],
): ContentItem[] {
  const before = new Set(wide.map((i) => i.id));
  return narrow.filter((n) => !before.has(n.id));
}

/** Removes the lost items that `revealed` (what a narrow-layout toggle showed) brings back. */
export function stillLost(
  lost: readonly ContentItem[],
  revealed: readonly ContentItem[],
): ContentItem[] {
  const shown = new Set(revealed.map((i) => i.id));
  return lost.filter((l) => !shown.has(l.id) && !revealed.some((r) => sameFunction(l, r)));
}

export interface ContentLostVerdict {
  tier: Tier;
  /** Why this tier, for the message. */
  reason: 'nothing-new' | 'toggles-did-not-show';
}

/**
 * Decides whether the items still missing at 320 px are reported, and how (pure). `newControls`
 * are the items only the narrow layout shows; `tried` are those of them the engine opened (menu
 * buttons and other toggles).
 *
 * - Nothing new appears at 320 px: the content is gone. `likely` when a form control or a
 *   navigation link is among it (F102's typical failures), `needs-review` otherwise.
 * - Every new control was a toggle the engine opened, and the items are still missing: the menu
 *   doesn't lead to them. `needs-review`: they may be on another page the menu links to.
 * - A new control the engine didn't open (a plain "Back to the list" button, a link): it may lead
 *   to the content, which can't be told without following it, so nothing is reported.
 */
export function classifyLost(
  lost: readonly ContentItem[],
  newControls: readonly ContentItem[],
  tried: readonly ContentItem[],
): ContentLostVerdict | undefined {
  if (!lost.length) return undefined;
  const triedIds = new Set(tried.map((t) => t.id));
  if (newControls.some((c) => !triedIds.has(c.id))) return undefined;
  if (newControls.length === 0) {
    const important = lost.some((i) => i.kind === 'control' || (i.kind === 'link' && i.nav));
    return { tier: important ? 'likely' : 'needs-review', reason: 'nothing-new' };
  }
  return { tier: 'needs-review', reason: 'toggles-did-not-show' };
}

/** Groups lost items by the region they sit in, largest group first (pure). */
export function groupByRegion(
  items: readonly ContentItem[],
): { region: string; items: ContentItem[] }[] {
  const groups = new Map<string, ContentItem[]>();
  for (const i of items) groups.set(i.region, [...(groups.get(i.region) ?? []), i]);
  return [...groups.entries()]
    .map(([region, list]) => ({ region, items: list }))
    .sort((a, b) => b.items.length - a.items.length);
}

/** The yes/no question for a region whose items disappear at 320 px. */
export function contentLostQuestion(names: readonly string[]): string {
  const shown = names.slice(0, 5).map((n) => `"${n}"`);
  const list =
    names.length > 5 ? `${shown.join(', ')} and ${names.length - 5} more` : shown.join(', ');
  return `At 320 CSS px wide, can people still reach ${list || 'these links and controls'} some other way (a menu, another page, or the same function elsewhere on the page)?`;
}
