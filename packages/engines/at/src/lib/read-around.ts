import type { ElementHandle } from '@clear-a11y/browser';
import {
  AROUND_AFTER,
  AROUND_AT,
  AROUND_BEFORE,
  spokenAround,
  type AroundStop,
  type SpokenAround,
  type SpokenAroundOptions,
} from './spoken-around.js';
import { virtualReaderScript } from './virtual-reader.js';

/**
 * Browser I/O for `spokenAround`: reads the page with the virtual screen reader (the same
 * Guidepup bundle as `virtual-reader.ts`) from the top until just past one element. Read-only:
 * the virtual cursor never focuses or clicks anything.
 */

export interface ReadAroundOptions extends SpokenAroundOptions {
  /** Stop after this many virtual cursor moves when the element isn't reached. */
  maxStops?: number;
}

/** Default cursor moves: engine-at's own default for a page (`virtualMaxStops`). */
export const AROUND_MAX_STOPS = 1_500;

interface WalkArgs {
  before: number;
  at: number;
  after: number;
  maxStops: number;
}

/**
 * Runs inside the page with the bundle loaded. Walks with "next item" from the top, keeping the
 * last `before` stops, every stop inside `target` (past the first `at`, a stand-in, so the rest can be counted) and
 * the `after` stops that follow, then stops. Empty phrases are skipped. A stop already read (same
 * node, same phrase) ends the walk: the cursor isn't moving forward (see `walkInPage`).
 * Self-contained. Exported for tests.
 */
export async function walkAroundInPage(target: Element, o: WalkArgs): Promise<AroundStop[]> {
  type Vsr = {
    start(opts: { container: Node }): Promise<void>;
    stop(): Promise<void>;
    next(): Promise<void>;
    lastSpokenPhrase(): Promise<string>;
    activeNode: Node | null;
  };
  const v = (window as unknown as { __clearA11yVsr?: { virtual: Vsr } }).__clearA11yVsr?.virtual;
  if (!v) throw new Error('the virtual screen reader bundle is not loaded in the page');

  const before: AroundStop[] = [];
  const inside: AroundStop[] = [];
  const after: AroundStop[] = [];
  const read = new Map<Node | null, Set<string>>();
  await v.start({ container: document.body });
  try {
    for (let i = 0; i < o.maxStops; i++) {
      if (i > 0) {
        if ((await v.lastSpokenPhrase()) === 'end of document') break;
        await v.next();
      }
      const node = v.activeNode;
      const phrase = await v.lastSpokenPhrase();
      const phrases = read.get(node) ?? new Set<string>();
      if (phrases.has(phrase)) break;
      read.set(node, phrases.add(phrase));
      if (!phrase.trim()) continue;
      const at = !!node && (node === target || target.contains(node));
      const el = node instanceof Element ? node : (node?.parentElement ?? null);
      // The reader speaks a <button>'s value after its name; real screen readers don't.
      const buttonValue =
        node === el &&
        el instanceof HTMLButtonElement &&
        !el.getAttribute('aria-valuetext') &&
        !el.getAttribute('aria-valuenow')
          ? el.value
          : '';
      const stop: AroundStop = {
        phrase,
        ...(at ? { at } : {}),
        ...(buttonValue ? { buttonValue } : {}),
      };
      if (at && !after.length) {
        // Past the cap only the count matters: a short stand-in, not the page's text.
        inside.push(inside.length < o.at ? stop : { phrase: '…', at: true });
      } else if (inside.length) {
        after.push(stop);
        if (after.length >= o.after) break;
      } else {
        before.push(stop);
        if (before.length > o.before) before.shift();
      }
    }
  } finally {
    await v.stop();
  }
  return [...before, ...inside, ...after];
}

/**
 * What the virtual screen reader says for `el` and the items just before and after it, phrased
 * as real screen readers say them. Undefined when the reading never reaches the element (hidden
 * from screen readers, or past `maxStops`). Throws when the page can't run the virtual screen
 * reader; callers that only want evidence catch it.
 */
export async function readSpokenAround(
  el: ElementHandle<Element>,
  options: ReadAroundOptions = {},
): Promise<SpokenAround | undefined> {
  const frame = await el.ownerFrame();
  if (!frame) return undefined;
  await frame.evaluate(virtualReaderScript());
  const args: WalkArgs = {
    before: options.before ?? AROUND_BEFORE,
    at: options.at ?? AROUND_AT,
    after: options.after ?? AROUND_AFTER,
    maxStops: options.maxStops ?? AROUND_MAX_STOPS,
  };
  return spokenAround(await el.evaluate(walkAroundInPage, args), options);
}
