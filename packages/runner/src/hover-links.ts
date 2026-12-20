import type { Engine, PageContext } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import {
  checkHoverLinks,
  ENGINE_NAME as KEYBOARD_ENGINE,
  type HoverLinkMenu,
} from '@clear-a11y/engine-keyboard';
import { discoverHoverMenus, ENGINE_NAME as STATES_ENGINE } from '@clear-a11y/engine-states';

/** The rule this step reports (engine-keyboard's `keyboard/hover-link-unreachable`). */
export const HOVER_LINK_RULE_ID = 'keyboard/hover-link-unreachable';

/** The two halves, injectable for tests. */
export interface HoverLinkCheckDeps {
  /** Hovers the page's triggers and returns the links each one showed (engine-states). */
  discover(ctx: PageContext): Promise<{ menus: HoverLinkMenu[]; cut: boolean }>;
  /** Tries to reach those links from the keyboard and reports the ones it can't (engine-keyboard). */
  check(ctx: PageContext, menus: readonly HoverLinkMenu[]): Promise<Finding[]>;
}

const defaultDeps: HoverLinkCheckDeps = {
  discover: (ctx) => discoverHoverMenus(ctx),
  check: (ctx, menus) => checkHoverLinks(ctx, menus),
};

/**
 * Links shown on hover that the keyboard can't reach (2.1.1, #131). Two engines each do half,
 * and engines never import each other, so the runner joins them: engine-states hovers the page's
 * triggers and records the links that appear, then engine-keyboard tries to reach each of those
 * links from its trigger with Tab, Enter, Space and the arrow keys, on the same fresh page.
 *
 * Runs as a mutating step in the default state only (hidden states are reached by clicking, not
 * hovering). Its findings, errors and incomplete reports are engine-keyboard's.
 */
export function createHoverLinkCheck(deps: HoverLinkCheckDeps = defaultDeps): Engine {
  return {
    name: KEYBOARD_ENGINE,
    mutatesPage: true,
    async run(ctx) {
      if (ctx.state !== 'default') return [];
      const { menus, cut } = await deps.discover(ctx);
      // Only this rule's findings can be missing when hovering ran out of time (ADR 0026).
      if (cut) ctx.reportIncomplete?.('time-budget', { ruleId: HOVER_LINK_RULE_ID });
      if (!menus.length) return [];
      return deps.check(ctx, menus);
    },
  };
}

/** The step runs when the scan has both halves: the states and keyboard engines. */
export function hoverLinkCheckEnabled(engines: readonly Engine[], statesEnabled: boolean): boolean {
  return (
    statesEnabled &&
    engines.some((e) => e.name === KEYBOARD_ENGINE) &&
    engines.some((e) => e.name === STATES_ENGINE)
  );
}
