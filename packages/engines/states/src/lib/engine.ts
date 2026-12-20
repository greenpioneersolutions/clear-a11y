import {
  captureElement,
  ensureHelpers,
  type Engine,
  type Page,
  type PageContext,
} from '@clear-a11y/browser';
import { createFinding, type Finding, type RuleMeta, type Tier } from '@clear-a11y/core';
import { describe, performAction, reload, snapshot } from './actions.js';
import { significant, type Candidate } from './classify.js';
import { formAction, submitAndObserve, type FormMode } from './forms.js';
import { mergeCandidates } from './custom-controls.js';
import { collectInputs, inputWarned, probeInput } from './inputs.js';
import {
  collectCandidates,
  collectForms,
  collectRenderedFields,
  expandedProbe,
  fieldCues,
  readLooks,
  type FieldCues,
  type FieldObservation,
} from './in-page.js';
import { resolveStatesOptions, type StatesOptions } from './options.js';
import { DESTRUCTIVE_NAME, installRouteGuard } from './safety.js';
import { stateId } from './state-id.js';
import { visibleSetDiff } from './visible-set-diff.js';
import { detectErrorNotAssociated, errorNotAssociatedRule } from '../rules/error-not-associated.js';
import {
  detectErrorNotInText,
  errorNotInTextRule,
  turnedGreen,
} from '../rules/error-not-in-text.js';
import {
  detectErrorColorOnly,
  errorColorOnlyRule,
  namesField,
  pickRenderedErrors,
  toLook,
  type ColorFamily,
  type ErrorChannel,
  type FieldLook,
} from '../rules/error-color-only.js';
import { detectValidColorOnly, validColorOnlyRule } from '../rules/valid-color-only.js';
import {
  contextChangeOnInputRule,
  describeInputChange,
  detectContextChangeOnInput,
} from '../rules/context-change-on-input.js';
import {
  detectExpandedStateMismatch,
  expandedStateMismatchRule,
} from '../rules/expanded-state-mismatch.js';

export const ENGINE_NAME = 'engine-states';

const TIER_RANK: Record<Tier, number> = { violation: 0, likely: 1, 'needs-review': 2 };

interface Explorer {
  ctx: PageContext;
  page: Page;
  url: string;
  opts: StatesOptions;
  deadline: number;
  /** Set once the time budget stopped work on this page (reported once, ADR 0026). */
  cut: boolean;
  dirty: boolean;
  findings: Map<string, Finding>;
}

/**
 * True once the time budget is used up. Callers check it only before work they would otherwise
 * do, so the first true means the budget cut this page short: it tells the runner once.
 */
function outOfTime(ex: Explorer): boolean {
  if (Date.now() <= ex.deadline) return false;
  if (!ex.cut) {
    ex.cut = true;
    ex.ctx.reportIncomplete?.('time-budget');
  }
  return true;
}

async function fresh(ex: Explorer): Promise<void> {
  if (ex.dirty) await reload(ex.page, ex.url, ex.ctx.config.timeoutMs);
  ex.dirty = true;
}

/** Keeps one finding per rule and selector: the strongest tier wins. */
function keep(ex: Explorer, finding: Finding): void {
  const key = `${finding.ruleId}|${finding.target.selector}`;
  const prev = ex.findings.get(key);
  if (!prev || TIER_RANK[finding.tier] < TIER_RANK[prev.tier]) ex.findings.set(key, finding);
}

function finding(
  ex: Explorer,
  rule: RuleMeta,
  input: {
    tier: Tier;
    state: string;
    selector: string;
    name?: string;
    message: string;
    html?: string;
    data: Record<string, unknown>;
    question?: string;
  },
): Finding {
  return createFinding({
    ruleId: rule.id,
    wcag: rule.wcag,
    tier: input.tier,
    confidence: input.tier === 'violation' ? 0.9 : 0.7,
    engine: ENGINE_NAME,
    page: { url: ex.ctx.url, state: input.state, viewport: ex.ctx.viewport.name },
    target: { selector: input.selector, ...(input.name ? { name: input.name } : {}) },
    evidence: { ...(input.html ? { html: input.html } : {}), data: input.data },
    message: input.message,
    fix: rule.fix,
    ...(input.question ? { question: input.question } : {}),
  });
}

async function withScreenshot(ex: Explorer, f: Finding): Promise<Finding> {
  if (f.tier !== 'violation') return f;
  const shot = await captureElement(ex.ctx, f.target.selector, f.ruleId.replace('/', '-')).catch(
    () => undefined,
  );
  return shot ? { ...f, evidence: { ...f.evidence, screenshot: shot } } : f;
}

/** Opens each collapsed aria-expanded trigger (and closes it again) and compares state vs content. */
async function checkExpanded(ex: Explorer, candidates: readonly Candidate[]): Promise<void> {
  for (const c of candidates) {
    if (c.expanded !== 'false' || outOfTime(ex)) continue;
    await fresh(ex);
    const before = await ex.page.evaluate(expandedProbe, c.selector);
    if (before.controlledVisible === true) continue; // already showing: can't judge
    const verified = before.controlledVisible === false;
    const snapBefore = verified ? undefined : await snapshot(ex.page, ex.opts.maxElements);
    try {
      await performAction(ex.page, { type: 'click', selector: c.selector }, ex.opts);
    } catch {
      continue;
    }
    const after = await ex.page.evaluate(expandedProbe, c.selector);
    let opened = after.controlledVisible === true;
    if (snapBefore) {
      const diff = visibleSetDiff(
        snapBefore.visible,
        (await snapshot(ex.page, ex.opts.maxElements)).visible,
      );
      opened = significant(await describe(ex.page, diff.roots.slice(0, 20))).length > 0;
    }
    if (!opened) continue;
    const state = stateId(c.inHeading ? 'accordion' : 'disclosure', c.controls || c.id || c.name);
    const report = (phase: 'open' | 'close', expandedAfter: string | null) =>
      keep(
        ex,
        finding(ex, expandedStateMismatchRule, {
          // Without aria-controls we only know that *something* appeared: not certain enough to fail CI.
          tier: verified ? 'violation' : 'likely',
          state: phase === 'open' ? state : 'default',
          selector: c.selector,
          name: c.name,
          message:
            phase === 'open'
              ? `Activating "${c.name}" shows its content, but the button still has aria-expanded="${expandedAfter}". Screen reader users hear "collapsed" while the content is open.`
              : `Activating "${c.name}" again hides its content, but the button still has aria-expanded="${expandedAfter}". Screen reader users hear "expanded" while the content is closed.`,
          data: { phase, expandedBefore: before.expanded, expandedAfter, controls: c.controls },
        }),
      );
    if (
      detectExpandedStateMismatch({
        phase: 'open',
        expandedAfter: after.expanded,
        contentVisible: true,
      })
    ) {
      report('open', after.expanded);
      continue;
    }
    if (!verified) continue;
    try {
      await performAction(ex.page, { type: 'click', selector: c.selector }, ex.opts);
    } catch {
      continue;
    }
    const closed = await ex.page.evaluate(expandedProbe, c.selector);
    if (
      closed.controlledVisible !== null &&
      detectExpandedStateMismatch({
        phase: 'close',
        expandedAfter: closed.expanded,
        contentVisible: closed.controlledVisible,
      })
    ) {
      report('close', closed.expanded);
    }
  }
}

function errorAssociationMessage(field: FieldObservation, tier: Tier): string {
  const text = field.texts[0]?.text ?? '';
  const label = field.name || field.selector;
  return tier === 'violation'
    ? `After submitting the form, the message "${text}" appears next to "${label}", but the field has no aria-invalid and the message is not linked with aria-describedby or aria-errormessage. Screen reader users are not told that this field is wrong or why.`
    : `After submitting the form, "${label}" is marked aria-invalid but the message "${text}" next to it is not linked with aria-describedby or aria-errormessage, so screen reader users hear that the field is wrong but not why.`;
}

const CHANNEL_WORDS: Record<ErrorChannel, string> = {
  border: 'border',
  outline: 'outline',
  background: 'background',
  shadow: 'shadow',
  text: 'text colour',
};

const FAMILY_WORDS: Record<ColorFamily, string> = {
  red: 'red',
  amber: 'orange',
  green: 'green',
};

/** Evidence for states/error-color-only: the colours that changed, valid vs error. */
function colorEvidence(valid: FieldLook, error: FieldLook): Record<string, unknown> {
  const pick = (l: FieldLook) => ({
    border: [...new Set(l.borderColors)],
    outline: l.outlineColor,
    background: l.backgroundColor,
    shadow: l.shadowColors,
    text: l.color,
  });
  return { validLook: pick(valid), errorLook: pick(error) };
}

/** Reports one field whose error is shown only by colour (states/error-color-only). */
function reportColorOnly(
  ex: Explorer,
  cue: FieldCues,
  hit: { channels: ErrorChannel[]; family: ColorFamily },
  input: { state: string; lead: string; data: Record<string, unknown> },
): void {
  const label = cue.name ? `"${cue.name}"` : `\`${cue.selector}\``;
  const what = hit.channels.map((c) => CHANNEL_WORDS[c]).join(', ');
  const color = FAMILY_WORDS[hit.family];
  keep(
    ex,
    finding(ex, errorColorOnlyRule, {
      tier: 'likely',
      state: input.state,
      selector: cue.selector,
      name: cue.name,
      message: `${input.lead.replace('{field}', label).replace('{what}', what).replace('{color}', color)} Nothing but colour identifies this field: no text next to it or naming it, and no icon. People who can't tell ${color} from other colours, and screen reader users, can't find the field that needs fixing.`,
      html: cue.html,
      data: {
        channels: hit.channels,
        color: hit.family,
        ariaInvalid: cue.ariaInvalid,
        ...input.data,
      },
    }),
  );
}

/** Reports one field marked as accepted only by turning green (states/valid-color-only). */
function reportValidColorOnly(
  ex: Explorer,
  cue: FieldCues,
  channels: ErrorChannel[],
  state: string,
  before: FieldLook,
  after: FieldLook,
  newText: string[],
): void {
  const label = cue.name ? `"${cue.name}"` : `\`${cue.selector}\``;
  const what = channels.map((c) => CHANNEL_WORDS[c]).join(', ');
  keep(
    ex,
    finding(ex, validColorOnlyRule, {
      tier: 'needs-review',
      state,
      selector: cue.selector,
      name: cue.name,
      message: `After submitting the form, ${label} turns green (${what}), which seems to mark the answer as accepted. Nothing but colour says so: no text next to it or naming it, no icon. People who can't tell green from red can't tell which answers were accepted and which still need fixing.`,
      html: cue.html,
      question: `After submitting, ${label} turns green and nothing else changes. Does the green tell people something they need, such as which answers were accepted, that no text or icon on the page also tells them?`,
      data: { mode: 'submitted', channels, newText, ...colorEvidence(before, after) },
    }),
  );
}

/**
 * On the default page: fields the page loads with in an error colour (a form the server sent
 * back), compared with the other fields of the same kind in the same form.
 */
async function checkRenderedErrors(ex: Explorer): Promise<void> {
  if (ex.opts.maxForms === 0 || outOfTime(ex)) return;
  try {
    await findRenderedErrors(ex);
  } catch (err) {
    // A navigation or a reload in the page can destroy the context: skip this check, keep the rest.
    ex.ctx.log.debug('states: could not check errors shown on load', { error: String(err) });
  }
}

/** Non-colour cues to the input of `detectErrorColorOnly`. */
function cueInput(cue: FieldCues) {
  return {
    focused: cue.focused,
    ariaInvalid: cue.ariaInvalid,
    linkedMessage: cue.linkedMessage,
    nearbyText: cue.nearbyText,
    icon: cue.icon,
    namedElsewhere: cue.linkedFromElsewhere || namesField(cue.name, cue.elsewhereText),
  };
}

async function findRenderedErrors(ex: Explorer): Promise<void> {
  const fields = await ex.page.evaluate(collectRenderedFields, {
    maxForms: ex.opts.maxForms,
    maxFields: 50,
  });
  if (fields.length < 2) return;
  const looks = await ex.page.evaluate(
    readLooks,
    fields.map((f) => f.selector),
  );
  const candidates = pickRenderedErrors(
    fields.flatMap((f) => (looks[f.selector] ? [{ ...f, look: looks[f.selector]! }] : [])),
  );
  if (candidates.length === 0) return;
  const cues = await ex.page.evaluate(fieldCues, {
    fields: candidates.map((c) => c.selector),
    phase: 'rendered' as const,
    newTextKeys: [] as number[],
  });
  for (const c of candidates) {
    const cue = cues.find((q) => q.selector === c.selector);
    if (!cue) continue;
    const hit = detectErrorColorOnly({ ...cueInput(cue), valid: c.valid, error: c.error });
    if (!hit) continue;
    reportColorOnly(ex, cue, hit, {
      state: 'default',
      lead: `{field} is shown in {color} ({what}), unlike the other fields of the form, which marks it as wrong.`,
      data: { mode: 'rendered', reference: c.reference, ...colorEvidence(c.valid, c.error) },
    });
  }
}

/** Submits each form empty and with invalid values, then checks how errors are identified. */
async function checkForms(ex: Explorer): Promise<void> {
  const { forms } = await ex.page.evaluate(collectForms, {
    max: ex.opts.maxForms,
    destructive: DESTRUCTIVE_NAME.source,
  });
  for (const form of forms) {
    for (const mode of ['empty', 'invalid'] as FormMode[]) {
      const action = formAction(form, mode);
      if (!action || outOfTime(ex)) continue;
      await fresh(ex);
      const obs = await submitAndObserve(ex.page, ex.url, form, action, ex.opts).catch(
        () => undefined,
      );
      if (!obs || obs.navigated) continue;
      const state = stateId(
        mode === 'empty' ? 'form-empty' : 'form-invalid',
        form.id || form.selector,
      );
      for (const field of obs.fields) {
        const tier = detectErrorNotAssociated(field);
        if (tier) {
          keep(
            ex,
            await withScreenshot(
              ex,
              finding(ex, errorNotAssociatedRule, {
                tier,
                state,
                selector: field.selector,
                name: field.name,
                message: errorAssociationMessage(field, tier),
                html: field.html,
                data: {
                  errorText: field.texts.map((t) => t.text),
                  errorSelector: field.texts.map((t) => t.selector),
                  ariaInvalid: field.ariaInvalid,
                  ariaDescribedby: field.describedBy,
                  ariaErrormessage: field.errorMessage,
                  filled: action.fill[field.selector] ?? null,
                },
              }),
            ),
          );
          continue;
        }
        const before = obs.looksBefore[field.selector];
        const after = obs.looksAfter[field.selector];
        const notInText = detectErrorNotInText({
          newTextOnPage: obs.textSelectors.length,
          styleChanged: field.styleChanged,
          focused: field.focused,
          ariaInvalidBefore: field.ariaInvalidBefore,
          ariaInvalid: field.ariaInvalid,
          nativeInvalid: obs.nativeInvalid,
          turnedGreen: !!before && !!after && turnedGreen(toLook(before), toLook(after)),
        });
        // No text names this field: either text appeared but none of it identifies the field
        // (states/error-color-only), or the field only turned green, with or without other text
        // (states/valid-color-only). states/error-not-in-text covers an error look with no text at
        // all, so the rules never report the same field.
        if (!notInText && !obs.nativeInvalid) {
          const cue = obs.cues.find((c) => c.selector === field.selector);
          if (cue && before && after) {
            const valid = toLook(before);
            const error = toLook(after);
            const seen = { ...cueInput(cue), valid, error };
            const hit = obs.textSelectors.length > 0 ? detectErrorColorOnly(seen) : undefined;
            const shown = obs.newText[0] ?? '';
            if (hit) {
              reportColorOnly(ex, cue, hit, {
                state,
                lead: `After submitting the form, {field} turns {color} ({what}). The text that appears${shown ? ` ("${shown.slice(0, 80)}")` : ''} doesn't say which field is wrong.`,
                data: {
                  mode: 'submitted',
                  newText: obs.newText,
                  filled: action.fill[field.selector] ?? null,
                  ...colorEvidence(valid, error),
                },
              });
            } else {
              const ok = detectValidColorOnly(seen);
              if (ok) reportValidColorOnly(ex, cue, ok.channels, state, valid, error, obs.newText);
            }
          }
        }
        if (notInText) {
          keep(
            ex,
            finding(ex, errorNotInTextRule, {
              tier: 'likely',
              state,
              selector: field.selector,
              name: field.name,
              message: `After submitting the form, "${field.name || field.selector}" changes its look${field.ariaInvalid === 'true' ? ' and is marked aria-invalid' : ''}, but no text on the page says what is wrong. People who cannot see the colour change are not told about the error.`,
              html: field.html,
              data: {
                styleChanged: field.styleChanged,
                ariaInvalid: field.ariaInvalid,
                filled: action.fill[field.selector] ?? null,
              },
            }),
          );
        }
      }
    }
  }
}

const INPUT_ACTION: Record<string, string> = {
  select: 'Choosing',
  checkbox: 'Ticking or unticking',
  radio: 'Selecting',
  text: 'Typing into',
  switch: 'Turning on or off',
  combobox: 'Choosing',
  listbox: 'Choosing',
  slider: 'Moving',
};

/**
 * SC 3.2.2: changes each form control without submitting (choose another option, toggle a
 * checkbox, switch or radio, type into a field and leave it, step a slider; native controls and
 * custom ones built with ARIA roles) on a fresh, route-guarded page and looks for a change of
 * context: a submitted form, a navigation, a new window, a modal, moved focus, or most of the page
 * replaced.
 */
async function checkInputs(ex: Explorer): Promise<void> {
  if (ex.opts.maxInputs === 0) return;
  if (ex.dirty) await reload(ex.page, ex.url, ex.ctx.config.timeoutMs);
  ex.dirty = false;
  const collected = await ex.page
    .evaluate(collectInputs, { max: ex.opts.maxInputs, destructive: DESTRUCTIVE_NAME.source })
    .catch((err) => {
      ex.ctx.log.debug('states: could not collect form controls', { error: String(err) });
      return null;
    });
  if (!collected) return;
  const inputs = mergeCandidates(
    collected.inputs,
    collected.custom,
    DESTRUCTIVE_NAME,
    ex.opts.maxInputs,
  );
  for (const s of collected.skipped) {
    ex.ctx.log.debug('states: control not changed (destructive name)', { ...s });
  }
  for (const input of inputs) {
    if (outOfTime(ex)) {
      ex.ctx.log.debug('states: input budget used up', { remaining: input.selector });
      break;
    }
    await fresh(ex);
    const obs = await probeInput(ex.page, ex.url, input, ex.opts).catch(() => null);
    if (!obs) continue;
    const warned = inputWarned(input);
    const change = detectContextChangeOnInput({ ...obs, warned });
    if (!change) continue;
    const label = input.name ? `"${input.name}"` : `\`${input.selector}\``;
    const option = obs.chosen ?? input.valueLabel;
    const value =
      ['select', 'combobox', 'listbox'].includes(input.kind) && option
        ? ` the option "${option}" in`
        : '';
    const keys = obs.keys?.length ? ` (keys: ${obs.keys.join(', ')})` : '';
    const action = `${INPUT_ACTION[input.kind] ?? 'Changing'}${value} ${label}${keys}`;
    const suggestion = obs.acceptedSuggestion === true && !warned && change.tier === 'needs-review';
    keep(
      ex,
      finding(ex, contextChangeOnInputRule, {
        tier: change.tier,
        state: 'default',
        selector: input.selector,
        name: input.name,
        message: `${action} ${describeInputChange(change)}, without the user pressing a submit button${warned ? '' : ' and with no warning on the page'}. Keyboard and screen reader users who change a value to explore the options are taken somewhere they did not choose to go.`,
        data: {
          change: change.kind,
          ...(change.detail ? { detail: change.detail } : {}),
          control: input.kind,
          ...(input.aria ? { aria: true } : {}),
          value: obs.chosen ?? input.value,
          ...(obs.keys?.length ? { keys: obs.keys } : {}),
          ...(obs.acceptedSuggestion ? { acceptedSuggestion: true } : {}),
          visibleBefore: obs.visibleBefore,
          visibleRemoved: obs.visibleRemoved,
          warned,
        },
        ...(change.tier === 'needs-review'
          ? {
              question:
                change.kind === 'content-replaced'
                  ? `Is it clear to users, before they change ${label}, that most of the page will be replaced?`
                  : suggestion
                    ? `Do people expect that choosing a suggestion in ${label} and pressing Enter ${describeInputChange(change)}, as a site search does?`
                    : `Does the text near ${label} tell users, before they change it, that doing so ${describeInputChange(change)}?`,
            }
          : {}),
      }),
    );
  }
}

/**
 * State explorer engine. As an engine it reports barriers it observes while opening states from the
 * default page (aria-expanded mismatches, form errors that are not identified, shown only by
 * colour, or not associated), and form errors the default page loads with that only colour shows.
 * Discovery of states for other engines is the separate `discoverStates` export, which the runner
 * calls. In non-default states it does nothing: states are explored from the default page only.
 */
export function createStatesEngine(): Engine {
  return {
    name: ENGINE_NAME,
    async run(ctx: PageContext): Promise<Finding[]> {
      if (ctx.state !== 'default') return [];
      const opts = resolveStatesOptions(ctx.config);
      const page = ctx.page;
      const url = page.url();
      await installRouteGuard(page, url);
      await ensureHelpers(page);
      const ex: Explorer = {
        ctx,
        page,
        url,
        opts,
        deadline: Date.now() + opts.budgetMs,
        cut: false,
        dirty: false,
        findings: new Map(),
      };
      const { candidates } = await page.evaluate(collectCandidates, {
        max: opts.maxCandidates,
        destructive: DESTRUCTIVE_NAME.source,
      });
      await checkRenderedErrors(ex);
      await checkExpanded(ex, candidates);
      if (ex.dirty) await reload(page, url, ctx.config.timeoutMs);
      ex.dirty = false;
      await checkForms(ex);
      await checkInputs(ex);
      return [...ex.findings.values()];
    },
  };
}
