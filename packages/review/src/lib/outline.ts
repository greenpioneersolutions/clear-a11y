import type { Finding } from '@clear-a11y/core';

/**
 * Heading and label questions shown with their context on the live page (2.4.6 Headings and
 * Labels, #202 item 4). engine-at asks one question per page about the heading outline
 * (`at/heading-outline`, with the outline and the start of each section in its evidence) and asks
 * about labels that are duplicated, wordless or contradict the field's code. The overlay shows the
 * outline, or the labels of the form, next to the question, so the reviewer reads them on the page
 * instead of in a report. Display only: nothing here creates, changes or clears a finding.
 */

/** The rule whose question is about the whole heading outline. */
export const OUTLINE_RULE = 'at/heading-outline';

/** Label questions: the overlay lists the labels of the form the field is in. */
export const LABEL_QUESTION_RULES: ReadonlySet<string> = new Set([
  'at/label-duplicate',
  'at/label-no-text',
  'at/label-purpose-mismatch',
]);

/** Sections shown in the overlay; the rest are counted. */
export const MAX_OUTLINE_SECTIONS = 60;
/** Fields listed in the overlay; the rest are counted. */
export const MAX_LABEL_FIELDS = 40;
const MAX_TEXT = 200;

/** One heading of the outline, with the start of its section and what the check noticed. */
export interface OutlineSection {
  level: number;
  heading: string;
  /** The first sentence the virtual screen reader read under the heading. */
  lead?: string;
  /** What engine-at noticed about this heading ("Skips from h2 to h4"). Empty when nothing. */
  notes: string[];
}

export interface HeadingOutline {
  sections: OutlineSection[];
  /** Sections left out after `MAX_OUTLINE_SECTIONS`. */
  more: number;
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
const key = (level: number, heading: string) => `${level}\u0000${clean(heading).toLowerCase()}`;
const isLevel = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 6;

/** A short note for one problem engine-at listed in the outline evidence, or undefined. Pure. */
export function outlineNote(problem: Record<string, unknown>): string | undefined {
  switch (problem['kind']) {
    case 'skipped': {
      const from = problem['from'];
      const to = problem['to'];
      return isLevel(from) && isLevel(to) ? `Skips from h${from} to h${to}` : 'Skips a level';
    }
    case 'duplicate':
      return 'Same heading more than once in this section';
    case 'generic':
      return problem['wording'] === 'placeholder'
        ? 'Looks like text left from a template'
        : problem['wording'] === 'numbered'
          ? 'Gives a number, not a topic'
          : 'Names no topic';
    default:
      return undefined;
  }
}

/**
 * The heading outline in an `at/heading-outline` question's evidence (`evidence.data.sections`),
 * with engine-at's notes (`evidence.data.problems`) on the headings they are about, matched by
 * level and text. Undefined for any other finding, or when the evidence has no outline. The
 * evidence is read defensively: entries of the wrong shape are skipped. Pure.
 */
export function headingOutline(f: Finding): HeadingOutline | undefined {
  if (f.ruleId !== OUTLINE_RULE) return undefined;
  const data = f.evidence.data;
  const raw = data?.['sections'];
  if (!Array.isArray(raw)) return undefined;
  const notes = new Map<string, string[]>();
  const problems = Array.isArray(data?.['problems']) ? (data['problems'] as unknown[]) : [];
  for (const p of problems) {
    if (!p || typeof p !== 'object') continue;
    const problem = p as Record<string, unknown>;
    const level = problem['level'];
    const heading = problem['heading'];
    const note = outlineNote(problem);
    if (!isLevel(level) || typeof heading !== 'string' || !note) continue;
    const k = key(level, heading);
    const list = notes.get(k) ?? [];
    if (!list.includes(note)) list.push(note);
    notes.set(k, list);
  }
  const sections: OutlineSection[] = [];
  for (const s of raw as unknown[]) {
    if (!s || typeof s !== 'object') continue;
    const { level, heading, lead } = s as { level?: unknown; heading?: unknown; lead?: unknown };
    if (!isLevel(level) || typeof heading !== 'string') continue;
    const leadText = typeof lead === 'string' ? clean(lead) : '';
    sections.push({
      level,
      heading: clean(heading),
      ...(leadText ? { lead: leadText } : {}),
      notes: [...(notes.get(key(level, heading)) ?? [])],
    });
  }
  if (!sections.length) return undefined;
  return {
    sections: sections.slice(0, MAX_OUTLINE_SECTIONS),
    more: Math.max(0, sections.length - MAX_OUTLINE_SECTIONS),
  };
}

/** True for a label question (the overlay lists the form's labels). Pure. */
export function isLabelQuestion(f: Pick<Finding, 'ruleId'>): boolean {
  return LABEL_QUESTION_RULES.has(f.ruleId);
}

/**
 * The fields a label question is about: the target, plus every field of an `at/label-duplicate`
 * set (`evidence.data.fields`). Marked in the overlay's label list. Pure.
 */
export function labelQuestionFields(f: Finding): string[] {
  const fields = f.evidence.data?.['fields'];
  const listed = Array.isArray(fields)
    ? (fields as unknown[]).filter((s): s is string => typeof s === 'string' && s.length <= 500)
    : [];
  return [...new Set([f.target.selector, ...listed])].slice(0, MAX_LABEL_FIELDS);
}

/** One field in the overlay's label list. */
export interface LabelField {
  /** The label text the page gives it; empty when it has none. */
  label: string;
  /** "text", "email", "menu", "text area"... */
  kind: string;
  /** The legend of the fieldset it is in. */
  group?: string;
  /** One of the fields the question is about. */
  flagged: boolean;
}

export interface LabelList {
  /** `form`: the fields of the form the field is in. `page`: the page's fields (no form). */
  scope: 'form' | 'page';
  fields: LabelField[];
  /** Fields left out after the cap. */
  more: number;
}

/**
 * Runs in the reviewed page (self-contained: no imports, no closures). Lists the fields of the
 * form that holds `selector` (or of the page, outside a form) with the label text the page wires
 * to each: `aria-labelledby`, then `aria-label`, then `<label>`. A display aid for the reviewer,
 * not a name computation: the finding's evidence has the name engine-at computed. Read only.
 */
export function readFormLabels(input: {
  selector: string;
  flagged: string[];
  max: number;
}): LabelList {
  const clean = (s: string | null | undefined) =>
    (s ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const one = (sel: string): Element | null => {
    try {
      return document.querySelector(sel);
    } catch {
      return null;
    }
  };
  const target = one(input.selector);
  const flagged = new Set<Element>();
  for (const sel of input.flagged) {
    const el = one(sel);
    if (el) flagged.add(el);
  }
  const form = target?.closest('form') ?? null;
  const scope: ParentNode = form ?? document;
  const SKIP = new Set(['hidden', 'submit', 'button', 'reset', 'image']);
  const all = [...scope.querySelectorAll('input, select, textarea')].filter((el) => {
    if (el instanceof HTMLInputElement && SKIP.has(el.type)) return false;
    return flagged.has(el) || el.getClientRects().length > 0;
  });
  const textOf = (ids: string) =>
    clean(
      ids
        .split(/\s+/)
        .filter(Boolean)
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' '),
    );
  const fields = all.slice(0, input.max).map((el) => {
    const by = el.getAttribute('aria-labelledby');
    const labels = (el as HTMLInputElement).labels;
    const label =
      (by ? textOf(by) : '') ||
      clean(el.getAttribute('aria-label')) ||
      clean(labels ? [...labels].map((l) => l.textContent ?? '').join(' ') : '');
    const legend = clean(el.closest('fieldset')?.querySelector(':scope > legend')?.textContent);
    const kind =
      el instanceof HTMLSelectElement
        ? 'menu'
        : el instanceof HTMLTextAreaElement
          ? 'text area'
          : (el as HTMLInputElement).type || 'text';
    return { label, kind, ...(legend ? { group: legend } : {}), flagged: flagged.has(el) };
  });
  return { scope: form ? 'form' : 'page', fields, more: Math.max(0, all.length - fields.length) };
}
