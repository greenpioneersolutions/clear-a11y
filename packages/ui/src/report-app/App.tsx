import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { CommandPalette } from '../components/CommandPalette.js';
import { detachAllForPrint, Mount, reattachAfterPrint } from '../components/Mount.js';
import { groupKey } from '../findings/group.js';
import type { GroupBy, ReportAppData, Tier } from '../types.js';
import { FindingsView } from './FindingsView.js';
import { FocusPathsView, ReadingOrderView } from './FocusPathsView.js';
import { formatRoute, parseRoute, regroupRoute, type Route } from './route.js';
import { isSearchShortcut } from './shortcut.js';
import { SideNav, type NavItem } from './SideNav.js';
import { loadGroup, saveGroup } from './storage.js';

export interface Sections {
  summary?: Element;
  pages?: Element;
  review?: Element;
  sinceLast?: Element;
  flows?: Element;
}

export interface AppProps {
  data: ReportAppData;
  sections: Sections;
  articles: ReadonlyMap<number, Element>;
}

/** A fragment that names an element (not a view) opens the view that shows it. */
function resolve(route: Route): Route {
  if (route.view !== 'anchor' || !route.anchor) return route;
  const el = document.getElementById(route.anchor);
  if (!el) return { view: 'summary' };
  const article = el.closest('article.finding');
  if (article) return { view: 'findings', n: Number(article.id.slice('finding-'.length)) };
  if (el.closest('#review-queue')) return { view: 'review', anchor: route.anchor };
  if (el.closest('#pages')) return { view: 'pages', anchor: route.anchor };
  if (el.closest('#since-last')) return { view: 'since-last', anchor: route.anchor };
  if (el.closest('#flows')) return { view: 'flows', anchor: route.anchor };
  return { view: 'summary', anchor: route.anchor };
}

const HEADING: Partial<Record<Route['view'], string>> = {
  summary: 'summary-h',
  pages: 'pages-h',
  review: 'review-queue-h',
  'since-last': 'since-last-h',
  flows: 'flows-h',
  'focus-paths': 'ca-fp-h',
  'reading-order': 'ca-ro-h',
};

function focusTarget(route: Route): HTMLElement | null {
  const byId = (id: string) => document.getElementById(id);
  if (route.anchor) {
    const el = byId(route.anchor);
    if (el && !el.closest('.ca-store')) return el;
  }
  if (route.view === 'findings') return byId('ca-detail-h') ?? byId('ca-findings-h');
  const id = HEADING[route.view];
  return id ? byId(id) : null;
}

function moveFocus(el: HTMLElement): void {
  if (!el.matches('a[href], button, input, select, textarea, [tabindex]'))
    el.setAttribute('tabindex', '-1');
  el.focus();
}

export function App({ data, sections, articles }: AppProps) {
  const [route, setRoute] = useState<Route>(() => resolve(parseRoute(location.hash)));
  const [savedGroup, setSavedGroup] = useState<GroupBy>(loadGroup);
  const [tier, setTier] = useState<Tier | 'all'>(() => parseRoute(location.hash).tier ?? 'all');
  // Like a browser with fragments: move focus on first load only when the URL points somewhere.
  const skipFocus = useRef(location.hash.length <= 1 || location.hash === '#main');
  const [palette, setPalette] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const closePalette = useCallback((picked: boolean) => {
    setPalette(false);
    if (!picked) opener.current?.focus();
  }, []);

  // A layout effect, so the shortcut works as soon as the app is on screen (a passive effect
  // waits for the next frame, and a press before then would be lost).
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isSearchShortcut(e)) return;
      e.preventDefault();
      if (document.querySelector('dialog.ca-palette[open]')) return;
      opener.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setPalette(true);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent);

  const show = useCallback(
    (next: Route) => {
      // Search covers every tier, so a result outside the tier filter clears the filter.
      if (next.tier) setTier(next.tier);
      else if (next.n !== undefined) {
        const target = data.findings[next.n - 1]?.tier;
        setTier((t) => (t !== 'all' && target && target !== t ? 'all' : t));
      } else if (next.key !== undefined) {
        const by = next.group ?? 'problem';
        setTier((t) =>
          t !== 'all' && !data.findings.some((f) => f.tier === t && groupKey(f, by) === next.key)
            ? 'all'
            : t,
        );
      }
      setRoute(next);
    },
    [data],
  );

  /** Navigate. `focus: false` keeps focus where it is (steppers, the Group switch). */
  const go = useCallback(
    (href: string, focus = true) => {
      skipFocus.current = !focus;
      if (location.hash === href) show(resolve(parseRoute(href)));
      else location.hash = href;
    },
    [show],
  );

  useEffect(() => {
    const onHash = () => {
      if (location.hash !== '#main') show(resolve(parseRoute(location.hash)));
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [show]);

  // The skip link would replace the app's route in the URL with `#main`, so a reload or a copied
  // link would open Summary. While the app runs, it moves focus without touching the URL.
  // Clicks with a modifier (open in a new tab or window) keep the browser's behaviour.
  useEffect(() => {
    const links = [...document.querySelectorAll<HTMLAnchorElement>('a[href="#main"]')];
    const onSkip = (e: MouseEvent) => {
      const main = document.getElementById('main');
      if (!main || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      main.focus();
    };
    for (const link of links) link.addEventListener('click', onSkip);
    return () => {
      for (const link of links) link.removeEventListener('click', onSkip);
    };
  }, []);

  useEffect(() => {
    window.addEventListener('beforeprint', detachAllForPrint);
    window.addEventListener('afterprint', reattachAfterPrint);
    return () => {
      window.removeEventListener('beforeprint', detachAllForPrint);
      window.removeEventListener('afterprint', reattachAfterPrint);
    };
  }, []);

  // Runs after children's layout effects, so borrowed nodes are already in place.
  useLayoutEffect(() => {
    if (skipFocus.current) {
      skipFocus.current = false;
      return;
    }
    const target = focusTarget(route);
    if (!target) return;
    moveFocus(target);
    // When the URL's fragment names an element that can't take focus (`#finding-3`), the browser
    // clears focus after DOMContentLoaded, so after this first render. Put it back on load, unless
    // focus has gone somewhere else.
    if (document.readyState !== 'complete') {
      window.addEventListener(
        'load',
        () => {
          const active = document.activeElement;
          if ((!active || active === document.body) && target.isConnected) moveFocus(target);
        },
        { once: true },
      );
    }
  }, [route]);

  const group: GroupBy = route.view === 'findings' && route.group ? route.group : savedGroup;
  const chooseGroup = useCallback(
    (g: GroupBy) => {
      saveGroup(g);
      setSavedGroup(g);
      // A finding that is open stays open; only the list regroups (WCAG 3.2.2).
      go(formatRoute(regroupRoute(route, data.findings, group, g, tier)), false);
    },
    [go, route, data, group, tier],
  );

  const questions = data.findings.filter((f) => f.question).length;
  const withPaths = data.findings.filter((f) => f.focusPath);
  const withOrders = data.findings.filter((f) => f.readingOrder);
  const items: NavItem[] = [
    ...(sections.summary ? [{ id: 'summary', label: 'Summary', href: '#summary' }] : []),
    { id: 'findings', label: `Findings (${data.findings.length})`, href: '#findings' },
    { id: 'wcag', label: 'WCAG', href: '#wcag' },
    ...(sections.pages
      ? [{ id: 'pages', label: `Pages (${data.pageViews})`, href: '#pages' }]
      : []),
    ...(sections.review
      ? [{ id: 'review', label: `Review (${questions})`, href: '#review-queue' }]
      : []),
    ...(withPaths.length
      ? [{ id: 'focus-paths', label: `Focus paths (${withPaths.length})`, href: '#focus-paths' }]
      : []),
    ...(withOrders.length
      ? [
          {
            id: 'reading-order',
            label: `Reading order (${withOrders.length})`,
            href: '#reading-order',
          },
        ]
      : []),
    ...(sections.flows
      ? [{ id: 'flows', label: `Flows (${data.flows ?? 0})`, href: '#flows' }]
      : []),
    ...(sections.sinceLast
      ? [{ id: 'since-last', label: 'Since your last report', href: '#since-last' }]
      : []),
  ];
  // The route's own group, not the saved one: "Findings" is current when it was activated, even
  // when the saved grouping is WCAG.
  const current =
    route.view === 'findings' ? (route.group === 'wcag' ? 'wcag' : 'findings') : route.view;

  const hosted = (node: Element | undefined) =>
    node ? <Mount node={node} /> : <p>This section is not in this report.</p>;
  let view;
  switch (route.view) {
    case 'findings':
      view = (
        <FindingsView
          data={data}
          articles={articles}
          route={route}
          group={group}
          tier={tier}
          onGroup={chooseGroup}
          onTier={setTier}
          go={go}
        />
      );
      break;
    case 'focus-paths':
      view = <FocusPathsView findings={withPaths} />;
      break;
    case 'reading-order':
      view = <ReadingOrderView findings={withOrders} />;
      break;
    case 'pages':
      view = hosted(sections.pages);
      break;
    case 'review':
      view = hosted(sections.review);
      break;
    case 'since-last':
      view = hosted(sections.sinceLast);
      break;
    case 'flows':
      view = hosted(sections.flows);
      break;
    default:
      view = hosted(sections.summary);
  }

  return (
    <div class="ca-root">
      <div class="ca-bar">
        <button
          type="button"
          class="ca-search-btn"
          aria-keyshortcuts="Meta+K Control+K"
          onClick={(e) => {
            opener.current = e.currentTarget as HTMLElement;
            setPalette(true);
          }}
        >
          Search the report <kbd>{isMac ? '⌘K' : 'Ctrl K'}</kbd>
        </button>
      </div>
      <div class="ca-app">
        <SideNav items={items} current={current} />
        <div class="ca-view">{view}</div>
      </div>
      <CommandPalette index={data.search} open={palette} onPick={go} onClose={closePalette} />
    </div>
  );
}
