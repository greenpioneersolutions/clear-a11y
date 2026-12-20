import { createHash } from 'node:crypto';
import type { Engine, Page, PageContext } from '@clear-a11y/browser';
import { createFinding, type Finding } from '@clear-a11y/core';
import { ENGINE_NAME as AT_ENGINE } from '@clear-a11y/engine-at';
import type { CrossEngineStep } from './hover-links.js';
import {
  isStaleRouteTitle,
  pageTitleRouteUnchangedRule,
  quote,
  RUNNER_ENGINE,
  routeChange,
  shortPath,
  type PageTitleView,
  type RouteView,
} from './page-titles.js';

/** Characters of the main content's text hashed into `PageTitleView.contentKey`. */
const CONTENT_CHARS = 2000;
/** Links tried per page before giving up on finding a client-side route. */
export const MAX_ROUTE_LINKS = 5;
/** Longest wait for the address to change after the app took a click, in ms. */
const URL_WAIT_MS = 2_000;
/** Longest wait for the title (and heading) to follow the new route, in ms. */
const SETTLE_MS = 1_500;
const POLL_MS = 100;
/** Longest the route step may take on one page, in ms, whatever `timeoutMs` is. */
export const ROUTE_STEP_MAX_MS = 10_000;

/** The route step's time budget on one page: a quarter of `timeoutMs`, at most 10 s. Pure. */
export const routeStepBudgetMs = (timeoutMs: number): number =>
  Math.min(ROUTE_STEP_MAX_MS, Math.floor(timeoutMs * 0.25));

interface RawView {
  url: string;
  title: string;
  heading?: string;
  text: string;
}

/**
 * Runs in the page: the address, title, main heading (the first visible `<h1>` in `<main>`, else
 * the first visible `<h1>`) and the start of the main content's text.
 */
function readView(maxChars: number): RawView {
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const visible = (el: Element) => el.getClientRects().length > 0;
  const main = document.querySelector('main, [role=main]');
  const pick = (root: ParentNode | null) =>
    root
      ? [...root.querySelectorAll('h1, [role=heading][aria-level="1"]')].find(
          (el) => visible(el) && clean(el.textContent),
        )
      : undefined;
  const h1 = pick(main) ?? pick(document);
  const scope = (main ?? document.body) as HTMLElement | null;
  return {
    url: location.href,
    title: document.title,
    ...(h1 ? { heading: clean(h1.textContent).slice(0, 200) } : {}),
    text: clean(scope?.innerText).slice(0, maxChars),
  };
}

/** Reads a page's title view for the site-level title checks (one per page, default state). */
export async function readTitleView(page: Page, viewport: string): Promise<PageTitleView> {
  const raw = await page.evaluate(readView, CONTENT_CHARS);
  return {
    url: raw.url,
    viewport,
    title: raw.title,
    ...(raw.heading ? { heading: raw.heading } : {}),
    ...(raw.text
      ? { contentKey: createHash('sha256').update(raw.text).digest('hex').slice(0, 16) }
      : {}),
  };
}

/**
 * Runs in the page: the same-origin links a router could take (no `download`, no other target),
 * by their index among `a[href]`, with their resolved address. At most 200.
 */
function listLinks(): { index: number; href: string }[] {
  const out: { index: number; href: string }[] = [];
  const links = document.querySelectorAll<HTMLAnchorElement>('a[href]');
  for (let i = 0; i < links.length && out.length < 200; i++) {
    const a = links[i];
    if (!a || a.hasAttribute('download')) continue;
    const target = (a.getAttribute('target') ?? '').toLowerCase();
    if (target && target !== '_self') continue;
    if (a.origin !== location.origin) continue;
    out.push({ index: i, href: a.href });
  }
  return out;
}

/** The links worth following: those whose address is another route than the page's. Pure. */
export function routeCandidates(
  pageUrl: string,
  links: readonly { index: number; href: string }[],
  max = MAX_ROUTE_LINKS,
): { index: number; href: string }[] {
  const seen = new Set<string>();
  const out: { index: number; href: string }[] = [];
  for (const link of links) {
    if (out.length >= max) break;
    if (seen.has(link.href) || !routeChange(pageUrl, link.href)) continue;
    seen.add(link.href);
    out.push(link);
  }
  return out;
}

interface RouteProbe {
  armed: boolean;
  taken: boolean | null;
  /** The clicked link is a hash route (`#/orders`): let it through, it never loads a document. */
  hashRoute: boolean;
}

/**
 * Runs in the page. Arms a window-level click listener that runs after the page's own handlers:
 * it records whether the page took the click (`defaultPrevented`, as client-side routers do) and
 * cancels any click the page didn't take, so a plain link never loads a new document. Hash-route
 * links are let through: hash routers listen for `hashchange` instead of taking the click. The
 * marker also tells a client-side route change (it survives) from a document load (it is gone).
 */
function armProbe(): void {
  const w = window as unknown as { __clearA11yRouteProbe?: RouteProbe };
  if (w.__clearA11yRouteProbe) return;
  const probe: RouteProbe = { armed: false, taken: null, hashRoute: false };
  w.__clearA11yRouteProbe = probe;
  window.addEventListener('click', (event) => {
    if (!probe.armed) return;
    probe.armed = false;
    probe.taken = event.defaultPrevented;
    if (!event.defaultPrevented && !probe.hashRoute) event.preventDefault();
  });
}

/** Runs in the page: clicks link `index` and says who handled it. */
function clickLink(index: number): 'app' | 'plain' | 'unseen' | 'missing' {
  const w = window as unknown as { __clearA11yRouteProbe?: RouteProbe };
  const probe = w.__clearA11yRouteProbe;
  const link = document.querySelectorAll<HTMLAnchorElement>('a[href]')[index];
  if (!probe || !link) return 'missing';
  const here = new URL(location.href);
  probe.hashRoute =
    link.origin === here.origin &&
    link.pathname === here.pathname &&
    link.search === here.search &&
    link.hash !== here.hash &&
    (link.hash.startsWith('#/') || link.hash.startsWith('#!/'));
  probe.armed = true;
  probe.taken = null;
  link.click();
  probe.armed = false;
  if (probe.taken === null) return 'unseen';
  return probe.taken || probe.hashRoute ? 'app' : 'plain';
}

const probeAlive = (page: Page) =>
  page
    .evaluate(() =>
      Boolean((window as unknown as { __clearA11yRouteProbe?: unknown }).__clearA11yRouteProbe),
    )
    .catch(() => false);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const toRouteView = (raw: RawView): RouteView => ({
  url: raw.url,
  title: raw.title,
  ...(raw.heading ? { heading: raw.heading } : {}),
});

/** The browser half, injectable for tests. */
export interface RouteTitleDeps {
  /** Read-only, on the page the runner already loaded: does it have scripts and a route link? */
  precheck(ctx: PageContext): Promise<boolean>;
  /**
   * Follows the page's route links until one is taken by the page's own script (a client-side
   * route), and returns the view before and after it; undefined when no link was.
   */
  follow(
    ctx: PageContext,
    budgetMs: number,
  ): Promise<{ before: RouteView; after: RouteView; link: string } | undefined>;
}

async function hasRouteLinks(ctx: PageContext): Promise<boolean> {
  const scripts = await ctx.page.evaluate(() => document.scripts.length);
  if (!scripts) return false;
  return routeCandidates(ctx.url, await ctx.page.evaluate(listLinks), 1).length > 0;
}

async function followRoute(
  ctx: PageContext,
  budgetMs: number,
): Promise<{ before: RouteView; after: RouteView; link: string } | undefined> {
  const { page } = ctx;
  const deadline = Date.now() + budgetMs;
  await page.evaluate(armProbe);
  const candidates = routeCandidates(page.url(), await page.evaluate(listLinks));
  for (const link of candidates) {
    if (Date.now() >= deadline) return undefined;
    const before = toRouteView(await page.evaluate(readView, 0));
    const handled = await page.evaluate(clickLink, link.index).catch(() => 'unseen' as const);
    if (handled === 'plain' || handled === 'missing') continue;
    // 'unseen': the page stopped the click before our listener, and may be loading a document.
    if (handled === 'unseen') return undefined;
    // The page's script took the click: wait for the address to change.
    const urlBy = Math.min(deadline, Date.now() + URL_WAIT_MS);
    let url = before.url;
    while (Date.now() < urlBy) {
      url = await page.evaluate(() => location.href).catch(() => '');
      if (!url || url !== before.url) break;
      await sleep(POLL_MS);
    }
    // A document load (the marker is gone) or no route change (a dialog, a filter): stop here,
    // the page is no longer in a state worth probing further.
    if (!url || !routeChange(before.url, url) || !(await probeAlive(page))) return undefined;
    // Give the app time to set the new title and render the new view.
    const settleBy = Math.min(deadline, Date.now() + SETTLE_MS);
    let after = toRouteView(await page.evaluate(readView, 0));
    while (Date.now() < settleBy && !isSettled(before, after)) {
      await sleep(POLL_MS);
      after = toRouteView(await page.evaluate(readView, 0));
    }
    if (!(await probeAlive(page))) return undefined;
    return { before, after, link: link.href };
  }
  return undefined;
}

/** The app gave the new view its own title: nothing left to wait for. */
const isSettled = (before: RouteView, after: RouteView) => before.title !== after.title;

const defaultDeps: RouteTitleDeps = { precheck: hasRouteLinks, follow: followRoute };

/** The finding for a route change that left the title as it was. Pure. */
export function routeTitleFinding(
  ctx: Pick<PageContext, 'url' | 'state' | 'viewport'>,
  before: RouteView,
  after: RouteView,
  link: string,
): Finding {
  const title = quote(before.title);
  return createFinding({
    ruleId: pageTitleRouteUnchangedRule.id,
    wcag: pageTitleRouteUnchangedRule.wcag,
    tier: pageTitleRouteUnchangedRule.tier,
    confidence: 0.8,
    engine: RUNNER_ENGINE,
    page: { url: ctx.url, state: ctx.state, viewport: ctx.viewport.name },
    target: { selector: 'title' },
    message: `Following a link to ${shortPath(after.url)} changed the address and the main heading (from ${quote(before.heading ?? '', 60)} to ${quote(after.heading ?? '', 60)}) without loading a new page, but the title stayed ${title}. The browser tab, history and the title a screen reader announces still name the page you came from.`,
    fix: `${pageTitleRouteUnchangedRule.fix} Here the new view's heading suggests something like "${(after.heading ?? '').trim()}" followed by the site name.`,
    evidence: {
      html: `<title>${before.title.replace(/\s+/g, ' ').trim()}</title>`,
      data: {
        title: before.title,
        from: before.url,
        to: after.url,
        link,
        ...(before.heading ? { headingBefore: before.heading } : {}),
        ...(after.heading ? { headingAfter: after.heading } : {}),
      },
    },
  });
}

/**
 * Stale titles after a client-side route change (2.4.2, #203 item 3). On a fresh load of the
 * page's default state, in the scan's first viewport only (titles don't depend on the viewport),
 * it clicks up to `MAX_ROUTE_LINKS` same-origin links to other routes. A window-level listener
 * cancels every click the page's own script didn't take, so plain links never load a document;
 * the first link the page does take (a client-side router) is followed, and when the address and
 * main heading changed but the title didn't, it reports `at/page-title-route-unchanged`. Only
 * pages with a script and such a link pay for the extra load (`worthRunning`). Its findings,
 * errors and incomplete reports name the runner (`RUNNER_ENGINE`).
 */
export function createRouteTitleCheck(deps: RouteTitleDeps = defaultDeps): CrossEngineStep {
  const firstViewport = (ctx: PageContext) =>
    ctx.viewport.name === (ctx.config.viewports[0]?.name ?? ctx.viewport.name);
  return {
    name: RUNNER_ENGINE,
    mutatesPage: true,
    async worthRunning(ctx) {
      return ctx.state === 'default' && firstViewport(ctx) && deps.precheck(ctx);
    },
    async run(ctx) {
      if (ctx.state !== 'default' || !firstViewport(ctx)) return [];
      const seen = await deps.follow(ctx, routeStepBudgetMs(ctx.config.timeoutMs));
      if (!seen || !isStaleRouteTitle(seen.before, seen.after)) return [];
      return [routeTitleFinding(ctx, seen.before, seen.after, seen.link)];
    },
  };
}

/** The step runs when engine-at is part of the scan. */
export function routeTitleCheckEnabled(engines: readonly Engine[]): boolean {
  return engines.some((e) => e.name === AT_ENGINE);
}
