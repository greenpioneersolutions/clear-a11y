import { getCdpSession, type CDPSession, type Page } from '@clear-a11y/browser';
import type { InteractionState } from '../rules/hover-focus-text-contrast.js';

/** The CSS pseudo-classes forced on each part of a control's chain for one state. */
export interface ForcedClasses {
  control: string[];
  above: string[];
  inside: string[];
}

/**
 * Pure: what the browser shows a pointer user and a keyboard user, in forced pseudo-classes.
 * Hover: the control, everything above it and the elements inside it that hold its words match
 * `:hover`. Focus from the keyboard: the control matches `:focus` and `:focus-visible`, everything
 * above it `:focus-within`.
 */
export function forcedClasses(state: InteractionState): ForcedClasses {
  return state === 'hover'
    ? { control: ['hover'], above: ['hover'], inside: ['hover'] }
    : { control: ['focus', 'focus-visible'], above: ['focus-within'], inside: [] };
}

/** A control's chain as DevTools node ids. */
export interface ForcedChain {
  control: number;
  above: number[];
  inside: number[];
}

/** Forces `:hover` or `:focus` on controls through `CSS.forcePseudoState` (#188). */
export interface StateForcer {
  /** The control's chain (`stateChain` in the probe), or undefined when it can't be resolved. */
  resolve(id: number, texts: readonly number[]): Promise<ForcedChain | undefined>;
  /** Forces the state on the chain, after clearing what was forced before. */
  force(chain: ForcedChain, state: InteractionState): Promise<void>;
  /** Clears every forced pseudo-class. */
  clear(): Promise<void>;
  /** Clears and detaches. */
  close(): Promise<void>;
}

const GROUP = 'ca11y-state-chain';

/** Pure: the element object ids of an array `Runtime.getProperties` returned, in index order. */
export function arrayItems(
  props: readonly { name: string; value?: { objectId?: string } }[],
): string[] {
  return props
    .filter((p) => p.name !== '' && Number.isInteger(Number(p.name)) && p.value?.objectId)
    .sort((a, b) => Number(a.name) - Number(b.name))
    .map((p) => p.value?.objectId as string);
}

async function itemsOf(session: CDPSession, objectId: string): Promise<string[]> {
  const { result } = await session.send('Runtime.getProperties', { objectId, ownProperties: true });
  return arrayItems(result);
}

async function nodeIds(session: CDPSession, objectIds: string[]): Promise<number[]> {
  const ids = await Promise.all(
    objectIds.map((objectId) =>
      session
        .send('DOM.requestNode', { objectId })
        .then((r) => r.nodeId)
        .catch(() => 0),
    ),
  );
  return ids.filter((n) => n > 0);
}

/**
 * Opens a DevTools session with the DOM and CSS domains on. Undefined when the browser has no
 * DevTools protocol (the pre-pass is skipped; every group is then measured for real).
 */
export async function openStateForcer(page: Page): Promise<StateForcer | undefined> {
  let session: CDPSession;
  try {
    session = await getCdpSession(page);
  } catch {
    return undefined;
  }
  try {
    await session.send('DOM.enable');
    await session.send('CSS.enable');
    await session.send('DOM.getDocument', { depth: 0 });
  } catch {
    await session.detach().catch(() => undefined);
    return undefined;
  }
  let forced: number[] = [];
  const clear = async () => {
    const nodes = forced;
    forced = [];
    await Promise.all(
      nodes.map((nodeId) =>
        session
          .send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] })
          .catch(() => undefined),
      ),
    );
  };
  return {
    async resolve(id, texts) {
      try {
        const { result } = await session.send('Runtime.evaluate', {
          expression: `window.__ca11yVisual.stateChain(${Number(id)}, ${JSON.stringify(texts.map(Number))})`,
          objectGroup: GROUP,
        });
        if (!result.objectId) return undefined;
        const parts = await itemsOf(session, result.objectId);
        if (parts.length !== 3) return undefined;
        const [control, above, inside] = await Promise.all(
          parts.map(async (part) => nodeIds(session, await itemsOf(session, part))),
        );
        const node = control?.[0];
        if (node === undefined) return undefined;
        return { control: node, above: above ?? [], inside: inside ?? [] };
      } catch {
        return undefined;
      } finally {
        await session.send('Runtime.releaseObjectGroup', { objectGroup: GROUP }).catch(() => {
          // Released with the session anyway.
        });
      }
    },
    async force(chain, state) {
      await clear();
      const classes = forcedClasses(state);
      const all: [number, string[]][] = [
        [chain.control, classes.control],
        ...chain.above.map((n): [number, string[]] => [n, classes.above]),
        ...chain.inside.map((n): [number, string[]] => [n, classes.inside]),
      ];
      const plan = all.filter(([, c]) => c.length > 0);
      forced = plan.map(([n]) => n);
      await Promise.all(
        plan.map(([nodeId, forcedPseudoClasses]) =>
          session.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses }),
        ),
      );
    },
    clear,
    async close() {
      await clear();
      await session.send('CSS.disable').catch(() => undefined);
      await session.send('DOM.disable').catch(() => undefined);
      await session.detach().catch(() => undefined);
    },
  };
}
