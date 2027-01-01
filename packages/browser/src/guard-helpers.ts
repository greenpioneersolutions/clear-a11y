import { createHash, randomBytes } from 'node:crypto';
import type { BrowserContext, ElementHandle, Frame, Page } from 'playwright';
import { installHelpers } from './helpers.js';

/**
 * The answer the scanner's own locked helpers give to `challenge` under `key`: a SHA-256 of both,
 * the same one the init script computes in the page (`installHelpers`' `prove`).
 */
function helpersProof(challenge: string, key: string): string {
  return createHash('sha256').update(`${key}:${challenge}:${key}`).digest('hex');
}

const LOCKED_MESSAGE =
  "the page defines window.__clearA11y itself and it can't be replaced, so the scanner's page helpers can't be trusted here";

/**
 * One secret per guarded context or page (#529). It reaches pages only inside the init script
 * `guardHelpers` registers, never through `evaluate`, so a page can't read it. Keys are separate per
 * target, so a page outside the target (a popup of a page guarded on its own, which page-level
 * init scripts don't reach) has no valid answer to borrow from its opener.
 */
const contextKeys = new WeakMap<BrowserContext, string>();
const pageKeys = new WeakMap<Page, string>();

/** The key of the guard that covers `page`, if any. */
function keyFor(page: Page | undefined): string | undefined {
  if (!page) return undefined;
  const own = pageKeys.get(page);
  if (own) return own;
  // Stand-in pages in unit tests may have no context.
  return typeof page.context === 'function' ? contextKeys.get(page.context()) : undefined;
}

const newKey = () => randomBytes(32).toString('hex');

/**
 * Installs the page helpers in every document of `target` (a browser context, or one page) before
 * any of the page's own scripts run, locked (#529): the page can't define `window.__clearA11y`
 * first or replace it, and its selector and snippet helpers use the browser's own built-ins.
 * `launchBrowser`'s contexts and the live session's tabs are guarded already. Idempotent.
 *
 * A page that has already loaded a document (anything but `about:blank`) is left as it is: its
 * current document has no guarded helpers, and guarded frames it opened later would hold an
 * answer to the challenge that a copy in the current document could borrow. `ensureHelpers` then
 * installs a fresh copy on each call. A page guarded on its own doesn't cover the popups it opens.
 */
export async function guardHelpers(target: BrowserContext | Page): Promise<void> {
  if ('mainFrame' in target) {
    if (keyFor(target)) return;
    if (target.url() !== 'about:blank') return;
    const key = newKey();
    await target.addInitScript(installHelpers, { lock: true, key });
    pageKeys.set(target, key);
    return;
  }
  if (contextKeys.has(target)) return;
  const key = newKey();
  await target.addInitScript(installHelpers, { lock: true, key });
  contextKeys.set(target, key);
}

/**
 * Checks the helpers in `target`'s current document, installing a fresh copy when they aren't
 * ours. First it only asks `window.__clearA11y` for its answer to a fresh challenge, which runs no
 * page built-in, so a page that patched `Object.defineProperty` or `Reflect.apply` can't make a
 * guarded document's check fail. Only when that answer is wrong does it run `installHelpers`, and a
 * locked copy is kept then only with the right answer under the key of the guard covering the page.
 */
async function install(
  target: Pick<Page | Frame, 'evaluate'>,
  page: Page | undefined,
): Promise<void> {
  const key = keyFor(page);
  if (key) {
    const challenge = randomBytes(16).toString('hex');
    const answer: unknown = await target.evaluate((c: string) => {
      const h = window.__clearA11y;
      return h && typeof h.prove === 'function' ? h.prove(c) : '';
    }, challenge);
    if (answer === helpersProof(challenge, key)) return;
  }
  const challenge = randomBytes(16).toString('hex');
  const result: unknown = await target.evaluate(installHelpers, { challenge });
  if (result === 'installed') return;
  if (key && result === `proof:${helpersProof(challenge, key)}`) return;
  throw new Error(LOCKED_MESSAGE);
}

/**
 * Installs the in-page helpers into the current document (idempotent). A locked copy is kept only
 * when it answers a fresh challenge with the secret of the guard covering the page (the
 * copy `guardHelpers` installed); a replaceable copy is replaced; a copy the page locked makes this throw. On a page
 * the scanner didn't open, the page's scripts ran first, so this is best effort: see the README.
 */
export async function ensureHelpers(page: Page): Promise<void> {
  await install(page, page);
}

/** `ensureHelpers` for one frame (a child frame's document). */
export async function ensureFrameHelpers(frame: Frame): Promise<void> {
  await install(frame, typeof frame.page === 'function' ? frame.page() : undefined);
}

/**
 * The one shared stable-selector helper: `#id` when unique, otherwise a short CSS path.
 * Every engine uses it so dedupe and benchmark matching line up across engines.
 */
export async function selectorFor(handle: ElementHandle<Element>): Promise<string> {
  const frame = await handle.ownerFrame();
  if (frame) await ensureFrameHelpers(frame);
  return handle.evaluate((el) => window.__clearA11y!.selector(el));
}
