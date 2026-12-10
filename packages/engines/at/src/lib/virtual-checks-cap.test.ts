import type { PageContext } from '@clear-a11y/browser';
import type { IncompletePageReason } from '@clear-a11y/core';
import { rules } from '../rules/index.js';
import { parseAtConfig } from './config.js';
import type { VirtualReading } from './spoken.js';
import { readWithVirtualScreenReader } from './virtual-reader.js';
import { runVirtualChecks, VIRTUAL_RULE_IDS } from './virtual-checks.js';

vi.mock('./virtual-reader.js', () => ({ readWithVirtualScreenReader: vi.fn() }));
const read = vi.mocked(readWithVirtualScreenReader);

const reading = (truncated: boolean): VirtualReading => ({
  items: [],
  headings: [],
  landmarks: [],
  truncated,
});

function setup() {
  const reports: { reason: IncompletePageReason; ruleId?: string }[] = [];
  // Only the fields runVirtualChecks reads; a full PageContext needs a browser.
  const ctx = {
    url: 'http://x/',
    state: 'default',
    viewport: { name: 'desktop', width: 1280, height: 800 },
    page: {},
    log: { info: () => undefined, warn: () => undefined, debug: () => undefined },
    reportIncomplete: (reason: IncompletePageReason, options?: { ruleId?: string }) =>
      reports.push({ reason, ...options }),
  } as unknown as PageContext;
  return { ctx, reports };
}

describe('virtual screen reader gaps', () => {
  it('lists exactly the virtual-screen-reader rules', () => {
    expect([...VIRTUAL_RULE_IDS].sort()).toEqual([
      'at/announcement-order',
      'at/announcement-redundant',
      'at/heading-outline',
      'at/landmark-navigation',
      'at/reading-order',
    ]);
    const known = new Set(rules.map((r) => r.id));
    for (const id of VIRTUAL_RULE_IDS) expect(known.has(id)).toBe(true);
  });

  it('reports cap for each virtual rule when the reading was truncated', async () => {
    read.mockResolvedValueOnce(reading(true));
    const { ctx, reports } = setup();
    await runVirtualChecks(ctx, parseAtConfig({}));
    expect(reports).toEqual(VIRTUAL_RULE_IDS.map((ruleId) => ({ reason: 'cap', ruleId })));
  });

  it('reports nothing when the reading was complete', async () => {
    read.mockResolvedValueOnce(reading(false));
    const { ctx, reports } = setup();
    await runVirtualChecks(ctx, parseAtConfig({}));
    expect(reports).toEqual([]);
  });

  it('reports incomplete for each virtual rule when the read fails', async () => {
    read.mockRejectedValueOnce(new Error('bundle failed'));
    const { ctx, reports } = setup();
    expect(await runVirtualChecks(ctx, parseAtConfig({}))).toEqual([]);
    expect(reports).toEqual(VIRTUAL_RULE_IDS.map((ruleId) => ({ reason: 'incomplete', ruleId })));
  });

  it('reads nothing and reports nothing when the virtual screen reader is off', async () => {
    read.mockClear();
    const { ctx, reports } = setup();
    await runVirtualChecks(ctx, parseAtConfig({ virtualScreenReader: false }));
    expect(read).not.toHaveBeenCalled();
    expect(reports).toEqual([]);
  });
});
