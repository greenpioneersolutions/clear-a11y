import {
  ensureHelpers,
  gotoAndSettle,
  guardHelpers,
  type Page,
  type PageContext,
} from '@clear-a11y/browser';
import { installCanvasTextRecorder } from './canvas-text.js';
import type { Finding } from '@clear-a11y/core';
import {
  errorMessageText,
  errorNotAnnouncedRule,
  detectErrorNotAnnounced,
} from '../rules/error-not-announced.js';
import { detectErrorNotAssociated, errorNotAssociatedRule } from '../rules/error-not-associated.js';
import {
  detectErrorNotIdentified,
  newTextAlternatives,
  turnedGreenOnly,
  errorNotIdentifiedRule,
  type FieldChange,
} from '../rules/error-not-identified.js';
import {
  declaresExpandedState,
  detectExpandedStateMissing,
  expandedStateMissingRule,
  toggledContent,
} from '../rules/expanded-state-missing.js';
import { detectToggleStateMissing, toggleStateMissingRule } from '../rules/toggle-state-missing.js';
import { formatAnnouncements, reduceAnnouncements } from './announcements.js';
import { Cdp } from './cdp.js';
import type { AtConfig } from './config.js';
import { atFinding, quote } from './findings.js';
import { hasReadableText } from './normalize-name.js';
import { probeInteractions, type ProbeDriver } from './interaction-probes.js';
import { installListenerSpy } from './listener-spy.js';
import { controlChanged, snapshotControl, type ControlSnapshot } from './control-snapshot.js';
import { actionLeftPage } from './left-page.js';
import { installAtRecorder, type ChangedElement, type ProbeReport } from './recorder.js';
import { keepAwayFromCaptcha } from './captcha-guard.js';
import { settleStatus } from './status-check.js';
import { judgePoliteness, judgeStatusMessages, type StatusObservation } from './status-messages.js';
import { keepSafeToProbe, UNSAFE_CONTROL_NAME } from './safe-controls.js';
import { CAPTCHA_HINT_SELECTOR } from '@clear-a11y/core';
import { probeStatusFields, type StatusFieldDriver } from './status-triggers.js';
import { judgeStaleName, judgeToggleState } from './toggle-probes.js';
import { installTransientWatcher } from './transient-messages.js';
import { installTimedMessageWatcher } from './timed-messages.js';

/** The document an action started in, marked so a replacement is told apart. */
type ActDocument = Document & { __clearA11yActing?: boolean };

/** What triggered an observed announcement (ADR 0018 observations). */
type TriggerAction = 'press' | 'submit' | 'replay' | 'input' | 'change';

interface ButtonInfo {
  selector: string;
  name: string;
  declaresState: boolean;
  controls: boolean;
}

interface FieldSnapshot {
  selector: string;
  invalid: boolean;
  style: string;
  focused: boolean;
  exposed: string;
}

interface FormInfo {
  selector: string;
  submitter: string | null;
  /** Browser constraint validation will block the submit and show its own (announced) message. */
  nativeValidation: boolean;
}

interface FieldAnalysis {
  fields: FieldSnapshot[];
  associations: Array<{ error: string; errorText: string; field: string; exposed: string }>;
  /**
   * The text alternatives of the visible images and icons on the page: `alt`, `aria-label`, the
   * text `aria-labelledby` points at, or an SVG's `<title>` (at/error-not-identified).
   */
  textAlternatives: string[];
}

/**
 * Drives the page with the announcement recorder installed. Every probe starts from a fresh
 * load (`page.addInitScript` installs the recorder before the page's own scripts).
 */
export class Prober implements ProbeDriver, StatusFieldDriver {
  private navigated = false;
  private cut = false;
  private readonly deadline: number;
  /** Time spent listening for late messages on this page (ms), capped by `lateBudgetMs`. */
  private lateSpentMs = 0;

  constructor(
    readonly ctx: PageContext,
    private readonly config: AtConfig,
  ) {
    this.deadline = Date.now() + Math.min(config.budgetMs, Math.floor(ctx.config.timeoutMs * 0.7));
  }

  get page(): Page {
    return this.ctx.page;
  }

  get settings(): AtConfig {
    return this.config;
  }

  /**
   * True once the probe budget is used up. Every caller checks it before work it would otherwise
   * do (a phase or the next probe), so the first true means the budget cut this page short: it
   * tells the runner once (`ctx.reportIncomplete`, ADR 0026).
   */
  outOfTime(): boolean {
    if (Date.now() <= this.deadline) return false;
    if (!this.cut) {
      this.cut = true;
      this.ctx.reportIncomplete?.('time-budget');
    }
    return true;
  }

  navigatedSinceFresh(): boolean {
    return this.navigated;
  }

  /** Motion, drag, paste, pointer-down and shortcut-key probes (default state). */
  probeInteractions(): Promise<Finding[]> {
    return probeInteractions(this);
  }

  /** Status messages after typing into fields and changing selects and checkboxes (4.1.3). */
  probeFields(): Promise<Finding[]> {
    return probeStatusFields(this);
  }

  async install(): Promise<void> {
    await guardHelpers(this.page);
    await this.page.addInitScript(installAtRecorder);
    // After the helpers and the recorder, so only the page's own listeners are recorded.
    await this.page.addInitScript(installListenerSpy);
    // Records the words scripts draw on canvases (at/canvas-no-alternative, at/image-of-text).
    await this.page.addInitScript(installCanvasTextRecorder);
    // Credits DOM changes to the page's own timers from the load event (at/timed-message-not-announced).
    if (this.config.timedMessageMs > 0)
      await this.page.addInitScript(installTimedMessageWatcher, this.config.timedMessageMs);
    this.page.on('framenavigated', (frame) => {
      if (frame === this.page.mainFrame()) this.navigated = true;
    });
  }

  /** Fresh load of the page with the recorder; replays the state unless told not to. */
  async fresh(replay = true): Promise<void> {
    await gotoAndSettle(this.page, this.ctx.url, this.ctx.config.timeoutMs);
    await ensureHelpers(this.page);
    await this.page.evaluate(installAtRecorder);
    await this.page.evaluate(installListenerSpy);
    // Notices messages that come late or go away again during a probe (and timers that may
    // still show one). After the page's own scripts, so loading timers aren't counted.
    await this.page.evaluate(installTransientWatcher);
    if (replay && this.ctx.stateMeta?.replay) await this.ctx.stateMeta.replay(this.page);
    this.navigated = false;
  }

  private async settle(): Promise<ProbeReport> {
    return (await this.settleWatched()).report;
  }

  /**
   * Waits for the DOM to settle, then, while a timer the action started is due to fire within the
   * late window (`at.lateMessageMs`, from a per-page budget), keeps listening and settles again,
   * so a toast shown after a slow save is caught. Reports what the recorder heard and what the
   * transient watcher saw appear and go.
   */
  private async settleWatched(listenLate = true): Promise<StatusObservation> {
    const { settleMs, maxSettleMs, lateMessageMs, lateBudgetMs } = this.config;
    const late = listenLate
      ? Math.max(
          0,
          Math.min(lateMessageMs, lateBudgetMs - this.lateSpentMs, this.deadline - Date.now()),
        )
      : 0;
    const out = await settleStatus(this.page, { settleMs, maxSettleMs, lateMs: late });
    this.lateSpentMs += out.waited;
    return { report: out.report, messages: out.messages };
  }

  /**
   * Shares what assistive technology was told after an action with engines that read observations
   * (ADR 0018), for example the AI judge that reviews status and live-region messages.
   */
  private observe(
    report: ProbeReport,
    trigger: { selector: string; action: TriggerAction } | undefined,
  ): void {
    if (!this.ctx.recordObservation) return;
    for (const a of reduceAnnouncements(report.announcements)) {
      this.ctx.recordObservation({
        kind: 'announcement',
        politeness: a.politeness,
        text: a.text.slice(0, 500),
        region: a.selector,
        ...(trigger ? { trigger } : {}),
      });
    }
  }

  /** Marks, presses the control (a trusted click), waits for the DOM to settle and reports. */
  private async press(
    selector: string,
    action: 'press' | 'submit' = 'press',
    listenLate = true,
  ): Promise<ProbeReport | undefined> {
    return (await this.pressWatched(selector, action, listenLate))?.report;
  }

  private pressWatched(
    selector: string,
    action: 'press' | 'submit' = 'press',
    listenLate = true,
  ): Promise<StatusObservation | undefined> {
    return this.act(selector, action, false, listenLate, async () => {
      try {
        await this.page
          .locator(selector)
          .first()
          .click({ force: true, timeout: 2_000, noWaitAfter: true });
      } catch {
        await this.page
          .evaluate((sel) => (document.querySelector(sel) as HTMLElement | null)?.click(), selector)
          .catch(() => undefined);
      }
    });
  }

  /**
   * Marks the recorder and the transient watcher with the control as the trigger, performs the
   * action, waits for the DOM to settle (and for late messages) and reports. The control is
   * focused after marking (a press: focus is part of it) or before (typing and changes: focusing
   * a field may show a hint that isn't the action's message). `listenLate` keeps listening for
   * late messages (see `settleWatched`). Undefined if the control is gone or the action left the
   * page.
   */
  async act(
    selector: string,
    action: TriggerAction,
    focusFirst: boolean,
    listenLate: boolean,
    perform: () => Promise<void>,
  ): Promise<StatusObservation | undefined> {
    const before = await this.page.evaluate(
      ([sel, first]) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        if (first) (el as HTMLElement).focus();
        window.__clearA11yAt!.mark(el);
        window.__clearA11yTransient?.mark(el);
        if (!first) (el as HTMLElement).focus();
        // Marks this document, so a new one that replaced it is told apart after the action.
        (document as ActDocument).__clearA11yActing = true;
        return { href: location.href };
      },
      [selector, focusFirst] as const,
    );
    if (!before) return undefined;
    await perform();
    // Read in the page, not from the navigation event, which may arrive after this check.
    const after = await this.page
      .evaluate(() => ({
        href: location.href,
        sameDocument: (document as ActDocument).__clearA11yActing === true,
      }))
      .catch(() => null);
    if (this.navigated || actionLeftPage(before, after)) return undefined;
    const obs = await this.settleWatched(listenLate).catch(() => undefined);
    if (obs) this.observe(obs.report, { selector, action });
    return obs;
  }

  /**
   * Buttons worth pressing: plain buttons outside composite widgets and dialogs, not submit/reset,
   * and never one whose name says it may delete, buy, send or sign out (`isSafeToProbe`).
   */
  private async buttons(max: number): Promise<ButtonInfo[]> {
    const found = await this.page.evaluate(
      ([limit, unsafeSource, captcha]) => {
        const h = window.__clearA11y!;
        const unsafe = new RegExp(unsafeSource, 'i');
        // Never press anything in a CAPTCHA or in a form that holds one (#232).
        const nearCaptcha = (el: Element) => {
          try {
            return !!el.closest(captcha) || !!el.closest('form')?.querySelector(captcha);
          } catch {
            return true;
          }
        };
        const composite =
          'dialog, [role=dialog], [role=alertdialog], [role=menu], [role=menubar], [role=listbox], [role=tablist], [role=tree], [role=grid], [role=combobox]';
        return Array.from(document.querySelectorAll('button, [role=button], input[type=button]'))
          .filter((el) => {
            const role = el.getAttribute('role');
            if (role && role !== 'button') return false;
            if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true')
              return false;
            if (el instanceof HTMLButtonElement && el.type !== 'button' && el.form) return false;
            if ((el.getAttribute('aria-haspopup') ?? 'false') !== 'false') return false;
            if (el.closest(composite)) return false;
            if (nearCaptcha(el)) return false;
            // The name may come from aria-label, the text or an input's value: test them all,
            // bounded (names are short and the pattern runs on page text).
            const said = `${el.getAttribute('aria-label') ?? ''} ${(el as HTMLElement).innerText ?? ''} ${(el as HTMLInputElement).value ?? ''}`;
            if (unsafe.test(said.slice(0, 300))) return false;
            return h.isVisible(el);
          })
          .slice(0, limit)
          .map((el) => ({
            selector: h.selector(el),
            name: (el.getAttribute('aria-label') ?? (el as HTMLElement).innerText ?? '').trim(),
            // Every string the pattern tested, uncut, for the word reader in Node.
            tested: [
              el.getAttribute('aria-label') ?? '',
              (el as HTMLElement).innerText ?? '',
              (el as HTMLInputElement).value ?? '',
            ],
            attributes: el.getAttributeNames(),
            controls: el.hasAttribute('aria-controls'),
          }));
      },
      [max, UNSAFE_CONTROL_NAME.source, CAPTCHA_HINT_SELECTOR] as const,
    );
    // Read again in Node: the in-page pattern misses zero-width and full-width names.
    return keepSafeToProbe(found, (b) => [b.name, ...b.tested]).map(
      ({ attributes, tested: _tested, ...button }) => ({
        ...button,
        declaresState: declaresExpandedState(attributes),
      }),
    );
  }

  /**
   * Button probe (default state): press each button, watch what changes. Toggles without
   * aria-expanded, silent status messages and live regions inserted with content are reported.
   * The button itself is read before and after each press (look, visible text, icon, accessible
   * name, state attributes): when it changed, it is pressed a second time, and a look that toggles
   * without a state, a stale `aria-pressed` and a name that doesn't follow its label are reported.
   */
  async probeButtons(): Promise<Finding[]> {
    if (this.config.probeButtons === 0) return [];
    const findings: Finding[] = [];
    await this.fresh();
    // #232: also leaves out buttons in a form whose text field asks a CAPTCHA question.
    const buttons = await keepAwayFromCaptcha(
      this.page,
      await this.buttons(this.config.probeButtons),
      (b) => b.selector,
    );
    const cdp = await Cdp.open(this.page).catch(() => undefined);
    try {
      let dirty = false;
      for (const button of buttons) {
        if (this.outOfTime()) break;
        if (dirty) {
          await this.fresh();
          dirty = false;
        }
        const before = cdp ? await this.snapshot(cdp, button.selector) : undefined;
        const watched = await this.pressWatched(button.selector);
        if (!watched) {
          dirty = true;
          continue;
        }
        const first = watched.report;
        const after = before && cdp ? await this.snapshot(cdp, button.selector, before) : undefined;
        const changedSelf = !!before && !!after && controlChanged(before, after);
        // A change with a timer still pending (a "Copied!" look that goes away) is not a toggle.
        const selfChanged = changedSelf && !(await this.timerPending());
        let reverted = false;
        let again: ControlSnapshot | undefined;
        let pressedTwice = false;
        const disclosure = toggledContent(first).length > 0;
        if (disclosure || selfChanged) {
          // Only to see whether the press undoes itself: no need to wait for late messages.
          const second = await this.press(button.selector, 'press', false);
          pressedTwice = true;
          if (disclosure) reverted = second?.reverted ?? false;
          if (second && selfChanged && cdp)
            again = await this.snapshot(cdp, button.selector, 'always');
        }
        // Anything that changed visibility and wasn't undone leaves the page in another state.
        dirty = first.shown.length + first.hidden.length > 0 && !reverted;
        if (first.changedText.length || first.insertedWithContent.length) dirty = true;
        if (watched.messages.length) dirty = true;
        if (changedSelf && (!again || controlChanged(before!, again))) dirty = true;
        if (pressedTwice && this.navigated) dirty = true;
        findings.push(...this.judgeButton(button, watched, reverted));
        if (before && after && again)
          findings.push(...this.judgeToggle(button, [before, after, again], first));
      }
    } finally {
      await cdp?.close();
    }
    return findings;
  }

  /**
   * True while a timeout the last action started is still due to fire (within 10 s): what the
   * action changed may still change back on its own.
   */
  async timerPending(): Promise<boolean> {
    return this.page
      .evaluate(() => window.__clearA11yTransient?.due(10_000) ?? false)
      .catch(() => true);
  }

  /** Reads a control as it looks and is exposed now (see `snapshotControl`). */
  snapshot(
    cdp: Cdp,
    selector: string,
    confirm?: ControlSnapshot | 'always',
  ): Promise<ControlSnapshot | undefined> {
    return snapshotControl(this.page, cdp, selector, confirm);
  }

  /** at/toggle-state-not-updated (aria-pressed), at/toggle-state-missing and at/name-not-updated. */
  private judgeToggle(
    button: ButtonInfo,
    steps: [ControlSnapshot, ControlSnapshot, ControlSnapshot],
    first: ProbeReport,
  ): Finding[] {
    const [s0] = steps;
    const name = s0.name || button.name;
    const label = name ? quote(name) : button.selector;
    if (s0.state['aria-pressed'] !== null) {
      const stale = judgeToggleState(this.ctx, button.selector, 'button', 'aria-pressed', steps);
      if (stale) return [stale];
    }
    // A press that shows or hides a section is a disclosure: at/expanded-state-missing's concern.
    const revealsContent = toggledContent(first).length > 0;
    if (revealsContent) return [];
    const stale = judgeStaleName(this.ctx, button.selector, 'button', steps);
    if (stale) return [stale];
    if (
      detectToggleStateMissing({
        declaresState: button.declaresState || s0.stateText !== '',
        revealsContent,
        steps: steps.map((s) => ({
          look: s.look,
          stable: s.stable,
          name: s.name,
          text: s.text,
          state: s.stateText,
          page: s.page,
        })),
      })
    ) {
      return [
        atFinding(this.ctx, toggleStateMissingRule, {
          selector: button.selector,
          role: 'button',
          ...(name ? { name } : {}),
          confidence: 0.75,
          message: `Pressing the ${label} button switches its look on, and pressing it again switches it off, but it has no aria-pressed and its name stays the same, so screen reader users can't tell whether it is on or off.`,
          evidence: {
            axTree: `button ${quote(name)} — no pressed state (look changed on press, and back on the second press)`,
            data: { presses: 2, name, text: s0.text },
          },
        }),
      ];
    }
    return [];
  }

  private judgeButton(
    button: ButtonInfo,
    watched: StatusObservation,
    reverted: boolean,
  ): Finding[] {
    const out: Finding[] = [];
    const report = watched.report;
    const label = button.name ? quote(button.name) : button.selector;

    if (
      detectExpandedStateMissing({
        declaresState: button.declaresState,
        shown: report.shown,
        hidden: report.hidden,
        reverted,
      })
    ) {
      const content = toggledContent(report);
      const what = content.find((c) => c.selector)?.selector ?? 'a section';
      out.push(
        atFinding(this.ctx, expandedStateMissingRule, {
          selector: button.selector,
          role: 'button',
          ...(button.name ? { name: button.name } : {}),
          confidence: 0.9,
          message: `The ${label} button shows and hides ${what}, but has no aria-expanded, so screen reader users are not told whether it is open or closed.`,
          evidence: {
            axTree: `button ${quote(button.name)} (focusable) — no expanded state`,
            data: {
              toggled: content.map((c) => c.selector || '(removed)'),
              revertedOnSecondPress: true,
            },
          },
        }),
      );
    }

    out.push(
      ...judgeStatusMessages(
        this.ctx,
        watched,
        {
          selector: button.selector,
          kind: 'press',
          phrase: `Pressing ${label}`,
          ...(button.name ? { name: button.name } : {}),
        },
        { revealsSection: reverted || button.declaresState || button.controls },
      ),
    );
    return out;
  }

  private forms(max: number): Promise<FormInfo[]> {
    return this.page.evaluate(
      ([limit, captcha]) => {
        const h = window.__clearA11y!;
        // A form that holds a CAPTCHA is never submitted (#232).
        const hasCaptcha = (f: HTMLFormElement) => {
          try {
            return f.querySelector(captcha) !== null;
          } catch {
            return true;
          }
        };
        return Array.from(document.forms)
          .filter((f) => h.isVisible(f) && f.querySelector('input, select, textarea'))
          .filter((f) => !hasCaptcha(f))
          .slice(0, limit)
          .map((f) => {
            const submitter =
              Array.from(
                f.querySelectorAll<HTMLElement>(
                  'button:not([type]), button[type=submit], input[type=submit], input[type=image]',
                ),
              ).find((b) => h.isVisible(b)) ?? null;
            return {
              selector: h.selector(f),
              submitter: submitter ? h.selector(submitter) : null,
              nativeValidation: !f.noValidate && !f.checkValidity(),
            };
          });
      },
      [max, CAPTCHA_HINT_SELECTOR] as const,
    );
  }

  /** Per-field state: aria-invalid, a style signature, focus, and the text AT exposes for it. */
  private fields(scope: string, errors: string[] = []): Promise<FieldAnalysis> {
    return this.page.evaluate(
      ([scopeSel, errorSels]) => {
        const h = window.__clearA11y!;
        const root = document.querySelector(scopeSel) ?? document.body;
        const FIELD =
          'input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]):not([type=image]), select, textarea';
        const textOf = (ids: string | null) =>
          (ids ?? '')
            .split(/\s+/)
            .filter(Boolean)
            .map((id) => document.getElementById(id)?.textContent ?? '')
            .join(' ');
        const exposed = (el: Element) => {
          const f = el as HTMLInputElement;
          return [
            Array.from(f.labels ?? [])
              .map((l) => l.textContent ?? '')
              .join(' '),
            textOf(el.getAttribute('aria-labelledby')),
            el.getAttribute('aria-label') ?? '',
            textOf(el.getAttribute('aria-describedby')),
            textOf(el.getAttribute('aria-errormessage')),
            el.getAttribute('title') ?? '',
          ]
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim();
        };
        const style = (el: Element) => {
          const s = getComputedStyle(el);
          return [
            s.borderTopColor,
            s.borderBottomColor,
            s.borderTopWidth,
            s.backgroundColor,
            s.boxShadow,
          ].join('|');
        };
        const fieldEls = Array.from(root.querySelectorAll(FIELD)).filter((f) => h.isVisible(f));
        const fields = fieldEls.map((f) => ({
          selector: h.selector(f),
          invalid: f.getAttribute('aria-invalid') === 'true',
          style: style(f),
          focused: document.activeElement === f,
          exposed: exposed(f),
        }));
        // An error belongs to a field when it sits right next to it: inside its <label>, or in a
        // small wrapper (at most two levels up, below the form) that holds exactly one field.
        // Error summaries further away are not tied to one field.
        const STOP = 'form, fieldset, main, body, section, article, [role=form], [role=main]';
        const associations: FieldAnalysis['associations'] = [];
        for (const sel of errorSels) {
          const err = document.querySelector(sel);
          if (!err) continue;
          let field: Element | null = null;
          const label = err.closest('label') as HTMLLabelElement | null;
          if (label?.control) field = label.control;
          for (
            let up: Element | null = err.parentElement, i = 0;
            !field && up && i < 2 && !up.matches(STOP);
            up = up.parentElement, i++
          ) {
            const inside = Array.from(up.querySelectorAll(FIELD)).filter((f) => h.isVisible(f));
            if (inside.length === 1) field = inside[0]!;
            if (inside.length > 1) break;
          }
          if (!field) continue;
          associations.push({
            error: sel,
            errorText: (err.textContent ?? '').replace(/\s+/g, ' ').trim(),
            field: h.selector(field),
            exposed: exposed(field),
          });
        }
        // Text alternatives of images and icons, anywhere on the page: a status icon may sit
        // outside the form.
        const textAlternatives: string[] = [];
        for (const el of Array.from(
          document.querySelectorAll(
            'img[alt], area[alt], [role=img], svg[aria-label], svg[aria-labelledby], svg > title',
          ),
        ).slice(0, 500)) {
          const owner = el.tagName.toLowerCase() === 'title' ? el.parentElement : el;
          if (!owner || owner.closest('[aria-hidden=true]') || !h.isVisible(owner)) continue;
          const name = (
            owner.getAttribute('aria-label') ||
            textOf(owner.getAttribute('aria-labelledby')) ||
            owner.getAttribute('alt') ||
            (el !== owner ? (el.textContent ?? '') : '')
          )
            .replace(/\s+/g, ' ')
            .trim();
          if (name && textAlternatives.length < 200) textAlternatives.push(name.slice(0, 200));
        }
        return { fields, associations, textAlternatives };
      },
      [scope, errors] as const,
    );
  }

  /**
   * Form probe (default state): submit each form empty and look at what happens. In a
   * `form-invalid`/`form-empty` state from the state explorer, the state's replay is the submit.
   */
  async probeForms(): Promise<Finding[]> {
    if (this.config.probeForms === 0) return [];
    const findings: Finding[] = [];
    await this.fresh();
    // #232: also leaves out forms whose text field asks a CAPTCHA question ("What is 3 + 4?").
    const forms = await keepAwayFromCaptcha(
      this.page,
      await this.forms(this.config.probeForms),
      (f) => f.selector,
    );
    for (const form of forms) {
      // A form skipped anyway is not work the budget cut, so check that first.
      if (!form.submitter || form.nativeValidation) continue;
      if (this.outOfTime()) break;
      await this.fresh();
      const before = await this.fields(form.selector);
      const report = await this.press(form.submitter, 'submit');
      if (!report || report.nativeSubmit) continue;
      findings.push(
        ...(await this.judgeSubmit(form.selector, before, report, true, form.submitter)),
      );
    }
    return findings;
  }

  /** Replays a form-invalid/form-empty state with the recorder watching. */
  async probeReplay(): Promise<Finding[]> {
    const replay = this.ctx.stateMeta?.replay;
    if (!replay) return [];
    await this.fresh(false);
    const before = await this.fields('body');
    await this.page.evaluate(() => {
      window.__clearA11yAt!.mark(null);
      window.__clearA11yTransient?.mark(null);
    });
    await replay(this.page);
    if (this.navigated) return [];
    const report = await this.settle();
    if (report.nativeSubmit) return [];
    const trigger = this.ctx.stateMeta?.triggerSelector;
    this.observe(report, trigger ? { selector: trigger, action: 'replay' } : undefined);
    return this.judgeSubmit('body', before, report, false);
  }

  private async judgeSubmit(
    scope: string,
    before: FieldAnalysis,
    report: ProbeReport,
    knownTrigger: boolean,
    /** The submit button pressed, when known (the opt-in real screen reader presses it again). */
    trigger?: string,
  ): Promise<Finding[]> {
    const out: Finding[] = [];
    const messages = dedupe([...report.changedText, ...report.shown]).filter(
      (c) =>
        c.selector &&
        !c.isPopup &&
        !c.hasFocusable &&
        !c.insideTrigger &&
        c.text.length <= 200 &&
        hasReadableText(c.text),
    );
    const silent = messages.filter((m) => !m.inLiveRegion);
    const after = await this.fields(
      scope,
      messages.map((m) => m.selector),
    );

    // at/error-not-announced: one finding per error message, so each message is its own
    // finding (and its own entry in a report), as status messages are.
    const unannounced = detectErrorNotAnnounced({
      errors: silent,
      announcements: report.announcements,
      focus: report.focus,
      knownTrigger,
    });
    for (const msg of unannounced) {
      out.push(
        atFinding(this.ctx, errorNotAnnouncedRule, {
          selector: msg.selector,
          confidence: 0.8,
          message: errorMessageText(msg.text, silent.length),
          evidence: {
            announcement: formatAnnouncements(report.announcements),
            data: {
              text: msg.text,
              ...(trigger ? { trigger } : {}),
              errors: silent.map((m) => ({ selector: m.selector, text: m.text })),
              focusAfter: report.focus.after,
            },
          },
        }),
      );
    }

    // at/error-not-associated
    const reported = new Set<string>();
    for (const a of after.associations) {
      if (reported.has(a.field)) continue;
      if (!detectErrorNotAssociated({ errorText: a.errorText, exposedText: a.exposed })) continue;
      reported.add(a.field);
      out.push(
        atFinding(this.ctx, errorNotAssociatedRule, {
          selector: a.field,
          confidence: 0.8,
          message: `The error ${quote(a.errorText)} shown next to this field is not part of its accessible name or description, so a screen reader user on the field never hears it.`,
          evidence: {
            axTree: `field "${a.exposed}" (description does not include the error)`,
            data: { error: a.error, errorText: a.errorText },
          },
        }),
      );
    }

    // at/error-not-identified
    const beforeBy = new Map(before.fields.map((f) => [f.selector, f]));
    const changes: FieldChange[] = after.fields.flatMap((f) => {
      const b = beforeBy.get(f.selector);
      if (!b) return [];
      return [
        {
          selector: f.selector,
          invalidBefore: b.invalid,
          invalidAfter: f.invalid,
          styleChanged: !f.focused && !b.focused && f.style !== b.style,
          turnedGreen: turnedGreenOnly(b.style, f.style),
        },
      ];
    });
    // A new image or icon with a text alternative ("Saved" on a tick) is new text too.
    const altText = newTextAlternatives(before.textAlternatives, after.textAlternatives);
    const flagged = detectErrorNotIdentified({
      fields: changes,
      newText:
        messages.length > 0 ||
        altText.length > 0 ||
        reduceAnnouncements(report.announcements).length > 0,
      describedChange: after.fields.some(
        (f) => beforeBy.has(f.selector) && beforeBy.get(f.selector)!.exposed !== f.exposed,
      ),
    });
    for (const f of flagged) {
      out.push(
        atFinding(this.ctx, errorNotIdentifiedRule, {
          selector: f.selector,
          confidence: 0.9,
          message: `After submitting, this field is marked invalid ${f.styleChanged ? 'only by a visual change (border, background or shadow)' : 'only with aria-invalid'}, and no text anywhere on the page says what is wrong.`,
          evidence: {
            announcement: formatAnnouncements(report.announcements),
            data: { ...f },
          },
        }),
      );
    }

    // at/status-message-politeness: a routine "Thanks, sent" in role="alert", or a time warning
    // in a polite region.
    out.push(
      ...judgePoliteness(this.ctx, report.announcements, {
        selector: scope,
        kind: 'submit',
        phrase: 'Submitting the form',
      }),
    );
    return out;
  }
}

function dedupe(list: ChangedElement[]): ChangedElement[] {
  const seen = new Set<string>();
  return list.filter((c) => (seen.has(c.selector) ? false : (seen.add(c.selector), true)));
}
