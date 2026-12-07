import type { ReviewSession } from '@clear-a11y/review';
import { reviewOutcomeCounts, sendReviewEvent } from './analytics.js';

const verdict = (v: 'confirmed' | 'rejected' | 'skipped') => ({
  verdict: v,
  decidedAt: '2026-12-01T10:00:00.000Z',
  timeSpentMs: 1000,
});

// Only the fields the counters read; the rest of a session is irrelevant here.
const session = {
  source: { tool: { name: 'clear-a11y desktop', version: '1.2.3' } },
  updatedAt: '2026-12-01T10:05:00.000Z',
  verdicts: {
    a: verdict('confirmed'),
    b: verdict('confirmed'),
    c: verdict('rejected'),
    d: verdict('skipped'),
  },
  manual: [{}, {}, {}],
} as unknown as ReviewSession;

describe('reviewOutcomeCounts', () => {
  it('counts verdicts by kind and manual findings', () => {
    expect(reviewOutcomeCounts(session)).toEqual({
      confirmed: 2,
      rejected: 1,
      skipped: 1,
      manual: 3,
    });
  });

  it('counts only the verdicts and manual findings added since the run started', () => {
    const before = {
      ...session,
      verdicts: { a: verdict('confirmed'), c: verdict('confirmed'), d: verdict('skipped') },
      manual: [{}],
    } as unknown as ReviewSession;
    // b is new, c changed from confirmed to rejected, a and d are unchanged.
    expect(reviewOutcomeCounts(session, before)).toEqual({
      confirmed: 1,
      rejected: 1,
      skipped: 0,
      manual: 2,
    });
  });

  it('is all zeros for an empty session', () => {
    const empty = { ...session, verdicts: {}, manual: [] } as unknown as ReviewSession;
    expect(reviewOutcomeCounts(empty)).toEqual({
      confirmed: 0,
      rejected: 0,
      skipped: 0,
      manual: 0,
    });
  });
});

describe('sendReviewEvent', () => {
  it('sends nothing without an endpoint', async () => {
    const calls: string[] = [];
    const out = await sendReviewEvent(
      session,
      { analytics: { endpoint: '' } },
      {
        env: {},
        fetch: async (url) => {
          calls.push(url);
          return { ok: true, status: 200 };
        },
      },
    );
    expect(out.status).toBe('off');
    expect(calls).toEqual([]);
  });

  it('posts one desktop event with counts and no findings, using the token from the env', async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const out = await sendReviewEvent(
      session,
      {
        analytics: {
          endpoint: 'https://a11y.example.com/runs',
          repo: 'acme/web',
          tokenEnv: 'A11Y_TOKEN',
        },
      },
      {
        env: { A11Y_TOKEN: 'secret-token' },
        fetch: async (url, init) => {
          seen.push({ url, init });
          return { ok: true, status: 201 };
        },
      },
    );
    expect(out.status).toBe('sent');
    expect(seen).toHaveLength(1);
    expect(seen[0]?.url).toBe('https://a11y.example.com/runs');
    const body = JSON.parse(String(seen[0]?.init.body));
    expect(body).toMatchObject({
      source: 'desktop',
      review: { confirmed: 2, rejected: 1, skipped: 1, manual: 3 },
      findings: [],
    });
    expect(JSON.stringify(seen[0]?.init.headers)).toContain('secret-token');
  });

  it('honors DO_NOT_TRACK and never throws on a failing endpoint', async () => {
    const calls: string[] = [];
    const settings = { analytics: { endpoint: 'https://a11y.example.com/runs', repo: 'acme/web' } };
    const off = await sendReviewEvent(session, settings, {
      env: { DO_NOT_TRACK: '1' },
      fetch: async (url) => {
        calls.push(url);
        return { ok: true, status: 200 };
      },
    });
    expect(off.status).toBe('off');
    expect(calls).toEqual([]);
    const warnings: string[] = [];
    const failed = await sendReviewEvent(session, settings, {
      env: {},
      warn: (l) => warnings.push(l),
      fetch: async () => {
        throw new Error('network down');
      },
    });
    expect(failed.status).toBe('failed');
    expect(warnings).toHaveLength(1);
  });

  it('never reads git info from the working folder: repo comes only from analytics.repo', async () => {
    const bodies: Record<string, unknown>[] = [];
    const fetch = async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return { ok: true, status: 201 };
    };
    // The test process runs inside a git checkout, so real detection would find a commit.
    await sendReviewEvent(
      session,
      { analytics: { endpoint: 'https://a11y.example.com/runs' } },
      { env: {}, fetch },
    );
    await sendReviewEvent(
      session,
      { analytics: { endpoint: 'https://a11y.example.com/runs', repo: 'acme/web' } },
      { env: {}, fetch },
    );
    expect(bodies).toHaveLength(2);
    // No analytics.repo: no repo object at all (not even a commit read from git).
    expect(bodies[0]).not.toHaveProperty('repo');
    expect(bodies[1]?.['repo']).toEqual({ name: 'acme/web' });
    expect(bodies[1]?.['repo']).not.toHaveProperty('commit');
  });
});
