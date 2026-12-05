import { TierSchema, type ClearA11yConfigInput, type Tier } from '@clear-a11y/core';
import { engineKeys } from '@clear-a11y/runner';
import { z } from 'zod';

/** When the fixture scans without being asked. */
export const AUTO_SCAN_MODES = ['off', 'navigation', 'end'] as const;
export type AutoScanMode = (typeof AUTO_SCAN_MODES)[number];

const A11yOptionsSchema = z
  .object({
    autoScan: z.enum(AUTO_SCAN_MODES).default('off'),
    failOn: z.union([TierSchema, z.literal('off')]).default('violation'),
    baseline: z.string().min(1).optional(),
    interactive: z.boolean().default(false),
    engines: z.array(z.string()).optional(),
    screenshots: z.boolean().default(false),
    config: z.record(z.string(), z.unknown()).default({}),
  })
  .strict();

/** Options for the `a11y` fixture, set with `test.use({ a11yOptions: { ... } })` or in `use`. */
export interface A11yOptions {
  /**
   * `off` (default): scan only when the test calls `a11y.scan()` or the matcher.
   * `navigation`: scan each page the test lands on (new documents and client-side route changes).
   * `end`: scan the page as the test leaves it.
   */
  autoScan?: AutoScanMode;
  /**
   * Lowest tier that fails the test: `violation` (default), `likely`, `needs-review`, or `off` to
   * report without failing.
   */
  failOn?: Tier | 'off';
  /**
   * A previous report.json (from the reporter or `clear-a11y scan`). Findings it already has (same
   * stable id) are still reported but never fail a test: only new findings do. Relative paths are
   * resolved from the Playwright config's folder.
   */
  baseline?: string;
  /**
   * Also run the engines that press keys, click or resize (keyboard, states, visual, at, widgets,
   * personas). They run on a new tab in the test's browser context (same login), never on the
   * test's page. Off by default.
   */
  interactive?: boolean;
  /** Limit to these engine keys, e.g. `['static']`. Default: every engine enabled by `config`. */
  engines?: string[];
  /** Capture screenshot crops as evidence. Off by default (it fast-forwards CSS animations). */
  screenshots?: boolean;
  /** Clear A11Y config (engine toggles and options, AI provider, timeouts), as in a config file. */
  config?: ClearA11yConfigInput;
}

export interface ResolvedA11yOptions {
  autoScan: AutoScanMode;
  failOn: Tier | 'off';
  baseline?: string;
  interactive: boolean;
  engines?: string[];
  screenshots: boolean;
  config: ClearA11yConfigInput;
}

/** Validates the fixture options and fills in the defaults. Throws a readable error on bad input. */
export function resolveOptions(input: A11yOptions = {}): ResolvedA11yOptions {
  const parsed = A11yOptionsSchema.safeParse(input);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join('.') || 'a11yOptions'}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid a11yOptions: ${issues}`);
  }
  const { engines, baseline, config, ...rest } = parsed.data;
  if (engines) {
    const known = engineKeys();
    const unknown = engines.filter((e) => !known.includes(e));
    if (unknown.length)
      throw new Error(
        `Invalid a11yOptions: unknown engine "${unknown.join('", "')}". Use ${known.join(', ')}.`,
      );
  }
  return {
    ...rest,
    ...(engines ? { engines } : {}),
    ...(baseline ? { baseline } : {}),
    config: config as ClearA11yConfigInput,
  };
}

/** The Clear A11Y config for a scan: the user's config with the screenshot setting applied. */
export function scanConfig(options: ResolvedA11yOptions): ClearA11yConfigInput {
  const output = (options.config.output ?? {}) as NonNullable<ClearA11yConfigInput['output']>;
  return { ...options.config, output: { ...output, screenshots: options.screenshots } };
}
