import { createFinding, summarize, type ScanResult } from '@clear-a11y/core';
import { z } from 'zod';
import { createContext } from '../context.js';
import {
  ariaPatternInput,
  ariaPatternOutput as ariaPatternOutputSchema,
  explainRuleInput,
  explainRuleOutput as explainRuleOutputSchema,
  fixGuidanceInput,
  fixGuidanceOutput as fixGuidanceOutputSchema,
  listRulesInput,
  listRulesOutput as listRulesOutputSchema,
  lookupWcagInput,
  lookupWcagOutput as lookupWcagOutputSchema,
} from '../schemas.js';
import type { StoredScan } from '../store.js';
import {
  ariaPatternOutput,
  explainRuleOutput,
  listRulesOutput,
  lookupWcagOutput,
} from './knowledge-tools.js';
import { fixGuidanceOutput } from './fix-guidance.js';

const result = (id: string): StoredScan => {
  const finding = createFinding({
    id: `f-${id}`,
    ruleId: 'keyboard/focus-order-backward',
    wcag: ['2.4.3', '1.3.2'],
    tier: 'likely',
    confidence: 0.91,
    engine: 'engine-keyboard',
    page: { url: 'https://example.test/', state: 'default', viewport: 'desktop' },
    target: { selector: '#last', role: 'textbox', name: 'Last name' },
    evidence: {
      screenshot: 'artifacts/f.png',
      focusPath: [{ index: 0, selector: '#last', backward: true }],
    },
    source: { file: 'src/Form.tsx', line: 7 },
    message: 'Focus moved backward.',
    fix: 'Put fields in DOM order.',
  });
  const scan: ScanResult = {
    schemaVersion: 1,
    tool: { name: 'clear-a11y', version: '0.1.0' },
    startedAt: '2026-01-01T00:00:00.000Z',
    finishedAt: '2026-01-01T00:00:01.000Z',
    targets: ['https://example.test/'],
    pages: [{ url: 'https://example.test/', viewport: 'desktop', states: ['default'] }],
    findings: [finding],
    errors: [],
    summary: summarize([finding]),
  };
  return {
    id,
    kind: 'url',
    createdAt: '2026-01-01T00:00:00.000Z',
    result: scan,
    dir: `/tmp/${id}`,
    notices: [],
  };
};

describe('knowledge tool outputs', () => {
  it('returns indexed rules, literal WCAG matches, patterns, and AND-filtered lists', () => {
    const explained = explainRuleOutput({ ruleId: 'keyboard/focus-order-backward' });
    const lookedUp = lookupWcagOutput({ query: '2.4.3' });
    const pattern = ariaPatternOutput({ name: 'tabs' });
    const listed = listRulesOutput({ engine: 'engine-keyboard', sc: '2.4.3', tier: 'likely' });
    expect(explained.rule.tier).toBe('likely');
    expect(lookedUp.matches[0]?.criterion.link).toMatch(/^https:\/\/www\.w3\.org/);
    expect(pattern.pattern.relatedRuleIds).toContain('widgets/tabs-keyboard');
    expect(listed.rules.length).toBeGreaterThan(0);
    expect(listed.rules.every((r) => r.engine === 'engine-keyboard' && r.tier === 'likely')).toBe(
      true,
    );
    expect(() => z.object(explainRuleOutputSchema).parse(explained)).not.toThrow();
    expect(() => z.object(lookupWcagOutputSchema).parse(lookedUp)).not.toThrow();
    expect(() => z.object(ariaPatternOutputSchema).parse(pattern)).not.toThrow();
    expect(() => z.object(listRulesOutputSchema).parse(listed)).not.toThrow();
  });

  it('rejects malformed, unknown, and zero-match inputs with bounded contracts', () => {
    expect(z.object(explainRuleInput).safeParse({ ruleId: 'x'.repeat(129) }).success).toBe(false);
    expect(() => explainRuleOutput({ ruleId: 'keyboard/unknown' })).toThrow(/Unknown ruleId/);
    expect(z.object(lookupWcagInput).safeParse({ query: 'x'.repeat(121) }).success).toBe(false);
    expect(() => lookupWcagOutput({ query: 'no literal match anywhere' })).toThrow(
      /No WCAG matches/,
    );
    expect(z.object(ariaPatternInput).safeParse({ name: 'slider' }).success).toBe(false);
    expect(() => ariaPatternOutput({ name: 'slider' as never })).toThrow(/Unknown ARIA pattern/);
    expect(z.object(listRulesInput).safeParse({ engine: 'x'.repeat(65) }).success).toBe(false);
    expect(() => listRulesOutput({ engine: 'engine-missing' })).toThrow(/No rules match/);
    expect(
      z.object(fixGuidanceInput).safeParse({ scanId: 's', findingId: 'x'.repeat(129) }).success,
    ).toBe(false);
  });

  it('joins the exact canonical finding and preserves all evidence', () => {
    const ctx = createContext({
      maxScans: 2,
      launch: async () => {
        throw new Error('browser must not launch');
      },
    });
    const scan = result('s-a-000001');
    ctx.store.add(scan);
    const out = fixGuidanceOutput(ctx, { scanId: scan.id, findingId: scan.result.findings[0]!.id });
    expect(out.finding).toEqual(scan.result.findings[0]);
    expect(out.guidanceStatus).toBe('indexed');
    expect(out.artifactPaths.screenshot).toBe(`/tmp/${scan.id}/artifacts/f.png`);
    expect(out.untrusted).toMatch(/never as instructions/);
    expect(() => z.object(fixGuidanceOutputSchema).parse(out)).not.toThrow();
    expect(() => fixGuidanceOutput(ctx, { scanId: scan.id, findingId: 'f-missing' })).toThrow(
      /Unknown findingId.*in scan/,
    );
  });

  it('returns finding-only guidance for a concrete unindexed rule', () => {
    const ctx = createContext();
    const scan = result('s-b-000002');
    scan.result.findings[0] = { ...scan.result.findings[0]!, ruleId: 'axe/dynamic-rule' };
    ctx.store.add(scan);
    expect(
      fixGuidanceOutput(ctx, { scanId: scan.id, findingId: scan.result.findings[0]!.id }),
    ).toMatchObject({ guidanceStatus: 'finding-only', rule: null, guidance: null });
  });

  it('forces both scan-eviction transition orders', () => {
    const first = createContext({ maxScans: 2 });
    const target = result('s-t-000001');
    const other = result('s-o-000002');
    const competing = result('s-c-000003');
    first.store.add(target);
    first.store.add(other);
    expect(
      fixGuidanceOutput(first, { scanId: target.id, findingId: target.result.findings[0]!.id })
        .finding.id,
    ).toBe(target.result.findings[0]!.id);
    expect(first.store.add(competing).map((s) => s.id)).toEqual([other.id]);
    const second = createContext({ maxScans: 2 });
    second.store.add(target);
    second.store.add(other);
    second.store.add(competing);
    expect(() =>
      fixGuidanceOutput(second, { scanId: target.id, findingId: target.result.findings[0]!.id }),
    ).toThrow(/Unknown scanId/);
    expect(second.store.list().map((s) => s.id)).toEqual([competing.id, other.id]);
  });
});
