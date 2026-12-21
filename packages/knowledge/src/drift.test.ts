import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rules as aiRules } from '@clear-a11y/ai';
import { getSuccessCriterion } from '@clear-a11y/core';
import { axeRuleCatalog } from '@clear-a11y/engine-static';
import { KEYBOARD_CONTRACTS } from '@clear-a11y/engine-widgets';
import { RULE_MAP } from '@clear-a11y/repo';
import { allRules } from '@clear-a11y/runner';
import { KNOWLEDGE } from './index.js';

/**
 * Drift checks between the generated index and the live sources. The generator fails on the same
 * drift; these keep the shipped index honest if it is ever built from stale inputs.
 */
const repoRoot = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..', '..');
const byId = new Map(KNOWLEDGE.rules.map((r) => [r.id, r]));

describe('knowledge index drift', () => {
  it('has a docs page for every registered rule', () => {
    for (const rule of allRules()) {
      const entry = byId.get(rule.id);
      expect(entry, `${rule.id} is missing from the index`).toBeDefined();
      expect(entry?.doc.shared, rule.id).toBe(false);
      const docPath = entry?.doc.path ?? '';
      expect(existsSync(join(repoRoot, docPath)), docPath).toBe(true);
      expect(entry?.sections.howToFix, `${rule.id} has no How to fix`).toBeTruthy();
      expect(entry?.wcag).toEqual(expect.arrayContaining(rule.wcag));
      expect(entry?.tier).toBe(rule.tier);
    }
  });

  it('covers every AI judge, axe rule and repo lint rule', () => {
    for (const r of aiRules) expect(byId.has(r.id), r.id).toBe(true);
    for (const r of axeRuleCatalog()) expect(byId.has(`static/${r.id}`), r.id).toBe(true);
    for (const id of Object.keys(RULE_MAP)) expect(byId.has(`repo/${id}`), id).toBe(true);
  });

  it('only references WCAG success criteria that exist in wcag.ts', () => {
    for (const r of KNOWLEDGE.rules)
      for (const sc of r.wcag) expect(getSuccessCriterion(sc), `${r.id}: ${sc}`).toBeDefined();
    for (const p of KNOWLEDGE.patterns)
      for (const sc of p.wcag) expect(getSuccessCriterion(sc), `${p.kind}: ${sc}`).toBeDefined();
  });

  it('has fixture links that resolve, and a correct pattern for every engine rule', () => {
    for (const r of KNOWLEDGE.rules) {
      for (const f of r.fixtures)
        expect(existsSync(join(repoRoot, f.path)), `${r.id}: ${f.path}`).toBe(true);
      if (r.source === 'engine')
        expect(
          r.fixtures.some((f) => f.kind === 'ok'),
          r.id,
        ).toBe(true);
    }
  });

  it('has a keyboard contract for every widget kind, naming known rules', () => {
    expect(KNOWLEDGE.patterns.map((p) => p.kind).sort()).toEqual(
      Object.keys(KEYBOARD_CONTRACTS).sort(),
    );
    for (const p of KNOWLEDGE.patterns)
      for (const id of p.ruleIds) expect(byId.has(id), id).toBe(true);
  });

  it('lists the same widget relationships the engine checks', () => {
    for (const p of KNOWLEDGE.patterns) {
      const contract = KEYBOARD_CONTRACTS[p.kind as keyof typeof KEYBOARD_CONTRACTS];
      expect(p.relationships, p.kind).toEqual(
        (contract.relationships ?? []).map(({ counterexample: _c, ...r }) => ({
          ...r,
          attributes: [...r.attributes],
          pointsAt: [...r.pointsAt],
        })),
      );
    }
  });
});
