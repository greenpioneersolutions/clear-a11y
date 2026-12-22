import { FindingSchema } from '@clear-a11y/core';
import { RULE_MAP } from '../rule-map.js';
import { toFindings } from '../to-finding.js';
import { ROUTE_TITLE_RULE, routeTitleFix, routeTitleMessage, routeTitleParts } from './message.js';

describe('route-title messages', () => {
  it('round-trips the route, framework and reason', () => {
    const msg = routeTitleMessage('vue-router', '/catalog', 'stored-not-applied');
    expect(msg).toBe(
      'Route "/catalog" (vue-router) has no page title: it sets meta.title, but no router hook or component copies meta.title into document.title.',
    );
    expect(routeTitleParts(msg)).toEqual({
      route: '/catalog',
      framework: 'vue-router',
      reason: 'stored-not-applied',
    });
    expect(routeTitleParts(routeTitleMessage('next-app', '/orders'))).toEqual({
      route: '/orders',
      framework: 'next-app',
      reason: 'none',
    });
  });

  it('round-trips the file-based routers, and an unapplied Nuxt definePageMeta title', () => {
    for (const fw of ['nuxt', 'sveltekit', 'react-router-framework', 'tanstack-router'] as const) {
      expect(routeTitleParts(routeTitleMessage(fw, '/orders'))).toEqual({
        route: '/orders',
        framework: fw,
        reason: 'none',
      });
      expect(routeTitleFix(routeTitleMessage(fw, '/orders'))?.length).toBeGreaterThan(20);
    }
    const stored = routeTitleMessage('nuxt', '/catalog', 'stored-not-applied');
    expect(stored).toContain('definePageMeta');
    expect(routeTitleParts(stored).reason).toBe('stored-not-applied');
    expect(routeTitleFix(stored)).toContain('route.meta.title');
  });

  it('drops quotes from the route so the message stays readable', () => {
    expect(routeTitleParts(routeTitleMessage('angular', 'a"b')).route).toBe('ab');
  });

  it('has a fix for every framework, and a different one for an unapplied meta.title', () => {
    for (const fw of ['next-app', 'next-pages', 'react-router', 'angular', 'vue-router'] as const)
      expect(routeTitleFix(routeTitleMessage(fw, '/x'))?.length).toBeGreaterThan(20);
    expect(routeTitleFix(routeTitleMessage('vue-router', '/x', 'stored-not-applied'))).toContain(
      'router.afterEach',
    );
    expect(routeTitleFix('something else')).toBeUndefined();
  });

  it('parses a long adversarial message quickly', () => {
    const long = `Route "${'"('.repeat(50_000)}`;
    const started = Date.now();
    expect(routeTitleParts(long).framework).toBeUndefined();
    expect(Date.now() - started).toBeLessThan(500);
  });

  it('becomes a needs-review finding with a question, route data and a framework fix', () => {
    const entry = RULE_MAP[ROUTE_TITLE_RULE];
    expect(entry?.wcag).toEqual(['2.4.2']);
    expect(entry?.tier).toBe('needs-review');
    expect(entry?.question).toMatch(/\?$/);
    const [finding] = toFindings([
      {
        file: 'src/router.tsx',
        lintRuleId: ROUTE_TITLE_RULE,
        line: 13,
        column: 3,
        message: routeTitleMessage('react-router', '/cart'),
        component: 'Cart',
        snippet: "{ path: '/cart', element: <Cart /> }",
      },
    ]);
    expect(() => FindingSchema.parse(finding)).not.toThrow();
    expect(finding).toMatchObject({
      ruleId: 'repo/page-title/route-title-missing',
      wcag: ['2.4.2'],
      tier: 'needs-review',
      confidence: 0.5,
      engine: 'repo-eslint',
      source: { file: 'src/router.tsx', line: 13, column: 3, component: 'Cart' },
      evidence: {
        html: "{ path: '/cart', element: <Cart /> }",
        data: { route: '/cart', framework: 'react-router', reason: 'none' },
      },
    });
    expect(finding?.fix).toContain('useMatches');
    expect(finding?.question).toMatch(/\?$/);
  });
});
