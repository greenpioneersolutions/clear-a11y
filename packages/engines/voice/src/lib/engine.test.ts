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

  it('gives the role and name of each control the command reaches instead, beside the selectors', async () => {
    const offers = {
      selector: '#offers',
      role: 'checkbox',
      name: 'Marketing consent',
      visibleLabel: 'Email me offers',
      labelSource: 'label' as const,
      tag: 'input',
    };
    const news = {
      selector: '#news',
      role: 'link',
      name: 'Email me offers and news',
      visibleLabel: 'Email me offers and news',
      labelSource: 'content' as const,
      tag: 'a',
    };
    collect.mockResolvedValueOnce({ controls: [offers, news], clickables: [], truncated: false });
    const { ctx } = setup();
    const [f] = await createVoiceEngine().run(ctx);
    expect(f?.ruleId).toBe('voice/no-match');
    expect(f?.target.selector).toBe('#offers');
    expect(f?.evidence.data).toMatchObject({
      reaches: ['#news'],
      reachedControls: [{ selector: '#news', role: 'link', name: 'Email me offers and news' }],
    });
  });

  it('gives empty reached lists when nothing answers to the command', async () => {
    const offers = {
      selector: '#offers',
      role: 'checkbox',
      name: 'Marketing consent',
      visibleLabel: 'Email me offers',
      labelSource: 'label' as const,
      tag: 'input',
    };
    collect.mockResolvedValueOnce({ controls: [offers], clickables: [], truncated: false });
    const { ctx } = setup();
    const [f] = await createVoiceEngine().run(ctx);
    expect(f?.evidence.data).toMatchObject({ reaches: [], reachedControls: [] });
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

  it('says when the label is text nothing connects to the field, and how sure it is (#205)', async () => {
    const gift = {
      selector: '#gift',
      role: 'textbox',
      name: 'Message',
      visibleLabel: 'Gift message',
      labelSource: 'nearby' as const,
      labelAmbiguous: false,
      tag: 'textarea',
    };
    collect.mockResolvedValueOnce({ controls: [gift], clickables: [], truncated: false });
    const { ctx } = setup();
    const [f] = await createVoiceEngine().run(ctx);
    expect(f?.tier).toBe('likely');
    expect(f?.message).toContain('nothing connects it');
    expect(f?.fix).toContain('<label for=');
    expect(f?.question).toBeUndefined();
    expect(f?.evidence.data).toMatchObject({ labelSource: 'nearby', labelAmbiguous: false });
  });

  it('asks a person when the label may not be the label: ambiguous nearby text or a placeholder', async () => {
    const near = {
      selector: '#gift',
      role: 'textbox',
      name: 'Message',
      visibleLabel: 'Gift message',
      labelSource: 'nearby' as const,
      labelAmbiguous: true,
      tag: 'textarea',
    };
    const placeholder = {
      selector: '#q',
      role: 'searchbox',
      name: 'Query',
      visibleLabel: 'Search recipes',
      labelSource: 'placeholder' as const,
      tag: 'input',
    };
    collect.mockResolvedValueOnce({
      controls: [near, placeholder],
      clickables: [],
      truncated: false,
    });
    const { ctx } = setup();
    const found = await createVoiceEngine().run(ctx);
    expect(found.map((f) => [f.target.selector, f.tier])).toEqual([
      ['#gift', 'needs-review'],
      ['#q', 'needs-review'],
    ]);
    for (const f of found) expect(f.question).toMatch(/\?$/);
    expect(found[1]?.message).toContain('placeholder');
  });
});
