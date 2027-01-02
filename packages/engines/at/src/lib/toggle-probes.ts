import type { PageContext } from '@clear-a11y/browser';
import { isUnsafeToActivate, type Finding } from '@clear-a11y/core';
import { detectStaleName, nameNotUpdatedRule } from '../rules/name-not-updated.js';
import {
  detectToggleStateNotUpdated,
  toggleStateNotUpdatedRule,
} from '../rules/toggle-state-not-updated.js';
import { keepAwayFromCaptcha } from './captcha-guard.js';
import { Cdp } from './cdp.js';
import { snapshotControl, type ControlSnapshot } from './control-snapshot.js';
import { atFinding, quote } from './findings.js';
import type { ProbeDriver } from './interaction-probes.js';

/** At most this many custom checkboxes and switches are pressed per page (a sampling cap). */
export const MAX_TOGGLES = 8;

type Ctx = Pick<PageContext, 'url' | 'state' | 'viewport'>;
type Steps = readonly [ControlSnapshot, ControlSnapshot, ControlSnapshot];

const WORD: Record<string, string> = {
  'aria-pressed': 'pressed',
  'aria-checked': 'checked',
};

/**
 * at/toggle-state-not-updated from three reads of a control (before, after one press, after two),
 * or undefined.
 */
export function judgeToggleState(
  ctx: Ctx,
  selector: string,
  role: string,
  attribute: 'aria-pressed' | 'aria-checked',
  steps: Steps,
): Finding | undefined {
  const stale = detectToggleStateNotUpdated({
    attribute,
    steps: steps.map((s) => ({
      look: s.look,
      stable: s.stable,
      name: s.name,
      value: s.state[attribute],
    })),
  });
  if (!stale) return undefined;
  const name = steps[0].name;
  const label = name ? `${quote(name)} ` : '';
  const what = role === 'button' ? 'toggle button' : role;
  return atFinding(ctx, toggleStateNotUpdatedRule, {
    selector,
    role,
    ...(name ? { name } : {}),
    confidence: 0.9,
    message: `The ${label}${what} changes how it looks when pressed, but ${attribute} stays "${stale.value}"${stale.press === 2 ? ' on the second press' : ''}, so screen reader users are told it is ${stateWord(attribute, stale.value)} whatever it shows.`,
    evidence: {
      axTree: `${role} ${quote(name)} ${WORD[attribute]}=${stale.value} (unchanged after press ${stale.press}; the look changed)`,
      data: {
        attribute,
        values: steps.map((s) => s.state[attribute]),
        press: stale.press,
      },
    },
  });
}

function stateWord(attribute: string, value: string): string {
  const v = value.trim().toLowerCase();
  if (v === 'mixed') return 'partly checked';
  const on = v === 'true';
  return attribute === 'aria-pressed'
    ? on
      ? 'pressed'
      : 'not pressed'
    : on
      ? 'checked'
      : 'not checked';
}

/** at/name-not-updated (F20) from three reads of a control, or undefined. */
export function judgeStaleName(
  ctx: Ctx,
  selector: string,
  role: string,
  steps: Steps,
): Finding | undefined {
  const stale = detectStaleName(
    steps.map((s) => ({ name: s.name, text: s.text, icon: s.icon, state: s.stateText })),
  );
  if (!stale) return undefined;
  const change =
    stale.kind === 'text'
      ? `its visible label from ${quote(stale.before)} to ${quote(stale.after)}`
      : 'its icon';
  return atFinding(ctx, nameNotUpdatedRule, {
    selector,
    role,
    name: stale.name,
    confidence: 0.8,
    message: `Pressing this ${role} changes ${change} (and pressing it again changes it back), but its accessible name stays ${quote(stale.name)} and no state changes, so screen reader and voice control users still get the old name.`,
    evidence: {
      axTree: `${role} ${quote(stale.name)} (name unchanged after the press)`,
      data: {
        kind: stale.kind,
        name: stale.name,
        ...(stale.kind === 'text' ? { before: stale.before, after: stale.after } : {}),
        icons: steps.map((s) => s.icon),
      },
    },
  });
}

/**
 * May the toggle probe press this switch or checkbox? Not when its accessible name or visible text
 * holds a phrase of the never-press list every engine shares (`isUnsafeToActivate`, #119):
 * "Auto-renew subscription" is fine, "Delete data on sign-out" and "Close my account" are not.
 * `context` is the text around it the page read (`aria-describedby` text, the label or row it sits
 * in), for a switch whose label is a sibling it isn't tied to. engine-at's own extra words (send,
 * submit, order...) are left out here: a switch named "Send me the weekly newsletter" sets a
 * preference and two presses put it back. Pure.
 */
export function toggleSafeToPress(
  snapshot: Pick<ControlSnapshot, 'name' | 'text'>,
  context: readonly string[] = [],
): boolean {
  return [snapshot.name, snapshot.text, ...context].every((t) => !isUnsafeToActivate(t));
}

/** Longest text around a toggle read for `toggleSafeToPress`: a label or a row, not a section. */
export const MAX_TOGGLE_CONTEXT = 200;

/** A custom checkbox or switch worth pressing. */
interface ToggleTarget {
  selector: string;
  role: 'checkbox' | 'switch';
  /** Its `aria-describedby` text and the label or row around it (each at most 200 characters). */
  context: string[];
}

/**
 * Runs in the page (needs `window.__clearA11y`). Self-contained. Custom checkboxes and switches
 * (not native inputs) that are visible, enabled, have `aria-checked`, and are not inside a
 * composite widget or dialog (their own contracts drive those). A control without `aria-checked`
 * is left to axe-core's `aria-required-attr`.
 */
export function listToggleTargets(limit: number): ToggleTarget[] {
  const h = window.__clearA11y!;
  // Same as MAX_TOGGLE_CONTEXT (this function runs in the page and can't read module scope).
  const MAX_CONTEXT = 200;
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  /** Text of the nearest label or row around the control, when it is short enough to be one. */
  const around = (el: Element): string => {
    const box = el.closest('label, tr, [role=row], li, [role=listitem]') ?? el.parentElement;
    const text = clean(box?.textContent);
    return text.length <= MAX_CONTEXT ? text : '';
  };
  const described = (el: Element): string =>
    clean(
      (el.getAttribute('aria-describedby') ?? '')
        .split(' ')
        .filter(Boolean)
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' '),
    ).slice(0, MAX_CONTEXT);
  const SKIP =
    'dialog, [role=dialog], [role=alertdialog], [role=menu], [role=menubar], [role=listbox], [role=tree], [role=treegrid], [role=grid], [role=tablist], [role=radiogroup], [inert], [aria-hidden="true"]';
  const out: ToggleTarget[] = [];
  for (const el of Array.from(document.querySelectorAll('[role]'))) {
    if (out.length >= limit) break;
    const role = (el.getAttribute('role') ?? '').trim().split(/\s+/)[0]?.toLowerCase();
    if (role !== 'checkbox' && role !== 'switch') continue;
    // A native checkbox keeps its own state (`<input type="checkbox" role="switch">`).
    if (el instanceof HTMLInputElement) continue;
    if (!el.hasAttribute('aria-checked')) continue;
    if (el.closest('[aria-disabled="true"], fieldset[disabled]')) continue;
    if (el.parentElement?.closest(SKIP) || el.matches('[inert], [aria-hidden="true"]')) continue;
    if (!h.isVisible(el)) continue;
    out.push({ selector: h.selector(el), role, context: [described(el), around(el)] });
  }
  return out;
}

/** The engine's prober, as the toggle probe uses it. */
export interface ToggleDriver extends ProbeDriver {
  act(
    selector: string,
    action: 'press',
    focusFirst: boolean,
    listenLate: boolean,
    perform: () => Promise<void>,
  ): Promise<unknown>;
  /** A timeout the last action started is still due to fire. */
  timerPending(): Promise<boolean>;
}

/**
 * Toggle probe (default state): press each custom checkbox and switch twice and compare its look
 * with its `aria-checked` (at/toggle-state-not-updated) and its visible label with its name
 * (at/name-not-updated). Buttons with `aria-pressed` are covered by the button probe.
 */
export async function probeToggles(d: ToggleDriver, enabled: boolean): Promise<Finding[]> {
  if (!enabled) return [];
  // Most pages have none: look on the page as the earlier probes left it first.
  const any = await d.page.evaluate(listToggleTargets, MAX_TOGGLES).catch(() => []);
  if (!any.length) return [];
  await d.fresh();
  // #232: nothing in a CAPTCHA, or in a form that holds one, is pressed.
  const targets = await keepAwayFromCaptcha(
    d.page,
    await d.page.evaluate(listToggleTargets, MAX_TOGGLES),
    (t) => t.selector,
  );
  const findings: Finding[] = [];
  const cdp = await Cdp.open(d.page).catch(() => undefined);
  if (!cdp) return [];
  try {
    let dirty = false;
    for (const t of targets) {
      if (d.outOfTime()) break;
      if (dirty || d.navigatedSinceFresh()) {
        await d.fresh();
        dirty = false;
      }
      const s0 = await snapshotControl(d.page, cdp, t.selector);
      // Its name, read from the accessibility tree, decides whether it may be pressed at all.
      if (!s0 || !toggleSafeToPress(s0, t.context)) continue;
      const click = async () => {
        await d.page
          .locator(t.selector)
          .first()
          .click({ force: true, timeout: 2_000, noWaitAfter: true })
          .catch(() => undefined);
      };
      dirty = true;
      if (!(await d.act(t.selector, 'press', false, false, click))) continue;
      const s1 = await snapshotControl(d.page, cdp, t.selector, s0);
      if (!s1 || (await d.timerPending())) continue;
      if (!(await d.act(t.selector, 'press', false, false, click))) continue;
      const s2 = await snapshotControl(d.page, cdp, t.selector, 'always');
      if (!s2) continue;
      const steps = [s0, s1, s2] as const;
      const found =
        judgeToggleState(d.ctx, t.selector, t.role, 'aria-checked', steps) ??
        judgeStaleName(d.ctx, t.selector, t.role, steps);
      if (found) findings.push(found);
      // Two presses usually put it back; anything else starts the next one from a fresh load.
      dirty = s2.look !== s0.look || s2.stateText !== s0.stateText;
    }
  } finally {
    await cdp.close();
  }
  return findings;
}
