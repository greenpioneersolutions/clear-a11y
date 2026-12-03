import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { allRules } from '@clear-a11y/runner';
import { getKnowledgeIndex } from './index.js';

describe('repository knowledge drift', () => {
  it('matches every registered RuleMeta and every categorized fixture exists', () => {
    const index = getKnowledgeIndex();
    const registered = allRules();
    expect(index.rules.map((rule) => rule.id)).toEqual(registered.map((rule) => rule.id));
    for (const meta of registered) {
      const rule = index.rules.find((item) => item.id === meta.id)!;
      expect(rule).toMatchObject({
        id: meta.id,
        engine: meta.engine,
        title: meta.title,
        tier: meta.tier,
        description: meta.description,
        fix: { summary: meta.fix },
      });
      expect(rule.wcag.map((criterion) => criterion.sc)).toEqual(meta.wcag);
      expect(rule.fixtures.barrier.length).toBeGreaterThan(0);
      expect(rule.fixtures.correctPattern.length).toBeGreaterThan(0);
      for (const fixture of [...rule.fixtures.barrier, ...rule.fixtures.correctPattern]) {
        expect(fixture.path.startsWith('fixtures/')).toBe(true);
        expect(existsSync(resolve(import.meta.dirname, '../../..', fixture.path))).toBe(true);
      }
    }
  });
});
