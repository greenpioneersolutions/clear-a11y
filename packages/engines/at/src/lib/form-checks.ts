import { ensureHelpers, type PageContext } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import { detectGroupNotLabelled, groupNotLabelledRule } from '../rules/group-not-labelled.js';
import { findTextBeside, type Box } from '../rules/placeholder-only-label.js';
import {
  findRequiredCueGaps,
  requiredCueMissingRule,
  type RequiredCueUnit,
} from '../rules/required-cue-missing.js';
import { detectRequiredNotExposed, requiredNotExposedRule } from '../rules/required-not-exposed.js';
import { explainsAsterisk, explainsColourCue, saysAllRequired } from './form-cues.js';
import { atFinding, quote } from './findings.js';

/** Max controls read per page, so huge pages stay fast. */
const MAX_CONTROLS = 300;
/** Max findings per rule per page: the pattern usually repeats, and a few examples are enough to act on. */
const MAX_FINDINGS = 10;

/** One thing a person fills in, as the page shows it and as a screen reader reads it. */
interface RawUnit {
  selector: string;
  html: string;
  /** `field`: text field or menu. `checkbox`: a lone checkbox or switch. `group`: radios or checkboxes. */
  kind: 'field' | 'checkbox' | 'group';
  /** Index of its form in the page, or -1 for controls outside any form. */
  form: number;
  /** What a sighted user reads as the label, with CSS-inserted text. For a group, its legend or name. */
  visibleLabel: string;
  /** The accessible name as a screen reader reads it (aria-hidden text left out). */
  spokenLabel: string;
  required: boolean;
}

interface RawGroup extends RawUnit {
  kind: 'group';
  type: 'radio' | 'checkbox';
  named: boolean;
  optionLabels: string[];
  /** The options and their labels, in viewport coordinates. */
  box: Box;
  rtl: boolean;
  /** Visible text around the group, outside its options' labels (see `findTextBeside`). */
  texts: Array<Box & { text: string }>;
}

interface RawForms {
  units: RawUnit[];
  groups: RawGroup[];
  /** The page's visible text, for notes that explain the asterisk or say all fields are required. */
  pageText: string;
}

/**
 * Form groups and required fields (1.3.1, 3.3.2), read without changing the page, so they run in
 * every state: radio and checkbox groups with no question or group name, required markers that
 * aren't exposed as a required state, and required fields that nothing visible marks. One page
 * read collects the facts; the rule files decide.
 */
export async function runFormChecks(ctx: PageContext): Promise<Finding[]> {
  await ensureHelpers(ctx.page);
  const raw = await ctx.page.evaluate((max: number): RawForms => {
    const h = window.__clearA11y!;
    const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
    /** The strings in a computed `content` value (`" *"`), not counters, images or `none`. */
    const pseudoText = (el: Element, which: '::before' | '::after') => {
      const c = getComputedStyle(el, which).content;
      if (!c || c === 'none' || c === 'normal') return '';
      return (c.match(/"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'/g) ?? [])
        .map((q) => q.slice(1, -1))
        .join('');
    };
    /**
     * The text of an element with its CSS-inserted text. `spoken` leaves out aria-hidden parts,
     * as a screen reader does; otherwise only parts hidden from everyone are left out. Controls
     * inside a label are not its text.
     */
    const textOf = (root: Element, spoken: boolean): string => {
      const parts: string[] = [];
      const walk = (n: Node) => {
        if (n.nodeType === Node.TEXT_NODE) {
          parts.push(n.textContent ?? '');
          return;
        }
        if (n.nodeType !== Node.ELEMENT_NODE) return;
        const e = n as Element;
        if (e.matches('script, style, template, noscript, input, select, textarea, button')) return;
        if (spoken && e.getAttribute('aria-hidden') === 'true') return;
        const style = getComputedStyle(e);
        if (style.display === 'none' || style.visibility === 'hidden') return;
        parts.push(' ', pseudoText(e, '::before'));
        e.childNodes.forEach(walk);
        parts.push(pseudoText(e, '::after'), ' ');
      };
      walk(root);
      return clean(parts.join(''));
    };
    const byIds = (ids: string | null, spoken: boolean) =>
      clean(
        (ids ?? '')
          .split(/\s+/)
          .filter(Boolean)
          .map((id) => document.getElementById(id))
          .filter((e): e is HTMLElement => !!e)
          .map((e) => textOf(e, spoken))
          .join(' '),
      );
    const labelsOf = (el: Element) =>
      Array.from((el as HTMLInputElement).labels ?? []).filter((l) => !l.hidden);
    const visibleLabelOf = (el: Element) => {
      const labels = labelsOf(el);
      if (labels.length) return clean(labels.map((l) => textOf(l, false)).join(' '));
      return byIds(el.getAttribute('aria-labelledby'), false);
    };
    const spokenLabelOf = (el: Element) => {
      const ids = byIds(el.getAttribute('aria-labelledby'), true);
      if (ids) return ids;
      const aria = clean(el.getAttribute('aria-label'));
      if (aria) return aria;
      const labels = labelsOf(el);
      if (labels.length) return clean(labels.map((l) => textOf(l, true)).join(' '));
      return clean(el.getAttribute('title') ?? el.getAttribute('placeholder'));
    };
    const isRequired = (el: Element | null) =>
      !!el &&
      ((el as HTMLInputElement).required === true || el.getAttribute('aria-required') === 'true');
    const forms = Array.from(document.forms);
    const formOf = (el: Element) => {
      const f = (el as HTMLInputElement).form ?? el.closest('form');
      return f ? forms.indexOf(f) : -1;
    };
    /** Shown to someone: the control itself, or its label (a native box restyled behind its label). */
    const shown = (el: Element) => h.isVisible(el) || labelsOf(el).some((l) => h.isVisible(l));

    const units: RawUnit[] = [];
    const groups: RawGroup[] = [];
    const inGroup = new Set<Element>();

    // Groups: same-name radios or checkboxes in one form, and ARIA radio groups.
    const CHOICES =
      'input[type=radio]:not([role]), input[type=checkbox]:not([role]), input[type=radio][role=radio], input[type=checkbox][role=checkbox]';
    const byName = new Map<string, HTMLInputElement[]>();
    for (const el of Array.from(document.querySelectorAll<HTMLInputElement>(CHOICES)).slice(
      0,
      max,
    )) {
      if (!el.name || el.disabled || !shown(el)) continue;
      const key = `${formOf(el)}|${el.type}|${el.name}`;
      byName.set(key, [...(byName.get(key) ?? []), el]);
    }
    const ariaGroups = Array.from(document.querySelectorAll('[role=radiogroup]'))
      .map((g) => ({ g, options: Array.from(g.querySelectorAll('[role=radio]:not(input)')) }))
      .filter((x) => x.options.length >= 2 && h.isVisible(x.g));
    const candidates: Array<{ type: 'radio' | 'checkbox'; options: Element[] }> = [
      ...Array.from(byName.values())
        .filter((opts) => opts.length >= 2)
        .map((options) => ({ type: options[0]!.type as 'radio' | 'checkbox', options })),
      ...ariaGroups.map((x) => ({ type: 'radio' as const, options: x.options })),
    ];
    const CONTAINER = 'fieldset, [role=group], [role=radiogroup]';
    for (const { type, options } of candidates) {
      if (groups.length >= 50) break;
      options.forEach((o) => inGroup.add(o));
      const first = options[0]!;
      let container = first.closest(CONTAINER);
      while (container && !options.every((o) => container!.contains(o)))
        container = container.parentElement?.closest(CONTAINER) ?? null;
      const groupName = (c: Element) => {
        const legend = c.matches('fieldset')
          ? Array.from(c.children).find((x) => x.tagName === 'LEGEND')
          : undefined;
        const spoken =
          byIds(c.getAttribute('aria-labelledby'), true) ||
          clean(c.getAttribute('aria-label')) ||
          (legend ? textOf(legend, true) : '') ||
          clean(c.getAttribute('title'));
        const visible = legend
          ? textOf(legend, false)
          : byIds(c.getAttribute('aria-labelledby'), false);
        return { spoken, visible };
      };
      const name = container ? groupName(container) : { spoken: '', visible: '' };
      // The common ancestor, as the target when it holds only this group's controls.
      let common: Element | null = first.parentElement;
      while (common && !options.every((o) => common!.contains(o))) common = common.parentElement;
      const others =
        common &&
        Array.from(common.querySelectorAll('input:not([type=hidden]), select, textarea')).some(
          (c) => !options.includes(c) && !c.matches('[type=submit], [type=button], [type=reset]'),
        );
      const target =
        container ?? (common && !others && !common.matches('form, body, html') ? common : first);
      // Each option's visible label; with none, the text right after it ("(o) Mr.").
      const optionLabels = options.map((o) =>
        o.matches('input')
          ? visibleLabelOf(o) || clean(o.nextSibling?.textContent)
          : textOf(o, false),
      );
      // The box around the options and their labels.
      // Only what is shown: a native box moved off screen behind its label would stretch it.
      const parts = options.flatMap((o) => [o, ...labelsOf(o)]);
      const shownParts = parts.filter((e) => h.isVisible(e));
      const boxes = (shownParts.length ? shownParts : parts).map((e) => e.getBoundingClientRect());
      const left = Math.min(...boxes.map((b) => b.left));
      const top = Math.min(...boxes.map((b) => b.top));
      const right = Math.max(...boxes.map((b) => b.right));
      const bottom = Math.max(...boxes.map((b) => b.bottom));
      const box = { x: left, y: top, width: right - left, height: bottom - top };
      // Visible text around it, outside its options and their labels, and not another control's label.
      const own = options.flatMap((o) => [o, ...labelsOf(o)]);
      const texts: Array<Box & { text: string }> = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      for (let n = walker.nextNode(); n && texts.length < 60; n = walker.nextNode()) {
        const parent = n.parentElement;
        const text = clean(n.textContent);
        if (!parent || !text || own.some((e) => e.contains(n))) continue;
        if (parent.closest('select, button, [role=button], script, style, template, noscript'))
          continue;
        const label = parent.closest('label');
        if (label?.control && !options.includes(label.control)) continue;
        range.selectNodeContents(n);
        const b = range.getBoundingClientRect();
        if (b.width < 1 || b.height < 1) continue;
        if (b.right < left - 340 || b.left > right + 340 || b.bottom < top - 60 || b.top > bottom)
          continue;
        if (!h.isVisible(parent)) continue;
        texts.push({ x: b.x, y: b.y, width: b.width, height: b.height, text });
      }
      groups.push({
        selector: h.selector(target),
        html: h.snippet(target),
        kind: 'group',
        type,
        form: formOf(first),
        named: !!name.spoken,
        visibleLabel: name.visible,
        spokenLabel: name.spoken,
        required:
          options.some(isRequired) ||
          (!!container && container.getAttribute('aria-required') === 'true'),
        optionLabels,
        box,
        rtl: getComputedStyle(first).direction === 'rtl',
        texts,
      });
    }

    // Fields, menus and lone checkboxes.
    const FIELDS =
      'input:not([type=hidden]):not([type=submit]):not([type=reset]):not([type=button]):not([type=image]):not([type=file]):not([type=range]):not([type=color]), select, textarea, [role=textbox]:not(input):not(textarea), [role=combobox]:not(input):not(select), [role=checkbox]:not(input), [role=switch]';
    for (const el of Array.from(document.querySelectorAll(FIELDS)).slice(0, max)) {
      if (inGroup.has(el)) continue;
      const input = el as HTMLInputElement;
      if (input.disabled || input.readOnly || el.getAttribute('aria-disabled') === 'true') continue;
      if (el.matches('input[type=radio]') || !shown(el)) continue;
      const choice = el.matches('input[type=checkbox], [role=checkbox], [role=switch]');
      units.push({
        selector: h.selector(el),
        html: h.snippet(el),
        kind: choice ? 'checkbox' : 'field',
        form: formOf(el),
        visibleLabel: visibleLabelOf(el),
        spokenLabel: spokenLabelOf(el),
        required: isRequired(el),
      });
    }

    return {
      units,
      groups,
      pageText: clean(document.body?.innerText).slice(0, 20000),
    };
  }, MAX_CONTROLS);

  const findings: Finding[] = [];
  const asteriskExplained = explainsAsterisk(raw.pageText);
  const allRequiredNote = saysAllRequired(raw.pageText);
  const colourNote = explainsColourCue(raw.pageText);

  // at/group-not-labelled
  const groupUnits: RawUnit[] = [];
  let groupFindings = 0;
  for (const g of raw.groups) {
    const question = g.named ? '' : (findTextBeside(g.box, g.texts, g.rtl)?.text ?? '');
    groupUnits.push({ ...g, visibleLabel: g.named ? g.visibleLabel : question });
    const result = detectGroupNotLabelled({
      named: g.named,
      question,
      optionLabels: g.optionLabels,
    });
    if (!result || groupFindings >= MAX_FINDINGS) continue;
    groupFindings++;
    const what = `${g.optionLabels.length} ${g.type === 'radio' ? 'radio buttons' : 'checkboxes'}`;
    const options = g.optionLabels
      .filter(Boolean)
      .slice(0, 4)
      .map((l) => quote(l, 30))
      .join(', ');
    const message =
      result.kind === 'question-not-linked'
        ? `The question ${quote(question)} is shown with these ${what}${options ? ` (${options})` : ''}, but it isn't tied to them: no <fieldset> with a <legend>, and no named group. Screen reader users hear each option without the question.`
        : `These ${what}${options ? ` (${options})` : ''} have no question: no visible text above or before them says what they are for, and they have no group name.`;
    const question_ =
      result.tier === 'needs-review'
        ? result.kind === 'question-not-linked'
          ? `Does each option make sense on its own, without the question ${quote(question)}? If not, wrap the options in a <fieldset> with that question as its <legend>.`
          : 'Does each option say on its own what is being asked? If not, add the question as a visible <legend> of a <fieldset> around them.'
        : undefined;
    findings.push(
      atFinding(ctx, groupNotLabelledRule, {
        selector: g.selector,
        role: g.type === 'radio' ? 'radiogroup' : 'group',
        tier: result.tier,
        wcag: result.wcag,
        confidence: result.tier === 'likely' ? 0.8 : 0.6,
        message,
        ...(question_ ? { question: question_ } : {}),
        evidence: {
          html: g.html,
          data: { kind: result.kind, question, options: g.optionLabels, type: g.type },
        },
      }),
    );
  }

  const all = [...raw.units, ...groupUnits];

  // at/required-not-exposed
  let exposedFindings = 0;
  for (const u of all) {
    if (exposedFindings >= MAX_FINDINGS) break;
    const result = detectRequiredNotExposed({ ...u, asteriskExplained });
    if (!result) continue;
    exposedFindings++;
    const cue = result.cue === 'asterisk' ? 'an asterisk' : 'the word "required"';
    const thing = u.kind === 'group' ? 'group' : 'field';
    findings.push(
      atFinding(ctx, requiredNotExposedRule, {
        selector: u.selector,
        ...(u.spokenLabel ? { name: u.spokenLabel } : {}),
        tier: result.tier,
        confidence: result.tier === 'likely' ? 0.8 : 0.6,
        message: `The label ${quote(u.visibleLabel)} marks this ${thing} as required with ${cue}, but it has no required or aria-required="true" and its name doesn't say "required". Screen readers announce it as optional${result.cue === 'asterisk' && result.tier === 'needs-review' ? ', with the asterisk read as "star"' : ''}.`,
        ...(result.tier === 'needs-review'
          ? {
              question: `The page explains the asterisk and screen readers read it in the name ${quote(u.spokenLabel)}. Is that enough for screen reader users to know this ${thing} is required? If not, add the required attribute.`,
            }
          : {}),
        evidence: {
          html: u.html,
          data: { cue: result.cue, visibleLabel: u.visibleLabel, spokenLabel: u.spokenLabel },
        },
      }),
    );
  }

  // at/required-cue-missing, form by form
  const byForm = new Map<number, RawUnit[]>();
  for (const u of all) byForm.set(u.form, [...(byForm.get(u.form) ?? []), u]);
  let cueFindings = 0;
  for (const formUnits of byForm.values()) {
    const units: RequiredCueUnit[] = formUnits.map((u) => ({
      visibleLabel: u.visibleLabel,
      required: u.required,
      fillable: u.kind === 'field' || (u.kind === 'group' && (u as RawGroup).type === 'radio'),
    }));
    for (const gap of findRequiredCueGaps({
      units,
      allRequiredNote,
      asteriskExplained,
      colourNote,
    })) {
      if (cueFindings >= MAX_FINDINGS) break;
      cueFindings++;
      const u = formUnits[gap.index]!;
      const label = u.visibleLabel ? quote(u.visibleLabel) : 'with no visible label';
      findings.push(
        atFinding(ctx, requiredCueMissingRule, {
          selector: u.selector,
          ...(u.spokenLabel ? { name: u.spokenLabel } : {}),
          confidence: 0.6,
          message:
            gap.reason === 'no-cue'
              ? `This field ${label} is required, but nothing visible says so: its label has no asterisk or "required", other fields in the form are marked differently, and no note says all fields are required. People learn it was required only from the error after they submit.`
              : `${gap.count === 1 ? 'A label in this form uses' : `${gap.count} labels in this form use`} an asterisk (first: ${label}), but no visible text on the page says what the asterisk means.`,
          question:
            gap.reason === 'no-cue'
              ? 'Can people tell, before they submit, that this field must be filled in?'
              : 'Does some visible text tell people that the asterisk marks a required field?',
          evidence: {
            html: u.html,
            data: { reason: gap.reason, visibleLabel: u.visibleLabel, required: u.required },
          },
        }),
      );
    }
  }

  return findings;
}
