import { gotoAndSettle, type Locator, type Page } from '@clear-a11y/browser';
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
  click(timeoutMs: number): Promise<void>;
  fill(value: string, timeoutMs: number): Promise<void>;
  selectOption(option: string, timeoutMs: number): Promise<void>;
  setChecked(checked: boolean, timeoutMs: number): Promise<void>;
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

/**
 * What counts as a control of its own inside or over a flow step's target: a click that lands on
 * one of these (other than the target) would press it, not the target. Frames and embedded
 * objects count too: what they hold can't be seen from the page. `[onclick]` is a partial
 * measure: a nested element that only listens for clicks through `addEventListener` can't be
 * told apart from plain content. Passed to in-page code.
 */
export const INTERACTIVE_SELECTOR = [
  'button',
  'a[href]',
  'area[href]',
  'input',
  'select',
  'textarea',
  'summary',
  'iframe',
  'frame',
  'object',
  'embed',
  '[role="button"]',
  '[role="link"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="switch"]',
  '[role="menuitem"]',
  '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]',
  '[role="tab"]',
  '[role="option"]',
  '[tabindex]',
  '[contenteditable]:not([contenteditable="false"])',
  '[onclick]',
].join(', ');

/**
 * The elements inside a target whose boxes the click point must stay out of (checked from Node,
 * with Playwright's boxes): the controls above and labels, which pass a click on to their control.
 */
const NESTED_BOX_SELECTOR = `${INTERACTIVE_SELECTOR}, label`;

/** Most controls inside a target whose names are read, or whose boxes are checked. */
const MAX_NESTED_CONTROLS = 20;

/**
 * Runs in the page: the parts of an element's accessible name (aria-label, aria-labelledby text,
 * its text, a button input's value, image alt text, title), each cut short, and whether it is a
 * form field. The controls inside it (open shadow roots included) add parts of their own: their
 * aria-label, aria-labelledby text, title, a button's value, alt and own text, each cut short on
 * its own so the target's long text can't push them out. A click on the target can land on one of
 * them, so a commit-like word there counts as well. It fails closed: a control inside with no name
 * that can be read (an icon-only button, a frame or embedded object, or a custom element that
 * draws from a closed shadow root) sets `nestedUnreadable`. A field's value is never read.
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
  const clean = (p: string): string => p.trim().slice(0, max);
  const isCustom = (e: Element): boolean =>
    e.localName.includes('-') ||
    (typeof customElements !== 'undefined' && customElements.get(e.localName) !== undefined);
  // The controls inside, through open shadow roots; custom elements that may draw from a closed
  // shadow root: no open root, nothing of their own in the light tree, and a box on the page.
  const controls: Element[] = [];
  // An object, not a `let`: it is set inside the callbacks below.
  const seen = { unreadable: false };
  const visit = (root: Element | ShadowRoot, depth: number): void => {
    for (const c of root.querySelectorAll(input.interactive)) controls.push(c);
    for (const e of root.querySelectorAll('*')) {
      if (e.shadowRoot && depth < 10) visit(e.shadowRoot, depth + 1);
      else if (!e.shadowRoot && isCustom(e) && (e.textContent ?? '').trim() === '') {
        const r = e.getBoundingClientRect();
        if (e.children.length === 0 && r.width > 0 && r.height > 0) seen.unreadable = true;
      }
    }
  };
  visit(el, 0);
  if (el.shadowRoot) visit(el.shadowRoot, 1);
  if (controls.length > input.maxNested) seen.unreadable = true;
  const nested = controls.slice(0, input.maxNested).flatMap((d) => {
    const dTag = d.tagName.toLowerCase();
    const dType = (d.getAttribute('type') ?? '').toLowerCase();
    if (['iframe', 'frame', 'object', 'embed'].includes(dTag)) seen.unreadable = true;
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
        ? Array.from(d.labels ?? []).map((l) => l.textContent ?? '')
        : [];
    const own = [
      d.getAttribute('aria-label') ?? '',
      ...dLabelledBy,
      ...dLabels,
      d.getAttribute('title') ?? '',
      // A button's value attribute only: a field's value is what was typed.
      buttonLike ? (d.getAttribute('value') ?? '') : '',
      d.getAttribute('alt') ?? '',
      // Its own text, never a field's or an editable region's (what was typed).
      dField ? '' : (d.textContent ?? ''),
    ]
      .map(clean)
      .filter((p) => p.length > 0);
    if (own.length === 0) seen.unreadable = true;
    return own;
  });
  const parts = [
    el.getAttribute('aria-label') ?? '',
    ...labelledBy,
    buttonInput ? ((el as HTMLInputElement).value ?? '') : (el.textContent ?? ''),
    el.getAttribute('alt') ?? '',
    ...alts,
    el.getAttribute('title') ?? '',
  ]
    .map(clean)
    .filter((p) => p.length > 0)
    .concat(nested);
  return {
    ...(parts.length ? { name: parts.join(' | ') } : {}),
    field,
    ...(seen.unreadable ? { nestedUnreadable: true } : {}),
  };
}

/**
 * Where a click on a target lands, from `clickLanding`: `x`/`y` relative to the target's padding
 * box (Playwright's `position`), `px`/`py` the same point in the viewport, and `cl`/`ct` the
 * target's left and top border widths, so Node can check the two agree with the target's box.
 */
export type ClickLanding =
  | { ok: true; x: number; y: number; px: number; py: number; cl: number; ct: number }
  | { ok: false; nested: boolean };

/**
 * Runs in the page: the point a click on `el` goes to (the centre of its first box, as
 * Playwright picks it), and whether the control there is `el` itself. Between the element at the
 * point and `el` there must be no other control: an `interactive` element, a label that passes
 * clicks to a control other than `el`, or a custom element that may draw from a closed shadow
 * root (its contents can't be seen, so it fails closed). The point also counts as `el` in one of
 * `el`'s labels with no other control between, or when `el` is a label and the control there is
 * the one it labels. Anything else fails, with `nested` true when the control that would get the
 * click is inside `el`: a click with the target's own hit test passes for any element inside it,
 * so a text spacing style sheet (or any layout change) could move a nested "Delete" button under
 * the point (ADR 0035, Amendment 6). This runs in the page's own JavaScript, so Node checks its
 * answer against Playwright's box, and checks the point against the boxes of the controls inside
 * the target itself (`clickOnTarget`).
 */
function clickLanding(el: Element, interactive: string): ClickLanding {
  const first = Array.from(el.getClientRects()).find((r) => r.width > 0 && r.height > 0);
  if (!first) return { ok: false, nested: false };
  const box = el.getBoundingClientRect();
  const px = first.left + first.width / 2;
  const py = first.top + first.height / 2;
  let hit = document.elementFromPoint(px, py);
  for (let depth = 0; hit?.shadowRoot && depth < 20; depth++) {
    const inner: Element | null = hit.shadowRoot.elementFromPoint(px, py);
    if (!inner || inner === hit) break;
    hit = inner;
  }
  if (!hit) return { ok: false, nested: false };
  const isCustom = (e: Element): boolean =>
    e.localName.includes('-') ||
    (typeof customElements !== 'undefined' && customElements.get(e.localName) !== undefined);
  // The hit element and its ancestors, out through shadow roots.
  const chain: Element[] = [];
  for (let n: Element | null = hit, d = 0; n && d < 2_000; d++) {
    chain.push(n);
    const root = n.getRootNode();
    n = n.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
  }
  const isControl = (c: Element, i: number): boolean => {
    if (c === el) return false;
    if (c.matches(interactive)) return true;
    if (c instanceof HTMLLabelElement && c.control && c.control !== el) return true;
    // The hit itself is a custom element with no open root: the point may be on a control in a
    // closed shadow root, which the page's hit test stops at.
    return i === 0 && !c.shadowRoot && isCustom(c);
  };
  // null: `stop` is reached with no other control first; an element: the control met first;
  // undefined: `stop` isn't on the chain.
  const before = (stop: Element): Element | null | undefined => {
    const at = chain.indexOf(stop);
    if (at < 0) return undefined;
    return chain.slice(0, at).find(isControl) ?? null;
  };
  const cl = el.clientLeft;
  const ct = el.clientTop;
  // Playwright's `position` is relative to the padding box: past the left and top borders.
  const ok: ClickLanding = {
    ok: true,
    x: px - box.left - cl,
    y: py - box.top - ct,
    px,
    py,
    cl,
    ct,
  };
  const own = before(el);
  if (own === null) return ok;
  if (own && el instanceof HTMLLabelElement && el.control === own) return ok;
  if (own) return { ok: false, nested: true };
  const labels =
    el instanceof HTMLInputElement ||
    el instanceof HTMLSelectElement ||
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLButtonElement
      ? Array.from(el.labels ?? [])
      : [];
  if (labels.some((label) => before(label) === null)) return ok;
  return { ok: false, nested: false };
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** A box from Playwright (`boundingBox`), in the viewport. */
export interface ClickBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Checks `clickLanding`'s answer in Node, against the target's box as Playwright measures it
 * (`clickLanding` runs in the page's own JavaScript, which the page can change): `ok` must be
 * exactly true, every number finite, the point inside the box, the border widths inside it, and
 * the position plus the box's corner plus the borders must be the point tested. Returns the
 * position to click and the point in the viewport, or undefined. Pure.
 */
export function checkedLanding(
  raw: unknown,
  box: ClickBox | null,
): { position: { x: number; y: number }; point: { x: number; y: number } } | undefined {
  if (!box || typeof raw !== 'object' || raw === null) return undefined;
  const r = raw as Record<string, unknown>;
  if (r['ok'] !== true) return undefined;
  const { x, y, px, py, cl, ct } = r;
  if (!finite(x) || !finite(y) || !finite(px) || !finite(py) || !finite(cl) || !finite(ct)) {
    return undefined;
  }
  const inside = (v: number, start: number, size: number): boolean =>
    v >= start - 1 && v <= start + size + 1;
  if (!inside(px, box.x, box.width) || !inside(py, box.y, box.height)) return undefined;
  if (cl < 0 || ct < 0 || cl > box.width || ct > box.height) return undefined;
  if (Math.abs(box.x + cl + x - px) > 1 || Math.abs(box.y + ct + y - py) > 1) return undefined;
  return { position: { x, y }, point: { x: px, y: py } };
}

/** Whether `point` is inside `box`. Pure. */
const inBox = (point: { x: number; y: number }, box: ClickBox): boolean =>
  point.x >= box.x &&
  point.x <= box.x + box.width &&
  point.y >= box.y &&
  point.y <= box.y + box.height;

/**
 * Clicks (or checks) `loc` only where the click lands on the target itself, at that checked
 * point:
 * 1. Playwright's actionability checks (a trial that never clicks).
 * 2. `clickLanding` in the page, checked in Node against the target's box (`checkedLanding`).
 * 3. From Node, with Playwright's own boxes (measured outside the page's JavaScript): the point
 *    must be outside every control and label inside the target (open shadow roots included), so
 *    a page that changes its own hit test can't pass a point on a nested control. More than
 *    `MAX_NESTED_CONTROLS` of them fails closed.
 * 4. The click at that position, with Playwright's hit-target check on again. Never `force`.
 * A layout change in the few milliseconds between 3 and 4 (a page that moves a control under the
 * pointer as it arrives) is not caught.
 */
async function clickOnTarget(
  loc: Locator,
  timeout: number,
  act: (position: { x: number; y: number }, timeout: number) => Promise<void>,
): Promise<void> {
  const end = Date.now() + timeout;
  const left = (): number => Math.max(1, end - Date.now());
  const refuse = (why: string): never => {
    throw new FlowStepError(`${why}, so the step was not done`);
  };
  await loc.click({ trial: true, timeout: left() });
  const raw: unknown = await loc.evaluate(clickLanding, INTERACTIVE_SELECTOR);
  if (typeof raw === 'object' && raw !== null && (raw as { ok?: unknown }).ok === false) {
    refuse(
      (raw as { nested?: unknown }).nested === true
        ? 'the click point is on another control inside the target'
        : 'the click point is not on the target',
    );
  }
  const landing = checkedLanding(raw, await loc.boundingBox({ timeout: left() }));
  if (!landing) return refuse('the click point on the target could not be checked');
  const nested = loc.locator(`css=${NESTED_BOX_SELECTOR}`);
  const count = await nested.count();
  if (count > MAX_NESTED_CONTROLS) refuse('the target holds too many controls to check');
  for (let i = 0; i < count; i++) {
    const box = await nested.nth(i).boundingBox({ timeout: left() });
    if (box && inBox(landing.point, box)) {
      refuse('the click point is on another control inside the target');
    }
  }
  await act(landing.position, left());
}

/** The real driver, on a Playwright page. Only visible elements count as matches. */
export function playwrightFlowDriver(page: Page): FlowDriver {
  const visible = (target: FlowTarget) => targetLocator(page, target).filter({ visible: true });
  const element = (loc: Locator): FlowElement => ({
    // Never `force`: Playwright's actionability and hit-target checks stay on, so a click whose
    // point lands on another element (one drawn over the target) fails instead of pressing that
    // element, and `clickOnTarget` refuses a point on another control inside the target, which
    // Playwright's own check lets through (ADR 0035, Amendment 6).
    click: (timeout) =>
      clickOnTarget(loc, timeout, (position, t) => loc.click({ timeout: t, position })),
    fill: (value, timeout) => loc.fill(value, { timeout }),
    selectOption: async (option, timeout) => {
      await loc.selectOption(option, { timeout });
    },
    setChecked: (checked, timeout) =>
      clickOnTarget(loc, timeout, (position, t) =>
        loc.setChecked(checked, { timeout: t, position }),
      ),
    press: (key, timeout) => loc.press(key, { timeout }),
    fieldInfo: () =>
      loc.evaluate((el) => ({
        type: el.getAttribute('type'),
        autocomplete: el.getAttribute('autocomplete'),
      })),
    describe: () =>
      loc.evaluate(readControl, {
        max: MAX_CONTROL_TEXT,
        interactive: INTERACTIVE_SELECTOR,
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
      return { ok: false, step: i, reason: stepFailureReason(step, err) };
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
      await el.click(timeout);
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
      await (await driver.find(step.target, timeout)).setChecked(step.checked ?? true, timeout);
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

/** Reads the element a step is about to act on for `onControl`; a failed read is left out. */
async function noteControl(
  el: FlowElement,
  index: number,
  options: ReplayFlowOptions,
): Promise<void> {
  if (!options.onControl) return;
  const seen = await el.describe().catch(() => undefined);
  if (seen) options.onControl(index, seen);
}

/** Replays `flow` on a Playwright page (see `runFlowSteps`). */
export function replayFlow(
  page: Page,
  flow: Flow,
  options: ReplayFlowOptions,
): Promise<ReplayFlowResult> {
  return runFlowSteps(playwrightFlowDriver(page), flow, options);
}
