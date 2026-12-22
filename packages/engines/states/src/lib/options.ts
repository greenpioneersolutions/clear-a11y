import type { ClearA11yConfig } from '@clear-a11y/core';
import { z } from 'zod';

/** Options read from `config.states`. Validated here because core keeps engine sections loose. */
export const StatesOptionsSchema = z.object({
  /** Most states discovered per page and viewport. */
  maxStates: z.number().int().nonnegative().default(10),
  /** Most candidate controls tried per page and viewport. */
  maxCandidates: z.number().int().positive().default(60),
  /** Most forms submitted per page. */
  maxForms: z.number().int().nonnegative().default(5),
  /**
   * Most form controls (native, or custom ones built with ARIA roles) whose value is changed to
   * look for a change of context (SC 3.2.2), per page and viewport: on the page as loaded and in
   * the states it opens to reach hidden controls. Controls left over are reported as not checked
   * (`cap`, ADR 0026). `0` turns the check off.
   */
  maxInputs: z.number().int().nonnegative().default(25),
  /**
   * Time allowed for changing form controls (SC 3.2.2) per page and viewport, in ms, shared by the
   * page as loaded and the states it opens. Controls left when it runs out are reported as not
   * checked (`time-budget`, ADR 0026).
   */
  inputBudgetMs: z.number().int().positive().default(20_000),
  /** Time allowed for one action (click, hover, focus, submit) in ms. */
  candidateTimeoutMs: z.number().int().positive().default(2_000),
  /** Wait after an action before comparing the page, in ms. */
  settleMs: z.number().int().nonnegative().default(150),
  /** Total discovery budget per page and viewport, in ms. Default: 80% of `timeoutMs`. */
  budgetMs: z.number().int().positive().optional(),
  /** Viewport names where discovery runs. Default: every scanned viewport. */
  viewports: z.array(z.string()).optional(),
  /** Visible elements compared per snapshot (keeps huge pages bounded). */
  maxElements: z.number().int().positive().default(5_000),
});

export type StatesOptions = z.infer<typeof StatesOptionsSchema> & { budgetMs: number };
export type StatesOptionsInput = z.input<typeof StatesOptionsSchema>;

export function resolveStatesOptions(
  config: Pick<ClearA11yConfig, 'states' | 'timeoutMs'>,
  overrides: StatesOptionsInput = {},
): StatesOptions {
  const parsed = StatesOptionsSchema.parse({ ...config.states, ...overrides });
  return { ...parsed, budgetMs: parsed.budgetMs ?? Math.floor(config.timeoutMs * 0.8) };
}
