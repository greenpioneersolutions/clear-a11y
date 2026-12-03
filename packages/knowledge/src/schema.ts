import { z } from 'zod';
import { ARIA_PATTERN_NAMES } from './constants.js';

export const FixtureCoverageSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('measured'),
    source: z.literal('bench-results/latest.json'),
    generatedAt: z.string(),
    expected: z.number().int().nonnegative(),
    matched: z.number().int().nonnegative(),
    recall: z.number().min(0).max(1),
  }),
  z.object({
    status: z.literal('not-measured'),
    source: z.literal('bench-results/latest.json'),
    generatedAt: z.string(),
  }),
]);
export const WcagReferenceSchema = z.object({
  sc: z.string(),
  title: z.string(),
  level: z.enum(['A', 'AA', 'AAA']),
  principle: z.enum(['Perceivable', 'Operable', 'Understandable', 'Robust']),
  version: z.enum(['2.0', '2.1', '2.2']),
  removed: z.literal(true).optional(),
  link: z.string().url(),
  fixtureCoverage: FixtureCoverageSchema,
});
const FixtureLinkSchema = z.object({ path: z.string(), url: z.string().url() });
export const CodeBlockSchema = z.object({ language: z.string().nullable(), value: z.string() });
export const RuleKnowledgeSchema = z.object({
  id: z.string(),
  engine: z.string(),
  title: z.string(),
  description: z.string(),
  tier: z.enum(['violation', 'likely', 'needs-review']),
  wcag: z.array(WcagReferenceSchema).min(1),
  fix: z.object({ summary: z.string(), text: z.string(), code: z.array(CodeBlockSchema) }),
  fixtures: z.object({
    barrier: z.array(FixtureLinkSchema).min(1),
    correctPattern: z.array(FixtureLinkSchema).min(1),
  }),
  documentation: z.object({ path: z.string(), url: z.string().url() }),
  resourceUri: z.string(),
});
export const AriaPatternKnowledgeSchema = z.object({
  name: z.enum(ARIA_PATTERN_NAMES),
  title: z.string(),
  summary: z.string(),
  interactions: z.array(z.object({ action: z.string(), expected: z.string() })).min(1),
  relatedRuleIds: z.array(z.string()).min(1),
  wcag: z.array(WcagReferenceSchema).min(1),
  apgLink: z.string().url(),
});
export const KnowledgeIndexSchema = z
  .object({
    schemaVersion: z.literal(1),
    sources: z.object({
      rules: z.literal('packages/runner/src/rules.ts#allRules'),
      docs: z.literal('docs/rules'),
      wcag: z.literal('packages/core/src/wcag.ts'),
      fixtureCoverage: z.literal('bench-results/latest.json'),
      ariaPatterns: z.literal('packages/engines/widgets/src/lib/contracts'),
    }),
    rules: z.array(RuleKnowledgeSchema),
    wcag: z.array(WcagReferenceSchema),
    ariaPatterns: z.array(AriaPatternKnowledgeSchema),
  })
  .superRefine((index, ctx) => {
    const unique = (values: readonly string[], field: 'rules' | 'wcag' | 'ariaPatterns') => {
      const seen = new Set<string>();
      values.forEach((value, index) => {
        if (seen.has(value))
          ctx.addIssue({
            code: 'custom',
            path: [field, index],
            message: `duplicate ${field} key ${value}`,
          });
        seen.add(value);
      });
    };
    unique(
      index.rules.map((rule) => rule.id),
      'rules',
    );
    unique(
      index.wcag.map((criterion) => criterion.sc),
      'wcag',
    );
    unique(
      index.ariaPatterns.map((pattern) => pattern.name),
      'ariaPatterns',
    );
  });
export type DeepReadonly<T> = T extends object
  ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
  : T;

export type FixtureCoverage = DeepReadonly<z.infer<typeof FixtureCoverageSchema>>;
export type CodeBlock = DeepReadonly<z.infer<typeof CodeBlockSchema>>;
export type WcagReference = DeepReadonly<z.infer<typeof WcagReferenceSchema>>;
export type RuleKnowledge = DeepReadonly<z.infer<typeof RuleKnowledgeSchema>>;
export type AriaPatternKnowledge = DeepReadonly<z.infer<typeof AriaPatternKnowledgeSchema>>;
export type AriaPatternName = AriaPatternKnowledge['name'];
export type KnowledgeIndex = DeepReadonly<z.infer<typeof KnowledgeIndexSchema>>;
export type RuleFilters = Readonly<{
  engine?: string;
  layer?: string;
  sc?: string;
  tier?: RuleKnowledge['tier'];
}>;
export type RuleSummary = Pick<
  RuleKnowledge,
  'id' | 'engine' | 'title' | 'tier' | 'wcag' | 'documentation' | 'resourceUri'
> & { readonly layer: string };
