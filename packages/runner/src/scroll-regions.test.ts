import { createFinding, resolveWithPasses, type PassRecord } from '@clear-a11y/core';
import { settleScrollRegions, SCROLL_REGION_RULE } from './scroll-regions.js';

const page = { url: 'http://x/', state: 'default', viewport: 'desktop' };

const axe = (tier: 'violation' | 'needs-review', selector = '#terms') =>
  createFinding({
    ruleId: SCROLL_REGION_RULE,
    wcag: ['2.1.1', '2.1.3'],
    tier,
    confidence: tier === 'violation' ? 0.95 : 0.5,
    engine: 'engine-static',
    page,
    target: { selector },
    message: 'Scrollable region must have keyboard access.',
    ...(tier === 'needs-review' ? { question: 'axe question' } : {}),
  });

const reached = (selector = '#terms', over: Partial<PassRecord> = {}): PassRecord => ({
  ruleId: 'keyboard/scroll-region-reached',
  wcag: ['2.1.1'],
  engine: 'engine-keyboard',
  page,
  selector,
  evidence: { data: { reachedBy: 'browser', tabStop: 3, key: 'ArrowDown', scrolledPx: 40 } },
  ...over,
});

describe('settleScrollRegions', () => {
  it('turns a violation on a box the browser made reachable into a question', () => {
    const { findings } = settleScrollRegions([axe('violation')], [reached()]);
    expect(findings[0]).toMatchObject({
      tier: 'needs-review',
      confidence: 0.5,
      evidence: { data: { keyboard: { reachedBy: 'browser', key: 'ArrowDown' } } },
    });
    expect(findings[0]?.question).toContain('Safari');
    expect(findings[0]?.id).toBe(axe('violation').id);
  });

  it('keeps the violation when the walk never reached the box', () => {
    const f = axe('violation');
    expect(settleScrollRegions([f], [reached('#other')]).findings).toEqual([f]);
    expect(settleScrollRegions([f], []).findings).toEqual([f]);
  });

  it('matches only the same page view and the keyboard engine', () => {
    const f = axe('violation');
    const otherState = reached('#terms', { page: { ...page, state: 'menu:open#x' } });
    const otherEngine = reached('#terms', { engine: 'engine-visual' });
    expect(settleScrollRegions([f], [otherState, otherEngine]).findings[0]?.tier).toBe('violation');
  });

  it('keeps axe’s own question and adds the measurement', () => {
    const { findings } = settleScrollRegions([axe('needs-review')], [reached()]);
    expect(findings[0]).toMatchObject({ tier: 'needs-review', question: 'axe question' });
    expect(findings[0]?.evidence.data).toMatchObject({ keyboard: { scrolledPx: 40 } });
  });

  it('keeps its passes out of resolveWithPasses, so they never drop a finding', () => {
    // A pass for another criterion on the same box: it must stay, and it must not resolve the
    // scroll finding (no shared SC).
    const other: PassRecord = {
      ...reached(),
      ruleId: 'visual/contrast-over-background',
      engine: 'engine-visual',
      wcag: ['1.4.3'],
    };
    const { findings, passes } = settleScrollRegions([axe('violation')], [reached(), other]);
    expect(passes).toEqual([other]);
    // Without the removal, the scroll pass itself would resolve the question it created.
    expect(resolveWithPasses(findings, [reached()]).findings).toHaveLength(0);
    expect(resolveWithPasses(findings, passes).findings).toHaveLength(1);
  });

  it('is idempotent and leaves other rules alone', () => {
    const other = createFinding({
      ruleId: 'keyboard/click-not-focusable',
      wcag: ['2.1.1'],
      tier: 'likely',
      confidence: 0.8,
      engine: 'engine-keyboard',
      page,
      target: { selector: '#terms' },
      message: 'm',
    });
    const once = settleScrollRegions([axe('violation'), other], [reached()]).findings;
    const twice = settleScrollRegions(once, [reached()]).findings;
    expect(twice).toEqual(once);
    expect(twice[1]).toBe(other);
  });
});
