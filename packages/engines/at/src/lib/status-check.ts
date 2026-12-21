import {
  installHelpers,
  type ElementHandle,
  type Page,
  type PageContext,
} from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import { declaresExpandedState } from '../rules/expanded-state-missing.js';
import { statusMessageNotAnnouncedRule } from '../rules/status-message-not-announced.js';
import { heardAnnouncements } from './announcements.js';
import { AtConfigSchema } from './config.js';
import { quote } from './findings.js';
import { actionLeftPage, type PageAfter } from './left-page.js';
import { installAtRecorder, type Politeness } from './recorder.js';
import {
  judgeStatusMessages,
  type StatusAction,
  type StatusObservation,
} from './status-messages.js';
import { installTransientWatcher, type WatchedMessage } from './transient-messages.js';

/** The document an action started in, marked so a replacement is told apart. */
type ActDocument = Document & { __clearA11yActing?: boolean };

const DEFAULTS = AtConfigSchema.parse({});

/** What one settle saw: the recorder's report, the transient watcher's list and the late wait (ms). */
export interface SettledStatus extends StatusObservation {
  waited: number;
}

/**
 * Waits for the DOM to settle (`settleMs` quiet, at most `maxSettleMs`), then, while a timer the
 * action started is due to fire within `lateMs`, keeps listening and settles again, so a toast
 * shown after a slow save is caught. Reports what the recorder heard and what the transient
 * watcher saw appear and go. The recorder and the watcher must be installed and marked.
 */
export async function settleStatus(
  page: Page,
  o: { settleMs: number; maxSettleMs: number; lateMs: number },
): Promise<SettledStatus> {
  const out = await page.evaluate(
    async ([q, m, lateMs]) => {
      const at = window.__clearA11yAt!;
      const tw = window.__clearA11yTransient;
      await at.quiet(q, m);
      const start = performance.now();
      let waited = 0;
      if (tw && lateMs > 0) {
        const sleep = () => new Promise<void>((r) => setTimeout(r, 50));
        let elapsed = 0;
        while (elapsed < lateMs && tw.due(lateMs - elapsed)) {
          await sleep();
          elapsed = performance.now() - start;
        }
        if (elapsed > 0) await at.quiet(q, Math.max(q, m));
        waited = performance.now() - start;
      }
      return {
        report: at.report(),
        messages: tw ? tw.report(m + waited) : [],
        waited,
      };
    },
    [o.settleMs, o.maxSettleMs, o.lateMs] as const,
  );
  return { report: out.report, messages: out.messages as WatchedMessage[], waited: out.waited };
}

/** The control an action used, read in the page. */
export interface StatusTrigger {
  selector: string;
  /** Lower-case tag name. */
  tag: string;
  /** The `type` attribute, lower case, when it has one. */
  type?: string;
  role?: string;
  /** Its name as the user reads it (`aria-label`, its label or its text). */
  name?: string;
  /** Its attribute names. */
  attributes: string[];
  contentEditable?: boolean;
}

const TEXT_ROLES = new Set(['textbox', 'searchbox', 'combobox', 'spinbutton']);
const CHANGE_ROLES = new Set([
  'checkbox',
  'radio',
  'switch',
  'option',
  'slider',
  'menuitemcheckbox',
  'menuitemradio',
]);
const CHANGE_INPUTS = new Set(['checkbox', 'radio', 'range', 'color', 'file']);
const PRESS_INPUTS = new Set(['button', 'submit', 'reset', 'image']);

/**
 * Pure: how the action used the control. Typing into a text field or editable region is `input`;
 * choosing in a select, ticking a checkbox or radio, or moving a slider is `change`; anything else
 * (a button, a link) is a `press`. Without a control the action counts as a press.
 */
export function statusActionKind(trigger: StatusTrigger | undefined): StatusAction['kind'] {
  if (!trigger) return 'press';
  const role = trigger.role?.toLowerCase();
  if (role && TEXT_ROLES.has(role)) return 'input';
  if (role && CHANGE_ROLES.has(role)) return 'change';
  if (trigger.tag === 'select') return 'change';
  if (trigger.tag === 'textarea' || trigger.contentEditable) return 'input';
  if (trigger.tag === 'input') {
    const type = trigger.type ?? 'text';
    if (CHANGE_INPUTS.has(type)) return 'change';
    if (PRESS_INPUTS.has(type)) return 'press';
    return 'input';
  }
  return 'press';
}

/**
 * Pure: the action as `judgeStatusMessages` takes it, and whether the control reveals a section
 * (it declares a state with `aria-expanded`, `aria-pressed` or `aria-haspopup`, or names what it
 * controls with `aria-controls`): content it reveals is not a status message. Without a control,
 * findings point at `body` and messages start with "The action".
 */
export function statusActionOf(
  trigger: StatusTrigger | undefined,
  kind = statusActionKind(trigger),
): { action: StatusAction; revealsSection: boolean } {
  if (!trigger) {
    return { action: { selector: 'body', kind, phrase: 'The action' }, revealsSection: false };
  }
  const name = trigger.name?.replace(/\s+/g, ' ').trim().slice(0, 120);
  const label = name ? quote(name) : trigger.selector;
  const phrase =
    kind === 'input'
      ? `Typing into ${label}`
      : kind === 'change'
        ? `Changing ${label}`
        : `Pressing ${label}`;
  const attrs = trigger.attributes.map((a) => a.toLowerCase());
  return {
    action: { selector: trigger.selector, kind, phrase, ...(name ? { name } : {}) },
    revealsSection: declaresExpandedState(attrs) || attrs.includes('aria-controls'),
  };
}

/** One thing a screen reader would say after the action. */
export interface HeardStatus {
  politeness: Politeness;
  /** What is read: the whole region when it is atomic, otherwise the part that changed. */
  text: string;
  /** The live region. */
  selector: string;
}

/** Pure: the texts of the visible messages the findings report as not announced. */
export function unannouncedTexts(findings: readonly Finding[]): string[] {
  const out: string[] = [];
  for (const f of findings) {
    if (f.ruleId !== statusMessageNotAnnouncedRule.id) continue;
    const text = f.evidence.data?.['text'];
    if (typeof text === 'string' && !out.includes(text)) out.push(text);
  }
  return out;
}

export interface StatusCheckOptions {
  /** The control the action uses (a button, a field). Its own label changing is not a message. */
  trigger?: ElementHandle | null;
  /** How the action uses the control. Default: from the control (`statusActionKind`). */
  kind?: StatusAction['kind'];
  /** The DOM counts as settled after this long without changes (ms). Default 250. */
  settleMs?: number;
  /** Stop waiting for the DOM to settle after this long (ms). Default 1500. */
  maxSettleMs?: number;
  /** Keep listening this long (ms) while a timer the action started is due. Default 3000. */
  lateMs?: number;
}

export interface StatusCheckResult {
  /**
   * The action left the page: a new document loaded, or the address changed (a route change).
   * Nothing is judged then.
   */
  leftPage: boolean;
  /** What a screen reader would say after the action, in order. Hidden live regions say nothing. */
  heard: HeardStatus[];
  /** Visible messages the action showed that nothing heard says (`at/status-message-not-announced`). */
  unannounced: string[];
  /**
   * The 4.1.3 findings for the action, as engine-at's own probes judge them:
   * `at/status-message-not-announced`, `at/live-region-inserted-with-content`,
   * `at/status-message-politeness` and `at/status-message-partial`.
   */
  findings: Finding[];
}

/** Runs in the page: the control's tag, type, role, name and attributes, for `statusActionOf`. */
function readTrigger(node: Node): StatusTrigger {
  const el = node as Element;
  const h = window.__clearA11y;
  const labels = (el as HTMLInputElement).labels;
  const labelText = labels && labels.length ? (labels[0]?.textContent ?? '') : '';
  const name =
    el.getAttribute('aria-label') ||
    labelText ||
    (el as HTMLElement).innerText ||
    (el as HTMLInputElement).value ||
    el.getAttribute('title') ||
    '';
  const type = el.getAttribute('type');
  const role = el.getAttribute('role');
  return {
    selector: h ? h.selector(el) : el.tagName.toLowerCase(),
    tag: el.tagName.toLowerCase(),
    ...(type ? { type: type.toLowerCase() } : {}),
    ...(role ? { role } : {}),
    ...(name.trim() ? { name: name.trim() } : {}),
    attributes: el.getAttributeNames(),
    contentEditable: (el as HTMLElement).isContentEditable,
  };
}

/**
 * Status check around an action in someone else's flow (a user's own Playwright test): installs
 * engine-at's announcement recorder and transient-message watcher in the page (once per document),
 * marks them, runs `perform`, waits for the page to settle and judges what was shown against what
 * a screen reader would hear, with the same rules as the engine's button and field probes. It
 * only reads the page: a form the page doesn't handle still submits (`keepSubmits`), and a field
 * is focused before marking only when the action types into or changes it (focus is part of that
 * action). When the action leaves the page, nothing is judged.
 */
export async function checkStatusMessages(
  page: Page,
  ctx: Pick<PageContext, 'url' | 'state' | 'viewport'>,
  perform: () => Promise<unknown>,
  options: StatusCheckOptions = {},
): Promise<StatusCheckResult> {
  await page.evaluate(installHelpers);
  await page.evaluate(installAtRecorder);
  await page.evaluate(installTransientWatcher);
  const trigger = options.trigger ?? null;
  const info = trigger ? await trigger.evaluate(readTrigger) : undefined;
  const { action, revealsSection } = statusActionOf(info, options.kind ?? statusActionKind(info));
  const before = await page.evaluate(
    ([el, focusFirst]) => {
      const control = (el ?? null) as Element | null;
      if (control && focusFirst) (control as HTMLElement).focus();
      window.__clearA11yAt!.mark(control, { keepSubmits: true });
      window.__clearA11yTransient?.mark(control);
      (document as ActDocument).__clearA11yActing = true;
      return { href: location.href };
    },
    [trigger, action.kind !== 'press'] as const,
  );
  // A navigation event during the action or the settle (a new document, a route change) also
  // counts as leaving: the address read right after the action may still be the old one.
  let navigated = false;
  const onNavigated = (frame: ReturnType<Page['mainFrame']>) => {
    if (frame === page.mainFrame()) navigated = true;
  };
  page.on('framenavigated', onNavigated);
  let obs: SettledStatus | undefined;
  try {
    await perform();
    const after = await page
      .evaluate((): PageAfter => ({
        href: location.href,
        sameDocument: (document as ActDocument).__clearA11yActing === true,
      }))
      .catch(() => null);
    if (!navigated && !actionLeftPage(before, after)) {
      obs = await settleStatus(page, {
        settleMs: options.settleMs ?? DEFAULTS.settleMs,
        maxSettleMs: options.maxSettleMs ?? DEFAULTS.maxSettleMs,
        lateMs: options.lateMs ?? DEFAULTS.lateMessageMs,
      }).catch(() => undefined);
    }
  } finally {
    page.off('framenavigated', onNavigated);
  }
  if (!obs || navigated) return { leftPage: true, heard: [], unannounced: [], findings: [] };
  const findings = judgeStatusMessages(ctx, obs, action, { revealsSection });
  return {
    leftPage: false,
    heard: heardAnnouncements(obs.report.announcements).map((a) => ({
      politeness: a.politeness,
      text: a.text,
      selector: a.selector,
    })),
    unannounced: unannouncedTexts(findings),
    findings,
  };
}
