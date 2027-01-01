import { z } from 'zod';
import { parseFlowValue } from './flow-credentials.js';
import { nameWords, NEVER_PRESS_PHRASES, wordsHavePhrase } from './press-safety.js';

/**
 * Recorded flows (ADR 0035): a small, versioned JSON file that lists the steps of a journey
 * ("sign in, add a book to the basket, check out") and the points where a scan runs.
 *
 * A flow file is untrusted input. It is data, not code: this module only parses and validates it,
 * with no browser dependency. Every limit below is checked before anything runs, unknown fields are
 * refused, and URLs must be http: or https:. Replaying the steps is not part of core.
 */

/** The `format` value every flow file carries. */
export const FLOW_FORMAT = 'clear-a11y-flow';
/** The newest flow format version this reader supports. Older versions stay readable. */
export const FLOW_VERSION = 1;

/** Limits from ADR 0035, section 2 (and the decision of 2026-12-28 for the ones it left open). */
export const FLOW_LIMITS = {
  /** Largest flow file, in UTF-8 bytes. */
  maxBytes: 256 * 1024,
  /** Most steps in one flow. */
  maxSteps: 200,
  /** Most `scan` steps in one flow. */
  maxScanSteps: 50,
  /** Longest label, name, text, option or note. */
  maxText: 200,
  /** Longest flow id or `scan` state label. */
  maxLabel: 40,
  /** Longest URL (`start`, `go`, `waitFor.url`). */
  maxUrl: 2048,
  /** Longest CSS selector. */
  maxCss: 500,
  /** Longest `type` value (literal text or one placeholder). */
  maxValue: 1000,
  /** Most viewport names in a flow's `viewports`. */
  maxViewports: 20,
  /** Default time a step may take, in milliseconds. */
  defaultTimeoutMs: 10_000,
  /** Most time a step may take, in milliseconds. */
  maxTimeoutMs: 60_000,
  /**
   * Default replays of the flow per `scan` step and viewport, to rebuild the step for engines that
   * change the page (ADR 0035, section 4). Each replay repeats the journey's side effects (a
   * sign-in, a basket kept on the server), so it stays small. `flows.maxReplaysPerScan` in the
   * user's config sets it (Amendment 2); a flow file can't.
   */
  defaultReplaysPerScan: 3,
  /** The most `flows.maxReplaysPerScan` may be (ADR 0035, Amendment 2). */
  maxReplaysPerScan: 50,
} as const;

/** The step kinds of flow format version 1. */
export const FLOW_STEP_KINDS = [
  'go',
  'click',
  'type',
  'select',
  'check',
  'press',
  'waitFor',
  'scan',
] as const;
export type FlowStepKind = (typeof FLOW_STEP_KINDS)[number];

/** Named keys a `press` step may use. Any single printable character is allowed too. */
export const FLOW_KEYS = [
  'Enter',
  'Escape',
  'Tab',
  'Space',
  'Backspace',
  'Delete',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
] as const;

// Each pattern is anchored and uses one character class, so matching is linear (no ReDoS).
const LABEL_RE = /^[A-Za-z0-9-]+$/;
const ROLE_RE = /^[a-z][a-z-]*$/;

/**
 * True when `s` starts with a Playwright selector-engine prefix (`xpath=`, `text=`,
 * `data-testid=`...): an identifier, optional spaces, then `=`. No CSS selector starts that way.
 * Read by hand, in one pass.
 */
function hasEnginePrefix(s: string): boolean {
  let i = 0;
  const isIdent = (c: string) => /[A-Za-z0-9_-]/.test(c);
  if (i >= s.length || !/[A-Za-z_]/.test(s.charAt(i))) return false;
  while (i < s.length && isIdent(s.charAt(i))) i++;
  while (i < s.length && (s.charAt(i) === ' ' || s.charAt(i) === '\t')) i++;
  return s.charAt(i) === '=';
}

/** True when the string holds a C0 control character or DEL. Checked by hand. */
function hasControlChar(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) return true;
  }
  return false;
}

/** Plain text: at most `max` characters, not empty after trimming, no control characters. */
const plainText = (max: number, what: string) =>
  z
    .string()
    .max(max, `${what} must be at most ${max} characters`)
    .refine((s) => s.trim().length > 0, `${what} must not be empty`)
    .refine((s) => !hasControlChar(s), `${what} must not contain control characters`);

const label = (what: string) =>
  z
    .string()
    .min(1, `${what} must not be empty`)
    .max(FLOW_LIMITS.maxLabel, `${what} must be at most ${FLOW_LIMITS.maxLabel} characters`)
    .regex(LABEL_RE, `${what} may use only letters, digits and dashes`);

/**
 * Why `url` can't be used as a web address, or undefined when it can. A relative URL is resolved
 * against `base`. The scheme is read from the URL parser, so tricks like `java\tscript:` or
 * upper-case schemes are seen as the parser (and the browser) sees them.
 */
export function flowUrlProblem(url: string, base?: string): string | undefined {
  if (url.length > FLOW_LIMITS.maxUrl) return `must be at most ${FLOW_LIMITS.maxUrl} characters`;
  let parsed: URL;
  try {
    parsed = base === undefined ? new URL(url) : new URL(url, base);
  } catch {
    return base === undefined
      ? 'must be an absolute http:// or https:// URL'
      : 'is not a valid URL';
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return `must be an http:// or https:// URL (${parsed.protocol} is not allowed)`;
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return 'must not contain a user name or password';
  }
  return undefined;
}

/**
 * Resolves a `go` URL against the flow's `start`. Call it only on a validated flow: it throws when
 * the result isn't an http: or https: URL.
 */
export function resolveFlowUrl(url: string, start: string): string {
  const problem = flowUrlProblem(url, start);
  if (problem) throw new Error(`Flow URL ${problem}.`);
  return new URL(url, start).href;
}

/** Pseudo-classes only Playwright's CSS engine understands (they match text, run regexes or measure layout). */
export const PLAYWRIGHT_PSEUDO_CLASSES: readonly string[] = [
  'text',
  'text-is',
  'text-matches',
  'has-text',
  'visible',
  'nth-match',
  'light',
  'left-of',
  'right-of',
  'above',
  'below',
  'near',
];

/**
 * The first Playwright-only pseudo-class in `css` (`:has-text(`, `:text-matches(`...), or
 * undefined. Read by hand: after each `:` the name is read up to the first character that can't
 * be part of it. A backslash inside a pseudo-class name (an escaped name) counts as one, since it
 * could spell any of them.
 */
export function playwrightPseudoClass(css: string): string | undefined {
  for (let i = css.indexOf(':'); i >= 0; i = css.indexOf(':', i + 1)) {
    let j = i + 1;
    if (css.charAt(j) === ':') continue; // a pseudo-element such as ::before
    while (j < css.length && /[A-Za-z0-9-]/.test(css.charAt(j))) j++;
    if (css.charAt(j) === '\\') return 'an escaped pseudo-class';
    const name = css.slice(i + 1, j).toLowerCase();
    if (PLAYWRIGHT_PSEUDO_CLASSES.includes(name)) return `:${name}`;
  }
  return undefined;
}

/**
 * Why `css` can't be used as a flow's CSS selector, or undefined when it can. The runner always
 * uses it as CSS; this also refuses the strings that would reach Playwright's other selector
 * engines if it ever weren't (`>>` chains, `xpath=`, `internal:`, `//`, quoted text).
 */
export function flowCssProblem(css: string): string | undefined {
  if (css.trim().length === 0) return 'must not be empty';
  if (css.length > FLOW_LIMITS.maxCss) return `must be at most ${FLOW_LIMITS.maxCss} characters`;
  if (hasControlChar(css)) return 'must not contain control characters';
  if (css.includes('>>')) return 'must be a CSS selector; `>>` chains are not allowed';
  const head = css.trimStart();
  if (
    hasEnginePrefix(head) ||
    head.toLowerCase().startsWith('internal:') ||
    head.startsWith('//') ||
    head.startsWith('..') ||
    head.startsWith('"') ||
    head.startsWith("'")
  ) {
    return 'must be a CSS selector, not a Playwright selector (xpath=, text=, internal:...)';
  }
  // A comment between `:` and a name would hide a Playwright pseudo-class from the check below.
  if (css.includes('/*')) return 'must not contain CSS comments (`/*`)';
  const pseudo = playwrightPseudoClass(css);
  if (pseudo) {
    return `must be plain CSS; ${pseudo} is a Playwright pseudo-class (text and layout matching are not allowed)`;
  }
  return undefined;
}

/** True when `key` is a key a `press` step may use: a named key or one printable character. */
export function isFlowKey(key: string): boolean {
  if ((FLOW_KEYS as readonly string[]).includes(key)) return true;
  const chars = [...key];
  if (chars.length !== 1) return false;
  const code = key.codePointAt(0) ?? 0;
  return code > 0x20 && code !== 0x7f && !(code >= 0x80 && code < 0xa0);
}

const timeoutMs = z
  .number()
  .int('timeoutMs must be a whole number of milliseconds')
  .positive('timeoutMs must be positive')
  .max(FLOW_LIMITS.maxTimeoutMs, `timeoutMs must be at most ${FLOW_LIMITS.maxTimeoutMs}`)
  .optional()
  .describe(
    `How long the step may take, in milliseconds. Default ${FLOW_LIMITS.defaultTimeoutMs}, at most ${FLOW_LIMITS.maxTimeoutMs}.`,
  );
const note = plainText(FLOW_LIMITS.maxText, 'note')
  .optional()
  .describe('A comment for people. Ignored when the flow runs.');

const stepUrl = z
  .string()
  .min(1, 'url must not be empty')
  .max(FLOW_LIMITS.maxUrl, `url must be at most ${FLOW_LIMITS.maxUrl} characters`)
  .refine((s) => !hasControlChar(s), 'url must not contain control characters');

export const FlowTargetSchema = z
  .union([
    z
      .strictObject({
        role: z
          .string()
          .max(FLOW_LIMITS.maxLabel, `role must be at most ${FLOW_LIMITS.maxLabel} characters`)
          .regex(ROLE_RE, 'role must be an ARIA role name, such as "button" or "link"')
          .describe('ARIA role, such as `button`, `link` or `textbox`.'),
        name: plainText(FLOW_LIMITS.maxText, 'name').describe('Accessible name.'),
      })
      .describe('An element by its ARIA role and accessible name (preferred).'),
    z
      .strictObject({
        label: plainText(FLOW_LIMITS.maxText, 'label').describe('Text of the label.'),
      })
      .describe('A form field by its label.'),
    z
      .strictObject({
        text: plainText(FLOW_LIMITS.maxText, 'text').describe('Visible text.'),
      })
      .describe('An element by its visible text.'),
    z
      .strictObject({
        css: z
          .string()
          .superRefine((css, ctx) => {
            const problem = flowCssProblem(css);
            if (problem) ctx.addIssue({ code: 'custom', message: `css ${problem}` });
          })
          .describe('A CSS selector. Always used as CSS.'),
      })
      .describe('An element by a CSS selector, for elements with no usable name.'),
  ])
  .describe(
    'One element, named by role and name, label, visible text or CSS. Role, label and text matches are exact after trimming spaces and ignoring case.',
  );
export type FlowTarget = z.infer<typeof FlowTargetSchema>;

const step = <K extends FlowStepKind, S extends z.ZodRawShape>(kind: K, shape: S) =>
  z.strictObject({ do: z.literal(kind), ...shape, timeoutMs, note });

export const FlowGoStepSchema = step('go', {
  url: stepUrl.describe('Address to load, absolute or relative to `start`. http: or https: only.'),
}).describe('Loads a URL and waits for the page to settle.');

export const FlowClickStepSchema = step('click', { target: FlowTargetSchema }).describe(
  'Clicks the target.',
);

export const FlowTypeStepSchema = step('type', {
  target: FlowTargetSchema,
  value: z
    .string()
    .max(FLOW_LIMITS.maxValue, `value must be at most ${FLOW_LIMITS.maxValue} characters`)
    .superRefine((value, ctx) => {
      const parsed = parseFlowValue(value);
      if (!parsed.ok) ctx.addIssue({ code: 'custom', message: `value ${parsed.error}` });
    })
    .describe(
      'Literal text, or exactly one placeholder: `${env:CLEAR_A11Y_FLOW_NAME}` or `${secret:name}`. Write `$${` for literal text that contains `${`.',
    ),
}).describe('Clears the field and types the value.');

export const FlowSelectStepSchema = step('select', {
  target: FlowTargetSchema,
  option: plainText(FLOW_LIMITS.maxText, 'option').describe('Visible text or value of the option.'),
}).describe('Chooses an option of a select element.');

export const FlowCheckStepSchema = step('check', {
  target: FlowTargetSchema,
  checked: z.boolean().optional().describe('true (the default) checks the box, false unchecks it.'),
}).describe('Checks or unchecks a checkbox or radio button.');

export const FlowPressStepSchema = step('press', {
  key: z
    .string()
    .refine(
      isFlowKey,
      `key must be one key: ${FLOW_KEYS.join(', ')} or a single printable character`,
    )
    .describe('One key, such as `Enter`, `Escape`, `Tab` or `ArrowDown`. No key combinations.'),
  target: FlowTargetSchema.optional().describe('Element to press the key on.'),
}).describe('Presses one key.');

export const FlowWaitForStepSchema = step('waitFor', {
  target: FlowTargetSchema.optional().describe('Wait until this element is visible.'),
  text: plainText(FLOW_LIMITS.maxText, 'text')
    .optional()
    .describe('Wait until this text is visible.'),
  url: stepUrl.optional().describe('Wait until the address contains this text.'),
})
  .superRefine((s, ctx) => {
    const given = [s.target, s.text, s.url].filter((v) => v !== undefined).length;
    if (given !== 1) {
      ctx.addIssue({
        code: 'custom',
        message: 'waitFor needs exactly one of target, text or url',
      });
    }
  })
  .describe('Waits until a target or text is visible, or the address contains a URL.');

export const FlowScanStepSchema = step('scan', {
  state: label('state').describe(
    'Label for this point in the flow. Findings get the page state `<flow id>/<state>`.',
  ),
}).describe('Scans the page as it is now.');

export const FlowStepSchema = z.discriminatedUnion(
  'do',
  [
    FlowGoStepSchema,
    FlowClickStepSchema,
    FlowTypeStepSchema,
    FlowSelectStepSchema,
    FlowCheckStepSchema,
    FlowPressStepSchema,
    FlowWaitForStepSchema,
    FlowScanStepSchema,
  ],
  { error: () => `do must be one of: ${FLOW_STEP_KINDS.join(', ')}` },
);
export type FlowStep = z.infer<typeof FlowStepSchema>;
export type FlowTypeStep = z.infer<typeof FlowTypeStepSchema>;
export type FlowScanStep = z.infer<typeof FlowScanStepSchema>;

/** The flow file, version 1. Strict: unknown fields are refused, not ignored. */
export const FlowSchema = z
  .strictObject({
    format: z
      .literal(FLOW_FORMAT, `format must be "${FLOW_FORMAT}"`)
      .describe(`Always \`${FLOW_FORMAT}\`.`),
    version: z
      .literal(FLOW_VERSION, `version must be ${FLOW_VERSION}`)
      .describe('Format version. This reader supports version 1.'),
    id: label('id').describe(
      'Letters, digits and dashes, unique within a run. The first part of every page state.',
    ),
    name: plainText(FLOW_LIMITS.maxText, 'name').describe('Plain words, shown in reports.'),
    start: z
      .string()
      .superRefine((url, ctx) => {
        const problem = flowUrlProblem(url);
        if (problem) ctx.addIssue({ code: 'custom', message: `start ${problem}` });
      })
      .describe('The absolute http:// or https:// URL the flow opens first.'),
    viewports: z
      .array(plainText(FLOW_LIMITS.maxText, 'viewport name'))
      .min(1, 'viewports must list at least one viewport name')
      .max(
        FLOW_LIMITS.maxViewports,
        `viewports must list at most ${FLOW_LIMITS.maxViewports} names`,
      )
      .optional()
      .describe("Names from the config's `viewports`. The flow runs only at these."),
    restore: z
      .enum(['replay', 'none'])
      .optional()
      .describe(
        '`replay` (the default) lets engines that reset the page replay the flow up to a scan step. `none`, for journeys with side effects, skips that work and reports it as not checked.',
      ),
    startSignedOut: z
      .boolean()
      .optional()
      .describe(
        'Start without the session in `auth.storageState`, for example to scan the sign-in page.',
      ),
    steps: z
      .array(FlowStepSchema)
      .min(1, 'steps must list at least one step')
      .max(FLOW_LIMITS.maxSteps, `steps must list at most ${FLOW_LIMITS.maxSteps} steps`),
  })
  .superRefine((flow, ctx) => {
    const states = new Map<string, number>();
    let scans = 0;
    flow.steps.forEach((s, i) => {
      if (s.do === 'go' && flowUrlProblem(flow.start) === undefined) {
        const problem = flowUrlProblem(s.url, flow.start);
        if (problem) {
          ctx.addIssue({ code: 'custom', path: ['steps', i, 'url'], message: `url ${problem}` });
        }
      }
      if (s.do === 'scan') {
        scans++;
        const key = s.state.toLowerCase();
        const first = states.get(key);
        if (first === undefined) states.set(key, i);
        else {
          ctx.addIssue({
            code: 'custom',
            path: ['steps', i, 'state'],
            message: `state "${s.state}" is already used by step ${first + 1}; each scan step needs its own label`,
          });
        }
      }
    });
    if (scans === 0 && flow.steps.length > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['steps'],
        message: 'steps must include at least one scan step',
      });
    } else if (scans > FLOW_LIMITS.maxScanSteps) {
      ctx.addIssue({
        code: 'custom',
        path: ['steps'],
        message: `steps may include at most ${FLOW_LIMITS.maxScanSteps} scan steps (found ${scans})`,
      });
    }
  })
  .describe('A recorded flow: the steps of a journey and the points where a scan runs.');
export type Flow = z.infer<typeof FlowSchema>;
export type FlowInput = z.input<typeof FlowSchema>;

/** One problem in a flow file: where it is (`steps[3].target.label`) and what is wrong. */
export interface FlowIssue {
  path: string;
  message: string;
}

export type ParseFlowResult = { ok: true; flow: Flow } | { ok: false; issues: FlowIssue[] };

/** `["steps", 3, "target"]` as `steps[3].target`. Step numbers in messages count from 1. */
function formatPath(path: readonly PropertyKey[]): string {
  let out = '';
  for (const p of path) {
    if (typeof p === 'number') out += `[${p}]`;
    else out += out === '' ? String(p) : `.${String(p)}`;
  }
  return out;
}

/** UTF-8 length of a string, stopping early once it passes `limit`. */
function utf8LengthOver(s: string, limit: number): boolean {
  // Every UTF-16 code unit takes at least one UTF-8 byte, so a long string is over at once.
  if (s.length > limit) return true;
  return new TextEncoder().encode(s).length > limit;
}

const sizeIssue = (): FlowIssue => ({
  path: '',
  message: `the flow file is larger than ${FLOW_LIMITS.maxBytes / 1024} KiB`,
});

/**
 * Parses and validates a flow: JSON text (a string) or an already-parsed value (for example a flow
 * sent inline to the MCP server). Nothing in the flow runs or is resolved here: placeholders are
 * checked for syntax and allowed names only (see `resolveFlowPlaceholders`).
 *
 * The format and version are checked first, so a newer file is refused with a message naming both
 * rather than with a list of fields this reader doesn't know.
 */
export function parseFlow(input: unknown): ParseFlowResult {
  let value: unknown = input;
  if (typeof input === 'string') {
    if (utf8LengthOver(input, FLOW_LIMITS.maxBytes)) return { ok: false, issues: [sizeIssue()] };
    try {
      value = JSON.parse(input);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      return { ok: false, issues: [{ path: '', message: `the flow file is not JSON: ${detail}` }] };
    }
  } else {
    let text: string | undefined;
    try {
      text = JSON.stringify(input);
    } catch {
      text = undefined;
    }
    if (text === undefined) {
      return { ok: false, issues: [{ path: '', message: 'the flow could not be read as JSON' }] };
    }
    if (utf8LengthOver(text, FLOW_LIMITS.maxBytes)) return { ok: false, issues: [sizeIssue()] };
  }

  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, issues: [{ path: '', message: 'a flow must be a JSON object' }] };
  }
  const head = value as { format?: unknown; version?: unknown };
  if (head.format !== FLOW_FORMAT) {
    const got =
      typeof head.format === 'string' ? JSON.stringify(head.format.slice(0, 80)) : 'missing';
    return {
      ok: false,
      issues: [
        {
          path: 'format',
          message: `unknown flow format (${got}); this reader supports "${FLOW_FORMAT}" up to version ${FLOW_VERSION}`,
        },
      ],
    };
  }
  if (typeof head.version === 'number' && Number.isInteger(head.version)) {
    if (head.version > FLOW_VERSION) {
      return {
        ok: false,
        issues: [
          {
            path: 'version',
            message: `this flow is "${FLOW_FORMAT}" version ${head.version}; this reader supports up to version ${FLOW_VERSION}`,
          },
        ],
      };
    }
  }

  const parsed = FlowSchema.safeParse(value);
  if (parsed.success) return { ok: true, flow: parsed.data };
  return {
    ok: false,
    issues: parsed.error.issues.map((i) => ({ path: formatPath(i.path), message: i.message })),
  };
}

/** Issues as one line each, `steps[3].target: ...`, for error messages and the CLI. */
export function formatFlowIssues(issues: readonly FlowIssue[]): string {
  return issues.map((i) => (i.path ? `${i.path}: ${i.message}` : i.message)).join('\n');
}

/** The page state a `scan` step gives its findings: `<flow id>/<state label>`. */
export function flowState(flow: Pick<Flow, 'id'>, step: Pick<FlowScanStep, 'state'>): string {
  return `${flow.id}/${step.state}`;
}

/** A target as people read it in reports: `button "Sign in"`, `label "Email"`, `css "#email"`. */
export function describeFlowTarget(target: FlowTarget): string {
  if ('role' in target) return `${target.role} ${JSON.stringify(target.name)}`;
  if ('label' in target) return `label ${JSON.stringify(target.label)}`;
  if ('text' in target) return `text ${JSON.stringify(target.text)}`;
  return `css ${JSON.stringify(target.css)}`;
}

/**
 * One step as people read it in reports and logs. A `type` step shows its value as written in the
 * flow file: a placeholder (`${secret:shop-password}`) or literal test data, never a resolved
 * value (ADR 0036, section 4).
 */
export function describeFlowStep(step: FlowStep): string {
  switch (step.do) {
    case 'go':
      return `go to ${step.url}`;
    case 'click':
      return `click ${describeFlowTarget(step.target)}`;
    case 'type':
      return `type into ${describeFlowTarget(step.target)}: ${step.value}`;
    case 'select':
      return `select ${JSON.stringify(step.option)} in ${describeFlowTarget(step.target)}`;
    case 'check':
      return `${step.checked === false ? 'uncheck' : 'check'} ${describeFlowTarget(step.target)}`;
    case 'press':
      return step.target
        ? `press ${step.key} on ${describeFlowTarget(step.target)}`
        : `press ${step.key}`;
    case 'waitFor':
      if (step.target) return `wait for ${describeFlowTarget(step.target)}`;
      if (step.text !== undefined) return `wait for text ${JSON.stringify(step.text)}`;
      return `wait for the address to contain ${JSON.stringify(step.url ?? '')}`;
    case 'scan':
      return `scan "${step.state}"`;
  }
}

/**
 * Words that commit a form or a booking, on top of `NEVER_PRESS_PHRASES`: a page reached by a
 * recorded flow never presses these either. Off flow pages they stay pressable for engines that
 * don't add them, so the state explorer can still press a dialog's "Cancel" or "Clear filters"
 * under its route guard.
 */
export const COMMIT_ONLY_PHRASES: readonly string[] = [
  'order',
  'send',
  'submit',
  'confirm',
  'reserve',
  'book',
  'subscribe',
  'clear',
  'cancel',
];

/**
 * Phrases that commit something on a page reached by a recorded flow (ADR 0035, Consequences): a
 * flow may be signed in, so exploring its pages must never pay, order, delete or send anything.
 * Matched as whole words, ignoring case, against a control's accessible name. Each entry is one
 * or more lower-case words. It is the never-press list every engine shares (`NEVER_PRESS_PHRASES`,
 * #119) plus `COMMIT_ONLY_PHRASES`, so it covers at least every word engine-at's probes treat as
 * unsafe (`UNSAFE_CONTROL_NAME`), and leans to caution: a sign-in "Submit" matches too.
 */
export const COMMIT_PHRASES: readonly string[] = [
  ...new Set([...NEVER_PRESS_PHRASES, ...COMMIT_ONLY_PHRASES]),
];

/**
 * True when a control's accessible name holds a commit-like phrase as whole words, ignoring case:
 * "Place order", "Pay £20", "Remove item", "Submit" and "DELETE" match; "Payment details" and
 * "Removed" don't. Pure. On a flow page the state explorer never activates such a control,
 * engines that press controls skip it, and a flow whose own steps press one makes no replays by
 * default (ADR 0035, Amendment 1).
 */
export function isCommitLikeName(name: string): boolean {
  return wordsHavePhrase(nameWords(name), COMMIT_PHRASES);
}

/**
 * True when a control may be activated (clicked, or pressed with Enter or Space) on a page a
 * recorded flow reached, which may act for a signed-in account: its accessible name has words
 * and none of them is a commit-like phrase (`isCommitLikeName`). An empty name, or one with no
 * letters or digits, is unreadable, and an unreadable control is never activated there
 * (ADR 0035, Amendments 1 and 2). Pure.
 */
export function isSafeToActivateOnFlow(name: string | null | undefined): boolean {
  const text = name ?? '';
  return nameWords(text).length > 0 && !isCommitLikeName(text);
}

/** The words a target names its element by (role name, label or text); none for a `css` target. */
function targetName(target: FlowTarget): string | undefined {
  if ('role' in target) return target.name;
  if ('label' in target) return target.label;
  if ('text' in target) return target.text;
  return undefined;
}

/**
 * What the live run read from the element a `click` or targeted `press` step acted on, just
 * before it acted: its name (accessible name parts and text), and whether it is a form field
 * (a text field, select, text area or other input that isn't a button), where Enter submits the
 * form. Read from the page, so it is untrusted data: only ever compared, never shown.
 */
export interface FlowControlSeen {
  name?: string;
  field: boolean;
  /**
   * True when the element holds another control whose name couldn't be read (an icon-only
   * button, a frame or embedded object, a custom element drawing from a closed shadow root): a
   * click on the element could land on it, so the step fails closed as `unknown`.
   */
  nestedUnreadable?: boolean;
  /**
   * The names of the controls inside the element (each cut short), kept apart from `name` so a
   * nested "Delete" neither counts as the element's own name (3.3.4's pressed controls) nor gets
   * pushed past `name`'s length limit. Each is judged on its own by `flowStepRisk`.
   */
  nestedNames?: readonly string[];
}

/** Roles of targets that name a form field, where Enter or Space may submit the form. */
const FIELD_ROLES = new Set([
  'textbox',
  'searchbox',
  'combobox',
  'spinbutton',
  'listbox',
  'slider',
  'checkbox',
  'radio',
  'switch',
]);

/** Keys that activate the focused control: Enter and Space. */
const activatesControl = (key: string): boolean =>
  key === 'Enter' || key === 'Space' || key === ' ';

/** Why a step may commit something, for `flowStepRisk`. */
export type FlowStepRisk = { kind: 'commit'; reason: string } | { kind: 'unknown'; reason: string };

/**
 * Whether replaying `step` could commit something (ADR 0035, Amendment 1). It fails
 * closed: a step is `unknown` when the check can't tell. Pure.
 * - A `click` is `commit` when its target's name or the name the live run read (`seen`) is
 *   commit-like, and `unknown` when there is no name at all (a `css` target with nothing read).
 * - A `press` with no target is `unknown`: the key goes to whatever has focus.
 * - A targeted `press` of a key other than Enter or Space activates nothing and is harmless.
 *   Enter or Space on a form field is `unknown` (Enter submits the form); on any other control it
 *   is judged by name like a click.
 * - Other steps (`go`, `type`, `select`, `check`, `waitFor`, `scan`) are harmless here.
 */
export function flowStepRisk(step: FlowStep, seen?: FlowControlSeen): FlowStepRisk | undefined {
  let target: FlowTarget;
  if (step.do === 'press') {
    if (!step.target) {
      return { kind: 'unknown', reason: 'presses a key without a target, on whatever has focus' };
    }
    target = step.target;
    if (!activatesControl(step.key)) return undefined;
    // Either sign of a field counts: the live run's reading or the file's target.
    const field =
      seen?.field === true ||
      'label' in target ||
      ('role' in target && FIELD_ROLES.has(target.role));
    if (field) {
      return {
        kind: 'unknown',
        reason: `presses ${step.key} in a form field, which can submit the form`,
      };
    }
  } else if (step.do === 'click') {
    target = step.target;
  } else {
    return undefined;
  }
  // A name with no letter or digit (a glyph such as "×", a dash, a zero-width space) says
  // nothing: it counts as no name.
  const names = [targetName(target), seen?.name]
    .map((n) => n?.trim() ?? '')
    .filter((n) => nameWords(n).length > 0);
  if (names.some(isCommitLikeName)) {
    return { kind: 'commit', reason: 'presses a control that looks like a commitment' };
  }
  if ((seen?.nestedNames ?? []).some(isCommitLikeName)) {
    return {
      kind: 'commit',
      reason: 'presses a control that holds another control that looks like a commitment',
    };
  }
  if (seen?.nestedUnreadable === true) {
    return {
      kind: 'unknown',
      reason: 'presses a control that holds another control whose name could not be read',
    };
  }
  if (names.length === 0) {
    return { kind: 'unknown', reason: 'presses a control whose name could not be read' };
  }
  return undefined;
}

/**
 * The first step before step `index` (from 0) that replaying could commit something with
 * (`flowStepRisk`), judged on the names the live run read (`seen`, by step number from 0) and the
 * flow file's targets. Replaying the flow up to a later `scan` step would press it again (place
 * another order), so by default no replay is made for such a step (ADR 0035, Amendment 1).
 * Its number from 0 and why, or undefined. Pure.
 */
export function riskyStepBefore(
  flow: Pick<Flow, 'steps'>,
  index: number,
  seen?: ReadonlyMap<number, FlowControlSeen>,
): (FlowStepRisk & { index: number }) | undefined {
  for (const [i, step] of flow.steps.slice(0, Math.max(0, index)).entries()) {
    const risk = flowStepRisk(step, seen?.get(i));
    if (risk) return { ...risk, index: i };
  }
  return undefined;
}
