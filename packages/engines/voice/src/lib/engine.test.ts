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
});
