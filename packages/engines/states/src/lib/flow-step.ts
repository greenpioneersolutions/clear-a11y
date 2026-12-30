import { isSafeToActivateOnFlow } from './safety.js';

/**
 * engine-states on a recorded flow's step (ADR 0035, section 4 and Amendment 2). The step is the
 * page's own state; every reset is a replay of the journey (`ctx.restore`, through
 * `reloadPageView`), never a load of the step's address; and controls with commit-like names are
 * never pressed there, because a flow page may act for a signed-in account.
 */

/**
 * Thrown when a reset at a flow step finds no replay left (the engine's share of the step's
 * replays is used up, or the replay failed). The check that needed it stops, and its rule is
 * reported `cap` (ADR 0026).
 */
export class NoFreshPage extends Error {
  constructor() {
    super('no fresh copy of this flow step is left');
    this.name = 'NoFreshPage';
  }
}

/** Rethrows `NoFreshPage`, and turns any other error into `fallback`. */
export function unlessNoFreshPage<T>(fallback: T): (err: unknown) => T {
  return (err) => {
    if (err instanceof NoFreshPage) throw err;
    return fallback;
  };
}

/**
 * The page state a finding carries. Off flow steps the engine's own ids are kept (`default`,
 * `form-empty#signup`). At a flow step the page's own state is the step's (`checkout/basket`),
 * and a state the engine opened there is written under it (`checkout/basket>form-empty#signup`,
 * ADR 0035 section 4). Pure.
 */
export function stateLabel(ctx: { state: string; flowStep?: boolean }, state: string): string {
  if (!ctx.flowStep) return state;
  return state === 'default' ? ctx.state : `${ctx.state}>${state}`;
}

/**
 * The items the engine may press or change here: all of them off flow pages; on a flow page
 * (`flowStep`) none whose name is commit-like ("Place order", "Pay") or empty
 * (`isSafeToActivateOnFlow`). Pure.
 */
export function pressableHere<T>(
  items: readonly T[],
  flowStep: boolean | undefined,
  nameOf: (item: T) => string,
): T[] {
  return flowStep === true
    ? items.filter((item) => isSafeToActivateOnFlow(nameOf(item)))
    : [...items];
}
