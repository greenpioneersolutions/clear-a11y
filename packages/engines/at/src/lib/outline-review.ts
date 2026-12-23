import type { PageContext } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import { headingOutlineRule } from '../rules/heading-outline.js';
import { atFinding, quote } from './findings.js';
import {
  asksOutlineQuestion,
  sectionLead,
  type Heading,
  type OutlineProblem,
  type SpokenItem,
} from './spoken.js';

/** At most this many problems are spelled out in the message; the evidence has them all. */
const MAX_LISTED = 5;

const q = (s: string) => quote(s, 40);

/** One problem as a short clause for the message. */
function describe(p: Exclude<OutlineProblem, { kind: 'empty' }>): string {
  const h = p.heading;
  switch (p.kind) {
    case 'skipped':
      return `h${h.level} ${q(h.name)} comes straight after h${p.previous.level} ${q(p.previous.name)}, with no h${p.previous.level + 1} between`;
    case 'duplicate':
      return `${q(h.name)} is used twice as an h${h.level}${p.parent ? ` under ${q(p.parent.name)}` : ''}`;
    case 'generic':
      return p.wording === 'placeholder'
        ? `${q(h.name)} looks like text left over from a template`
        : p.wording === 'numbered'
          ? `${q(h.name)} gives a number, not a topic`
          : `${q(h.name)} names no topic`;
  }
}

/**
 * Pure: one needs-review question per page about its heading outline, instead of one per
 * heading. Asked when heading navigation reveals a skipped level, the same heading twice in one
 * section, or a heading that is a generic word with a number ("Section 1"). Vague single words
 * ("More", "Details"), template leftovers ("Heading 2", reported on their own by
 * at/template-text-left) and a lone skip (an h1 then the page's only other heading, an h4: no
 * sibling sections for the missing level to break) are listed when the question is asked but
 * never ask it on their own. Targets the first heading that asks; tagged 1.3.1 for skipped
 * levels and 2.4.6 for wording. The evidence has the outline with the start of each section, and
 * the fix quotes it as a starting point for better headings.
 */
export function outlineReview(
  ctx: Pick<PageContext, 'url' | 'state' | 'viewport'>,
  problems: readonly OutlineProblem[],
  headings: readonly Heading[],
  items: readonly SpokenItem[],
  outline: string,
): Finding | undefined {
  const listed = problems.filter(
    (p): p is Exclude<OutlineProblem, { kind: 'empty' }> =>
      p.kind !== 'empty' && p.heading.selector !== undefined,
  );
  const target = listed.find(asksOutlineQuestion);
  if (!target?.heading.selector) return undefined;

  const wcag = [
    ...(listed.some((p) => p.kind === 'skipped') ? ['1.3.1'] : []),
    ...(listed.some((p) => p.kind !== 'skipped') ? ['2.4.6'] : []),
  ];
  const leads = new Map<Heading, string>();
  for (const h of headings) {
    const lead = h.selector ? sectionLead(items, h.selector) : undefined;
    if (lead) leads.set(h, lead);
  }
  const clauses = listed.slice(0, MAX_LISTED).map(describe);
  const more = listed.length > MAX_LISTED ? `, and ${listed.length - MAX_LISTED} more` : '';

  const wording = listed.filter((p) => p.kind !== 'skipped');
  const renames = [...new Set(wording.map((p) => p.heading))]
    .filter((h) => leads.has(h))
    .slice(0, 3)
    .map((h) => `${q(h.name)} (its section starts: ${quote(leads.get(h)!, 100)})`);
  const skipped = listed.filter(
    (p): p is Extract<OutlineProblem, { kind: 'skipped' }> => p.kind === 'skipped',
  );
  const fix = [
    ...(renames.length
      ? [
          `Name each heading after what its section is about. Starting points from the page: ${renames.join('; ')}.`,
        ]
      : wording.length
        ? ['Name each heading after what its section is about, so headings in one section differ.']
        : []),
    ...(skipped.length
      ? [
          `Pick levels for structure, not size: ${skipped
            .slice(0, 3)
            .map((p) => `make ${q(p.heading.name)} an h${p.previous.level + 1}`)
            .join(', ')}, and style it with CSS if it should look smaller.`,
        ]
      : []),
  ].join(' ');

  return atFinding(ctx, headingOutlineRule, {
    selector: target.heading.selector,
    role: 'heading',
    name: target.heading.name,
    wcag,
    tier: 'needs-review',
    confidence: 0.5,
    message: `Heading navigation reveals ${listed.length === 1 ? 'a problem' : `${listed.length} problems`} in this page's outline: ${clauses.join('; ')}${more}. Screen reader users who skim by heading, and anyone scanning the page, rely on headings to say what each section is about and how sections nest.`,
    question:
      'Read the outline in the evidence, with the start of each section. Does each heading say what its section is about, with a level that matches how the sections nest?',
    fix,
    evidence: {
      announcement: `heading, ${target.heading.name}, level ${target.heading.level}`,
      data: {
        problem: 'outline',
        problems: listed.map((p) => ({
          kind: p.kind,
          heading: p.heading.name,
          level: p.heading.level,
          selector: p.heading.selector,
          ...(p.kind === 'skipped'
            ? { from: p.previous.level, to: p.heading.level, ...(p.lone ? { lone: true } : {}) }
            : {}),
          ...(p.kind === 'generic' ? { wording: p.wording } : {}),
          ...(p.kind === 'duplicate' && p.first.selector ? { first: p.first.selector } : {}),
        })),
        outline,
        sections: headings.map((h) => ({
          level: h.level,
          heading: h.name,
          ...(leads.has(h) ? { lead: leads.get(h) } : {}),
        })),
      },
    },
  });
}
