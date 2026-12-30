import { ensureHelpers, type Page, type PageContext } from '@clear-a11y/browser';
import { isSafeToActivateOnFlow } from '@clear-a11y/core';

/**
 * Thrown on a recorded flow's step when the step has no replay left for this engine (its share of
 * `flows.maxReplaysPerScan` is used up, or the replay failed): the script can't start from a clean
 * page, and its rule is reported `cap` (ADR 0035, Amendment 2).
 */
export class NoFreshPage extends Error {
  constructor() {
    super('no fresh copy of this flow step is left');
    this.name = 'NoFreshPage';
  }
}

/**
 * Thrown on a recorded flow's step instead of pressing Enter or Space on, or clicking, a control
 * with a commit-like name ("Place order", "Delete", `isCommitLikeName`): a flow page may act for a
 * signed-in account. The script stops, and its rule is reported `incomplete` (ADR 0035,
 * Amendments 1 and 2).
 */
export class CommitLikeControl extends Error {
  constructor() {
    super('a control with a commit-like name was not pressed on a flow page');
    this.name = 'CommitLikeControl';
  }
}

/** Keys that activate the focused control. */
const ACTIVATING_KEYS = new Set(['Enter', ' ', 'Space', 'NumpadEnter']);

/** True when pressing `key` activates the focused control (Enter or Space). Pure. */
export function activates(key: string): boolean {
  return ACTIVATING_KEYS.has(key);
}

/**
 * Runs in the page (self-contained): the name parts of `target`, or of the focused element
 * (through open shadow roots) when there is none: aria-label, aria-labelledby text, its text, a
 * button input's value, alt text and title, joined, at most 500 characters. Page data: only
 * compared with the commit-like word list, never logged or reported.
 */
export function namePartsIn(target?: Element | null): string {
  let el: Element | null = target ?? document.activeElement;
  if (!target) {
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    if (!el || el === document.body || el === document.documentElement) return '';
  }
  if (!el) return '';
  const parts: string[] = [];
  const add = (v: string | null | undefined) => {
    if (v) parts.push(v);
  };
  add(el.getAttribute('aria-label'));
  for (const id of (el.getAttribute('aria-labelledby') ?? '').split(' ').slice(0, 10)) {
    if (id) add(document.getElementById(id)?.textContent);
  }
  add(el instanceof HTMLElement ? el.innerText : el.textContent);
  if (el instanceof HTMLInputElement && ['button', 'submit', 'reset'].includes(el.type)) {
    add(el.value);
  }
  add(el.getAttribute('alt'));
  add(el.getAttribute('title'));
  if (!target) {
    // Virtual focus (a combobox or menu with aria-activedescendant): Enter acts on that option.
    const id = el.getAttribute('aria-activedescendant');
    const active = id ? document.getElementById(id) : null;
    if (active) {
      add(active.getAttribute('aria-label'));
      add(active.innerText);
    }
  }
  return parts.join(' ').slice(0, 500);
}

/**
 * Runs in the page: selector of the focused element (through open shadow roots), or null.
 * With `virtual`, an element that points at an existing aria-activedescendant reports that
 * descendant instead (virtual focus, as screen readers follow it).
 */
function readFocused(virtual: boolean): string | null {
  let el: Element | null = document.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  if (!el || el === document.body || el === document.documentElement) return null;
  if (virtual) {
    const id = el.getAttribute('aria-activedescendant');
    const active = id ? document.getElementById(id) : null;
    if (active) el = active;
  }
  return window.__clearA11y!.selector(el);
}

/**
 * Keyboard and page I/O for contract scripts. Every script starts with `fresh()`, which reloads
 * the page (and replays the state) only when an earlier script touched it.
 */
export class Driver {
  private dirty = false;
  /**
   * Set when a flow step refused an action (`CommitLikeControl`) or had no replay left
   * (`NoFreshPage`). Sticky: every later action throws it again, so a script that catches the
   * error can't go on and give a verdict from half a run. The engine clears it before each script
   * and drops what a stopped script found.
   */
  private stop: CommitLikeControl | NoFreshPage | undefined;
  /** Commit-like controls left unpressed so far. */
  refused = 0;
  constructor(
    readonly ctx: PageContext,
    private readonly settleMs = 60,
  ) {}

  get page(): Page {
    return this.ctx.page;
  }

  /** Why the current script was stopped on a flow step, if it was. */
  stoppedBy(): CommitLikeControl | NoFreshPage | undefined {
    return this.stop;
  }

  /** Lets the next script run (and, after a refused press, the next dialog probe). */
  clearStop(): void {
    this.stop = undefined;
  }

  private halt(err: CommitLikeControl | NoFreshPage): never {
    this.stop = err;
    if (err instanceof CommitLikeControl) this.refused++;
    throw err;
  }

  private check(): void {
    if (this.stop) throw this.stop;
  }

  async fresh(): Promise<void> {
    this.check();
    if (!this.dirty) {
      await ensureHelpers(this.page);
      return;
    }
    if (this.ctx.flowStep) {
      // A flow step's address doesn't bring the step back: a replay of it (`ctx.restore`, which
      // becomes `ctx.page`), or the script can't start from a clean page (ADR 0035, section 4).
      if (!(await this.ctx.restore?.())) this.halt(new NoFreshPage());
    } else {
      await this.page.goto(this.ctx.url, {
        waitUntil: 'load',
        timeout: this.ctx.config.timeoutMs,
      });
    }
    if (this.ctx.stateMeta?.replay) await this.ctx.stateMeta.replay(this.page);
    await ensureHelpers(this.page);
    this.dirty = false;
  }

  /**
   * Waits for the page to react. Throws when the action navigated to another document (a link
   * or form submit): the script's observations would describe a different page.
   */
  async settle(): Promise<void> {
    await this.page.waitForTimeout(this.settleMs);
    const strip = (u: string) => u.replace(/#.*$/, '');
    if (strip(this.page.url()) !== strip(this.ctx.url)) {
      this.dirty = true;
      throw new Error(`navigated away to ${this.page.url()}`);
    }
  }

  /** Moves focus with element.focus(), as if the user had tabbed to a tabbable element. */
  async focus(selector: string): Promise<void> {
    this.check();
    this.dirty = true;
    await this.page
      .locator(selector)
      .first()
      .evaluate((el) => (el as HTMLElement).focus())
      .catch(() => undefined);
    await this.settle();
  }

  /**
   * On a recorded flow's page, throws `CommitLikeControl` when `name` (the control's name parts)
   * is commit-like or empty (`isSafeToActivateOnFlow`), before anything is pressed.
   */
  private async refuseCommitLike(read: () => Promise<string>): Promise<boolean> {
    if (!this.ctx.flowStep) return true;
    const name = await read().catch(() => undefined);
    if (name !== undefined && !isSafeToActivateOnFlow(name)) this.halt(new CommitLikeControl());
    // False when the name couldn't be read: the caller doesn't act on what it can't judge.
    return name !== undefined;
  }

  /** Presses a key on the focused element; returns the (virtual) focus afterwards. */
  async press(key: string): Promise<string | null> {
    this.check();
    if (
      activates(key) &&
      !(await this.refuseCommitLike(() => this.page.evaluate(namePartsIn, null)))
    ) {
      // On a flow page, an activating key on a control whose name can't be read isn't pressed.
      this.halt(new CommitLikeControl());
    }
    this.dirty = true;
    await this.page.keyboard.press(key);
    await this.settle();
    return this.focused(true);
  }

  async type(text: string): Promise<void> {
    this.check();
    this.dirty = true;
    await this.page.keyboard.type(text);
    await this.settle();
  }

  /** A real mouse click, used only to confirm that a widget works at all. */
  async click(selector: string): Promise<boolean> {
    this.check();
    const readable = await this.refuseCommitLike(() =>
      this.page.locator(selector).first().evaluate(namePartsIn, undefined, { timeout: 1_500 }),
    );
    // On a flow page a control whose name can't be read (it isn't there) isn't clicked.
    if (!readable) return false;
    this.dirty = true;
    try {
      await this.page.locator(selector).first().click({ timeout: 1_500 });
    } catch {
      return false;
    }
    await this.settle();
    return true;
  }

  /**
   * Moves the mouse over an element without clicking, so hover effects show before a script
   * records the page; a later click then changes only what the click itself does.
   */
  async hover(selector: string): Promise<boolean> {
    this.check();
    this.dirty = true;
    try {
      await this.page.locator(selector).first().hover({ timeout: 1_500 });
    } catch {
      return false;
    }
    await this.settle();
    return true;
  }

  /** Marks the page as changed, so the next `fresh()` reloads it. */
  touch(): void {
    this.dirty = true;
  }

  async focused(virtual = false): Promise<string | null> {
    await ensureHelpers(this.page);
    return this.page.evaluate(readFocused, virtual);
  }

  /** Runs an in-page function after making sure the helpers exist. */
  async evaluate<R, A>(fn: (arg: A) => R, arg: A): Promise<R> {
    this.check();
    await ensureHelpers(this.page);
    // Our args are plain JSON (strings, arrays, objects), so Playwright's Unboxed<A> is A;
    // TypeScript cannot prove that for a generic A.
    return this.page.evaluate(fn as (arg: unknown) => R, arg);
  }
}
