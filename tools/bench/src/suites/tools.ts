/**
 * Criterion suites (fixtures/suites/<id>.json) that `bench:run -- --suite=<id>` runs, and the tools
 * they run head to head. No imports, so argument parsing stays light.
 */
export const CRITERION_SUITES = ['non-text-contrast'] as const;
export type CriterionSuiteId = (typeof CRITERION_SUITES)[number];

/** The tools a criterion suite runs on the same pages, in report order. */
export const SUITE_TOOLS = ['clear-a11y', 'axe-core', 'ibm-equal-access'] as const;
export type SuiteToolId = (typeof SUITE_TOOLS)[number];

export const TOOL_NAMES: Record<SuiteToolId, string> = {
  'clear-a11y': 'Clear A11Y',
  'axe-core': 'axe-core',
  'ibm-equal-access': 'IBM Equal Access',
};

export const isCriterionSuite = (suite: string): suite is CriterionSuiteId =>
  (CRITERION_SUITES as readonly string[]).includes(suite);

export const isSuiteTool = (tool: string): tool is SuiteToolId =>
  (SUITE_TOOLS as readonly string[]).includes(tool);
