import { getSuccessCriterion } from '@clear-a11y/core';
import { RULES_BY_ID } from '../rules/index.js';
import { mapRule, PDF_UA1_MAP, WCAG_MACHINE_RULE } from './mapping.js';
import type { PdfRuleFailure } from './report.js';

const failure = (clause: string, testNumber: number, extra: Partial<PdfRuleFailure> = {}) =>
  ({
    specification: 'ISO 14289-1:2014',
    clause,
    testNumber,
    description: '',
    object: '',
    tags: [],
    failedChecks: 1,
    checks: [],
    ...extra,
  }) satisfies PdfRuleFailure;

describe('mapRule', () => {
  it.each([
    ['7.3', 1, 'pdf/figure-alt', ['1.1.1']],
    ['6.2', 1, 'pdf/untagged', ['1.3.1']],
    ['7.1', 3, 'pdf/untagged', ['1.3.1']],
    ['7.1', 9, 'pdf/document-title', ['2.4.2']],
    ['7.1', 10, 'pdf/document-title', ['2.4.2']],
    ['7.2', 34, 'pdf/language', ['3.1.1']],
    ['7.2', 22, 'pdf/language-of-parts', ['3.1.2']],
    ['7.2', 3, 'pdf/table-structure', ['1.3.1']],
    ['7.5', 1, 'pdf/table-structure', ['1.3.1']],
    ['7.2', 20, 'pdf/list-structure', ['1.3.1']],
    ['7.4.4', 3, 'pdf/heading-structure', ['1.3.1']],
    ['7.18.5', 2, 'pdf/link', ['2.4.4', '4.1.2']],
    ['7.18.1', 3, 'pdf/form-field', ['4.1.2']],
    ['7.18.3', 1, 'pdf/tab-order', ['2.4.3']],
  ] as const)('maps PDF/UA-1 %s-%s to %s', (clause, test, ruleId, wcag) => {
    expect(mapRule(failure(clause, test))).toEqual({ ruleId, wcag });
  });

  it('has no WCAG mapping for file-format requirements (fonts, PDF/UA identifier, XFA)', () => {
    for (const [clause, test] of [
      ['7.21.4.1', 1],
      ['7.21.7', 1],
      ['5', 1],
      ['7.15', 1],
      ['7.16', 1],
      ['6.1', 1],
    ] as const)
      expect(mapRule(failure(clause, test)), `${clause}-${test}`).toBeUndefined();
  });

  it('sends an annotation without a description to pdf/link for links, else pdf/alt-text', () => {
    const link = 'root/document[0]/pages[0](8 0 obj PDPage)/annots[0](19 0 obj PDLinkAnnot)';
    expect(mapRule(failure('7.18.1', 2), link)?.ruleId).toBe('pdf/link');
    expect(mapRule(failure('7.18.1', 2), 'root/.../annots[1](20 0 obj PDAnnot)')?.ruleId).toBe(
      'pdf/alt-text',
    );
  });

  it("reports the WCAG machine profile's own checks under the success criterion they name", () => {
    expect(mapRule(failure('1.4.3', 1, { specification: 'WCAG2.2' }))).toEqual({
      ruleId: WCAG_MACHINE_RULE,
      wcag: ['1.4.3'],
    });
  });

  it('does not map other specifications (PDF/A, PDF/UA-2 clauses differ)', () => {
    expect(mapRule(failure('7.3', 1, { specification: 'ISO 19005-2:2011' }))).toBeUndefined();
    expect(mapRule(failure('8.2.5.26', 1, { specification: 'ISO 14289-2:2024' }))).toBeUndefined();
  });

  it('maps only to documented rules and real success criteria', () => {
    for (const [key, mapping] of PDF_UA1_MAP) {
      const meta = RULES_BY_ID.get(mapping.ruleId);
      expect(meta, key).toBeDefined();
      for (const sc of mapping.wcag) {
        expect(getSuccessCriterion(sc), `${key} ${sc}`).toBeDefined();
        expect(meta?.wcag, `${key} ${sc}`).toContain(sc);
      }
    }
  });
});
