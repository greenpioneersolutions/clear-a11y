import { gotoAndSettle, type CDPSession, type Locator, type Page } from '@clear-a11y/browser';
import {
  describeFlowTarget,
  FLOW_LIMITS,
  flowCssProblem,
  literalIntoSecretFieldProblem,
  resolveFlowUrl,
  type Flow,
  type FlowControlSeen,
  type FlowFieldInfo,
  type FlowScanStep,
  type FlowStep,
  type FlowTarget,
} from '@clear-a11y/core';
import {
  CLICK_CHECK_REASONS,
  findClickPoint,
  INTERACTIVE_SELECTOR,
  settleAfterHover,
  type ClickDecline,
  type ClickLeaf,
} from './click-check.js';

/**
 * Replays a recorded flow (ADR 0035): runs its steps on a live page and calls back at each `scan`
 * step. The flow file is untrusted data: every locator is built here from the target's typed
 * fields, no code from the flow runs, and the page must stay on an allowed origin.
 */

/** The origin of an http(s) URL (`https://shop.example`), or undefined for anything else. Pure. */
export function webOrigin(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.origin : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The origins a flow may visit (ADR 0035, section 3): those of the run's targets plus the
 * config's `flows.allowOrigins`. A flow file can't add to it. Pure.
 */
export function flowAllowedOrigins(
  targets: readonly string[],
  allowOrigins: readonly string[] = [],
): string[] {
  const origins = new Set<string>();
  for (const url of [...targets, ...allowOrigins]) {
    const origin = webOrigin(url);
    if (origin) origins.add(origin);
  }
  return [...origins];
}

/** Why the page at `url` may not be used by a flow, or undefined when its origin is allowed. Pure. */
export function flowPageOriginProblem(url: string, allowed: readonly string[]): string | undefined {
  const origin = webOrigin(url);
  if (origin && allowed.includes(origin)) return undefined;
  return `the page is on ${origin ?? 'a non-web address'}, which is not one of the scan's targets or flows.allowOrigins`;
}

/** The step's time limit in milliseconds (ADR 0035: default 10 s, at most 60 s). Pure. */
export function stepTimeout(step: Pick<FlowStep, 'timeoutMs'>): number {
  return Math.min(step.timeoutMs ?? FLOW_LIMITS.defaultTimeoutMs, FLOW_LIMITS.maxTimeoutMs);
}

/** How long `settle` waits for a navigation a step may have started, in milliseconds. */
export const NAVIGATION_WINDOW_MS = 750;

/** A step failure whose message is safe to show: it names the step's target, never a value. */
export class FlowStepError extends Error {
  override name = 'FlowStepError';
}

/**
 * The click check declined to click (`decline` says why): the step wasn't done, and nothing was
 * pressed. A replay that stops here says nothing about whether the step works, only that the check
 * couldn't prove the click safe (ADR 0035, Amendment 6).
 */
export class ClickDeclinedError extends FlowStepError {
  override name = 'ClickDeclinedError';
  readonly decline: ClickDecline;
  constructor(decline: ClickDecline) {
    super(`${CLICK_CHECK_REASONS[decline]}, so the step was not done`);
    this.decline = decline;
  }
}

/** What a click step does with the element it lands on (ADR 0035, Amendment 6). */
export interface ClickLeafOptions {
  /**
   * The element the live run clicked, as a path from the target: the click must land on that
   * element itself. `null` asks for it when none was recorded, so the click declines (`leaf`).
   * Absent: any point on the target itself (the live run's click).
   */
  expect?: ClickLeaf | null;
  /** Called after the click with the element it landed on (null when it can't be written). */
  onLeaf?: (leaf: ClickLeaf | null) => void;
}

/**
 * Why a step failed, as a message safe for reports: our own `FlowStepError` text, a timeout, or a
 * generic sentence. A Playwright message is never passed on for a `type` step, since its call
 * log could quote the text it typed. Pure.
 */
export function stepFailureReason(step: FlowStep, err: unknown): string {
  if (err instanceof FlowStepError) return err.message;
  if (err instanceof Error && err.name === 'TimeoutError') {
    return `timed out after ${stepTimeout(step)} ms`;
  }
  if (step.do === 'type') return 'could not type into the field';
  const first = (err instanceof Error ? err.message : String(err)).split('\n')[0] ?? '';
  return first.slice(0, 200) || `could not ${step.do}`;
}

/** One element found by a target, with the actions flow steps take on it. */
export interface FlowElement {
  click(timeoutMs: number, leaf?: ClickLeafOptions): Promise<void>;
  fill(value: string, timeoutMs: number): Promise<void>;
  selectOption(option: string, timeoutMs: number): Promise<void>;
  setChecked(checked: boolean, timeoutMs: number, leaf?: ClickLeafOptions): Promise<void>;
  press(key: string, timeoutMs: number): Promise<void>;
  /** The attributes that decide whether the element is a field for a secret. */
  fieldInfo(): Promise<FlowFieldInfo>;
  /**
   * The element's name and whether it is a form field (`FlowControlSeen`), for judging whether a
   * replay of the step could commit something (ADR 0035, Amendment 1, Proposed).
   */
  describe(): Promise<FlowControlSeen>;
}

/** What replaying needs from a browser page. `playwrightFlowDriver` is the real one. */
export interface FlowDriver {
  url(): string;
  goto(url: string, timeoutMs: number): Promise<void>;
  /** The one visible element the target names; throws `FlowStepError` for none or several. */
  find(target: FlowTarget, timeoutMs: number): Promise<FlowElement>;
  waitForTarget(target: FlowTarget, timeoutMs: number): Promise<void>;
  waitForText(text: string, timeoutMs: number): Promise<void>;
  waitForUrl(part: string, timeoutMs: number): Promise<void>;
  press(key: string, timeoutMs: number): Promise<void>;
  /** Waits briefly for a navigation a step started to load. Never throws. */
  settle(timeoutMs: number): Promise<void>;
}

/** Escapes text for use as a literal inside a regular expression. */
const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Exact text, ignoring case and spaces around it (ADR 0035, "Targets"). The text is trimmed and
 * escaped, so the pattern is anchored literal text between optional spaces: linear to match.
 */
export function exactTextPattern(text: string): RegExp {
  return new RegExp(`^\\s*${escapeRegExp(text.trim())}\\s*$`, 'i');
}

/**
 * The Playwright locator for a target, built from its typed fields only. A `css` value is always
 * used as CSS (`css=` prefix, checked again here), never as a Playwright selector string.
 */
export function targetLocator(page: Page, target: FlowTarget): Locator {
  if ('role' in target) {
    // The role is a validated ARIA token; Playwright's union type can't be narrowed from a string.
    return page.getByRole(target.role as Parameters<Page['getByRole']>[0], {
      name: exactTextPattern(target.name),
    });
  }
  if ('label' in target) return page.getByLabel(exactTextPattern(target.label));
  if ('text' in target) return page.getByText(exactTextPattern(target.text));
  const problem = flowCssProblem(target.css);
  if (problem) throw new FlowStepError(`css ${problem}`);
  return page.locator(`css=${target.css}`);
}

/** Most characters read from each part of a control's name. */
const MAX_CONTROL_TEXT = 200;

/** Most controls inside a target whose names are read. */
const MAX_NESTED_CONTROLS = 20;

/**
 * What `describe` reads as a control inside the target: the click check's controls, plus elements
 * with an `onclick` attribute. A click can land on those on the live run (a plain click would), so
 * their names count for the commit-like check (`<div onclick aria-label="Delete">`). Risk only:
 * it never changes where a click lands.
 */
const DESCRIBE_SELECTOR = `${INTERACTIVE_SELECTOR}, [onclick]`;

/**
 * Runs in the page: the parts of an element's accessible name (aria-label, aria-labelledby text,
 * its text, a button input's value, image alt text, title), each cut short, and whether it is a
 * form field.
 *
 * The controls inside it (`interactive`, through open shadow roots; hidden ones too, since hovering
 * can show them) are read apart, into `nestedNames`: a click on the target can land on one of them, so a commit-like word
 * there counts for the step too, but it isn't the element's own name. Each nested name is its
 * aria-label, aria-labelledby text, labels, title, a button's value, alt and its shown text
 * (hidden and aria-hidden parts left out), each cut short on its own.
 *
 * It fails closed: a nested control whose name has no letter or digit (an icon-only button, a
 * "×", a title of "-"), a frame or embedded object, a shown custom element with no open shadow
 * root, or more than `maxNested` controls sets `nestedUnreadable`. Text reads put a space at
 * every element's edge, so "<div>Delete</div><div>order</div>" reads as two words. A field's
 * value is never read.
 */
function readControl(
  el: Element,
  input: { max: number; interactive: string; maxNested: number },
): FlowControlSeen {
  const max = input.max;
  const tag = el.tagName.toLowerCase();
  const type = (el.getAttribute('type') ?? '').toLowerCase();
  const role = (el.getAttribute('role') ?? '').toLowerCase();
  const buttonInput = tag === 'input' && ['button', 'submit', 'reset', 'image'].includes(type);
  const field =
    (el instanceof HTMLElement && el.isContentEditable) ||
    tag === 'textarea' ||
    tag === 'select' ||
    (tag === 'input' && !buttonInput) ||
    ['textbox', 'searchbox', 'combobox', 'spinbutton', 'listbox', 'slider'].includes(role);
  const labelledBy = (el.getAttribute('aria-labelledby') ?? '')
    .split(' ')
    .filter((id) => id.length > 0)
    .map((id) => el.ownerDocument.getElementById(id)?.textContent ?? '');
  const alts = [...el.querySelectorAll('img[alt]')].map((img) => img.getAttribute('alt') ?? '');
  const hidden = (e: Element): boolean => {
    if (e.hasAttribute('hidden')) return true;
    const cs = getComputedStyle(e);
    return cs.display === 'none' || cs.visibility === 'hidden';
  };
  // The text in `root` with a space at every element's edge, so markup with no spaces between
  // elements ("<p>Blue mug</p><div>Remove</div>") doesn't glue words together. `shown` leaves out
  // hidden and aria-hidden parts. At most `max` characters.
  const textOf = (root: Node, shown: boolean): string => {
    let out = '';
    const walk = (n: Node, depth: number): void => {
      if (out.length >= max * 4 || depth > 50) return;
      if (n.nodeType === 3) {
        out += n.textContent ?? '';
        return;
      }
      if (!(n instanceof Element)) return;
      if (shown && (hidden(n) || n.getAttribute('aria-hidden') === 'true')) return;
      out += ' ';
      for (const c of Array.from(n.childNodes)) walk(c, depth + 1);
      out += ' ';
    };
    for (const c of Array.from(root.childNodes)) walk(c, 0);
    return out.replace(/\s+/g, ' ').trim().slice(0, max);
  };
  const shownText = (root: Node): string => textOf(root, true);
  const parts = [
    el.getAttribute('aria-label') ?? '',
    ...labelledBy,
    buttonInput ? ((el as HTMLInputElement).value ?? '') : textOf(el, false),
    el.getAttribute('alt') ?? '',
    ...alts,
    el.getAttribute('title') ?? '',
  ]
    .map((p) => p.trim().slice(0, max))
    .filter((p) => p.length > 0);

  // An object, not a `let`: it is set inside the callbacks below.
  const flags = { unreadable: false };
  const readable = (text: string): boolean => /[\p{L}\p{N}]/u.test(text);
  // The controls inside, through open shadow roots; shadow hosts whose tree can't be read.
  const controls: Element[] = [];
  const visit = (root: Element | ShadowRoot, depth: number): void => {
    // Hidden ones too: hovering the target can show them under the pointer.
    for (const c of root.querySelectorAll(input.interactive)) {
      controls.push(c);
      if (controls.length > input.maxNested) return;
    }
    for (const e of root.querySelectorAll('*')) {
      if (controls.length > input.maxNested) return;
      if (e.shadowRoot) {
        if (depth < 10) visit(e.shadowRoot, depth + 1);
        else flags.unreadable = true;
      } else if (e.localName.includes('-') && !hidden(e)) {
        // A shown custom element with no open shadow root may draw from a closed one, whose
        // controls can't be seen (a `<button>` there wrapping a `<slot>` gets clicks on the light
        // text too), whatever its light tree says.
        const r = e.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) flags.unreadable = true;
      }
    }
  };
  visit(el, 0);
  if (el.shadowRoot) visit(el.shadowRoot, 1);
  if (controls.length > input.maxNested) flags.unreadable = true;
  const nestedNames = controls.slice(0, input.maxNested).flatMap((d) => {
    const dTag = d.tagName.toLowerCase();
    const dType = (d.getAttribute('type') ?? '').toLowerCase();
    if (['iframe', 'frame', 'object', 'embed'].includes(dTag)) flags.unreadable = true;
    const buttonLike =
      dTag === 'button' ||
      (dTag === 'input' && ['button', 'submit', 'reset', 'image'].includes(dType));
    const dField =
      (dTag === 'input' && !buttonLike) ||
      dTag === 'textarea' ||
      dTag === 'select' ||
      (d instanceof HTMLElement && d.isContentEditable);
    const dLabelledBy = (d.getAttribute('aria-labelledby') ?? '')
      .split(' ')
      .filter((id) => id.length > 0)
      .map((id) => d.ownerDocument.getElementById(id)?.textContent ?? '');
    const dLabels =
      d instanceof HTMLInputElement ||
      d instanceof HTMLSelectElement ||
      d instanceof HTMLTextAreaElement
        ? Array.from(d.labels ?? []).map((l) => shownText(l))
        : [];
    const own = [
      d.getAttribute('aria-label') ?? '',
      ...dLabelledBy,
      ...dLabels,
      d.getAttribute('title') ?? '',
      // A button's value attribute only: a field's value is what was typed.
      buttonLike ? (d.getAttribute('value') ?? '') : '',
      d.getAttribute('alt') ?? '',
      // Its text, never a field's or an editable region's (what was typed): what is shown, or
      // all of it for a control hidden until hover.
      dField ? '' : hidden(d) ? textOf(d, false) : shownText(d),
    ]
      .map((p) => p.trim().slice(0, max))
      .filter(readable);
    if (own.length === 0) flags.unreadable = true;
    return own;
  });
  return {
    ...(parts.length ? { name: parts.join(' | ') } : {}),
    field,
    ...(nestedNames.length ? { nestedNames } : {}),
    ...(flags.unreadable ? { nestedUnreadable: true } : {}),
  };
}

/** Longest wait for the target to be found again once the pointer is on it (ms). */
const HOVER_FIND_MS = 1_000;

/** Waits between checks of a click point with something drawn over the target (ms). */
const CLICK_RETRY_WAITS_MS = [100, 250, 500, 500, 1_000, 1_000];

/**
 * Clicks `loc` only at a point that lands on the target itself (`findClickPoint`), with the mouse
 * at exactly that point. Before it, Playwright's element states are waited for (in view, visible,
 * stable, enabled), which sends no input. Never `force`, never a trial click. The pointer moves
 * onto the point first, what hovering starts is waited for, and the point is checked again; the
 * press and release follow with no further move. With `leaf.expect` (text spacing replays) the
 * point must be on the element the live run clicked. A layout change in the moment between the
 * second check and the press is not caught. A refusal throws `ClickDeclinedError`.
 */
async function clickOnTarget(
  page: Page,
  loc: Locator,
  timeout: number,
  leaf: ClickLeafOptions = {},
): Promise<void> {
  const end = Date.now() + timeout;
  const left = (): number => Math.max(1, end - Date.now());
  const refuse = (why: ClickDecline): never => {
    throw new ClickDeclinedError(why);
  };
  // A replay that must click the live run's element, with none recorded: nothing to compare.
  if (leaf.expect === null) return refuse('leaf');
  const expect = leaf.expect;
  await loc.scrollIntoViewIfNeeded({ timeout: left() });
  const handle = await loc.elementHandle({ timeout: left() });
  if (!handle) return refuse('unknown');
  try {
    await handle.waitForElementState('visible', { timeout: left() });
    await handle.waitForElementState('stable', { timeout: left() });
    await handle.waitForElementState('enabled', { timeout: left() });
  } finally {
    await handle.dispose().catch(() => undefined);
  }
  const viewport =
    page.viewportSize() ??
    (await page.evaluate(() => ({ width: innerWidth, height: innerHeight })));
  const box = await loc.boundingBox({ timeout: left() });
  let cdp: CDPSession;
  try {
    cdp = await page.context().newCDPSession(page);
  } catch {
    return refuse('setup');
  }
  try {
    // Before hovering, the live run's element is compared by structure only: hovering can change
    // its text or attributes on its own. The check after hovering, which lets the press through,
    // compares its fingerprints too (the live run recorded them after hovering).
    let found = await findClickPoint(page, cdp, loc, box, viewport, expect, false);
    // Something drawn over the target (a spinner, a toast) may go away, as Playwright's own
    // click waits for: the whole check runs again, a few times, within the step's time. Any
    // other refusal stops at once.
    for (const wait of CLICK_RETRY_WAITS_MS) {
      if (!('refused' in found) || found.refused !== 'outside' || left() <= wait) break;
      await page.waitForTimeout(wait);
      found = await findClickPoint(
        page,
        cdp,
        loc,
        await loc.boundingBox({ timeout: left() }),
        viewport,
        expect,
        false,
      );
    }
    if ('refused' in found) return refuse(found.refused);
    const point = found.point;
    // Hover first: a `:hover` rule or a mouseover handler may reveal or move a nested action.
    // The check runs again once that settles, and must pass at the same point.
    await page.mouse.move(point.x, point.y);
    await settleAfterHover(cdp);
    // The target may be gone or renamed once hovered (a name from content that now includes a
    // revealed action): then it isn't the same target any more.
    const hoveredBox = await loc
      .boundingBox({ timeout: Math.min(left(), HOVER_FIND_MS) })
      .catch(() => null);
    if (!hoveredBox) return refuse('moved');
    const again = await findClickPoint(page, cdp, loc, hoveredBox, viewport, expect, true);
    if ('refused' in again) return refuse(again.refused);
    if (again.point.x !== point.x || again.point.y !== point.y) return refuse('moved');
    // No further move: the press lands where the pointer already is.
    await page.mouse.down();
    await page.mouse.up();
    leaf.onLeaf?.(again.leaf);
  } finally {
    await cdp.detach().catch(() => undefined);
  }
}

/** Sets a checkbox or radio by a checked click (`clickOnTarget`), then checks that it changed. */
async function setCheckedOnTarget(
  page: Page,
  loc: Locator,
  checked: boolean,
  timeout: number,
  leaf?: ClickLeafOptions,
): Promise<void> {
  const end = Date.now() + timeout;
  if ((await loc.isChecked({ timeout })) === checked) return;
  await clickOnTarget(page, loc, Math.max(1, end - Date.now()), leaf);
  if ((await loc.isChecked({ timeout: Math.max(1, end - Date.now()) })) !== checked) {
    throw new FlowStepError('clicking the control did not change whether it is checked');
  }
}

/** The real driver, on a Playwright page. Only visible elements count as matches. */
export function playwrightFlowDriver(page: Page): FlowDriver {
  const visible = (target: FlowTarget) => targetLocator(page, target).filter({ visible: true });
  const element = (loc: Locator): FlowElement => ({
    // A click only at a point the browser's own hit test puts on the target itself: never on an
    // element drawn over it, nor on another control inside it, which Playwright's own hit-target
    // check lets through (ADR 0035, Amendment 6). Never `force`, never a trial click.
    click: (timeout, leaf) => clickOnTarget(page, loc, timeout, leaf),
    fill: (value, timeout) => loc.fill(value, { timeout }),
    selectOption: async (option, timeout) => {
      await loc.selectOption(option, { timeout });
    },
    setChecked: (checked, timeout, leaf) => setCheckedOnTarget(page, loc, checked, timeout, leaf),
    press: (key, timeout) => loc.press(key, { timeout }),
    fieldInfo: () =>
      loc.evaluate((el) => ({
        type: el.getAttribute('type'),
        autocomplete: el.getAttribute('autocomplete'),
      })),
    describe: () =>
      loc.evaluate(readControl, {
        max: MAX_CONTROL_TEXT,
        interactive: DESCRIBE_SELECTOR,
        maxNested: MAX_NESTED_CONTROLS,
      }),
  });
  return {
    url: () => page.url(),
    goto: (url, timeout) => gotoAndSettle(page, url, timeout),
    async find(target, timeout) {
      const loc = visible(target);
      try {
        await loc.first().waitFor({ state: 'visible', timeout });
      } catch {
        throw new FlowStepError(`no visible element matches ${describeFlowTarget(target)}`);
      }
      const count = await loc.count();
      if (count > 1) {
        throw new FlowStepError(
          `${count} visible elements match ${describeFlowTarget(target)}; a target must name one element`,
        );
      }
      return element(loc.first());
    },
    async waitForTarget(target, timeout) {
      await visible(target).first().waitFor({ state: 'visible', timeout });
    },
    async waitForText(text, timeout) {
      await page.getByText(exactTextPattern(text)).filter({ visible: true }).first().waitFor({
        state: 'visible',
        timeout,
      });
    },
    async waitForUrl(part, timeout) {
      await page.waitForURL((u) => u.href.includes(part), { timeout });
    },
    // The keyboard has no timeout of its own; the step's settle wait follows.
    press: (key) => page.keyboard.press(key),
    async settle(timeout) {
      // A click or key press can start a navigation a moment later (a script, a delayed
      // redirect): give it a short window to start before waiting for the page to load, so the
      // origin check after the step sees where the page went.
      await page
        .waitForEvent('framenavigated', {
          predicate: (frame) => frame === page.mainFrame(),
          timeout: Math.min(timeout, NAVIGATION_WINDOW_MS),
        })
        .catch(() => undefined);
      await page
        .waitForLoadState('load', { timeout: Math.min(timeout, 10_000) })
        .catch(() => undefined);
      await page
        .waitForLoadState('networkidle', { timeout: Math.min(timeout, 2_000) })
        .catch(() => undefined);
    },
  };
}

export interface ReplayFlowOptions {
  /** The text each `type` step types, by step number from 0 (`resolveFlowValues(...).values`). */
  values: ReadonlyMap<number, string>;
  /** Origins the flow may be on (`flowAllowedOrigins`). */
  allowedOrigins: readonly string[];
  /**
   * Called at each `scan` step with the live page, before the next step runs. Errors thrown here
   * stop the flow like a failed step.
   */
  onScan: (step: FlowScanStep, index: number) => Promise<void>;
  /**
   * Called before a `click` or targeted `press` acts, with what the element showed
   * (`FlowElement.describe`): its name and whether it is a form field. Not called when it can't be
   * read, so the step stays unknown (ADR 0035, Amendment 1, Proposed).
   */
  onControl?: (index: number, seen: FlowControlSeen) => void;
  /**
   * Called after a `click` or `check` step clicked, with the element the click landed on as a path
   * from the target (null when it can't be written). The runner keeps the live run's, for the text
   * spacing replays' `clickLeaves` (ADR 0035, Amendment 6).
   */
  onClickLeaf?: (index: number, leaf: ClickLeaf | null) => void;
  /**
   * The elements the live run's clicks landed on, by step number from 0 (`onClickLeaf`). When set,
   * every `click` and `check` step that clicks must land on that same element, found from the
   * target by its path; a step with none recorded, an element that is gone or has no box, or a
   * point on anything else declines the click (`ClickDeclinedError`, `leaf`). The text spacing
   * replays use it, so the spacing can't move the click onto another element inside the target
   * (a `<div>` a listener on the document handles). Absent: any point on the target itself.
   */
  clickLeaves?: ReadonlyMap<number, ClickLeaf | null>;
  /** Called after each step that ran, with its number from 0. */
  onStep?: (step: FlowStep, index: number) => void;
  /**
   * Called right before each step runs, with its number from 0, once the checks between steps
   * (stopped, out of time) have passed. The page is where the previous step left it. It must only
   * read the page: the runner's text spacing check uses it to read the element a control replay's
   * step acts on (ADR 0035, Amendment 6). Errors thrown here stop the replay like a failed step.
   * The same checks run again after it, so a hook that used the time never leaves the step a
   * 1 ms timeout.
   */
  beforeStep?: (step: FlowStep, index: number) => Promise<void>;
  /** Stops the replay between steps. */
  signal?: AbortSignal;
  /**
   * When the replay must end (epoch milliseconds): checked between steps, and each step's
   * timeout is cut to the time left. The runner sets it from `timeoutMs` (ADR 0035, section 5).
   */
  deadline?: number;
  /** The clock, for tests. Default `Date.now`. */
  now?: () => number;
}

/** The step's timeout, cut to the time left before `deadline`. Pure. */
export function timeLeft(
  step: Pick<FlowStep, 'timeoutMs'>,
  deadline: number | undefined,
  now: number,
): number {
  const own = stepTimeout(step);
  return deadline === undefined ? own : Math.max(1, Math.min(own, deadline - now));
}

export type ReplayFlowResult =
  | { ok: true }
  | {
      ok: false;
      /** The failed step's number from 0, or -1 when the flow could not start. */
      step: number;
      /** Safe to show: names the step and target, never a typed value. */
      reason: string;
      /**
       * Set when the step stopped because the click check declined to click (`ClickDeclinedError`),
       * not because the step failed: the check couldn't prove the click safe.
       */
      declined?: ClickDecline;
    };

/**
 * Runs the flow's steps with `driver`. Stops at the first step that fails, that lands on an origin
 * outside `allowedOrigins`, or that would type literal text into a password, one-time-code or
 * payment field. The page's origin is checked before the first step, after every step, and again
 * right before typing (ADR 0036, section 1), so a redirect can't receive a value.
 */
export async function runFlowSteps(
  driver: FlowDriver,
  flow: Flow,
  options: ReplayFlowOptions,
): Promise<ReplayFlowResult> {
  const allowed = options.allowedOrigins;
  const startProblem = flowPageOriginProblem(flow.start, allowed);
  if (startProblem) return { ok: false, step: -1, reason: `start: ${startProblem}` };
  try {
    await driver.goto(flow.start, FLOW_LIMITS.defaultTimeoutMs);
  } catch (err) {
    const first = (err instanceof Error ? err.message : String(err)).split('\n')[0] ?? '';
    return { ok: false, step: -1, reason: `could not open start: ${first.slice(0, 200)}` };
  }
  const landed = flowPageOriginProblem(driver.url(), allowed);
  if (landed) return { ok: false, step: -1, reason: landed };

  /** Why step `i` mustn't start: the scan was stopped or the time is up. */
  const stopBefore = (i: number): ReplayFlowResult | undefined => {
    if (options.signal?.aborted) return { ok: false, step: i, reason: 'the scan was stopped' };
    const now = (options.now ?? Date.now)();
    if (options.deadline !== undefined && now >= options.deadline) {
      return { ok: false, step: i, reason: 'the flow ran out of time (timeoutMs)' };
    }
    return undefined;
  };
  for (const [i, step] of flow.steps.entries()) {
    const stopped = stopBefore(i);
    if (stopped) return stopped;
    try {
      if (options.beforeStep) {
        await options.beforeStep(step, i);
        // Checked again: the hook's reads may have used the time, or the scan been stopped.
        const late = stopBefore(i);
        if (late) return late;
      }
      await runStep(driver, flow, step, i, options);
    } catch (err) {
      return {
        ok: false,
        step: i,
        reason: stepFailureReason(step, err),
        ...(err instanceof ClickDeclinedError ? { declined: err.decline } : {}),
      };
    }
    const off = flowPageOriginProblem(driver.url(), allowed);
    if (off) return { ok: false, step: i, reason: off };
    options.onStep?.(step, i);
  }
  return { ok: true };
}

async function runStep(
  driver: FlowDriver,
  flow: Flow,
  step: FlowStep,
  index: number,
  options: ReplayFlowOptions,
): Promise<void> {
  const timeout = timeLeft(step, options.deadline, (options.now ?? Date.now)());
  switch (step.do) {
    case 'go': {
      const url = resolveFlowUrl(step.url, flow.start);
      const problem = flowPageOriginProblem(url, options.allowedOrigins);
      if (problem) throw new FlowStepError(`go: ${problem}`);
      await driver.goto(url, timeout);
      return;
    }
    case 'click': {
      const el = await driver.find(step.target, timeout);
      await noteControl(el, index, options);
      await el.click(timeout, clickLeafOptions(index, options));
      await driver.settle(timeout);
      return;
    }
    case 'type': {
      const value = options.values.get(index);
      if (value === undefined) throw new FlowStepError('no value was resolved for this step');
      const field = await driver.find(step.target, timeout);
      const secretProblem = literalIntoSecretFieldProblem(step.value, await field.fieldInfo());
      if (secretProblem) throw new FlowStepError(secretProblem);
      // Checked again right before typing: a redirect since the last step must not get the value.
      const off = flowPageOriginProblem(driver.url(), options.allowedOrigins);
      if (off) throw new FlowStepError(off);
      await field.fill(value, timeout);
      return;
    }
    case 'select':
      await (await driver.find(step.target, timeout)).selectOption(step.option, timeout);
      await driver.settle(timeout);
      return;
    case 'check':
      await (
        await driver.find(step.target, timeout)
      ).setChecked(step.checked ?? true, timeout, clickLeafOptions(index, options));
      await driver.settle(timeout);
      return;
    case 'press':
      if (step.target) {
        const el = await driver.find(step.target, timeout);
        await noteControl(el, index, options);
        await el.press(step.key, timeout);
      } else await driver.press(step.key, timeout);
      await driver.settle(timeout);
      return;
    case 'waitFor':
      if (step.target) await driver.waitForTarget(step.target, timeout);
      else if (step.text !== undefined) await driver.waitForText(step.text, timeout);
      else await driver.waitForUrl(step.url ?? '', timeout);
      return;
    case 'scan': {
      // Never scan a page off the allowed origins, even one a late redirect reached.
      const off = flowPageOriginProblem(driver.url(), options.allowedOrigins);
      if (off) throw new FlowStepError(off);
      await options.onScan(step, index);
      return;
    }
  }
}

/** What step `index`'s click does with the element it lands on, from the replay's options. */
function clickLeafOptions(index: number, options: ReplayFlowOptions): ClickLeafOptions | undefined {
  const { clickLeaves, onClickLeaf } = options;
  if (!clickLeaves && !onClickLeaf) return undefined;
  return {
    ...(clickLeaves ? { expect: clickLeaves.get(index) ?? null } : {}),
    ...(onClickLeaf ? { onLeaf: (leaf: ClickLeaf | null) => onClickLeaf(index, leaf) } : {}),
  };
}

/** Reads the element a step is about to act on for `onControl`; a failed read counts as unreadable. */
async function noteControl(
  el: FlowElement,
  index: number,
  options: ReplayFlowOptions,
): Promise<void> {
  if (!options.onControl) return;
  // A read that fails says nothing about what is inside: fail closed, as an unknown step.
  const seen = await el
    .describe()
    .catch((): FlowControlSeen => ({ field: false, nestedUnreadable: true }));
  options.onControl(index, seen);
}

/** Replays `flow` on a Playwright page (see `runFlowSteps`). */
export function replayFlow(
  page: Page,
  flow: Flow,
  options: ReplayFlowOptions,
): Promise<ReplayFlowResult> {
  return runFlowSteps(playwrightFlowDriver(page), flow, options);
}
