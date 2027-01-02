import { KNOWLEDGE } from './data.js';
import { NOT_CONFORMANCE, scRefs, type ScRef } from './sc.js';
import type { KnowledgeIndex, PatternCheck, PatternRelationship } from './types.js';

export interface PatternExplanation {
  kind: string;
  title: string;
  /** Roles (or elements) that make Clear A11Y treat an element as this widget. */
  roles: string[];
  /** The ARIA Authoring Practices pattern page. Read it for the full pattern; we only link to it. */
  apg: string;
  /** What Clear A11Y presses and expects (its own keyboard contract, not the APG text). */
  checks: PatternCheck[];
  /**
   * What each relationship attribute of the widget's parts must point at (aria-controls,
   * aria-haspopup, aria-activedescendant), as widgets/widget-relationships checks it. Empty when
   * the widget's parts point at nothing.
   */
  relationships: PatternRelationship[];
  rules: { id: string; title: string; tier: string; docUrl: string }[];
  wcag: ScRef[];
  /** Other patterns worth reading for this name ("menu" -> menubar). */
  related: string[];
  note: string;
}

/** Other names people use for each widget kind. */
const ALIASES: Record<string, string> = {
  tab: 'tabs',
  tablist: 'tabs',
  tabpanel: 'tabs',
  menu: 'menu-button',
  menubutton: 'menu-button',
  'dropdown menu': 'menu-button',
  'menu bar': 'menubar',
  'menu-bar': 'menubar',
  autocomplete: 'combobox',
  'select-only combobox': 'combobox',
  'modal dialog': 'dialog',
  'dialog-modal': 'dialog',
  modal: 'dialog',
  alertdialog: 'dialog',
  'show/hide': 'disclosure',
  'show-hide': 'disclosure',
  'data grid': 'grid',
  datagrid: 'grid',
  'list box': 'listbox',
  'navigation menu': 'nav-menu',
  'nav menu': 'nav-menu',
  'site navigation': 'nav-menu',
  'disclosure navigation': 'nav-menu',
  'dropdown navigation': 'nav-menu',
  'fly-out menu': 'nav-menu',
  'flyout menu': 'nav-menu',
  'mega menu': 'nav-menu',
  'image viewer': 'lightbox',
  'photo viewer': 'lightbox',
  'gallery viewer': 'lightbox',
  'image lightbox': 'lightbox',
  slideshow: 'carousel',
  'image carousel': 'carousel',
  'content slider': 'carousel',
  rotator: 'carousel',
  'cookie banner': 'consent-banner',
  'cookie consent': 'consent-banner',
  'cookie notice': 'consent-banner',
  'cookie wall': 'consent-banner',
  'consent banner': 'consent-banner',
  'consent dialog': 'consent-banner',
  'gdpr banner': 'consent-banner',
  'tree grid': 'treegrid',
  'tree-grid': 'treegrid',
  'tree table': 'treegrid',
  'infinite scroll': 'feed',
  'infinite feed': 'feed',
  'news feed': 'feed',
};

const RELATED: Record<string, string[]> = {
  'menu-button': ['menubar'],
  menubar: ['menu-button', 'nav-menu'],
  'nav-menu': ['disclosure', 'menubar'],
  combobox: ['listbox'],
  listbox: ['combobox'],
  lightbox: ['dialog'],
  dialog: ['lightbox'],
  'consent-banner': ['dialog'],
};

const normalize = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');

/** Widget kinds Clear A11Y has a keyboard contract for. */
export function listPatterns(index: KnowledgeIndex = KNOWLEDGE): { kind: string; title: string }[] {
  return index.patterns.map((p) => ({ kind: p.kind, title: p.title }));
}

/** The keyboard contract for a widget ("tabs", "menu button", "combobox", "modal"...). */
export function ariaPattern(
  name: string,
  index: KnowledgeIndex = KNOWLEDGE,
): PatternExplanation | undefined {
  const q = normalize(name);
  const kind = ALIASES[q] ?? q.replace(/ /g, '-');
  const p = index.patterns.find((x) => x.kind === kind);
  if (!p) return undefined;
  const byId = new Map(index.rules.map((r) => [r.id, r]));
  return {
    kind: p.kind,
    title: p.title,
    roles: p.roles,
    apg: p.apg,
    checks: p.checks,
    relationships: p.relationships,
    rules: p.ruleIds.flatMap((id) => {
      const r = byId.get(id);
      return r ? [{ id, title: r.title, tier: r.tier, docUrl: r.doc.url }] : [];
    }),
    wcag: scRefs(p.wcag),
    related: RELATED[p.kind] ?? [],
    note: NOT_CONFORMANCE,
  };
}
