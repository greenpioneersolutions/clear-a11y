import type { PdfRuleFailure } from './report.js';

/**
 * Which Clear A11Y rule (and WCAG success criteria) a failed veraPDF rule belongs to.
 *
 * PDF/UA-1 (ISO 14289-1) clauses are mapped only where W3C's PDF techniques and the WCAG
 * "Understanding" documents tie the requirement to a success criterion:
 * - 7.3 Figure alt text, PDF1 -> 1.1.1; formula and media alternatives -> 1.1.1;
 * - 6.2 / 7.1 tagging and the structure tree, PDF9, PDF6, PDF21 -> 1.3.1; tables (7.2, 7.5) and
 *   lists (7.2), headings (7.4) -> 1.3.1;
 * - 7.1-9/7.1-10 dc:title and DisplayDocTitle, PDF18 -> 2.4.2;
 * - 7.2 natural language, PDF16, PDF19 -> 3.1.1 (3.1.2 for alt text and other parts);
 * - 7.18.5 links tagged as Link with a description, PDF11, PDF13 -> 2.4.4 and 4.1.2;
 * - 7.18.1-3, 7.18.4 form fields with a name, in a Form tag, PDF10, PDF12 -> 4.1.2;
 * - 7.18.3 tab order follows the structure, PDF3 -> 2.4.3.
 *
 * Everything else in PDF/UA (embedded fonts, ToUnicode maps, the PDF/UA identifier, XFA,
 * encryption flags, optional content) is a file-format requirement with no sound one-to-one
 * success criterion. Those failures are counted and logged, never reported as WCAG findings.
 */
export interface RuleMapping {
  ruleId: string;
  wcag: string[];
}

type Key = `${string}-${number}`;

const map = (ruleId: string, wcag: string[], keys: Key[]): [Key, RuleMapping][] =>
  keys.map((k) => [k, { ruleId, wcag }]);

const range = (clause: string, from: number, to: number): Key[] =>
  Array.from({ length: to - from + 1 }, (_, i) => `${clause}-${from + i}` as Key);

/** PDF/UA-1 clause-testNumber -> rule. */
export const PDF_UA1_MAP: ReadonlyMap<Key, RuleMapping> = new Map([
  ...map('pdf/untagged', ['1.3.1'], ['6.2-1', '7.1-11', '7.1-3', '7.20-2']),
  ...map(
    'pdf/tag-structure',
    ['1.3.1'],
    ['7.1-1', '7.1-2', '7.1-5', '7.1-6', '7.1-7', '7.1-12', '7.9-1', '7.9-2', '7.18.1-1'],
  ),
  ...map('pdf/figure-alt', ['1.1.1'], ['7.3-1']),
  ...map('pdf/alt-text', ['1.1.1'], ['7.7-1', '7.18.6.2-2']),
  ...map('pdf/document-title', ['2.4.2'], ['7.1-8', '7.1-9', '7.1-10']),
  ...map('pdf/language', ['3.1.1'], ['7.2-29', '7.2-33', '7.2-34']),
  ...map(
    'pdf/language-of-parts',
    ['3.1.2'],
    ['7.2-2', '7.2-21', '7.2-22', '7.2-23', '7.2-24', '7.2-25', '7.2-30', '7.2-31', '7.2-32'],
  ),
  ...map(
    'pdf/table-structure',
    ['1.3.1'],
    [...range('7.2', 3, 16), ...range('7.2', 36, 39), ...range('7.2', 41, 43), '7.5-1', '7.5-2'],
  ),
  ...map(
    'pdf/list-structure',
    ['1.3.1'],
    [...range('7.2', 17, 20), ...range('7.2', 26, 28), '7.2-40'],
  ),
  ...map('pdf/heading-structure', ['1.3.1'], ['7.4.2-1', '7.4.4-1', '7.4.4-2', '7.4.4-3']),
  ...map('pdf/link', ['2.4.4', '4.1.2'], ['7.18.5-1', '7.18.5-2']),
  ...map('pdf/form-field', ['4.1.2'], ['7.18.1-3', '7.18.4-1', '7.18.4-2']),
  ...map('pdf/tab-order', ['2.4.3'], ['7.18.3-1']),
]);

/** Rules that report the WCAG machine profile's own checks (clause = the success criterion). */
export const WCAG_MACHINE_RULE = 'pdf/wcag-machine';

const SC = /^\d\.\d{1,2}\.\d{1,2}$/;
const isPdfUa1 = (spec: string) => /14289-1|14289_1|PDF\/?UA-?1/i.test(spec);
const isWcag = (spec: string) => /WCAG/i.test(spec);

/**
 * The Clear A11Y rule for a failed veraPDF rule, or undefined when it has no sound WCAG mapping.
 *
 * 7.18.1-2 ("annotations need a description") applies to links and other annotations alike:
 * on a link it is the same problem as 7.18.5-2 and goes to `pdf/link`, otherwise `pdf/alt-text`.
 */
export function mapRule(failure: PdfRuleFailure, context = ''): RuleMapping | undefined {
  const { specification, clause, testNumber } = failure;
  if (isWcag(specification) && SC.test(clause))
    return { ruleId: WCAG_MACHINE_RULE, wcag: [clause] };
  if (!isPdfUa1(specification)) return undefined;
  const key: Key = `${clause}-${testNumber}`;
  if (key === '7.18.1-2')
    return /PDLinkAnnot/.test(context) || failure.object === 'PDLinkAnnot'
      ? { ruleId: 'pdf/link', wcag: ['2.4.4', '4.1.2'] }
      : { ruleId: 'pdf/alt-text', wcag: ['1.1.1'] };
  return PDF_UA1_MAP.get(key);
}

/** "7.3-1": how findings and logs name a veraPDF rule. */
export const veraRuleId = (f: Pick<PdfRuleFailure, 'clause' | 'testNumber'>) =>
  `${f.clause}-${f.testNumber}`;
