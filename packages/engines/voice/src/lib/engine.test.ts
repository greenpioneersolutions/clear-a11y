import type { PageContext } from '@clear-a11y/browser';
import type { IncompletePageReason } from '@clear-a11y/core';
import { collectVoiceView } from './collect.js';
import { CONTROL_RULE_IDS, createVoiceEngine, ENGINE_NAME } from './engine.js';

vi.mock('./collect.js', () => ({ collectVoiceView: vi.fn() }));
const collect = vi.mocked(collectVoiceView);

function setup() {
  const reports: { reason: IncompletePageReason; ruleId?: string }[] = [];
  // Only the fields the engine reads; a full PageContext needs a browser.
  const ctx = {
    url: 'http://x/',
    state: 'default',
    viewport: { name: 'desktop', width: 1280, height: 800 },
    page: {},
    config: {},
    reportIncomplete: (reason: IncompletePageReason, options?: { ruleId?: string }) =>
      reports.push({ reason, ...options }),
  } as unknown as PageContext;
  return { ctx, reports };
}

describe('createVoiceEngine', () => {
  it('exposes the engine name', () => {
    expect(createVoiceEngine().name).toBe(ENGINE_NAME);
  });

  it('reports cap for each control rule when maxControls stopped the collection', async () => {
    collect.mockResolvedValueOnce({ controls: [], clickables: [], truncated: true });
    const { ctx, reports } = setup();
    await createVoiceEngine().run(ctx);
    expect(CONTROL_RULE_IDS).toEqual([
      'voice/no-match',
      'voice/ambiguous-name',
      'voice/no-visible-label',
    ]);
    expect(reports).toEqual(CONTROL_RULE_IDS.map((ruleId) => ({ reason: 'cap', ruleId })));
  });

  it('reports nothing when the collection was complete', async () => {
    collect.mockResolvedValueOnce({ controls: [], clickables: [], truncated: false });
    const { ctx, reports } = setup();
    await createVoiceEngine().run(ctx);
    expect(reports).toEqual([]);
  });

  it('suggests a name that starts with the visible label, and gives the command it tested', async () => {
    const search = {
      selector: '#search',
      role: 'button',
      name: 'Find products',
      visibleLabel: 'Search',
      labelSource: 'content' as const,
      tag: 'button',
    };
    collect.mockResolvedValueOnce({ controls: [search], clickables: [], truncated: false });
    const { ctx } = setup();
    const [f] = await createVoiceEngine().run(ctx);
    expect(f?.ruleId).toBe('voice/no-match');
    expect(f?.fix).toContain('Suggested name: "Search products"');
    expect(f?.evidence.announcement).toBe('click Search');
    expect(f?.evidence.data).toMatchObject({ suggestedName: 'Search products' });
  });

  it('tags icon-only controls with 2.4.6, not 2.5.3', async () => {
    const ruler = {
      selector: '#size-guide',
      role: 'button',
      name: 'Size guide',
      visibleLabel: '',
      labelSource: 'none' as const,
      tag: 'button',
    };
    collect.mockResolvedValueOnce({ controls: [ruler], clickables: [], truncated: false });
    const { ctx } = setup();
    const [f] = await createVoiceEngine().run(ctx);
    expect(f?.ruleId).toBe('voice/no-visible-label');
    expect(f?.wcag).toEqual(['2.4.6']);
  });
});
