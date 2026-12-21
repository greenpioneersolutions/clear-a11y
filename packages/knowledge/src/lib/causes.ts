import type { Finding } from '@clear-a11y/core';

/**
 * Fix text chosen by what the engines saw (#206 item 5, #196 item 5). A rule's fix covers every way
 * it can fail; for 2.4.1 Bypass Blocks the evidence says which one this is (a skip link aimed at an
 * id that isn't there, a target focus doesn't move to, a skip link hidden when focused, a `main`
 * that holds the menu), and for a backward focus jump (2.4.3) which property draws the control
 * away from its place in the HTML. The fix for that cause is what the developer needs first.
 */

/** Why a finding happened, and the fix for that cause. */
export interface FixCause {
  /** A short id for the cause, e.g. `missing-target`. */
  id: string;
  /** The fix for this cause (Markdown). */
  fix: string;
}

/** A skip link's name, in the languages engine-keyboard recognizes. Compared lowercased. */
const SKIP_NAMES = [
  'skip',
  'jump to',
  'bypass',
  'go to content',
  'go to main',
  'aller au contenu',
  'zum inhalt',
  'saltar al contenido',
  'ir al contenido',
  'vai al contenuto',
  'naar de inhoud',
  'ir para o conteúdo',
  'saltar para o conteúdo',
  '本文へ',
  'コンテンツへ',
] as const;

/** True when an accessible name reads like a skip link's. Pure. */
export function looksLikeSkipLink(name: string | undefined): boolean {
  const n = (name ?? '').slice(0, 120).toLowerCase();
  return SKIP_NAMES.some((phrase) => n.includes(phrase));
}

const data = (f: Pick<Finding, 'evidence'>) => f.evidence.data ?? {};

const CAUSES = {
  missingTarget: {
    id: 'missing-target',
    fix: 'The skip link points at an `id` that is not on the page. Put that `id` on the element where the content starts (`<main id="main">`), or change the link\'s `href` to the `id` the content already has. Ids are case-sensitive, and a template or router that renders the content later must render the `id` too.',
  },
  focusNotMoved: {
    id: 'focus-not-moved',
    fix: 'The target exists, but after the skip link the next Tab does not continue from it: the browser did not move its focus starting point there. Make sure the link\'s click is not cancelled (no `preventDefault()` without moving focus yourself), the target is not hidden (`display: none`, `hidden`), and add `tabindex="-1"` to the target so browsers that need it can focus it. With a client-side router, render a plain `<a href="#main">` outside the router\'s link component, or call `document.getElementById(\'main\').focus()` in its click handler.',
  },
  hiddenOnFocus: {
    id: 'skip-link-hidden-on-focus',
    fix: "This is the page's skip link, and it stays out of sight when it has focus, so sighted keyboard users can't see that it is there or where focus is. Keep it off screen until it has focus, then bring it on screen: `.skip { position: absolute; left: -9999px; } .skip:focus { left: 8px; top: 8px; }`. If it is hidden with `clip` or `clip-path`, undo that on `:focus` too. Don't hide it with `display: none` or `visibility: hidden`: that takes it out of the Tab order.",
  },
  landsBeforeBlock: {
    id: 'skip-lands-before-block',
    fix: "The skip link works, but it lands in front of another block of navigation, so people still Tab through that block. Point it at the element where the content starts, after every menu: usually the `main` element or the page's `<h1>`, not a wrapper that also holds a menu or a sidebar.",
  },
  mainWrapsBlock: {
    id: 'main-wraps-block',
    fix: 'The page has a `main` landmark, but the menu is inside it, so jumping to `main` lands in front of the same links. Move the header and `nav` out of `<main>`, so `main` starts where the content does. Then add a skip link to `#main` as the first element of the page, and start the content with its heading.',
  },
  rovingFocusUnmarked: {
    id: 'roving-focus-unmarked',
    fix: 'Arrow keys move focus between the items of this widget (a roving `tabindex`), and the item they move to shows no focus style: often the ring is drawn only on the selected item. Give every item a `:focus-visible` style, selected or not: `[role="tab"]:focus-visible { outline: 3px solid #1a5fb4; outline-offset: 2px; }`. Check that no rule such as `[role="tab"]:focus { outline: none }` removes it.',
  },
  activeDescendantUnmarked: {
    id: 'active-descendant-unmarked',
    fix: 'Keyboard focus stays on the list or the input, and `aria-activedescendant` names the active item, so the browser draws no focus ring on that item: your CSS must. Style the element `aria-activedescendant` points at, for example with a class your script sets on it, or with `[aria-selected="true"]` when selection follows the active item: `[role="option"][aria-selected="true"] { background: #1a5fb4; color: #fff; }`. A highlight on `:hover` alone does not show keyboard users where they are.',
  },
  skipLinkLate: {
    id: 'skip-link-late',
    fix: 'Move the skip link to the very start of `<body>`, before the logo, the utility links and the menu, so it is the first Tab stop. A skip link people reach only after Tabbing through the block it skips saves them nothing.',
  },
} satisfies Record<string, FixCause>;

/** Fixes for `keyboard/focus-order-backward`, by `evidence.data.cause` (#196 item 5). */
const ORDER_CAUSES = {
  'positive-tabindex': {
    id: 'positive-tabindex',
    fix: 'A positive `tabindex` (1 or more) sends Tab to that element before everything else on the page, whatever its place in the HTML (failure F44). Remove it, or use `tabindex="0"`, and put the elements in the HTML in the order people should reach them.',
  },
  'css-order': {
    id: 'css-order',
    fix: 'CSS `order` draws this item somewhere other than its place in the HTML, and Tab follows the HTML. Move the element in the HTML to where it is drawn and remove `order`. If the layout must differ between screen sizes, change the HTML order with the layout, not only the CSS.',
  },
  'flex-reverse': {
    id: 'flex-reverse',
    fix: '`flex-direction: row-reverse` (or `column-reverse`, or `flex-wrap: wrap-reverse`) draws the items in the opposite order to the HTML, and Tab follows the HTML. Put the items in the HTML in the order they are drawn and use `flex-direction: row`. To push them to the end of the row, use `justify-content: flex-end` instead of reversing.',
  },
  'grid-placement': {
    id: 'grid-placement',
    fix: 'Grid placement (`grid-area`, `grid-row`, `grid-column`, or `grid-auto-flow: dense`) puts this item in a cell that comes before or after where it sits in the HTML, and Tab follows the HTML. Reorder the HTML to match the grid, or change the placement so the HTML order and the drawn order agree.',
  },
  'absolute-position': {
    id: 'absolute-position',
    fix: '`position: absolute` draws this box away from where it sits in the HTML, and Tab follows the HTML. Move the element in the HTML next to the content it is drawn with, or lay it out in the normal flow (flexbox or grid in source order) instead of positioning it.',
  },
  float: {
    id: 'float',
    fix: 'A float draws this box on the other side of content that comes after it in the HTML, and Tab follows the HTML. Move the element in the HTML to where it is drawn, or replace the float with flexbox or grid in source order.',
  },
} satisfies Record<string, FixCause>;

const orderCause = (cause: unknown): FixCause | undefined =>
  typeof cause === 'string' && Object.hasOwn(ORDER_CAUSES, cause)
    ? ORDER_CAUSES[cause as keyof typeof ORDER_CAUSES]
    : undefined;

/**
 * The cause of a 2.4.1 finding, a backward focus jump (2.4.3) or an unmarked item inside a widget
 * (2.4.7), from its evidence, with the fix for it. Undefined when the evidence
 * names no cause more specific than the rule's own fix (the rule's fix then applies). Pure.
 */
export function fixCause(
  finding: Pick<Finding, 'ruleId' | 'evidence' | 'target'>,
): FixCause | undefined {
  const d = data(finding);
  switch (finding.ruleId) {
    case 'keyboard/skip-link-broken':
      if (d['targetExists'] === false) return CAUSES.missingTarget;
      if (d['targetExists'] === true && d['landedAfterTarget'] !== true)
        return CAUSES.focusNotMoved;
      return undefined;
    case 'keyboard/focus-not-visible':
      // An item an arrow key moved to inside a widget (#192).
      if (d['composite'] === 'roving') return CAUSES.rovingFocusUnmarked;
      if (d['composite'] === 'activedescendant') return CAUSES.activeDescendantUnmarked;
      // Only a skip link that is hidden while it has focus: other invisible focus has its own fixes.
      return typeof d['hidden'] === 'string' &&
        (finding.target.role === undefined || finding.target.role === 'link') &&
        looksLikeSkipLink(finding.target.name)
        ? CAUSES.hiddenOnFocus
        : undefined;
    case 'keyboard/skip-link-missing': {
      const followed = d['skipLinksFollowed'];
      if (Array.isArray(followed) && followed.length > 0) return CAUSES.landsBeforeBlock;
      if (d['hasMainLandmark'] === true && d['hasMainLandmarkAfterBlock'] === false)
        return CAUSES.mainWrapsBlock;
      return undefined;
    }
    case 'keyboard/skip-link-late':
      return CAUSES.skipLinkLate;
    case 'keyboard/focus-order-backward':
      return orderCause(d['cause']);
    default:
      return undefined;
  }
}
