import type { Engine, PageContext } from '@clear-a11y/browser';
import { createFinding } from '@clear-a11y/core';
import type { HoverLinkMenu } from '@clear-a11y/engine-keyboard';
import {
  createHoverLinkCheck,
  HOVER_LINK_RULE_ID,
  hoverLinkCheckEnabled,
  type HoverLinkCheckDeps,
} from './hover-links.js';

const menu: HoverLinkMenu = {
  trigger: '#nav-services',
  triggerName: 'Services',
  links: [{ selector: '#sub-web', name: 'Web design', href: 'https://a.test/web' }],
};

const ctxIn = (state: string, reportIncomplete = vi.fn()): PageContext =>
  ({
    url: 'https://a.test/',
    state,
    viewport: { name: 'desktop', width: 1280, height: 800 },
    reportIncomplete,
  }) as unknown as PageContext;

const finding = (ctx: PageContext) =>
  createFinding({
    ruleId: HOVER_LINK_RULE_ID,
    wcag: ['2.1.1'],
    tier: 'likely',
    confidence: 0.8,
    engine: 'engine-keyboard',
    page: { url: ctx.url, state: ctx.state },
    target: { selector: '#nav-services' },
    message: 'test',
  });

describe('createHoverLinkCheck', () => {
  it('hands the links engine-states saw on hover to engine-keyboard', async () => {
    const deps: HoverLinkCheckDeps = {
      discover: vi.fn(async () => ({ menus: [menu], cut: false })),
      check: vi.fn(async (ctx: PageContext) => [finding(ctx)]),
    };
    const step = createHoverLinkCheck(deps);
    const ctx = ctxIn('default');
    const findings = await step.run(ctx);
    expect(step.name).toBe('engine-keyboard');
    expect(step.mutatesPage).toBe(true);
    expect(deps.check).toHaveBeenCalledWith(ctx, [menu]);
    expect(findings.map((f) => f.ruleId)).toEqual([HOVER_LINK_RULE_ID]);
  });

  it('skips the keyboard half when hovering showed no links', async () => {
    const deps: HoverLinkCheckDeps = {
      discover: async () => ({ menus: [], cut: false }),
      check: vi.fn(async () => []),
    };
    expect(await createHoverLinkCheck(deps).run(ctxIn('default'))).toEqual([]);
    expect(deps.check).not.toHaveBeenCalled();
  });

  it('runs in the default state only', async () => {
    const deps: HoverLinkCheckDeps = {
      discover: vi.fn(async () => ({ menus: [menu], cut: false })),
      check: vi.fn(async () => []),
    };
    expect(await createHoverLinkCheck(deps).run(ctxIn('menu:open#nav'))).toEqual([]);
    expect(deps.discover).not.toHaveBeenCalled();
  });

  it('reports this rule incomplete when hovering ran out of time (ADR 0026)', async () => {
    const report = vi.fn();
    const deps: HoverLinkCheckDeps = {
      discover: async () => ({ menus: [], cut: true }),
      check: async () => [],
    };
    await createHoverLinkCheck(deps).run(ctxIn('default', report));
    expect(report).toHaveBeenCalledWith('time-budget', { ruleId: HOVER_LINK_RULE_ID });
  });
});

describe('hoverLinkCheckEnabled', () => {
  const engine = (name: string): Engine => ({ name, run: async () => [] });

  it('needs both the states and the keyboard engine', () => {
    const both = [engine('engine-keyboard'), engine('engine-states')];
    expect(hoverLinkCheckEnabled(both, true)).toBe(true);
    expect(hoverLinkCheckEnabled(both, false)).toBe(false);
    expect(hoverLinkCheckEnabled([engine('engine-keyboard')], true)).toBe(false);
    expect(hoverLinkCheckEnabled([engine('engine-states')], true)).toBe(false);
  });
});
