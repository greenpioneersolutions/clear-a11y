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
  /**
   * Type into, or change, up to this many search, filter, counted and number fields, selects,
   * checkboxes and radios per page to watch for status messages. 0 disables.
   */
  probeFields: z.number().int().nonnegative().default(6),
  /**
   * After a press, a change or typing settles, keep listening up to this long (ms) while a timer
   * the action started is due to fire, so a message shown late (a slow save, a debounced search)
   * is caught. 0 disables.
   */
  lateMessageMs: z.number().int().nonnegative().default(3_000),
  /** Total time per page view spent listening for late messages (ms). */
  lateBudgetMs: z.number().int().nonnegative().default(6_000),
  /**
   * After a fresh load, with no user action, watch this long (ms after the load event) for status
   * messages the page's own timers show or announce (a session warning, an autosave "Saved", a
   * "3 new results" notice). The probe waits only while a page timer is due in that window.
   * 0 disables.
   */
  timedMessageMs: z.number().int().nonnegative().default(2_000),
  /** Submit up to this many forms empty per page to check error messages. 0 disables. */
  probeForms: z.number().int().nonnegative().default(3),
  /**
   * Focus up to this many fields (with a focus handler) and press up to this many buttons (with a
   * click handler) per page to find messages that disappear before they can be read. 0 disables.
   */
  transientMessages: z.number().int().nonnegative().default(6),
  /** Time budget for that probe (ms); a message is watched for at most about 11.5 s. */
  transientBudgetMs: z.number().int().positive().default(8_000),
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
