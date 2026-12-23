import { z } from 'zod';

/**
 * Benchmark ground truth: what a human auditor would log for a fixture page.
 * Stored in fixtures/expected/<page path>.json.
 */
export const ExpectedIssueSchema = z.object({
  id: z.string(),
  /** First SC is the primary one used for recall-by-SC; others are accepted alternatives. */
  wcag: z.array(z.string()).min(1),
  selector: z.string(),
  /** Layer we expect to catch it (static, keyboard, states, visual, at, widgets, ai, persona, repo). */
  layer: z.string(),
  description: z.string(),
  ruleId: z.string().optional(),
  /** State in which the barrier shows (e.g. "form:invalid"); omitted = any state. */
  state: z.string().optional(),
  /** Where this expectation comes from (external suites: a link into the source's published list). */
  source: z.string().optional(),
  /**
   * What kind of barrier this is within its primary criterion, for split recall in the benchmark
   * report (#204, #208, #189): one of `RECALL_KINDS[<primary criterion>]`. Omitted = "other".
   */
  kind: z.string().optional(),
});
export type ExpectedIssue = z.infer<typeof ExpectedIssueSchema>;

/**
 * The kinds that split a criterion's recall in the benchmark report, with their labels, in report
 * order (#204, #208, #189). An expected issue whose primary criterion is listed here should have a
 * `kind`; issues without one count as "other".
 */
export const RECALL_KINDS = {
  /** 4.1.3: the action that shows the status message (#204 item 4). */
  '4.1.3': {
    press: 'Button press',
    submit: 'Form submit',
    input: 'Typing in a field',
    change: 'Changing a select or checkbox',
    load: 'Loading that finishes',
    timer: 'Timer',
  },
  /** 1.3.5: what is wrong with the field's autocomplete token (#208 item 5). */
  '1.3.5': {
    missing: 'Missing token',
    off: 'Token turned off',
    wrong: 'Valid token, wrong purpose',
    conflicting: 'Tokens that contradict each other',
    invalid: 'Invalid token',
  },
  /**
   * 4.1.2: which of name, role, state or value assistive technology gets wrong (#189 item 4).
   * - `name`: the accessible name or description is missing, wrong or not updated (no label, an
   *   icon-only button, a frame title that doesn't say what it holds, a name that stays "Play"
   *   after the control shows Pause, a name that carries instructions to an AI).
   * - `role`: the control isn't exposed as what it is: no role, the wrong role, hidden from the
   *   accessibility tree while focusable, its role lost inside another control, or a widget part
   *   (`aria-controls`, `aria-haspopup`) pointing at the wrong role.
   * - `state`: a state is missing, invalid or not updated after use (`aria-expanded`,
   *   `aria-selected`, `aria-checked`, `aria-pressed`, the active option).
   * - `value`: a value is missing or not updated after use (`aria-valuenow`, `aria-valuetext`).
   */
  '4.1.2': {
    name: 'Name or description missing or wrong',
    role: 'Role missing, wrong or hidden',
    state: 'State missing, invalid or not updated',
    value: 'Value missing or not updated',
  },
} as const satisfies Record<string, Record<string, string>>;

export const ExpectedPageSchema = z.object({
  $schema: z.string().optional(),
  page: z.string(),
  title: z.string(),
  correctPattern: z.boolean(),
  issues: z.array(ExpectedIssueSchema),
  /**
   * The success criteria the source evaluated on this page. When set, findings that share none of
   * them are counted as "outside the source's scope": not false positives and not noise, because
   * the source makes no claim about them. Omitted = every finding counts (seeded pages).
   */
  scope: z.array(z.string()).min(1).optional(),
  /** Where this page's expectations come from (external suites). */
  source: z.string().optional(),
  /**
   * A group the benchmark also scores on its own, so recall and precision can be read per group
   * (#187). W3C ACT examples are "objective" or "subjective": whether their rule's outcome needs
   * human judgment (fixtures/external/act-rules/rule-groups.json). Omitted = no group.
   */
  group: z.string().optional(),
});
export type ExpectedPage = z.infer<typeof ExpectedPageSchema>;

/** An outside source of test pages and its published issue list (ADR 0024). */
export const ExternalSourceSchema = z.object({
  /** Folder name under fixtures/external/ and the page prefix in combined results. */
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  name: z.string(),
  /** Home page of the source. */
  url: z.string().url(),
  /** The published issue list the expectations were built from. */
  issueList: z.string().url(),
  /** SPDX id or license name. */
  license: z.string(),
  /** License file, relative to fixtures/external/<id>/. */
  licenseFile: z.string(),
  /** Upstream commit or version that was vendored. */
  version: z.string(),
  /** Date the material was retrieved (YYYY-MM-DD). */
  retrieved: z.string(),
  /** Directory served for the scan, relative to fixtures/external/<id>/. */
  siteDir: z.string(),
  /** How the source's list became expected issues, in one or two sentences. */
  method: z.string(),
});
export type ExternalSource = z.infer<typeof ExternalSourceSchema>;

/** Expected findings for one external source: fixtures/expected/external/<id>.json. */
export const ExternalSuiteSchema = z.object({
  $schema: z.string().optional(),
  source: ExternalSourceSchema,
  pages: z.array(ExpectedPageSchema),
  /** Items in the source's list that are not scored, each with the reason. */
  excluded: z.array(
    z.object({
      item: z.string(),
      reason: z.string(),
      source: z.string().optional(),
    }),
  ),
});
export type ExternalSuite = z.infer<typeof ExternalSuiteSchema>;
