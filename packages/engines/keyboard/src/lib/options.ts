import { z } from 'zod';

/** `config.keyboard`: options for engine-keyboard. Unknown keys are ignored. */
export const KeyboardOptionsSchema = z.object({
  /**
   * Most Tab presses in one walk. A read cap: a walk that reaches it is reported (reason `cap`),
   * so the page view becomes partial and loses its page hash. Raising it trades that back.
   */
  maxStops: z.number().int().positive().default(150),
  /**
   * Stops whose focus indicator is checked with screenshots (two crops each), in Tab order. A
   * sampling cap: reaching it is not reported. 100 covers the whole Tab order of most pages
   * (footers included) while keeping the screenshot work per page state bounded.
   */
  focusVisibleMaxStops: z.number().int().nonnegative().default(100),
  /**
   * Most composite widgets per page state (tabs, menus, listboxes, trees, grids, toolbars, radio
   * groups, comboboxes) whose arrow-key focus is checked: two arrow presses forward and two back,
   * with two screenshots, on a stop whose own focus indicator is visible. A sampling cap: reaching
   * it is not reported. `0` turns the check off.
   */
  focusVisibleMaxWidgets: z.number().int().nonnegative().default(4),
  /**
   * Most focus styles per page state measured again with forced colors emulated
   * (keyboard/focus-not-visible-forced-colors): one stop per style, only styles whose indicator
   * showed, draws no outline and uses a box shadow or a background color. A read cap: a page state
   * with more such styles is reported (reason `cap`, for that rule only). `0` turns the check off.
   */
  focusVisibleForcedColorsMaxStops: z.number().int().nonnegative().default(8),
  /** Most findings per rule per page state, so one broken pattern doesn't flood the report. */
  maxFindingsPerRule: z.number().int().positive().default(10),
  /** Padding in CSS px around the element for focus-indicator crops (outlines sit outside the box). */
  focusCropPadding: z.number().int().nonnegative().default(8),
  /**
   * Most elements inspected for click-not-focusable. Only elements that could be findings count
   * (not links, buttons or `tabindex` elements, or anything inside or around them). A read cap:
   * a page with more is reported (reason `cap`, for `keyboard/click-not-focusable` only), so the
   * page view becomes partial and loses its page hash. Raising it trades that back.
   */
  maxClickCandidates: z.number().int().positive().default(300),
  /**
   * Most triggers pressed per page to find overlays without a dialog role (#132), each on a fresh
   * load. Only pages that hold a hidden fixed (or page-level absolute) element are probed. A
   * sampling cap: reaching it is not reported. `0` turns the probe off.
   */
  maxOverlayProbes: z.number().int().nonnegative().default(6),
  /**
   * Most elements clicked or double-clicked per page to see what they do (#193), each on a fresh
   * load, default state only: elements a delegated click handler reacts to and pointer-cursor
   * elements (keyboard/click-not-focusable), then elements with a double-click handler
   * (keyboard/double-click-only, with up to three key presses each). A sampling cap: reaching it
   * is not reported. `0` turns the probe off.
   */
  maxPointerProbes: z.number().int().nonnegative().default(6),
  /**
   * Most elements the pointer rests on per page to find content shown only on hover
   * (keyboard/hover-only-content), default state only. A sampling cap: reaching it is not
   * reported. `0` turns the check off.
   */
  maxHoverContentProbes: z.number().int().nonnegative().default(8),
  /**
   * Most states opened by a click or hover (engine-states' explorer) checked per page from the
   * keyboard (keyboard/pointer-only-state, #193), default state only, each on a fresh load. The
   * same as engine-states' `maxStates` by default, so every state it keeps is checked. A read cap:
   * a page with more such states is reported (reason `cap`, for that rule only). `0` turns the
   * check off.
   */
  maxStateParityChecks: z.number().int().nonnegative().default(10),
  /**
   * Most pointer steps in one path the keyboard parity check replays (#193): states the pointer
   * reaches through others, such as a menu inside a tab panel (2 steps). The runner looks inside
   * opened states for controls that open more, up to this depth. An exploration cap: reaching it
   * is not reported. `1` keeps one-step states only.
   */
  maxStateParityDepth: z.number().int().min(1).max(5).default(3),
  /**
   * Most states found past the first step per page (#193), looked for only while
   * `maxStateParityChecks` has room for them (one-step states come first), so they never cause
   * its `cap`. An exploration cap, like `states.maxStates`: reaching it is not reported. `0`
   * turns the multi-step search off.
   */
  maxStateParityPaths: z.number().int().nonnegative().default(5),
});
export type KeyboardOptions = z.infer<typeof KeyboardOptionsSchema>;

export function parseKeyboardOptions(section: unknown): KeyboardOptions {
  return KeyboardOptionsSchema.parse(section ?? {});
}
