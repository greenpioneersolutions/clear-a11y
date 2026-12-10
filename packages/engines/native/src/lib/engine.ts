import type { Finding } from '@clear-a11y/core';
import type { NativeEngine, ScreenContext } from '@clear-a11y/device';
import { keyboardChecks, keyboardRules, keyboardUnreachable } from '../rules/keyboard.js';
import { platformChecks } from '../rules/platform.js';
import { structureChecks } from '../rules/structure.js';
import { visualChecks } from '../rules/visual.js';
import type { NativeCheck } from './check.js';
import { ENGINE_NAME } from './engine-name.js';

export { ENGINE_NAME };

export const NATIVE_CHECKS: readonly NativeCheck[] = [
  ...structureChecks,
  ...visualChecks,
  ...keyboardChecks,
  ...platformChecks,
];

/**
 * The native engine: runs every native check on a captured screen. Checks are pure functions of
 * the capture (no device I/O), so a failing check is logged and the others still run.
 */
export function createNativeEngine(checks: readonly NativeCheck[] = NATIVE_CHECKS): NativeEngine {
  return {
    name: ENGINE_NAME,
    async run(ctx: ScreenContext): Promise<Finding[]> {
      const out: Finding[] = [];
      // A Tab walk cut by `native.maxTabStops` never visited the rest of the screen, so a
      // missing keyboard finding proves nothing (ADR 0026, decision 50).
      if (ctx.capture.keyboard?.truncated) {
        for (const rule of keyboardRules) ctx.reportIncomplete?.('cap', { ruleId: rule.id });
      }
      // A walk that got stuck (neither cycled nor cut by the cap) never reached the controls after
      // the stuck one, so native/keyboard-unreachable can't say which controls are unreachable.
      const w = ctx.capture.keyboard;
      if (w && w.stops.length > 0 && !w.cycled && !w.truncated) {
        ctx.reportIncomplete?.('incomplete', { ruleId: keyboardUnreachable.id });
      }
      for (const check of checks) {
        try {
          out.push(...(await check(ctx)));
        } catch (error) {
          ctx.log.warn(`native check failed on ${ctx.capture.url}: ${(error as Error).message}`);
        }
      }
      return out;
    },
  };
}
