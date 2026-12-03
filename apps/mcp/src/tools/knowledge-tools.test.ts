import { createFinding, summarize, type ScanResult } from '@clear-a11y/core';
import { NON_CONFORMANCE_NOTICE } from '@clear-a11y/knowledge';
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

const expectStandardLinks = (refs: readonly { sc: string; link: string }[], notice: string) => {
  expect(notice).toBe(NON_CONFORMANCE_NOTICE);
  expect(refs.length).toBeGreaterThan(0);
  for (const { sc, link } of refs) {
    expect(sc).toMatch(/^\d+\.\d+\.\d+$/);
    expect(link).toMatch(/^https:\/\/www\.w3\.org\/WAI\/WCAG22\/Understanding\//);
  }
};

describe('knowledge tool outputs', () => {
  it('explain_rule returns a schema-valid indexed rule with both WCAG references and fix detail', () => {
    const explained = explainRuleOutput({ ruleId: 'keyboard/focus-order-backward' });
    expect(z.object(explainRuleOutputSchema).parse(explained)).toEqual(explained);
    expectStandardLinks(explained.rule.wcag, explained.notice);
    expect(explained.rule.wcag.map(({ sc }) => sc)).toEqual(['2.4.3', '1.3.2']);
    expect(explained.rule.fix.code.length).toBeGreaterThan(0);
    expect(explained.rule.resourceUri).toBe('clear-a11y://rules/keyboard%2Ffocus-order-backward');
    expect(explained.rule.tier).toBe('likely');
    expect(z.object(explainRuleInput).safeParse({ ruleId: 'x'.repeat(129) }).success).toBe(false);
    expect(() => explainRuleOutput({ ruleId: 'keyboard/unknown' })).toThrow(/Unknown ruleId/);
  });

  it('lookup_wcag returns schema-valid literal matches and distinguishes removed, unknown and unmatched inputs', () => {
    const lookedUp = lookupWcagOutput({ query: '2.4.3' });
    expect(z.object(lookupWcagOutputSchema).parse(lookedUp)).toEqual(lookedUp);
    expectStandardLinks(
      lookedUp.matches.map(({ criterion }) => criterion),
      lookedUp.notice,
    );
    expect(lookedUp.matches[0]?.criterion.sc).toBe('2.4.3');
    expect(lookupWcagOutput({ query: '  fOCUS ORder  ' }).matches[0]?.criterion.sc).toBe('2.4.3');
    expect(lookupWcagOutput({ query: '4.1.1' }).matches[0]).toMatchObject({
      status: 'removed',
      rules: [],
    });
    expect(z.object(lookupWcagInput).safeParse({ query: 'x'.repeat(121) }).success).toBe(false);
    expect(() => lookupWcagOutput({ query: '9.9.9' })).toThrow(/Unknown WCAG/);
    expect(() => lookupWcagOutput({ query: 'no literal match anywhere' })).toThrow(
      /No WCAG matches/,
    );
  });

  it('aria_pattern returns schema-valid executable tab guidance and rejects unsupported patterns', () => {
    const pattern = ariaPatternOutput({ name: 'tabs' });
    expect(z.object(ariaPatternOutputSchema).parse(pattern)).toEqual(pattern);
    expectStandardLinks(pattern.pattern.wcag, pattern.notice);
    expect(pattern.pattern.relatedRuleIds).toContain('widgets/tabs-keyboard');
    expect(pattern.pattern.apgLink).toBe('https://www.w3.org/WAI/ARIA/apg/patterns/tabs/');
    expect(pattern.pattern.wcag.map(({ sc }) => sc)).toEqual(['2.1.1', '4.1.2']);
    expect(z.object(ariaPatternInput).safeParse({ name: 'slider' }).success).toBe(false);
    expect(() => ariaPatternOutput({ name: 'slider' as never })).toThrow(/Unknown ARIA pattern/);
  });

  it('list_rules returns schema-valid AND-filtered results, preserves every SC, and has stable ordering', () => {
    const listed = listRulesOutput({
      engine: 'engine-keyboard',
      layer: 'keyboard',
      sc: '2.4.3',
      tier: 'likely',
    });
    expect(z.object(listRulesOutputSchema).parse(listed)).toEqual(listed);
    expect(listed.total).toBe(listed.rules.length);
    expect(listed.rules.length).toBeGreaterThan(0);
    const ids = listed.rules.map(({ id }) => id);
    expect(ids).toEqual([...ids].sort());
    for (const rule of listed.rules) {
      expectStandardLinks(rule.wcag, listed.notice);
      expect(rule).toMatchObject({ engine: 'engine-keyboard', layer: 'keyboard', tier: 'likely' });
      expect(rule.wcag.map(({ sc }) => sc)).toContain('2.4.3');
    }
    expect(
      listed.rules
        .find(({ id }) => id === 'keyboard/focus-order-backward')
        ?.wcag.map(({ sc }) => sc),
    ).toEqual(['2.4.3', '1.3.2']);
    expect(z.object(listRulesInput).safeParse({ engine: 'x'.repeat(65) }).success).toBe(false);
    expect(() => listRulesOutput({ engine: 'engine-missing' })).toThrow(/No rules match/);
    expect(() => listRulesOutput({ engine: 'engine-keyboard', layer: 'widgets' })).toThrow(
      /No rules match/,
    );
  });

  it('fix_guidance joins the exact finding and returns schema-valid guidance with canonical evidence and links', () => {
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
    expect(z.object(fixGuidanceOutputSchema).parse(out)).toEqual(out);
    expectStandardLinks(out.wcag, out.notice);
    expect(out.wcag.map(({ sc }) => sc)).toEqual(scan.result.findings[0]!.wcag);
    expect(
      z.object(fixGuidanceInput).safeParse({ scanId: scan.id, findingId: 'x'.repeat(129) }).success,
    ).toBe(false);
    expect(() => fixGuidanceOutput(ctx, { scanId: scan.id, findingId: 'f-missing' })).toThrow(
      /Unknown findingId.*in scan/,
    );
  });

  it('fix_guidance returns finding-only guidance with unchanged unsafe evidence and no convenience path', () => {
    const ctx = createContext();
    const scan = result('s-b-000002');
    const canonical = scan.result.findings[0]!;
    scan.result.findings[0] = {
      ...canonical,
      ruleId: 'axe/dynamic-rule',
      evidence: { ...canonical.evidence, screenshot: 'artifacts/../outside.png' },
    };
    ctx.store.add(scan);
    const out = fixGuidanceOutput(ctx, { scanId: scan.id, findingId: canonical.id });
    expect(out).toMatchObject({ guidanceStatus: 'finding-only', rule: null, guidance: null });
    expect(out.finding).toEqual(scan.result.findings[0]);
    expect(out.artifactPaths).toEqual({});
    expect(out.artifactWarnings).toHaveLength(1);
    expectStandardLinks(out.wcag, out.notice);
  });

  it('guidance-first preserves the touched scan and evicts the other least-recently-used scan', () => {
    const ctx = createContext({ maxScans: 2 });
    const target = result('s-t-000001');
    const other = result('s-o-000002');
    const competing = result('s-c-000003');
    ctx.store.add(target);
    ctx.store.add(other);
    expect(
      fixGuidanceOutput(ctx, { scanId: target.id, findingId: target.result.findings[0]!.id })
        .finding.id,
    ).toBe(target.result.findings[0]!.id);
    expect(ctx.store.add(competing).map((s) => s.id)).toEqual([other.id]);
  });

  it('eviction-first rejects the evicted scan even if the finding ID exists in another scan', () => {
    const ctx = createContext({ maxScans: 2 });
    const target = result('s-t-000001');
    const other = result('s-o-000002');
    const competing = result('s-c-000003');
    const finding = target.result.findings[0]!;
    competing.result.findings[0] = finding;
    ctx.store.add(target);
    ctx.store.add(other);
    expect(ctx.store.add(competing).map((s) => s.id)).toEqual([target.id]);
    expect(() => fixGuidanceOutput(ctx, { scanId: target.id, findingId: finding.id })).toThrow(
      'Unknown scanId "s-t-000001". It may have been evicted',
    );
    expect(ctx.store.list().map((s) => s.id)).toEqual([competing.id, other.id]);
  });
});
