import { engineKeys } from '@clear-a11y/runner';
import { z } from 'zod';
import { MAX_APP_ID_LENGTH, MAX_PATH_LENGTH, MAX_URL_LENGTH } from './safety.js';

/**
 * Engines a client may pick. The AI judges and persona agents are not offered: this server never
 * calls a model (the calling agent is the judge) and personas need a config file.
 */
export const SELECTABLE_ENGINES = engineKeys().filter((k) => k !== 'ai' && k !== 'personas') as [
  string,
  ...string[],
];

export const MAX_URLS = 10;
export const MAX_CRAWL_PAGES = 50;
export const DEFAULT_CRAWL_PAGES = 10;
export const MAX_VIEWPORTS = 4;
export const TOP_FINDINGS = 20;
export const MAX_PAGE_SIZE = 100;
export const MAX_WALK_STOPS = 300;
export const MAX_APP_SCREENS = 20;

const TIER = z.enum(['violation', 'likely', 'needs-review']);
const url = z.string().min(1).max(MAX_URL_LENGTH);
const viewport = z
  .string()
  .regex(
    /^(desktop|mobile|reflow|\d{2,5}x\d{2,5})$/,
    'use desktop, mobile, reflow or WIDTHxHEIGHT',
  );
const scanId = z
  .string()
  .min(1)
  .max(64)
  .describe('The scanId returned by scan_url, scan_repo or scan_app.');

// ---------- inputs (raw shapes: the SDK turns them into JSON Schema) ----------

export const scanUrlInput = {
  url: url.optional().describe('One http(s) URL to scan. Use `urls` for several.'),
  urls: z.array(url).max(MAX_URLS).optional().describe(`Up to ${MAX_URLS} http(s) URLs to scan.`),
  viewports: z
    .array(viewport)
    .min(1)
    .max(MAX_VIEWPORTS)
    .optional()
    .describe('Viewports: desktop (default), mobile, reflow (320 px wide) or WIDTHxHEIGHT.'),
  engines: z
    .array(z.enum(SELECTABLE_ENGINES))
    .min(1)
    .optional()
    .describe('Only run these engines. Default: all deterministic engines.'),
  states: z
    .boolean()
    .optional()
    .describe(
      'Also open and scan hidden states (menus, dialogs, form errors). Default true; false is faster.',
    ),
  crawl: z
    .boolean()
    .optional()
    .describe('Also scan same-origin pages linked from the URLs. Default false.'),
  maxPages: z
    .number()
    .int()
    .min(1)
    .max(MAX_CRAWL_PAGES)
    .optional()
    .describe(`Page limit when crawling (default ${DEFAULT_CRAWL_PAGES}, max ${MAX_CRAWL_PAGES}).`),
  screenshots: z
    .boolean()
    .optional()
    .describe(
      'Save screenshot crops as evidence files (paths are returned, never images). Default true.',
    ),
};

export const scanRepoInput = {
  path: z
    .string()
    .min(1)
    .max(MAX_PATH_LENGTH)
    .describe(
      'Local directory of the source repo (absolute, or relative to the server working directory).',
    ),
  storybookStatic: z
    .string()
    .min(1)
    .max(MAX_PATH_LENGTH)
    .optional()
    .describe(
      'Path to a built Storybook (storybook-static) to scan story by story, when supported.',
    ),
  runDevServer: z
    .boolean()
    .optional()
    .describe(
      "Start the repo's dev server and scan it, when supported. Runs the repo's own code: only for trusted repos, and only when the user asked. Default false.",
    ),
};

export const scanAppInput = {
  appId: z
    .string()
    .min(1)
    .max(MAX_APP_ID_LENGTH)
    .describe(
      'The app to scan: its Android package name or iOS bundle id, e.g. "com.example.shop".',
    ),
  app: z
    .string()
    .min(1)
    .max(MAX_PATH_LENGTH)
    .optional()
    .describe(
      'App build to install first: .apk (Android), .app (iOS simulator) or .ipa. Absolute, or relative to the server working directory. Omit when the app is already installed.',
    ),
  platform: z
    .enum(['android', 'ios'])
    .optional()
    .describe('android or ios. Default: from the app file extension.'),
  screens: z
    .array(z.string().min(1).max(MAX_URL_LENGTH))
    .max(MAX_APP_SCREENS)
    .optional()
    .describe(
      `Deep links to scan, one per screen (max ${MAX_APP_SCREENS}), e.g. "myapp://settings". Default: the screen shown after launch.`,
    ),
  appiumUrl: z
    .string()
    .min(1)
    .max(MAX_URL_LENGTH)
    .optional()
    .describe(
      'Appium server on this machine (localhost, 127.0.0.1 or [::1]). Default http://127.0.0.1:4723.',
    ),
  keyboard: z
    .boolean()
    .optional()
    .describe(
      'Android only: also walk each screen with an external keyboard (Tab). Default false.',
    ),
  explore: z
    .boolean()
    .optional()
    .describe(
      'Also tap each control once and scan new screens it opens (bounded; never types text or taps buy, delete or sign-out controls). Default false.',
    ),
};

export const keyboardWalkInput = {
  url: url.describe('http(s) URL of the page to walk.'),
  viewport: viewport.optional().describe('desktop (default), mobile, reflow or WIDTHxHEIGHT.'),
  maxStops: z
    .number()
    .int()
    .min(1)
    .max(MAX_WALK_STOPS)
    .optional()
    .describe(`Most Tab presses (default 100, max ${MAX_WALK_STOPS}).`),
};

export const getFindingsInput = {
  scanId,
  tier: TIER.optional().describe('Only this tier.'),
  wcag: z
    .string()
    .regex(/^\d\.\d{1,2}\.\d{1,2}$/, 'a WCAG success criterion such as 1.4.3')
    .optional()
    .describe('Only findings for this WCAG success criterion, e.g. "2.4.7".'),
  engine: z
    .string()
    .max(64)
    .optional()
    .describe('Only this engine, e.g. "keyboard" or "engine-keyboard".'),
  ruleId: z
    .string()
    .max(128)
    .optional()
    .describe('Only this rule ("keyboard/focus-not-visible") or rule prefix ("keyboard").'),
  page: z
    .string()
    .max(MAX_URL_LENGTH)
    .optional()
    .describe('Only pages whose URL contains this text.'),
  findingId: z.string().max(128).optional().describe('Just this finding (use with detail: true).'),
  detail: z
    .boolean()
    .optional()
    .describe(
      'Include evidence: HTML snippet, accessibility tree, windowed focus path, measurements.',
    ),
  offset: z.number().int().min(0).optional().describe('Start index (default 0).'),
  limit: z
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE_SIZE)
    .optional()
    .describe(`Page size (default 25, max ${MAX_PAGE_SIZE}).`),
};

export const retestInput = {
  scanId: scanId
    .optional()
    .describe('The scanId of an earlier scan_url, scan_repo or retest in this session.'),
  report: z
    .string()
    .min(1)
    .max(MAX_PATH_LENGTH)
    .optional()
    .describe(
      'Path to an earlier report.json (absolute, or relative to the server working directory). Use instead of scanId.',
    ),
  review: z
    .string()
    .min(1)
    .max(MAX_PATH_LENGTH)
    .optional()
    .describe(
      'Path to a guided-review export: its manual findings are retested too (as yes/no questions unless they name an automated rule).',
    ),
  engines: z
    .array(z.enum(SELECTABLE_ENGINES))
    .min(1)
    .optional()
    .describe(
      'Only run these engines. Findings from engines that do not run become not-verifiable.',
    ),
  states: z
    .boolean()
    .optional()
    .describe('Also re-open hidden states (menus, dialogs, form errors). Default true.'),
  screenshots: z.boolean().optional().describe('Save screenshot crops as evidence. Default true.'),
};

export const REPORT_FORMATS = ['markdown', 'json', 'sarif', 'html'] as const;
export type McpReportFormat = (typeof REPORT_FORMATS)[number];

export const getReportInput = {
  scanId,
  format: z
    .enum(REPORT_FORMATS)
    .describe(
      'markdown (readable summary), json (canonical), sarif (code scanning) or html (for people).',
    ),
};

// ---------- outputs (structuredContent) ----------

const pageRef = z.object({ url: z.string(), state: z.string(), viewport: z.string() });
const focusStop = z.looseObject({
  index: z.number(),
  selector: z.string(),
  name: z.string().optional(),
  role: z.string().optional(),
  rect: z
    .object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() })
    .optional(),
  backward: z.boolean().optional(),
});

export const compactFindingSchema = z.looseObject({
  id: z.string(),
  ruleId: z.string(),
  tier: TIER,
  confidence: z.number(),
  wcag: z.array(z.string()),
  engine: z.string(),
  page: pageRef,
  selector: z.string(),
  role: z.string().optional(),
  message: z.string(),
  fix: z.string().optional(),
  question: z.string().optional(),
  source: z
    .looseObject({
      file: z.string(),
      line: z.number(),
      column: z.number().optional(),
      component: z.string().optional(),
    })
    .optional(),
  screenshot: z.string().optional(),
  pageText: z.record(z.string(), z.string()).optional(),
  focusPath: z.array(focusStop).optional(),
  focusPathLength: z.number().optional(),
  data: z.string().optional(),
});

export const summarySchema = z.object({
  total: z.number(),
  violation: z.number(),
  likely: z.number(),
  needsReview: z.number(),
});

export const scanOutput = {
  scanId: z.string(),
  kind: z.enum(['url', 'repo', 'app']),
  targets: z.array(z.string()),
  pagesScanned: z.number(),
  summary: summarySchema,
  topFindings: z.array(compactFindingSchema),
  moreFindings: z.number(),
  errors: z.array(
    z.object({ engine: z.string(), url: z.string(), state: z.string(), message: z.string() }),
  ),
  errorCount: z.number(),
  notices: z.array(z.string()),
  reportDir: z.string().optional(),
  untrusted: z.string(),
  next: z.string(),
};

export const keyboardWalkOutput = {
  url: z.string(),
  viewport: z.string(),
  stopCount: z.number(),
  stops: z.array(focusStop),
  backwardJumps: z.array(z.object({ from: z.number(), to: z.number() })),
  end: z.enum(['wrapped', 'cycle', 'max', 'frame']),
  cycle: z.array(z.string()).nullable(),
  fromTop: z.boolean(),
  untrusted: z.string(),
};

export const getFindingsOutput = {
  scanId: z.string(),
  total: z.number(),
  offset: z.number(),
  limit: z.number(),
  nextOffset: z.number().nullable(),
  findings: z.array(compactFindingSchema),
  untrusted: z.string(),
};

export const getReportOutput = {
  scanId: z.string(),
  format: z.enum(REPORT_FORMATS),
  path: z.string().optional(),
  bytes: z.number(),
  inline: z.boolean(),
  text: z.string().optional(),
  preview: z.string().optional(),
  untrusted: z.string(),
};

// ---------- knowledge tools (no browser, no network, no model) ----------

export const MAX_RULE_PAGE = 200;
const SOURCE = z.enum(['engine', 'ai', 'axe', 'lint']);
const SC_NUMBER = /^\d\.\d{1,2}\.\d{1,2}$/;

export const explainRuleInput = {
  ruleId: z
    .string()
    .min(1)
    .max(128)
    .describe(
      'A Clear A11Y rule id from a finding or list_rules, e.g. "keyboard/focus-not-visible", "static/image-alt" or "repo/jsx-a11y/alt-text". A unique last segment ("focus-not-visible") works too.',
    ),
};

export const lookupWcagInput = {
  query: z
    .string()
    .min(1)
    .max(120)
    .describe(
      'A WCAG 2.2 success criterion number ("2.4.7"), a guideline prefix ("2.4") or words from its title ("focus visible", "contrast").',
    ),
  limit: z
    .number()
    .int()
    .min(1)
    .max(87)
    .optional()
    .describe('Most criteria to return (default 10).'),
};

export const fixGuidanceInput = {
  scanId,
  findingId: z
    .string()
    .min(1)
    .max(128)
    .describe('The finding id from scan_url, scan_repo or get_findings.'),
};

export const fixContextInput = {
  scanId,
  findingId: z
    .string()
    .min(1)
    .max(128)
    .describe(
      'A finding id from scan_repo or get_findings (repo findings have a source file and line).',
    ),
  contextLines: z
    .number()
    .int()
    .min(3)
    .max(80)
    .optional()
    .describe('Lines of source before and after the finding (default 20).'),
};

export const ariaPatternInput = {
  name: z
    .string()
    .min(1)
    .max(64)
    .describe(
      'A widget: tabs, menu-button, menubar, combobox, listbox, dialog, disclosure or grid (common names such as "menu", "modal" or "autocomplete" work too).',
    ),
};

/** Longest component snippet check_widget reads (characters). */
export const MAX_WIDGET_SNIPPET = 100_000;

export const checkWidgetInput = {
  html: z
    .string()
    .min(1)
    .max(MAX_WIDGET_SNIPPET)
    .describe(
      'The markup of a component: HTML, or the JSX a component returns. Include the popup, list or panels the widget points at, so their roles can be checked.',
    ),
};

export const listRulesInput = {
  engine: z
    .string()
    .max(64)
    .optional()
    .describe('Engine or layer: static, keyboard, states, visual, at, widgets, ai, persona, repo.'),
  wcag: z
    .string()
    .regex(SC_NUMBER, 'a WCAG success criterion such as 1.4.3')
    .optional()
    .describe('Only rules for this WCAG success criterion, e.g. "2.4.7".'),
  tier: TIER.optional().describe('Only rules with this default tier.'),
  source: SOURCE.optional().describe(
    'engine (Clear A11Y browser engines), ai (AI judges), axe (axe-core via the static layer) or lint (repo source lint).',
  ),
  query: z.string().max(80).optional().describe('Text in the rule id, title or description.'),
  offset: z.number().int().min(0).optional().describe('Start index (default 0).'),
  limit: z
    .number()
    .int()
    .min(1)
    .max(MAX_RULE_PAGE)
    .optional()
    .describe(`Page size (default 50, max ${MAX_RULE_PAGE}).`),
};

const scRef = z.object({
  sc: z.string(),
  title: z.string(),
  level: z.string(),
  principle: z.string(),
  understanding: z.string(),
});
const link = z.object({ label: z.string(), url: z.string() });
const fixtureLink = z.object({ path: z.string(), url: z.string(), kind: z.string() });
const codeExample = z.object({ lang: z.string(), code: z.string() });
const toolCall = z.object({ tool: z.string(), args: z.record(z.string(), z.unknown()) });
const verifyPlan = z.object({
  rescan: toolCall.nullable(),
  thenFilter: toolCall.nullable(),
  cli: z.string(),
  steps: z.array(z.string()),
  note: z.string(),
});

export const explainRuleOutput = {
  id: z.string(),
  title: z.string(),
  source: SOURCE,
  engine: z.string(),
  layer: z.string(),
  tier: TIER,
  tierNote: z.string().optional(),
  wcag: z.array(scRef),
  whatItChecks: z.string(),
  whyItMatters: z.string(),
  whoItAffects: z.string().optional(),
  tiers: z.string().optional(),
  howToFix: z.string(),
  codeExamples: z.array(codeExample),
  correctPattern: z.array(fixtureLink),
  correctPatternExample: z.string().optional(),
  barrierExamples: z.array(fixtureLink),
  question: z.string().optional(),
  howDetected: z.string().optional(),
  limitations: z.string().optional(),
  retest: z.string().optional(),
  furtherReading: z.string().optional(),
  howToVerify: verifyPlan,
  docUrl: z.string(),
  links: z.array(link),
  note: z.string(),
};

export const lookupWcagOutput = {
  query: z.string(),
  matches: z.array(
    z.looseObject({
      sc: z.string(),
      title: z.string(),
      level: z.string(),
      principle: z.string(),
      since: z.string(),
      removed: z.boolean().optional(),
      understanding: z.string(),
      rules: z.array(
        z.object({
          id: z.string(),
          title: z.string(),
          tier: z.string(),
          source: SOURCE,
          engine: z.string(),
        }),
      ),
      coverage: z.looseObject({
        automated: z.boolean(),
        rules: z.record(z.string(), z.number()),
        benchmark: z.looseObject({ label: z.string(), generatedAt: z.string() }).nullable(),
        summary: z.string(),
      }),
    }),
  ),
  more: z.number(),
  note: z.string(),
};

const bundleFinding = z.looseObject({
  id: z.string(),
  ruleId: z.string(),
  tier: TIER,
  confidence: z.number(),
  wcag: z.array(z.string()),
  message: z.string(),
  fix: z.string().optional(),
  question: z.string().optional(),
});

export const fixContextOutput = {
  scanId: z.string(),
  findingId: z.string(),
  location: z.looseObject({
    file: z.string(),
    line: z.number(),
    column: z.number().optional(),
    component: z.string().optional(),
  }),
  findings: z.array(bundleFinding),
  guidance: z.looseObject({ ruleId: z.string(), howToFix: z.string() }),
  rules: z.array(
    z.looseObject({
      ruleId: z.string(),
      ruleTitle: z.string(),
      howToFix: z.string(),
      correctPattern: z.string().optional(),
      guideRuleId: z.string().optional(),
      docUrl: z.string().optional(),
    }),
  ),
  correctPattern: z.array(
    z.looseObject({ path: z.string(), url: z.string(), code: z.string().optional() }),
  ),
  source: z
    .looseObject({
      file: z.string(),
      firstLine: z.number(),
      lastLine: z.number(),
      focusLine: z.number(),
      text: z.string(),
      numbered: z.string(),
    })
    .optional(),
  sourceError: z.string().optional(),
  steps: z.array(z.string()),
  verify: z.looseObject({ cli: z.string(), mcp: z.looseObject({ tool: z.string() }) }),
  untrusted: z.string(),
};

export const fixGuidanceOutput = {
  scanId: z.string(),
  findingId: z.string(),
  ruleId: z.string(),
  tier: TIER,
  confidence: z.number(),
  message: z.string(),
  findingFix: z.string().optional(),
  question: z.string().optional(),
  location: z.looseObject({
    page: pageRef,
    selector: z.string(),
    role: z.string().optional(),
    name: z.string().optional(),
    source: z
      .looseObject({
        file: z.string(),
        line: z.number(),
        column: z.number().optional(),
        component: z.string().optional(),
        path: z.string().optional(),
      })
      .optional(),
  }),
  wcag: z.array(scRef),
  ruleKnown: z.boolean(),
  ruleTitle: z.string(),
  whyItMatters: z.string(),
  howToFix: z.string(),
  codeExamples: z.array(codeExample),
  correctPattern: z.array(fixtureLink),
  correctPatternExample: z.string().optional(),
  guideRuleId: z.string().optional(),
  steps: z.array(z.string()),
  verify: verifyPlan,
  docUrl: z.string().optional(),
  links: z.array(link),
  note: z.string(),
  untrusted: z.string(),
};

export const ariaPatternOutput = {
  kind: z.string(),
  title: z.string(),
  roles: z.array(z.string()),
  apg: z.string(),
  checks: z.array(z.object({ keys: z.array(z.string()), expect: z.string() })),
  relationships: z.array(
    z.object({
      attributes: z.array(z.string()),
      on: z.string(),
      pointsAt: z.array(z.string()),
      expect: z.string(),
      tier: z.enum(['violation', 'likely']),
      kind: z.string(),
      example: z.string(),
    }),
  ),
  rules: z.array(
    z.object({ id: z.string(), title: z.string(), tier: z.string(), docUrl: z.string() }),
  ),
  wcag: z.array(scRef),
  related: z.array(z.string()),
  note: z.string(),
};

export const checkWidgetOutput = {
  ruleId: z.string(),
  docUrl: z.string().nullable(),
  elements: z.number(),
  truncated: z.boolean(),
  problems: z.array(
    z.object({
      kind: z.string(),
      tier: TIER,
      wcag: z.array(z.string()),
      element: z.string(),
      line: z.number().nullable(),
      target: z.string(),
      targetRole: z.string().nullable(),
      expected: z.array(z.string()),
      message: z.string(),
    }),
  ),
  fix: z.string(),
  note: z.string(),
  untrusted: z.string(),
};

export const listRulesOutput = {
  total: z.number(),
  offset: z.number(),
  limit: z.number(),
  nextOffset: z.number().nullable(),
  rules: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      wcag: z.array(z.string()),
      tier: TIER,
      engine: z.string(),
      source: SOURCE,
      docUrl: z.string(),
    }),
  ),
};

const RETEST_STATUS = z.enum([
  'resolved',
  'resolved-differently',
  'still-open',
  'changed',
  'element-removed',
  'not-verifiable',
]);

export const retestOutput = {
  ...scanOutput,
  retest: z.object({
    previous: z.looseObject({
      file: z.string(),
      startedAt: z.string(),
      tool: z.object({ name: z.string(), version: z.string() }),
      findings: z.number(),
    }),
    /** The stored scan that was retested, when the call named a scanId. */
    previousScanId: z.string().optional(),
    headline: z.string(),
    counts: z.record(z.string(), z.number()),
    items: z.array(
      z.looseObject({
        previousId: z.string(),
        ruleId: z.string(),
        wcag: z.array(z.string()),
        selector: z.string(),
        url: z.string(),
        state: z.string(),
        viewport: z.string(),
        status: RETEST_STATUS,
        locatedBy: z.enum(['selector', 'source', 'role-name', 'text', 'none']),
        currentSelector: z.string().optional(),
        currentFindingIds: z.array(z.string()),
        note: z.string(),
        question: z.string().optional(),
        checks: z.array(z.object({ label: z.string(), passed: z.boolean().nullable() })),
        manual: z.boolean().optional(),
      }),
    ),
    moreItems: z.number(),
    newFindings: z.number(),
  }),
};
