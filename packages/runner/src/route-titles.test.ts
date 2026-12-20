import type { Engine, PageContext } from '@clear-a11y/browser';
import {
  createRouteTitleCheck,
  MAX_ROUTE_LINKS,
  routeCandidates,
  routeStepBudgetMs,
  routeTitleCheckEnabled,
  routeTitleFinding,
  type RouteTitleDeps,
} from './route-titles.js';

const desktop = { name: 'desktop', width: 1280, height: 800 };
const mobile = { name: 'mobile', width: 390, height: 844 };

const ctxIn = (state = 'default', viewport = desktop): PageContext =>
  ({
    url: 'https://shop.test/orders',
    state,
    viewport,
    config: { timeoutMs: 120_000, viewports: [desktop, mobile] },
  }) as unknown as PageContext;

const before = { url: 'https://shop.test/orders', title: 'Orders – Shop', heading: 'Orders' };
const stale = { url: 'https://shop.test/settings', title: 'Orders – Shop', heading: 'Settings' };

const deps = (seen: Awaited<ReturnType<RouteTitleDeps['follow']>>): RouteTitleDeps => ({
  precheck: vi.fn(async () => true),
  follow: vi.fn(async () => seen),
});

describe('routeCandidates', () => {
  it('keeps links to other routes, once each, up to the limit', () => {
    const links = [
      { index: 0, href: 'https://shop.test/orders' },
      { index: 1, href: 'https://shop.test/orders?page=2' },
      { index: 2, href: 'https://shop.test/orders#list' },
      { index: 3, href: 'https://shop.test/settings' },
      { index: 4, href: 'https://shop.test/settings' },
      { index: 5, href: 'https://shop.test/#/addresses' },
      ...Array.from({ length: 10 }, (_, i) => ({ index: 6 + i, href: `https://shop.test/p${i}` })),
    ];
    const out = routeCandidates('https://shop.test/orders', links);
    expect(out).toHaveLength(MAX_ROUTE_LINKS);
    expect(out.slice(0, 2).map((l) => l.index)).toEqual([3, 5]);
  });
});

describe('createRouteTitleCheck', () => {
  it('reports a route change that kept the title, as engine-at', async () => {
    const d = deps({ before, after: stale, link: 'https://shop.test/settings' });
    const step = createRouteTitleCheck(d);
    expect(step.name).toBe('engine-at');
    expect(step.mutatesPage).toBe(true);
    const ctx = ctxIn();
    const [f, ...rest] = await step.run(ctx);
    expect(rest).toEqual([]);
    expect(d.follow).toHaveBeenCalledWith(ctx, 10_000);
    expect(f?.ruleId).toBe('at/page-title-route-unchanged');
    expect(f?.tier).toBe('likely');
    expect(f?.page).toEqual({
      url: 'https://shop.test/orders',
      state: 'default',
      viewport: 'desktop',
    });
    expect(f?.evidence.data).toMatchObject({
      title: 'Orders – Shop',
      from: before.url,
      to: stale.url,
      headingBefore: 'Orders',
      headingAfter: 'Settings',
    });
  });

  it('reports nothing when the title followed the route or no link was a client-side route', async () => {
    const followed = { ...stale, title: 'Settings – Shop' };
    expect(
      await createRouteTitleCheck(deps({ before, after: followed, link: 'x' })).run(ctxIn()),
    ).toEqual([]);
    expect(await createRouteTitleCheck(deps(undefined)).run(ctxIn())).toEqual([]);
  });

  it('runs in the default state of the first viewport only', async () => {
    const d = deps({ before, after: stale, link: 'x' });
    const step = createRouteTitleCheck(d);
    expect(await step.worthRunning(ctxIn('menu:open#nav'))).toBe(false);
    expect(await step.worthRunning(ctxIn('default', mobile))).toBe(false);
    expect(await step.run(ctxIn('default', mobile))).toEqual([]);
    expect(d.precheck).not.toHaveBeenCalled();
    expect(await step.worthRunning(ctxIn())).toBe(true);
  });
});

describe('routeTitleFinding', () => {
  it('suggests a title from the new heading', () => {
    const f = routeTitleFinding(ctxIn(), before, stale, 'https://shop.test/settings');
    expect(f.message).toContain('/settings');
    expect(f.message).toContain('"Orders – Shop"');
    expect(f.fix).toContain('"Settings"');
    expect(f.target.selector).toBe('title');
  });
});

describe('routeStepBudgetMs and routeTitleCheckEnabled', () => {
  it('uses a quarter of the page time limit, at most 10 s', () => {
    expect(routeStepBudgetMs(20_000)).toBe(5_000);
    expect(routeStepBudgetMs(120_000)).toBe(10_000);
  });

  it('needs engine-at in the scan', () => {
    const engine = (name: string) => ({ name, run: async () => [] }) as unknown as Engine;
    expect(routeTitleCheckEnabled([engine('engine-static'), engine('engine-at')])).toBe(true);
    expect(routeTitleCheckEnabled([engine('engine-static')])).toBe(false);
  });
});
