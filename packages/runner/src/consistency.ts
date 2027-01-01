import type { Engine } from '@clear-a11y/browser';
import { createFinding, type Finding, type RuleMeta } from '@clear-a11y/core';
import { ENGINE_NAME as AT_ENGINE } from '@clear-a11y/engine-at';
import { documentKey } from './link-destinations.js';
import { namesHelp, pathNamesHelp } from './help-words.js';
import type { PageWayMarkers } from './multiple-ways.js';
import { pageKey, quote, RUNNER_ENGINE, shortPath } from './page-titles.js';
import { phoneNumbersIn } from './phone-numbers.js';

/**
 * Checks that compare the pages of one scan (#119 part A): 3.2.3 Consistent Navigation, 3.2.4
 * Consistent Identification and 3.2.6 Consistent Help. All three are about the same things
 * appearing the same way on every page of a set, so one page view can't judge them. The runner
 * reads each page once (default state, first viewport; `readConsistencyView` in
 * consistency-page.ts) and, after the last page, compares the pages of each site (origin):
 *
 * - **3.2.3** (`at/navigation-order-inconsistent`, `likely`): a navigation landmark repeated on
 *   several pages (at least `MIN_SHARED_LINKS` links in common) lists the links it shares in a
 *   different relative order on some pages. Extra or missing links are allowed, as the
 *   Understanding doc says.
 * - **3.2.4** (`at/identification-inconsistent`, `likely`): a link to the same destination in the
 *   page's repeated parts (outside `<main>`) has names with no word in common across pages
 *   ("Basket" here, "Your bag" there). (`at/icon-name-inconsistent`, `needs-review`): the same
 *   icon on controls named differently, when nothing else says they do the same thing.
 *   (`at/repeated-control-unnamed`, `needs-review`): a link or button repeated on several pages
 *   with no accessible name on any of them, so nothing identifies it (W3C BAD's image menu).
 * - **3.2.6** (`at/help-order-inconsistent`, `likely`): a help mechanism (help, contact, support,
 *   FAQ or chat links in the page's language or English (help-words.ts), phone and email links,
 *   and phone numbers shown as text (phone-numbers.ts)) on several pages is before the main
 *   content on some and after it on others, or the help mechanisms are in a different order.
 *
 * Where pages disagree, the pages are grouped by what they agree on and the largest group is the
 * reference (on a tie, the group of the earliest page): findings go on the other pages. None of
 * these is ever a `violation`: whether two controls have the same function, and whether a
 * different order was a choice the user made, needs a person (Understanding 3.2.3, 3.2.4, 3.2.6).
 * The rule ids are under `at/`, like the runner's other cross-page name checks; the findings name
 * the runner as their engine. They run when engine-at runs.
 */

const UNDERSTANDING_323 = 'https://www.w3.org/WAI/WCAG22/Understanding/consistent-navigation.html';
const UNDERSTANDING_324 =
  'https://www.w3.org/WAI/WCAG22/Understanding/consistent-identification.html';
const UNDERSTANDING_326 = 'https://www.w3.org/WAI/WCAG22/Understanding/consistent-help.html';

export const navigationOrderInconsistentRule: RuleMeta = {
  id: 'at/navigation-order-inconsistent',
  engine: RUNNER_ENGINE,
  wcag: ['3.2.3'],
  tier: 'likely',
  title: 'Navigation repeated across pages lists its links in a different order',
  description:
    'A navigation landmark that repeats on several pages of the scan lists the links it shares with the other pages in a different relative order on this page. People who use a screen reader, magnification or memory to find their way learn where things are in a menu; when the order changes from page to page they have to search again.',
  fix: 'Render the navigation from one shared component or list, so every page gets the links in the same order. Pages may add or leave out links (a section menu, the current page), but the links they share keep their relative order.',
};

export const identificationInconsistentRule: RuleMeta = {
  id: 'at/identification-inconsistent',
  engine: RUNNER_ENGINE,
  wcag: ['3.2.4'],
  tier: 'likely',
  title: 'The same link has different names on different pages',
  description:
    'A link in the parts of the page that repeat across the site (outside the main content) goes to the same place on several pages of the scan, but its accessible name here shares no word with its name on the other pages ("Basket" on one page, "Your bag" on another). Screen reader and voice control users find controls by name, so a control that changes its name looks like a different control.',
  fix: 'Give a control that does the same thing the same name on every page: render it from one shared component, and keep its visible text, `alt` text and `aria-label` the same. Parts that change (a count such as "Basket (2 items)") are fine as long as the words that identify it stay.',
};

export const iconNameInconsistentRule: RuleMeta = {
  id: 'at/icon-name-inconsistent',
  engine: RUNNER_ENGINE,
  wcag: ['3.2.4'],
  tier: 'needs-review',
  title: 'The same icon labels controls with different names',
  description:
    'A link or button that shows only an icon or image uses the same icon on several pages of the scan, but its accessible name here shares no word with its name on the other pages. If the controls do the same thing, they are not identified consistently; if they do different things, the icon may be the problem.',
  fix: 'When the controls do the same thing, give them the same name on every page (the same `alt` text or `aria-label`). When they do different things, give each its own icon and name.',
};

export const repeatedControlUnnamedRule: RuleMeta = {
  id: 'at/repeated-control-unnamed',
  engine: RUNNER_ENGINE,
  wcag: ['3.2.4'],
  tier: 'needs-review',
  title: 'A control repeated across pages has no name on any of them',
  description:
    'A link or button that appears on several pages of the scan (the same destination or the same image) has no accessible name on any of them, so nothing identifies it: screen readers announce only "link" or the file name, and voice control users have nothing to say. W3C calls this a failure of consistent identification: components with the same function that are not identified at all.',
  fix: 'Give the control a name that says what it does, and use the same name on every page: `alt` text on an image link (`<a href="news.html"><img src="nav_news.gif" alt="News"></a>`), visible text, or an `aria-label` on an icon button.',
};

export const helpOrderInconsistentRule: RuleMeta = {
  id: 'at/help-order-inconsistent',
  engine: RUNNER_ENGINE,
  wcag: ['3.2.6'],
  tier: 'likely',
  title: 'Help is in a different place on different pages',
  description:
    'A help mechanism that repeats on several pages of the scan (a help, contact, support, FAQ or chat link, a phone number shown or linked, or an email link) is in a different place relative to the rest of the page here: before the main content on one page and after it on another, or in a different order among the other help mechanisms. People who need help, often people with cognitive disabilities, look for it where they found it before.',
  fix: 'Put help in the same place on every page, from one shared header or footer component, and keep the help mechanisms in the same order (for example contact details, then the contact form, then the FAQ).',
};

/** Rules this module reports (registered through `allRules()`). */
export const consistencyRules: readonly RuleMeta[] = [
  navigationOrderInconsistentRule,
  identificationInconsistentRule,
  iconNameInconsistentRule,
  repeatedControlUnnamedRule,
  helpOrderInconsistentRule,
];

/** Links a navigation must share with another page's navigation before they are compared. */
export const MIN_SHARED_LINKS = 3;
/** Share of the smaller navigation's links that must be shared, so a breadcrumb never matches a menu. */
export const NAV_SHARE = 0.5;
/** Pages of one site compared; later pages are left out (the comparison is quadratic). */
export const MAX_PAGES = 200;
/** Findings of one rule on one page; the rest are left out. */
export const MAX_FINDINGS_PER_PAGE = 10;
/** Characters of a name kept. */
const NAME_CHARS = 200;
/** Items named in a message; the rest are counted. */
const LISTED = 6;
/** Items kept in evidence. */
const EVIDENCE_ITEMS = 50;

/** Where a control is relative to the page's main landmark (`page` when it has none). */
export type Slot = 'before-main' | 'main' | 'after-main' | 'page';

/** A link as the page reader sees it. */
export interface RawLink {
  /** The resolved address (`a.href`). */
  href: string;
  /** A link to a place in the page itself (`#basket`). */
  sameDocument: boolean;
  /**
   * For a same-page link: its target is part of the page's own content (inside `<main>`, or
   * anywhere on a page with no main landmark), as a table of contents or skip link points.
   */
  localTarget: boolean;
}

/** A link or button as the page reader sees it. */
export interface RawControl {
  link?: RawLink;
  /** The image or icon a control that shows no text displays (img, input image, svg use), resolved. */
  icon?: string;
  name: string;
  selector: string;
  /** Outside the main landmark, or (with no main landmark) inside a header, nav, footer or aside. */
  repeatedPart: boolean;
  /** Laid out and not `visibility: hidden`. */
  rendered: boolean;
  slot: Slot;
}

/** A navigation landmark as the page reader sees it. */
export interface RawNav {
  selector: string;
  label: string;
  links: { link: RawLink; name: string }[];
}

/**
 * Text in the page's repeated parts, outside links and buttons, that may hold a phone number (it
 * has seven or more digits), as the page reader sees it.
 */
export interface RawText {
  text: string;
  /** The element the text is in. */
  selector: string;
  slot: Slot;
  /** How many of the read controls come before it in the page, so help keeps its page order. */
  before: number;
}

/** What the page reader returns (consistency-page.ts). */
export interface RawConsistencyView {
  controls: RawControl[];
  navs: RawNav[];
  /** The page's language (`<html lang>`), which picks the help words (help-words.ts). */
  lang?: string;
  /** Text that may hold a phone number, in the page's repeated parts (3.2.6). */
  texts?: RawText[];
  /** Search, process-step marker, title and heading, for the 2.4.5 pass (multiple-ways-page.ts). */
  ways?: PageWayMarkers;
}

/** One link or button, as the pass compares it. */
export interface ConsistencyControl {
  /** Where it goes (`linkKey`); absent for buttons and links the pass can't follow. */
  key?: string;
  icon?: string;
  name: string;
  selector: string;
  repeatedPart: boolean;
  rendered: boolean;
  slot: Slot;
}

/** One navigation landmark: its links by destination, in order, without repeats. */
export interface ConsistencyNav {
  selector: string;
  label: string;
  links: { key: string; name: string }[];
}

/** A phone number shown as text in a page's repeated parts: a help mechanism (3.2.6). */
export interface PhoneMention {
  /** The number as a `tel:` key (`phoneNumbersIn`), the same as a `tel:` link to it. */
  key: string;
  /** The number as written. */
  name: string;
  selector: string;
  slot: Slot;
  /** How many of the page's controls come before it. */
  before: number;
}

/** What the runner read from one page for the consistency pass (default state, first viewport). */
export interface PageConsistencyView {
  url: string;
  viewport: string;
  controls: ConsistencyControl[];
  navs: ConsistencyNav[];
  /** The page's language, lower case (`<html lang>`); absent when it declares none. */
  lang?: string;
  /** Phone numbers shown as text in the page's repeated parts, in page order. */
  phones?: PhoneMention[];
  /** Search, process-step marker, title and heading, for the 2.4.5 pass (`multipleWaysPass`). */
  ways?: PageWayMarkers;
}

/** True when the scan runs engine-at: the consistency checks run with it. */
export function consistencyCheckEnabled(engines: readonly Pick<Engine, 'name'>[]): boolean {
  return engines.some((e) => e.name === AT_ENGINE);
}

const collapse = (s: string) => s.replace(/\s+/g, ' ').trim();
const clipName = (s: string) => collapse(s).slice(0, NAME_CHARS);

/** The fragment of an address, with its "#", or "" when it has none. Pure. */
const fragmentOf = (href: string): string => {
  const i = href.indexOf('#');
  return i < 0 ? '' : href.slice(i);
};

/**
 * What a link points at, for comparing links across pages. A same-page link (`#basket`) is keyed
 * by its fragment, since the same fragment on every page is the same control, unless its target
 * is part of the page's own content (a table of contents or skip link): undefined. `mailto:` and
 * `tel:` links are keyed by the address or number. Other links are keyed by the document they
 * open (`documentKey`) and their fragment. `javascript:`, `data:` and `vbscript:` links, and links
 * to "#", are undefined: they name no destination. Pure.
 */
export function linkKey(link: RawLink): string | undefined {
  const href = link.href.trim();
  if (link.sameDocument) {
    const fragment = fragmentOf(href);
    return fragment.length > 1 && !link.localTarget ? fragment : undefined;
  }
  const scheme = href.slice(0, href.indexOf(':') + 1).toLowerCase();
  if (scheme === 'mailto:') return `mailto:${href.slice(7).split('?')[0]?.toLowerCase() ?? ''}`;
  if (scheme === 'tel:') return `tel:${href.slice(4).replace(/[^\d+]/g, '')}`;
  const doc = documentKey(href);
  if (!doc) return undefined;
  const fragment = fragmentOf(href);
  return fragment.length > 1 ? `${doc}${fragment}` : doc;
}

/** The view the pass compares, from what the page reader returned. Pure. */
export function toConsistencyView(
  url: string,
  viewport: string,
  raw: RawConsistencyView,
): PageConsistencyView {
  const controls = raw.controls.map((c): ConsistencyControl => {
    const key = c.link ? linkKey(c.link) : undefined;
    return {
      ...(key ? { key } : {}),
      ...(c.icon ? { icon: c.icon.slice(0, 300) } : {}),
      name: clipName(c.name),
      selector: c.selector,
      repeatedPart: c.repeatedPart,
      rendered: c.rendered,
      slot: c.slot,
    };
  });
  const navs = raw.navs.map((n): ConsistencyNav => {
    const seen = new Set<string>();
    const links: { key: string; name: string }[] = [];
    for (const { link, name } of n.links) {
      const key = linkKey(link);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      links.push({ key, name: clipName(name) });
    }
    return { selector: n.selector, label: clipName(n.label), links };
  });
  const ways = raw.ways ? clipWays(raw.ways) : undefined;
  const lang = raw.lang?.trim().toLowerCase().slice(0, 35);
  const phones = phoneMentions(raw.texts ?? []);
  return {
    url,
    viewport,
    controls,
    navs,
    ...(lang ? { lang } : {}),
    ...(phones.length ? { phones } : {}),
    ...(ways ? { ways } : {}),
  };
}

/** Phone numbers kept from one page. */
const MAX_PHONES = 20;

/** The phone numbers in the texts the page reader returned, in page order. Pure. */
export function phoneMentions(texts: readonly RawText[]): PhoneMention[] {
  const out: PhoneMention[] = [];
  for (const t of [...texts].sort((a, b) => a.before - b.before)) {
    for (const match of phoneNumbersIn(t.text)) {
      if (out.length >= MAX_PHONES) return out;
      out.push({
        key: match.key,
        name: clipName(match.text),
        selector: t.selector,
        slot: t.slot,
        before: t.before,
      });
    }
  }
  return out;
}

/** The 2.4.5 markers with their text cut to size. Pure. */
function clipWays(raw: PageWayMarkers): PageWayMarkers {
  const cut = (s: string) => clipName(s).slice(0, 120);
  return {
    ...(raw.search ? { search: raw.search.slice(0, 300) } : {}),
    ...(raw.step ? { step: cut(raw.step) } : {}),
    title: cut(raw.title),
    heading: cut(raw.heading),
  };
}

/**
 * The words of a name, for comparing names: lower case, split on anything that isn't a letter or
 * digit, numbers dropped ("Basket (2 items)" and "Basket (0 items)" are one name). Pure.
 */
export function nameWords(name: string): string[] {
  const words = new Set<string>();
  for (const w of name
    .slice(0, NAME_CHARS)
    .normalize('NFKC')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u))
    if (w && !/^\p{N}+$/u.test(w)) words.add(w);
  return [...words];
}

/**
 * Two names that identify the same thing: the words of one are all in the other ("Home" and
 * "Home page", "Cart" and "Cart (2 items)", "Help" and "Help (current page)"). "Basket" and
 * "Your bag" are not. Understanding 3.2.4 asks for consistent, not identical, names. Pure.
 */
export function namesConsistent(a: string, b: string): boolean {
  const wa = nameWords(a);
  const wb = nameWords(b);
  const sb = new Set(wb);
  const sa = new Set(wa);
  return wa.every((w) => sb.has(w)) || wb.every((w) => sa.has(w));
}

/** The pages compared together: one view per page (`pageKey`), grouped by origin, in scan order. */
export function sitesOf(views: readonly PageConsistencyView[]): PageConsistencyView[][] {
  const sites = new Map<string, Map<string, PageConsistencyView>>();
  for (const v of views) {
    let origin: string;
    try {
      origin = new URL(v.url).origin;
    } catch {
      continue;
    }
    const pages = sites.get(origin) ?? new Map<string, PageConsistencyView>();
    sites.set(origin, pages);
    const key = pageKey(v.url);
    if (!pages.has(key) && pages.size < MAX_PAGES) pages.set(key, v);
  }
  return [...sites.values()].map((pages) => [...pages.values()]).filter((p) => p.length > 1);
}

/** A unit the pages are compared by, and which page it is on. */
interface Unit {
  page: PageConsistencyView;
}

/** The reference a unit that disagrees is compared with. */
export interface Outlier<T> {
  unit: T;
  reference: T;
  /** How many units agree with the reference (itself included). */
  agreeing: number;
}

/**
 * Groups units (one per page, in scan order) by `agree` with each group's first unit, and returns
 * the units outside the largest group (on a tie, the group of the earliest unit) that disagree
 * with the largest group's first unit, each with that unit as its reference. `agree` returns undefined when two units have
 * nothing to compare; a unit with nothing to compare with any group is left out. Pure.
 */
export function outliers<T>(
  units: readonly T[],
  agree: (a: T, b: T) => boolean | undefined,
): Outlier<T>[] {
  const groups: T[][] = [];
  for (const unit of units) {
    let compared = false;
    let joined = false;
    for (const group of groups) {
      const verdict = agree(group[0] as T, unit);
      if (verdict === undefined) continue;
      compared = true;
      if (verdict) {
        group.push(unit);
        joined = true;
        break;
      }
    }
    if (!joined && (compared || groups.length === 0)) groups.push([unit]);
  }
  if (groups.length < 2) return [];
  let main = groups[0] as T[];
  for (const g of groups) if (g.length > main.length) main = g;
  const reference = main[0] as T;
  // Only units that disagree with the reference itself: one that has nothing to compare with it
  // (it disagreed with another group) gives no finding.
  return groups
    .filter((g) => g !== main)
    .flat()
    .filter((unit) => agree(reference, unit) === false)
    .map((unit) => ({ unit, reference, agreeing: main.length }));
}

const pageRef = (v: PageConsistencyView) => ({
  url: v.url,
  state: 'default',
  viewport: v.viewport,
});

const listQuoted = (names: readonly string[], max = LISTED): string => {
  const shown = names.slice(0, max).map((n) => quote(n, 40));
  const more = names.length - shown.length;
  return `${shown.join(', ')}${more > 0 ? ` and ${more} more` : ''}`;
};

const describeKey = (key: string): string =>
  key.startsWith('#') || key.startsWith('mailto:') || key.startsWith('tel:') ? key : shortPath(key);

const fileName = (url: string): string => {
  const path = url.startsWith('data:') ? 'an inline image' : (url.split(/[?#]/)[0] ?? url);
  return path.slice(path.lastIndexOf('/') + 1) || path;
};

const capPerPage = (findings: Finding[]): Finding[] => {
  const count = new Map<string, number>();
  return findings.filter((f) => {
    const key = `${f.ruleId}\u0000${pageKey(f.page.url)}`;
    const n = (count.get(key) ?? 0) + 1;
    count.set(key, n);
    return n <= MAX_FINDINGS_PER_PAGE;
  });
};

// 3.2.3 ------------------------------------------------------------------------------------------

/** The links two navigations share, in the order of the first. Pure. */
export function sharedLinks(a: ConsistencyNav, b: ConsistencyNav): string[] {
  const inB = new Set(b.links.map((l) => l.key));
  return a.links.map((l) => l.key).filter((k) => inB.has(k));
}

/** Two navigations of different pages that are one repeated navigation. Pure. */
export function sameNavigation(a: ConsistencyNav, b: ConsistencyNav): boolean {
  const shared = sharedLinks(a, b).length;
  const smaller = Math.min(a.links.length, b.links.length);
  return shared >= MIN_SHARED_LINKS && shared >= NAV_SHARE * smaller;
}

/** True when the links two navigations share are in the same relative order. Pure. */
export function sameRelativeOrder(a: ConsistencyNav, b: ConsistencyNav): boolean {
  const ab = sharedLinks(a, b);
  const ba = sharedLinks(b, a);
  return ab.every((k, i) => k === ba[i]);
}

interface NavUnit extends Unit {
  nav: ConsistencyNav;
}

/**
 * The repeated navigations of a site: navigations of different pages grouped when they share
 * enough links with the group's first one (`sameNavigation`), one per page (the first that
 * matches). Pure.
 */
function navigationFamilies(pages: readonly PageConsistencyView[]): NavUnit[][] {
  const families: NavUnit[][] = [];
  for (const page of pages) {
    const used = new Set<NavUnit[]>();
    for (const nav of page.navs) {
      if (nav.links.length < MIN_SHARED_LINKS) continue;
      const family = families.find(
        (f) => !used.has(f) && f[0] && f[0].page !== page && sameNavigation(f[0].nav, nav),
      );
      if (family) {
        family.push({ page, nav });
        used.add(family);
      } else {
        const created: NavUnit[] = [{ page, nav }];
        families.push(created);
        used.add(created);
      }
    }
  }
  return families.filter((f) => f.length > 1);
}

/** One finding for a navigation in a different order than the reference page's. Pure. */
export function navigationOrderFinding(
  unit: NavUnit,
  reference: NavUnit,
  agreeing: number,
): Finding {
  const nameOf = (nav: ConsistencyNav) =>
    new Map(nav.links.map((l) => [l.key, l.name || describeKey(l.key)]));
  const here = nameOf(unit.nav);
  const there = nameOf(reference.nav);
  const order = sharedLinks(unit.nav, reference.nav).map((k) => here.get(k) ?? k);
  const referenceOrder = sharedLinks(reference.nav, unit.nav).map((k) => there.get(k) ?? k);
  const label = unit.nav.label ? `"${unit.nav.label}" navigation` : 'navigation';
  const pages = agreeing > 1 ? ` and ${agreeing - 1} other page${agreeing > 2 ? 's' : ''}` : '';
  return createFinding({
    ruleId: navigationOrderInconsistentRule.id,
    wcag: navigationOrderInconsistentRule.wcag,
    tier: navigationOrderInconsistentRule.tier,
    confidence: 0.7,
    engine: RUNNER_ENGINE,
    page: pageRef(unit.page),
    target: {
      selector: unit.nav.selector,
      role: 'navigation',
      ...(unit.nav.label ? { name: unit.nav.label } : {}),
    },
    message: `The ${label} repeats on other pages of the scan, but here its links are in a different order: ${listQuoted(order, 10)} here, ${listQuoted(referenceOrder, 10)} on ${shortPath(reference.page.url)}${pages}. People who learned where a link is in the menu have to look for it again (${UNDERSTANDING_323}).`,
    fix: navigationOrderInconsistentRule.fix,
    evidence: {
      data: {
        order: order.slice(0, EVIDENCE_ITEMS),
        referencePage: reference.page.url,
        referenceOrder: referenceOrder.slice(0, EVIDENCE_ITEMS),
        pagesAgreeing: agreeing,
      },
    },
  });
}

/** 3.2.3: navigations repeated across a site in a different relative order. Pure. */
export function navigationOrderFindings(pages: readonly PageConsistencyView[]): Finding[] {
  return navigationFamilies(pages).flatMap((family) =>
    outliers(family, (a, b) =>
      sharedLinks(a.nav, b.nav).length >= MIN_SHARED_LINKS
        ? sameRelativeOrder(a.nav, b.nav)
        : undefined,
    ).map((o) => navigationOrderFinding(o.unit, o.reference, o.agreeing)),
  );
}

// 3.2.4 ------------------------------------------------------------------------------------------

interface NameUnit extends Unit {
  /** The longest of the page's names for the component (they are all consistent). */
  name: string;
  control: ConsistencyControl;
}

/**
 * One unit per page for each component (`idOf`), from the named controls `keep` selects: a page
 * whose names for one component don't agree with each other (a logo and a "Home" link to one
 * address) has no single name for it and is left out. Components on fewer than two pages are
 * left out. Pure.
 */
function nameUnits(
  pages: readonly PageConsistencyView[],
  idOf: (c: ConsistencyControl) => string | undefined,
  keep: (c: ConsistencyControl) => boolean,
): Map<string, NameUnit[]> {
  const byId = new Map<string, NameUnit[]>();
  for (const page of pages) {
    const named = new Map<string, ConsistencyControl[]>();
    for (const c of page.controls) {
      const id = idOf(c);
      if (!id || !keep(c) || !nameWords(c.name).length) continue;
      named.set(id, [...(named.get(id) ?? []), c]);
    }
    for (const [id, controls] of named) {
      const names = controls.map((c) => c.name);
      if (!names.every((a) => names.every((b) => namesConsistent(a, b)))) continue;
      const longest = controls.reduce((x, y) =>
        nameWords(y.name).length > nameWords(x.name).length ? y : x,
      );
      byId.set(id, [
        ...(byId.get(id) ?? []),
        { page, name: longest.name, control: controls[0] as ConsistencyControl },
      ]);
    }
  }
  for (const [id, units] of byId) if (units.length < 2) byId.delete(id);
  return byId;
}

const agreeOnName = (a: NameUnit, b: NameUnit) => namesConsistent(a.name, b.name);

/** One finding for a link named differently from the reference page. Pure. */
export function identificationFinding(
  key: string,
  unit: NameUnit,
  reference: NameUnit,
  agreeing: number,
): Finding {
  const pages = agreeing > 1 ? ` and ${agreeing - 1} other page${agreeing > 2 ? 's' : ''}` : '';
  return createFinding({
    ruleId: identificationInconsistentRule.id,
    wcag: identificationInconsistentRule.wcag,
    tier: identificationInconsistentRule.tier,
    confidence: 0.7,
    engine: RUNNER_ENGINE,
    page: pageRef(unit.page),
    target: { selector: unit.control.selector, role: 'link', name: unit.name },
    message: `This link to ${describeKey(key)} is named ${quote(unit.name, 60)} here, but the link to the same place is named ${quote(reference.name, 60)} on ${shortPath(reference.page.url)}${pages}. A control that does the same thing should be identified the same way on every page (${UNDERSTANDING_324}).`,
    fix: `${identificationInconsistentRule.fix} Here, use one name on every page, for example ${quote(reference.name, 60)}.`,
    evidence: {
      data: {
        destination: key,
        name: unit.name,
        referenceName: reference.name,
        referencePage: reference.page.url,
        pagesAgreeing: agreeing,
      },
    },
  });
}

/** One question for an icon-only control named differently from the reference page. Pure. */
export function iconNameFinding(
  icon: string,
  unit: NameUnit,
  reference: NameUnit,
  agreeing: number,
): Finding {
  const file = fileName(icon);
  return createFinding({
    ruleId: iconNameInconsistentRule.id,
    wcag: iconNameInconsistentRule.wcag,
    tier: iconNameInconsistentRule.tier,
    confidence: 0.5,
    engine: RUNNER_ENGINE,
    page: pageRef(unit.page),
    target: { selector: unit.control.selector, name: unit.name },
    message: `This control shows the same icon (${file}) as a control on ${shortPath(reference.page.url)}, but is named ${quote(unit.name, 60)} here and ${quote(reference.name, 60)} there. If they do the same thing, they are not identified consistently (${UNDERSTANDING_324}).`,
    question: `The icon ${file} labels a control named ${quote(unit.name, 60)} on this page and ${quote(reference.name, 60)} on ${shortPath(reference.page.url)}. Do the two controls do the same thing?`,
    fix: iconNameInconsistentRule.fix,
    evidence: {
      data: {
        icon,
        name: unit.name,
        referenceName: reference.name,
        referencePage: reference.page.url,
        pagesAgreeing: agreeing,
      },
    },
  });
}

/**
 * 3.2.4, names: links to the same place in the repeated parts of pages whose names share no word
 * (`likely`), and icon-only controls with the same icon whose names share no word, when their
 * destination doesn't already tie them (`needs-review`). Pure.
 */
export function identificationFindings(pages: readonly PageConsistencyView[]): Finding[] {
  const out: Finding[] = [];
  const byKey = nameUnits(
    pages,
    (c) => c.key,
    (c) => c.repeatedPart,
  );
  for (const [key, units] of byKey)
    for (const o of outliers(units, agreeOnName))
      out.push(identificationFinding(key, o.unit, o.reference, o.agreeing));
  // Icons only where the destination says nothing: a button, or a link to a place no other page links.
  const byIcon = nameUnits(
    pages,
    (c) => c.icon,
    (c) => c.repeatedPart && (!c.key || !byKey.has(c.key)),
  );
  for (const [icon, units] of byIcon)
    for (const o of outliers(units, agreeOnName))
      out.push(iconNameFinding(icon, o.unit, o.reference, o.agreeing));
  return out;
}

/** A component repeated on several pages with no name on any of them. */
export interface UnnamedComponent {
  /** The image it shows, else where it goes. */
  id: string;
  /** The pages it is on, in scan order. */
  pages: string[];
}

/**
 * 3.2.4, unidentified: links and buttons on at least two pages (by image, else by destination)
 * that have no accessible name wherever they are shown. Controls that aren't rendered are left
 * out. One question per page, listing them. Pure.
 */
export function unnamedFindings(pages: readonly PageConsistencyView[]): Finding[] {
  const idOf = (c: ConsistencyControl) => c.icon ?? c.key;
  const onPages = new Map<string, Set<PageConsistencyView>>();
  const named = new Set<string>();
  for (const page of pages)
    for (const c of page.controls) {
      const id = idOf(c);
      if (!id || !c.rendered) continue;
      if (nameWords(c.name).length) named.add(id);
      else onPages.set(id, (onPages.get(id) ?? new Set()).add(page));
    }
  const repeated = new Map<string, PageConsistencyView[]>();
  for (const [id, on] of onPages) if (!named.has(id) && on.size > 1) repeated.set(id, [...on]);
  if (!repeated.size) return [];
  const out: Finding[] = [];
  for (const page of pages) {
    const seen = new Set<string>();
    const controls = page.controls.filter((c) => {
      const id = idOf(c);
      if (!id || !c.rendered || !repeated.has(id) || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    const [first] = controls;
    if (!first) continue;
    const ids = controls.map((c) => idOf(c) as string);
    const shown = ids.map((id) =>
      id === first.icon || controls.some((c) => c.icon === id) ? fileName(id) : describeKey(id),
    );
    const others = new Set(ids.flatMap((id) => (repeated.get(id) ?? []).filter((p) => p !== page)));
    const n = controls.length;
    const one = n === 1;
    const what = one ? 'A link or button' : `${n} links or buttons`;
    out.push(
      createFinding({
        ruleId: repeatedControlUnnamedRule.id,
        wcag: repeatedControlUnnamedRule.wcag,
        tier: repeatedControlUnnamedRule.tier,
        confidence: 0.6,
        engine: RUNNER_ENGINE,
        page: pageRef(page),
        target: { selector: first.selector },
        message: `${what} on this page also ${one ? 'appears' : 'appear'} on ${others.size} other scanned page${others.size === 1 ? '' : 's'}, with no accessible name on any of them (${listQuoted(shown)}). Screen readers announce only "link" or "button", and voice control users have nothing to say. When components with the same function are not identified at all, W3C counts it as a failure of consistent identification (${UNDERSTANDING_324}).`,
        question: `${what} (${listQuoted(shown)}) ${one ? 'repeats' : 'repeat'} on ${others.size + 1} scanned pages with no accessible name on any of them. Does ${one ? 'it' : 'each of them'} do the same thing on every page it is on?`,
        fix: repeatedControlUnnamedRule.fix,
        evidence: {
          data: {
            components: controls.slice(0, EVIDENCE_ITEMS).map((c, i) => ({
              selector: c.selector,
              ...(c.icon ? { icon: c.icon } : {}),
              ...(c.key ? { destination: c.key } : {}),
              pages: (repeated.get(ids[i] as string) ?? [])
                .slice(0, EVIDENCE_ITEMS)
                .map((p) => p.url),
            })),
          },
        },
      }),
    );
  }
  return out;
}

// 3.2.6 ------------------------------------------------------------------------------------------

/**
 * True when a control is a help mechanism (Understanding 3.2.6: contact details, contact
 * mechanisms, self-help, chat): it is a phone or email link, its name names help in the page's
 * language or English (`namesHelp`) or is a phone number (`phoneNumbersIn`), or its address is a
 * help page (`pathNamesHelp`). `lang` is the page's language; without one, every language's words
 * count. Pure.
 */
export function isHelp(c: Pick<ConsistencyControl, 'key' | 'name'>, lang?: string): boolean {
  if (c.key?.startsWith('tel:') || c.key?.startsWith('mailto:')) return true;
  if (namesHelp(c.name, lang)) return true;
  if (phoneNumbersIn(c.name.slice(0, NAME_CHARS)).length > 0) return true;
  if (!c.key) return false;
  let path = c.key;
  try {
    path = c.key.startsWith('#') ? `/${c.key.slice(1)}` : new URL(c.key).pathname;
  } catch {
    // keep the key as it is
  }
  return pathNamesHelp(path.slice(0, 300), lang);
}

/** One help mechanism on one page. */
export interface HelpItem {
  id: string;
  name: string;
  selector: string;
  slots: Set<Slot>;
  /** How often it is on the page. */
  count: number;
  /** Position of its first occurrence among the page's help mechanisms. */
  index: number;
}

/**
 * The help mechanisms in a page's repeated parts, by id, in page order: help links and buttons,
 * and phone numbers shown as text (keyed like a `tel:` link to the same number, so a number shown
 * on one page and linked on another is one mechanism). Pure.
 */
export function helpItems(page: PageConsistencyView): Map<string, HelpItem> {
  const items = new Map<string, HelpItem>();
  const add = (id: string, name: string, selector: string, slot: Slot) => {
    const item = items.get(id);
    if (item) {
      item.count++;
      item.slots.add(slot);
    } else
      items.set(id, {
        id,
        name: name || describeKey(id),
        selector,
        slots: new Set([slot]),
        count: 1,
        index: items.size,
      });
  };
  const phones = page.phones ?? [];
  let p = 0;
  page.controls.forEach((c, i) => {
    for (; p < phones.length && (phones[p] as PhoneMention).before <= i; p++) {
      const phone = phones[p] as PhoneMention;
      add(phone.key, phone.name, phone.selector, phone.slot);
    }
    if (!c.repeatedPart || !isHelp(c, page.lang)) return;
    add(c.key ?? `control:${nameWords(c.name).join(' ')}`, c.name, c.selector, c.slot);
  });
  for (const phone of phones.slice(p)) add(phone.key, phone.name, phone.selector, phone.slot);
  return items;
}

/** How two pages' help mechanisms differ: the first item that moved, or undefined when they agree. */
export interface HelpDifference {
  id: string;
  kind: 'region' | 'order';
}

/**
 * Compares the help mechanisms two pages share: one that is only before the main content on one
 * page and only after it on the other moved (`region`); mechanisms that are once on each page, in
 * the same part, must keep their relative order (`order`). Undefined when the pages share none.
 * Pure.
 */
export function compareHelp(
  a: ReadonlyMap<string, HelpItem>,
  b: ReadonlyMap<string, HelpItem>,
): HelpDifference | null | undefined {
  const shared = [...a.values()].filter((i) => b.has(i.id));
  if (!shared.length) return undefined;
  for (const item of shared) {
    const other = b.get(item.id) as HelpItem;
    if (![...item.slots].some((s) => other.slots.has(s))) return { id: item.id, kind: 'region' };
  }
  const single = shared.filter((i) => i.count === 1 && (b.get(i.id) as HelpItem).count === 1);
  const slotOf = (i: HelpItem) => [...i.slots][0] as Slot;
  for (const slot of new Set(single.map(slotOf))) {
    const inA = single.filter((i) => slotOf(i) === slot).sort((x, y) => x.index - y.index);
    const inB = [...inA].sort(
      (x, y) => (b.get(x.id) as HelpItem).index - (b.get(y.id) as HelpItem).index,
    );
    const moved = inB.find((i, n) => i !== inA[n]);
    if (moved) return { id: moved.id, kind: 'order' };
  }
  return null;
}

const WHERE: Record<Slot, string> = {
  'before-main': 'before the main content',
  main: 'in the main content',
  'after-main': 'after the main content',
  page: 'on the page',
};

const whereOf = (item: HelpItem) => [...item.slots].map((s) => WHERE[s]).join(' and ');

interface HelpUnit extends Unit {
  items: Map<string, HelpItem>;
}

/** One finding for help in a different place than on the reference page. Pure. */
export function helpOrderFinding(unit: HelpUnit, reference: HelpUnit, agreeing: number): Finding {
  const diff = compareHelp(unit.items, reference.items) as HelpDifference;
  const item = unit.items.get(diff.id) as HelpItem;
  const there = reference.items.get(diff.id) as HelpItem;
  const order = (items: ReadonlyMap<string, HelpItem>) =>
    [...items.values()]
      .filter((i) => unit.items.has(i.id) && reference.items.has(i.id))
      .map((i) => i.name);
  const pages = agreeing > 1 ? ` and ${agreeing - 1} other page${agreeing > 2 ? 's' : ''}` : '';
  const how =
    diff.kind === 'region'
      ? `is ${whereOf(item)} here, but ${whereOf(there)} on ${shortPath(reference.page.url)}${pages}`
      : `is in a different order among the help links here (${listQuoted(order(unit.items))}) than on ${shortPath(reference.page.url)}${pages} (${listQuoted(order(reference.items))})`;
  return createFinding({
    ruleId: helpOrderInconsistentRule.id,
    wcag: helpOrderInconsistentRule.wcag,
    tier: helpOrderInconsistentRule.tier,
    confidence: 0.7,
    engine: RUNNER_ENGINE,
    page: pageRef(unit.page),
    target: { selector: item.selector, name: item.name },
    message: `The help mechanism ${quote(item.name, 60)} ${how}. Help that repeats on several pages should be in the same place relative to the rest of the page, so people find it where they found it before (${UNDERSTANDING_326}).`,
    fix: helpOrderInconsistentRule.fix,
    evidence: {
      data: {
        help: item.name,
        difference: diff.kind,
        where: [...item.slots],
        referenceWhere: [...there.slots],
        order: order(unit.items).slice(0, EVIDENCE_ITEMS),
        referenceOrder: order(reference.items).slice(0, EVIDENCE_ITEMS),
        referencePage: reference.page.url,
        pagesAgreeing: agreeing,
      },
    },
  });
}

/** 3.2.6: help mechanisms repeated across a site in a different place or order. Pure. */
export function helpOrderFindings(pages: readonly PageConsistencyView[]): Finding[] {
  const units: HelpUnit[] = pages
    .map((page) => ({ page, items: helpItems(page) }))
    .filter((u) => u.items.size > 0);
  return outliers(units, (a, b) => {
    const diff = compareHelp(a.items, b.items);
    return diff === undefined ? undefined : diff === null;
  }).map((o) => helpOrderFinding(o.unit, o.reference, o.agreeing));
}

// The pass ---------------------------------------------------------------------------------------

/**
 * The consistency pass after every page of a scan (see the module comment): the findings of all
 * three checks for each site of the scan, added after `findings`, which pass through unchanged.
 * A scan of one page adds nothing. Pure.
 */
export function siteConsistencyPass(
  findings: readonly Finding[],
  views: readonly PageConsistencyView[],
): Finding[] {
  const added = sitesOf(views).flatMap((pages) => [
    ...navigationOrderFindings(pages),
    ...identificationFindings(pages),
    ...unnamedFindings(pages),
    ...helpOrderFindings(pages),
  ]);
  return [...findings, ...capPerPage(added)];
}
