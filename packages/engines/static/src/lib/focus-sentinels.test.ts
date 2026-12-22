import { createFinding, type Finding, type Tier } from '@clear-a11y/core';
import {
  focusSentinelSelectors,
  onlySentinels,
  settleFocusSentinels,
  type SentinelRead,
} from './focus-sentinels.js';

const finding = (
  selector: string,
  { tier = 'needs-review' as Tier, ruleId = 'static/aria-hidden-focus' } = {},
): Finding =>
  createFinding({
    ruleId,
    wcag: ['4.1.2'],
    tier,
    confidence: tier === 'violation' ? 0.95 : 0.5,
    engine: 'engine-static',
    page: { url: 'http://127.0.0.1/x.html', state: 'default', viewport: 'desktop' },
    target: { selector },
    message: 'ARIA hidden element must not be focusable or contain focusable elements',
    evidence: { data: { axeRule: ruleId.slice('static/'.length) } },
    ...(tier === 'needs-review' ? { question: 'Does it pass?' } : {}),
  });

const reads = (entries: Array<[string, SentinelRead | null]>) => new Map(entries);

describe('focus-trap sentinels (static/aria-hidden-focus, ACT 6cfa84)', () => {
  it("lists axe's questions, not its violations or other rules", () => {
    expect(
      focusSentinelSelectors([
        finding('#guards'),
        finding('#guards'),
        finding('#hidden-link', { tier: 'violation' }),
        finding('#x', { ruleId: 'static/color-contrast' }),
        finding('my-dialog >>> #guards'),
      ]),
    ).toEqual(['#guards']);
  });

  it('counts a container as sentinels only when every focusable element sent focus on', () => {
    expect(onlySentinels({ focusable: 2, forwarded: 2 })).toBe(true);
    expect(onlySentinels({ focusable: 2, forwarded: 1 })).toBe(false);
    expect(onlySentinels({ focusable: 0, forwarded: 0 })).toBe(false);
    expect(onlySentinels(null)).toBe(false);
    expect(onlySentinels(undefined)).toBe(false);
  });

  it('drops the question about sentinels and keeps the rest', () => {
    const out = settleFocusSentinels(
      [
        finding('#guards'),
        finding('#keeps-focus'),
        finding('#unread'),
        finding('#guards', { tier: 'violation' }),
        finding('#guards', { ruleId: 'static/color-contrast' }),
      ],
      reads([
        ['#guards', { focusable: 1, forwarded: 1 }],
        ['#keeps-focus', { focusable: 1, forwarded: 0 }],
        ['#unread', null],
      ]),
    );
    expect(out.map((f) => [f.ruleId, f.target.selector, f.tier])).toEqual([
      ['static/aria-hidden-focus', '#keeps-focus', 'needs-review'],
      ['static/aria-hidden-focus', '#unread', 'needs-review'],
      ['static/aria-hidden-focus', '#guards', 'violation'],
      ['static/color-contrast', '#guards', 'needs-review'],
    ]);
  });
});
