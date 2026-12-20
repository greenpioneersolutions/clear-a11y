import { ensureHelpers, type PageContext } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import {
  duplicateLabelFix,
  findDuplicateLabels,
  labelDuplicateRule,
} from '../rules/label-duplicate.js';
import { detectLabelNoText, labelNoTextRule } from '../rules/label-no-text.js';
import {
  detectLabelPurposeMismatch,
  labelPurposeMismatchRule,
} from '../rules/label-purpose-mismatch.js';
import { atFinding, quote } from './findings.js';

/** Max fields read per page, so huge pages stay fast. */
const MAX_FIELDS = 300;
/** Max findings per rule per page: a few examples are enough to act on. */
const MAX_FINDINGS = 10;

/** One field as the page shows it and as a screen reader names it. */
export interface RawLabelledField {
  selector: string;
  html: string;
  /** `choice`: a radio button or checkbox. `field`: a text field or menu. */
  kind: 'field' | 'choice';
  /** Lower-case input type, or the tag name for select and textarea. */
  type: string;
  /** The accessible name from aria-labelledby, aria-label or <label>, in that order; '' when none. */
  label: string;
  labelSource: 'aria-labelledby' | 'aria-label' | 'label' | '';
  /** Index of its form in the page, or -1 outside any form. */
  form: number;
  /** Names of its named groups (fieldset legends, named role=group), outermost first. */
  groups: string[];
  /** Nearest heading before it that is shown on screen. */
  heading: string;
  /** Nearest heading before it, shown or moved off screen. */
  anyHeading: string;
  /** Header or first-cell text of its table row, when it sits in one. */
  row: string;
  name: string;
  id: string;
  autocomplete: string | null;
  lang: string;
  /** Inside a search landmark or a search field. */
  search: boolean;
  options?: string[];
}

/**
 * Wording of field labels (2.4.6 Headings and Labels), read without changing the page, so it
 * runs in every state: fields in one form that share a label with nothing to tell them apart,
 * labels that are only a symbol or a number, and short labels that say nothing of what the
 * field's code says it is for.
 */
export async function runLabelChecks(ctx: PageContext): Promise<Finding[]> {
  await ensureHelpers(ctx.page);
  const fields = await ctx.page.evaluate((max: number): RawLabelledField[] => {
    const h = window.__clearA11y!;
    const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
    /** Text of an element, without form controls and hidden parts. */
    const textOf = (root: Element, skipAriaHidden: boolean): string => {
      const parts: string[] = [];
      const walk = (n: Node) => {
        if (n.nodeType === Node.TEXT_NODE) {
          parts.push(n.textContent ?? '');
          return;
        }
        if (n.nodeType !== Node.ELEMENT_NODE) return;
        const e = n as Element;
        if (e.matches('script, style, template, noscript, input, select, textarea, button')) return;
        if (skipAriaHidden && e.getAttribute('aria-hidden') === 'true') return;
        const style = getComputedStyle(e);
        if (style.display === 'none' || style.visibility === 'hidden') return;
        e.childNodes.forEach(walk);
        parts.push(' ');
      };
      walk(root);
      return clean(parts.join(''));
    };
    const byIds = (ids: string | null) =>
      clean(
        (ids ?? '')
          .split(/\s+/)
          .filter(Boolean)
          .map((id) => document.getElementById(id))
          .filter((e): e is HTMLElement => !!e)
          .map((e) => clean(e.textContent))
          .join(' '),
      );
    const nameOf = (el: Element): Pick<RawLabelledField, 'label' | 'labelSource'> => {
      const ids = byIds(el.getAttribute('aria-labelledby'));
      if (ids) return { label: ids, labelSource: 'aria-labelledby' };
      const aria = clean(el.getAttribute('aria-label'));
      if (aria) return { label: aria, labelSource: 'aria-label' };
      const labels = Array.from((el as HTMLInputElement).labels ?? []).filter((l) => !l.hidden);
      const text = clean(labels.map((l) => textOf(l, true)).join(' '));
      return text ? { label: text, labelSource: 'label' } : { label: '', labelSource: '' };
    };
    const groupName = (g: Element) => {
      const legend =
        g.tagName === 'FIELDSET'
          ? Array.from(g.children).find((c) => c.tagName === 'LEGEND')
          : undefined;
      return (
        byIds(g.getAttribute('aria-labelledby')) ||
        clean(g.getAttribute('aria-label')) ||
        (legend ? textOf(legend, true) : '')
      );
    };
    const groupsOf = (el: Element) => {
      const out: string[] = [];
      for (
        let g = el.parentElement?.closest('fieldset, [role=group], [role=radiogroup]');
        g;
        g = g.parentElement?.closest('fieldset, [role=group], [role=radiogroup]')
      ) {
        const name = groupName(g);
        if (name) out.unshift(name);
      }
      return out;
    };
    const rowOf = (el: Element) => {
      const row = el.closest('tr');
      if (!row) return '';
      const th = row.querySelector('th');
      if (th) return textOf(th, true);
      const first = Array.from(row.cells).find((c) => !c.contains(el));
      return first ? textOf(first, true) : '';
    };
    /** Shown where a sighted user can read it: not hidden, not 1 px, not moved off the page. */
    const onScreen = (el: Element) => {
      if (!h.isVisible(el)) return false;
      const r = el.getBoundingClientRect();
      return (
        r.width > 1 && r.height > 1 && r.right + window.scrollX > 0 && r.bottom + window.scrollY > 0
      );
    };
    const forms = Array.from(document.forms);
    const FIELD =
      'input:not([type=hidden]):not([type=submit]):not([type=reset]):not([type=button]):not([type=image]):not([type=file]):not([type=range]):not([type=color]), select, textarea';
    const HEADING = 'h1, h2, h3, h4, h5, h6, [role=heading]';
    const out: RawLabelledField[] = [];
    let heading = '';
    let anyHeading = '';
    for (const el of Array.from(document.querySelectorAll(`${HEADING}, ${FIELD}`))) {
      if (el.matches(HEADING)) {
        if (el.closest('[aria-hidden=true], [inert]') || !h.isVisible(el)) continue;
        const text = textOf(el, true);
        if (!text) continue;
        anyHeading = text;
        if (onScreen(el)) heading = text;
        continue;
      }
      if (out.length >= max) break;
      const input = el as HTMLInputElement;
      if (input.disabled || input.readOnly) continue;
      if (el.closest('[aria-hidden=true], [inert]')) continue;
      const choice = el.matches('input[type=checkbox], input[type=radio]');
      const labels = Array.from(input.labels ?? []);
      // A native box restyled behind its label is shown through the label.
      if (!h.isVisible(el) && !(choice && labels.some((l) => h.isVisible(l)))) continue;
      const type =
        el.tagName === 'INPUT'
          ? (el.getAttribute('type') ?? 'text').toLowerCase()
          : el.tagName.toLowerCase();
      const form = input.form ?? el.closest('form');
      out.push({
        selector: h.selector(el),
        html: h.snippet(el),
        kind: choice ? 'choice' : 'field',
        type,
        ...nameOf(el),
        form: form ? forms.indexOf(form) : -1,
        groups: groupsOf(el),
        heading,
        anyHeading,
        row: rowOf(el),
        name: el.getAttribute('name') ?? '',
        id: el.id,
        autocomplete: el.getAttribute('autocomplete'),
        lang: el.closest('[lang]')?.getAttribute('lang') ?? '',
        search: type === 'search' || !!el.closest('[role=search], search'),
        ...(el instanceof HTMLSelectElement
          ? { options: Array.from(el.options, (o) => o.text.trim()).slice(0, 30) }
          : {}),
      });
    }
    return out;
  }, MAX_FIELDS);
  return labelFindings(ctx, fields);
}

/** Pure: findings from the fields one page read collected. */
export function labelFindings(
  ctx: Pick<PageContext, 'url' | 'state' | 'viewport'>,
  fields: readonly RawLabelledField[],
): Finding[] {
  const findings: Finding[] = [];

  // at/label-no-text
  let noText = 0;
  for (const f of fields) {
    if (noText >= MAX_FINDINGS) break;
    if (!f.labelSource) continue;
    const problem = detectLabelNoText({
      label: f.label,
      kind: f.kind,
      inNamedGroup: f.groups.length > 0,
      inTableRow: !!f.row,
    });
    if (!problem) continue;
    noText++;
    const what = f.kind === 'choice' ? (f.type === 'radio' ? 'radio button' : 'checkbox') : 'field';
    findings.push(
      atFinding(ctx, labelNoTextRule, {
        selector: f.selector,
        name: f.label,
        confidence: problem === 'no-words' ? 0.8 : 0.7,
        message:
          problem === 'no-words'
            ? `This ${what}'s label is only ${quote(f.label)}, with no words. A screen reader announces the symbol and nothing else, and a voice control user has nothing to say to reach it.`
            : `This ${what}'s label is only the number ${quote(f.label)}. A screen reader announces "${f.label}" and nothing says what to enter.`,
        evidence: {
          html: f.html,
          data: { problem, label: f.label, labelSource: f.labelSource },
        },
      }),
    );
  }

  // at/label-duplicate
  const named = fields.filter((f) => f.kind === 'field' && f.labelSource);
  const sets = findDuplicateLabels(named);
  for (const set of sets.slice(0, MAX_FINDINGS)) {
    const [first] = set.fields;
    if (!first) continue;
    const n = set.fields.length;
    const context = first.groups.at(-1) || first.heading;
    findings.push(
      atFinding(ctx, labelDuplicateRule, {
        selector: first.selector,
        name: first.label,
        confidence: 0.6,
        message: `${n} fields in this form are labelled ${quote(set.label, 40)}${context ? `, all under ${quote(context, 40)}` : ''}, and no group name, heading shown on screen or table row tells them apart. A screen reader user listing the fields hears ${quote(set.label, 40)} ${n} times, and a voice control user saying it is shown numbers.`,
        question: `Can people tell from what is shown and announced which ${quote(set.label, 40)} field is which? If not, each needs a group name or a label that says what sets it apart.`,
        fix: duplicateLabelFix(set),
        evidence: {
          html: first.html,
          data: {
            label: set.label,
            fields: set.fields.map((f) => f.selector),
            groups: first.groups,
            heading: first.heading,
            ...(new Set(set.fields.map((f) => f.anyHeading)).size > 1
              ? { hiddenHeadings: set.fields.map((f) => f.anyHeading) }
              : {}),
          },
        },
      }),
    );
  }

  // at/label-purpose-mismatch
  let mismatch = 0;
  for (const f of fields) {
    if (mismatch >= MAX_FINDINGS) break;
    if (f.kind !== 'field' || !f.labelSource || f.search) continue;
    const result = detectLabelPurposeMismatch({
      type: f.type,
      label: f.label,
      name: f.name,
      id: f.id,
      autocomplete: f.autocomplete,
      group: f.groups.at(-1) ?? '',
      lang: f.lang,
      ...(f.options ? { options: f.options } : {}),
    });
    if (!result) continue;
    mismatch++;
    const code =
      result.from === 'autocomplete'
        ? `autocomplete="${f.autocomplete}"`
        : `its ${f.name && f.id && f.name !== f.id ? `name "${f.name}" and id "${f.id}"` : f.name ? `name "${f.name}"` : `id "${f.id}"`}`;
    findings.push(
      atFinding(ctx, labelPurposeMismatchRule, {
        selector: f.selector,
        name: f.label,
        confidence: 0.5,
        message: `This field's code says it asks for ${result.purpose} (${code}), but its label ${quote(f.label, 40)} doesn't say so. People read the label, not the code, so they may not know what to enter.`,
        question: `Does the label ${quote(f.label, 40)} tell people what to enter in this field (its code says ${result.purpose})? If not, the label needs to say it.`,
        evidence: {
          html: f.html,
          data: {
            label: f.label,
            purpose: result.purpose,
            from: result.from,
            ...(f.autocomplete !== null ? { autocomplete: f.autocomplete } : {}),
            ...(f.name ? { nameAttr: f.name } : {}),
            ...(f.id ? { id: f.id } : {}),
          },
        },
      }),
    );
  }

  return findings;
}
