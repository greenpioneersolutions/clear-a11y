import { ensureHelpers, type Page } from '@clear-a11y/browser';
import { virtualReaderScript } from './virtual-reader.js';

/**
 * Screen reader navigation commands from the top of the page, with Guidepup's Virtual Screen
 * Reader: "next heading" (H in NVDA, JAWS and VoiceOver's quick nav) and "next main landmark" (D
 * or Q in NVDA and JAWS, VoiceOver's rotor). Screen reader users get past a repeated block this
 * way: most go to headings first (WebAIM Screen Reader User Survey #11). This only reports where
 * each press lands; whether that is past the block is for the caller to judge (the runner, which
 * knows the block from engine-keyboard, #206). It is a model of a screen reader, not a real one,
 * so what is built on it is a pass record or a question, never a `violation`.
 */

/** Where one navigation command landed. */
export interface NavigationJump {
  /** `heading`: "next heading"; `main`: "next main landmark". */
  command: 'heading' | 'main';
  /** Presses of that command from the top of the page, counting this one. */
  press: number;
  /** What the virtual screen reader said. */
  phrase: string;
  /** The element it landed on (a text node's parent), as the shared selector. */
  selector?: string;
}

/** Every landing, in order. */
export interface NavigationJumps {
  /** "Next heading", pressed up to `headingPresses` times; fewer when the page runs out of headings. */
  headings: NavigationJump[];
  /** "Next main landmark", pressed once; null when the page has none. */
  main: NavigationJump | null;
}

export interface NavigationJumpOptions {
  /** Presses of "next heading" from the top (default 2). */
  headingPresses?: number;
}

/** "Next heading" presses from the top by default: one or two commands should reach the content. */
export const DEFAULT_HEADING_PRESSES = 2;

/**
 * Runs inside the page with the virtual screen reader bundle and the page helpers loaded: starts
 * the reader at the top of the body, presses "next heading" up to `headingPresses` times, then
 * starts again and presses "next main landmark" once. A press that leaves the cursor where it was
 * found nothing more. Read-only: the virtual cursor never focuses or clicks anything.
 * Self-contained. Throws when the bundle or the helpers are missing. Exported for tests.
 */
export async function jumpsInPage(opts: { headingPresses: number }): Promise<NavigationJumps> {
  type Vsr = {
    start(o: { container: Node }): Promise<void>;
    stop(): Promise<void>;
    perform(command: unknown): Promise<void>;
    commands: Record<string, unknown>;
    lastSpokenPhrase(): Promise<string>;
    activeNode: Node | null;
  };
  const w = window as unknown as {
    __clearA11yVsr?: { virtual: Vsr };
    __clearA11y?: { selector(el: Element): string };
  };
  const v = w.__clearA11yVsr?.virtual;
  const h = w.__clearA11y;
  if (!v) throw new Error('the virtual screen reader bundle is not loaded in the page');
  if (!h) throw new Error('the Clear A11Y page helpers are not installed in the page');

  const landing = async (command: 'heading' | 'main', press: number): Promise<NavigationJump> => {
    const phrase = await v.lastSpokenPhrase();
    const node = v.activeNode;
    const el = node instanceof Element ? node : (node?.parentElement ?? null);
    return { command, press, phrase, ...(el ? { selector: h.selector(el) } : {}) };
  };

  const headings: NavigationJump[] = [];
  await v.start({ container: document.body });
  try {
    let at = v.activeNode;
    for (let press = 1; press <= opts.headingPresses; press++) {
      await v.perform(v.commands['moveToNextHeading']);
      const node = v.activeNode;
      if (!node || node === at) break;
      at = node;
      headings.push(await landing('heading', press));
    }
  } finally {
    await v.stop();
  }

  let main: NavigationJump | null = null;
  await v.start({ container: document.body });
  try {
    const at = v.activeNode;
    await v.perform(v.commands['moveToNextMain']);
    const node = v.activeNode;
    if (node && node !== at) main = await landing('main', 1);
  } finally {
    await v.stop();
  }
  return { headings, main };
}

/**
 * Loads the virtual screen reader into the page and presses "next heading" and "next main
 * landmark" from the top (`jumpsInPage`). Throws when the page can't run the reader (a page that
 * replaced `window` globals the bundle needs); the caller then records nothing.
 */
export async function readNavigationJumps(
  page: Page,
  options: NavigationJumpOptions = {},
): Promise<NavigationJumps> {
  await ensureHelpers(page);
  await page.evaluate(virtualReaderScript());
  return page.evaluate(jumpsInPage, {
    headingPresses: Math.max(1, Math.floor(options.headingPresses ?? DEFAULT_HEADING_PRESSES)),
  });
}
