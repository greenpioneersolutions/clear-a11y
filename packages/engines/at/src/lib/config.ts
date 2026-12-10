import { z } from 'zod';

/** Options under `at` in clear-a11y config. Unknown keys are ignored. */
export const AtConfigSchema = z.object({
  /** Real screen reader via Guidepup (macOS VoiceOver, Windows NVDA). Opt-in only; never in CI. */
  guidepup: z.boolean().default(false),
  /** With `guidepup`: press the real screen reader's "next item" key at most this many times. */
  guidepupMaxStops: z.number().int().positive().default(300),
  /**
   * Read every page with Guidepup's Virtual Screen Reader (in the page, offline) and check what
   * it would say: reading order, heading and landmark navigation, repeated announcements.
   */
  virtualScreenReader: z.boolean().default(true),
  /**
   * Stop the virtual screen reader after this many stops, so very long pages stay fast. A read
   * cap: reaching it is reported (reason `cap`, for each virtual-screen-reader rule), so the page
   * view becomes partial and loses its page hash. Raising it trades that back.
   */
  virtualMaxStops: z.number().int().positive().default(1_500),
  /** Press up to this many buttons per page to watch for status messages and toggles. 0 disables. */
  probeButtons: z.number().int().nonnegative().default(20),
  /** Submit up to this many forms empty per page to check error messages. 0 disables. */
  probeForms: z.number().int().nonnegative().default(3),
  /** A probe ends once the DOM has been quiet this long (ms)... */
  settleMs: z.number().int().positive().default(250),
  /** ...or after this long at most (ms). */
  maxSettleMs: z.number().int().positive().default(1_500),
  /** Stop starting new probes after this many ms, so big pages stay inside the scan timeout. */
  budgetMs: z.number().int().positive().default(20_000),
});
export type AtConfig = z.infer<typeof AtConfigSchema>;

export function parseAtConfig(section: unknown): AtConfig {
  return AtConfigSchema.parse(section ?? {});
}
