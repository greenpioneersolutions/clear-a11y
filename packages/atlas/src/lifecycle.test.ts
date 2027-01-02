import { describe, expect, it } from 'vitest';
import type { Finding } from '@clear-a11y/core';
import { replayFindingStatus, type PageScan } from './lifecycle.js';
import { finding } from './test/factories.js';

let n = 0;
function scan(findings: Finding[], over: Partial<PageScan> = {}): PageScan {
  n++;
  return {
    scanId: `scan-${n}`,
    finishedAt: `2027-01-0${n}T00:00:00.000Z`,
    lifecycle: true,
    narrowed: false,
    optIn: [],
    loadedStates: ['default'],
    errors: [],
    incompletePages: [],
    findings,
    retestFixed: [],
    ...over,
  };
}

const a = finding({ id: 'a' });
const statusOf = (scans: PageScan[], id = 'a') =>
  replayFindingStatus(scans).find((r) => r.findingId === id);

describe('replayFindingStatus', () => {
  it('opens a finding and keeps first and last seen', () => {
    const s1 = scan([a]);
    const s2 = scan([a]);
    expect(statusOf([s1, s2])).toMatchObject({
      status: 'open',
      firstSeenScan: s1.scanId,
      lastSeenScan: s2.scanId,
    });
  });

  it('marks a finding fixed when a full lifecycle scan loaded its page view and did not find it', () => {
    const s2 = scan([]);
    expect(statusOf([scan([a]), s2])).toMatchObject({ status: 'fixed', fixedInScan: s2.scanId });
  });

  it('reopens a fixed finding that shows up again', () => {
    const row = statusOf([scan([a]), scan([]), scan([a])]);
    expect(row?.status).toBe('open');
    expect(row?.fixedInScan).toBeUndefined();
  });

  it.each<[string, Partial<PageScan>]>([
    ['an extension or desktop scan (not a lifecycle source)', { lifecycle: false }],
    ['a scan narrowed to some engines or pages', { narrowed: true }],
    ['a scan whose page failed to load', { loadedStates: [] }],
    ['a scan that did not reach the finding state', { loadedStates: ['menu-open'] }],
    [
      'a scan where the engine failed on the page',
      {
        errors: [
          {
            url: 'https://example.com/',
            state: 'default',
            viewport: 'desktop',
            engine: 'engine-static',
            message: 'boom',
          },
        ],
      },
    ],
    [
      'a scan where the engine ran out of time on the page',
      {
        incompletePages: [
          {
            url: 'https://example.com/',
            state: 'default',
            viewport: 'desktop',
            engine: 'engine-static',
            reason: 'time-budget',
          },
        ],
      },
    ],
  ])('leaves a missing finding not re-checked after %s', (_name, over) => {
    expect(statusOf([scan([a]), scan([], over)])?.status).toBe('not-rechecked');
  });

  it('fixes a not re-checked finding once a later scan proves it gone', () => {
    const s3 = scan([]);
    expect(statusOf([scan([a]), scan([], { narrowed: true }), s3])).toMatchObject({
      status: 'fixed',
      fixedInScan: s3.scanId,
    });
  });

  it('keeps a fixed finding fixed through later scans that prove nothing', () => {
    expect(statusOf([scan([a]), scan([]), scan([], { lifecycle: false })])?.status).toBe('fixed');
  });

  it('needs the opt-in family to have finished for ai, pdf and persona findings', () => {
    const ai = finding({ id: 'ai', ruleId: 'ai/alt-text-meaningful', engine: 'ai-alt-text' });
    expect(statusOf([scan([ai]), scan([])], 'ai')?.status).toBe('not-rechecked');
    expect(statusOf([scan([ai]), scan([], { optIn: ['ai'] })], 'ai')?.status).toBe('fixed');
  });

  it('marks a finding fixed when a retest listed it, even from a scan that proves nothing else', () => {
    const s2 = scan([], { lifecycle: false, narrowed: true, retestFixed: ['a'] });
    expect(statusOf([scan([a]), s2])).toMatchObject({ status: 'fixed', fixedInScan: s2.scanId });
  });

  it('tracks the latest tier of a finding', () => {
    const likely = finding({ id: 'a', tier: 'likely' });
    expect(statusOf([scan([a]), scan([likely])])?.tier).toBe('likely');
  });
});
