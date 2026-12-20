import type { RetestSummary } from '@clear-a11y/core';
import { parseTicketInput } from './input.js';
import { diffOf, finding, report } from '../test/samples.js';

describe('parseTicketInput', () => {
  const a = finding();
  const b = finding({ target: { selector: '#b' } });

  it('reads a report: every finding may get a ticket', () => {
    const input = parseTicketInput(JSON.stringify(report([a, b])));
    expect(input.kind).toBe('report');
    expect(input.findings).toHaveLength(2);
    expect(input.resolved).toEqual([]);
  });

  it('reads a diff: only new findings are filed, fixed ones can close tickets', () => {
    const diff = diffOf(report([a]), report([b]));
    const input = parseTicketInput(JSON.stringify(diff));
    expect(input.kind).toBe('diff');
    expect(input.findings.map((f) => f.id)).toEqual([b.id]);
    expect(input.resolved.map((r) => [r.finding.id, r.status])).toEqual([[a.id, 'fixed']]);
    expect(input.unsettled).toEqual([]);
  });

  it('reads a diff: findings on pages not scanned again are unsettled, not fixed', () => {
    const elsewhere = finding({ page: { url: 'https://shop.example.com/cart' } });
    const input = parseTicketInput(JSON.stringify(diffOf(report([a, elsewhere]), report([]))));
    expect(input.resolved.map((r) => r.finding.id)).toEqual([a.id]);
    expect(input.unsettled.map((f) => f.id)).toEqual([elsewhere.id]);
  });

  it('reads a retest result: --new-only files only new findings; fixed items can close', () => {
    const retest: RetestSummary = {
      previous: {
        file: 'report.json',
        startedAt: '2026-12-01T00:00:00.000Z',
        tool: { name: 'clear-a11y', version: '0.1.0' },
        findings: 2,
      },
      counts: {
        resolved: 1,
        'resolved-differently': 0,
        'still-open': 1,
        changed: 0,
        'element-removed': 0,
        'not-verifiable': 0,
      },
      items: [
        {
          previous: a,
          status: 'resolved',
          locatedBy: 'selector',
          currentFindingIds: [],
          checks: [],
          note: 'Gone.',
        },
        {
          previous: b,
          status: 'still-open',
          locatedBy: 'selector',
          currentFindingIds: [b.id],
          checks: [],
          note: 'Still.',
        },
      ],
      newFindingIds: [],
    };
    const json = JSON.stringify(report([b], { retest }));
    expect(parseTicketInput(json).findings).toHaveLength(1);
    const input = parseTicketInput(json, { newOnly: true });
    expect(input.kind).toBe('retest');
    expect(input.findings).toEqual([]);
    expect(input.resolved).toEqual([{ finding: a, status: 'resolved', note: 'Gone.' }]);
    expect(input.unsettled).toEqual([b]);
  });

  it('refuses --new-only on a plain report and non-report JSON', () => {
    expect(() => parseTicketInput(JSON.stringify(report([a])), { newOnly: true })).toThrow(
      /--new-only/,
    );
    expect(() => parseTicketInput('{"hello":1}')).toThrow(/neither a Clear A11Y report/);
    expect(() => parseTicketInput('nope')).toThrow(/not JSON/);
  });
});
