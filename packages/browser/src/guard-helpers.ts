import { createHash, randomBytes } from 'node:crypto';
import type { BrowserContext, ElementHandle, Frame, Page } from 'playwright';
import { installHelpers } from './helpers.js';

/**
 * This process's secret for the page helpers (#529). It reaches pages only inside the init
 * script `guardHelpers` registers, never through `evaluate`, so a page can't read it, and a copy
 * of the helpers the page made can't answer `ensureHelpers`' challenge.
 */
const HELPERS_KEY = randomBytes(32).toString('hex');

/** The answer the scanner's own locked helpers give to `challenge`. */
function helpersProof(challenge: string, key = HELPERS_KEY): string {
  return createHash('sha256').update(`${key}:${challenge}:${key}`).digest('hex');
}

const LOCKED_MESSAGE =
  "the page defines window.__clearA11y itself and it can't be replaced, so the scanner's page helpers can't be trusted here";

const guardedContexts = new WeakSet<BrowserContext>();
const guardedPages = new WeakSet<Page>();

/**
 * Installs the page helpers in every document of `target` (a browser context, or one page) before
 * any of the page's own scripts run, locked (#529): the page can't define `window.__clearA11y`
 * first or replace it, and its selector and snippet helpers use the browser's own built-ins.
 * `launchBrowser`'s contexts and the live session's tabs are guarded already. Idempotent.
 *
 * A page that has already loaded a document (anything but `about:blank`) is left as it is: its
 * current document has no guarded helpers, and guarded frames it opened later would hold an
 * answer to the challenge that a copy in the current document could borrow. `ensureHelpers` then
 * installs a fresh copy on each call.
 */
export async function guardHelpers(target: BrowserContext | Page): Promise<void> {
  if ('mainFrame' in target) {
    if (guardedPages.has(target) || guardedContexts.has(target.context())) return;
    if (target.url() !== 'about:blank') return;
    await target.addInitScript(installHelpers, { lock: true, key: HELPERS_KEY });
    guardedPages.add(target);
    return;
  }
  if (guardedContexts.has(target)) return;
  await target.addInitScript(installHelpers, { lock: true, key: HELPERS_KEY });
  guardedContexts.add(target);
}

/** Runs `installHelpers` with a fresh challenge and checks the answer. */
async function install(target: Pick<Page | Frame, 'evaluate'>): Promise<void> {
  const challenge = randomBytes(16).toString('hex');
  const result: unknown = await target.evaluate(installHelpers, { challenge });
  if (result === 'installed' || result === `proof:${helpersProof(challenge)}`) return;
  throw new Error(LOCKED_MESSAGE);
}

/**
 * Installs the in-page helpers into the current document (idempotent). A locked copy is kept only
 * when it answers a fresh challenge with this process's secret (the copy `guardHelpers`
 * installed); a replaceable copy is replaced; a copy the page locked makes this throw. On a page
 * the scanner didn't open, the page's scripts ran first, so this is best effort: see the README.
 */
export async function ensureHelpers(page: Page): Promise<void> {
  await install(page);
}

/** `ensureHelpers` for one frame (a child frame's document). */
export async function ensureFrameHelpers(frame: Frame): Promise<void> {
  await install(frame);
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
